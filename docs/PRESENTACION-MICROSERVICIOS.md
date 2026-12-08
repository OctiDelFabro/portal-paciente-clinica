# Microservicios: estilos, fundamentos y alternativas

Contenido para la pestaña «Microservicios» del documento de defensa. Todo lo que figura acá sale de los ADR y del código del repositorio (rutas entre paréntesis).

## 1. Por qué microservicios y no un monolito

Un monolito habría sido más simple de operar: sin latencia de red entre módulos, un solo despliegue y fallos más fáciles de rastrear. Lo descartamos por tres razones del dominio y de la consigna:

- **Picos de demanda en un solo punto.** Cuando se abre una agenda, muchos pacientes consultan y reservan el mismo médico. Turnos necesita escalar (dos instancias detrás del gateway, ADR-012) sin escalar también Historia Clínica o Notificaciones.
- **Datos con necesidades distintas.** Las reservas exigen transacciones y bloqueos (MySQL); las historias clínicas son documentos de estructura variable (MongoDB); la búsqueda necesita un índice de texto (OpenSearch). Un monolito con una base común nos habría obligado a forzar todo en un solo modelo (ADR-003).
- **Aislamiento de fallos.** Una caída de RabbitMQ, del correo o de OpenSearch no debe impedir reservar (ADR-010). Con servicios separados, cada dependencia degrada solo su parte.

**Costo que aceptamos (trade-off):** más latencia entre servicios, sin transacciones distribuidas, contratos que mantener y más difícil observar un error repartido en varios lugares. Lo mitigamos con timeouts definidos, outbox/inbox, trazas distribuidas y logs con `trace_id` y `correlation_id` (ADR-011) y un contrato HTTP/eventos versionado.

**Regla de datos:** cada servicio tiene su propia base y ningún servicio lee la base de otro. Se comunican por HTTP (consultas y comandos que necesitan respuesta) y por RabbitMQ (eventos). Dejar una base común se consideró un anti-patrón: acopla los esquemas y debilita la propiedad de los datos (ADR-001, ADR-003).

**Alternativas consideradas a nivel de arquitectura:** monolito modular (la opción más simple, descartada por escalado y por el requisito de al menos tres microservicios y un gateway); base de datos compartida entre servicios (descartada por acoplamiento).

## 2. Mapa de servicios

| Servicio | Responsabilidad | Estilo interno | Base propia |
|---|---|---|---|
| Gateway | Autenticación JWT, enrutamiento, balanceo, límite de tráfico | Infraestructura Go (`net/http`), sin patrón de dominio | Estado en memoria |
| Turnos | Agenda, disponibilidad, reservas, cancelación, reprogramación, precios, API de socios | Hexagonal (puertos y adaptadores) | MySQL 8.4 + Redis (caché) |
| Médicos | Perfiles, especialidades y búsqueda | Hexagonal (puertos y adaptadores) | MySQL 8.4 + OpenSearch (índice derivado) |
| Pacientes | Registro, login, perfiles, habilitación, responsables de menores | En capas | MySQL 8.4 |
| Historia Clínica | Encuentros, notas y autorización clínica | En capas | MongoDB 8.0 |
| Notificaciones | Correo, avisos internos, reintentos, DLQ | En capas | MySQL 8.4 |

Comunicación entre servicios: HTTP/JSON con `X-Service-Key` (`INTERNAL_API_KEY`) para consultas internas; eventos sobre el exchange `portal.events.v1` de RabbitMQ para avisos.

## 3. Cómo se definieron los límites (ADR-001)

El criterio fue que **cada regla de negocio tenga una sola autoridad** y que cada servicio pueda verificar sus reglas contra datos propios.

- **Turnos es dueño de agenda, disponibilidad y reservas.** Alternativa descartada: agenda en Médicos y reservas en Turnos. Habría obligado a coordinar bloqueos y cambios de horario entre dos servicios con dos autoridades sobre la misma regla de ocupación.
- **Médicos solo guarda perfiles y especialidades.** Cambian con otra frecuencia y por otro motivo que las reservas.
- **Pacientes concentra identidad, habilitación y vínculos menor-responsable**, que otros flujos consultan.
- **Historia Clínica va aparte** para separar los registros de atención y sus permisos de los datos de contacto.
- **Notificaciones va aparte** para que una falla del correo no afecte el resultado de una reserva. Alternativa descartada: meterla en Turnos. Reduce un componente pero mezcla la reserva con el procesamiento de avisos.

## 4. Estilo de cada microservicio y por qué

La consigna pide al menos dos servicios con patrones internos distintos (ADR-002). Elegimos el patrón según dónde está la complejidad de cada servicio.

### Turnos: arquitectura hexagonal

- **Estructura** (`services/turnos/internal`): `domain/` con reglas puras sin dependencias, `app/` con casos de uso y puertos (`Store`, `Tx`, `Directory`), `adapters/` con httpapi, mysqlstore, outbox, directory, rediscache y energyprovider.
- **Por qué:** es el servicio con las reglas más delicadas (anticipación de 24 h, no superposición, concurrencia) y el que más integraciones tiene (MySQL, RabbitMQ, Pacientes, Médicos, Redis, proveedor energético). El dominio puro permite probar esas reglas sin base ni red. Los puertos permitieron empezar con datos semilla y pasar después a HTTP real agregando un adaptador, sin tocar el dominio.
- **Alternativas consideradas:** capas (acoplaría la regla de solapamiento al SQL y la dejaría repartida entre servicio y consultas); CQRS (no hay un modelo de lectura separado que lo justifique hoy).
- **Costo:** más archivos y una indirección extra.

### Médicos: arquitectura hexagonal

- **Estructura** (`services/medicos/internal`): `domain/`, `app/` y `adapters/` con httpapi, mysqlstore, outbox, indexer y opensearch.
- **Por qué:** tiene un segundo almacenamiento (OpenSearch) que es una proyección derivada y reemplazable. Con puertos, el indexador es un adaptador y MySQL sigue siendo la fuente de verdad.
- **Alternativa considerada:** capas. Se descartó porque la búsqueda derivada es justamente un punto de variación del almacenamiento.

### Pacientes: arquitectura en capas

- **Estructura** (`services/pacientes/internal`): `api/` → `service/` → `repository/` y `config/`.
- **Por qué:** es mayormente CRUD con validaciones (registro, verificación, vínculos). El almacenamiento no es un punto de variación, así que un hexágono sumaría interfaces sin beneficio.
- **Alternativa considerada:** hexágono. Se evaluó y se descartó para mantener bajo el costo.

### Historia Clínica: arquitectura en capas con política de acceso aparte

- **Estructura** (`services/historia-clinica/internal`): `api/` → `service/` → `repository/` (MongoDB) y `access/` con la política de permisos por rol y vínculo.
- **Por qué:** las reglas son acotadas (paciente propio, responsable adulto verificado de un menor, médico con turno no cancelado). Se aislaron en `access/` para poder auditarlas y extraerlas como dominio si crecen. Consulta a Pacientes y Turnos por HTTP; si no puede validar, rechaza sin exponer datos.
- **MongoDB:** los documentos de atención pueden variar de estructura y se consultan por paciente y fecha. Alternativa descartada: todo en MySQL, que obliga a modelar de forma relacional una estructura variable.

### Notificaciones: arquitectura en capas

- **Estructura** (`services/notifications/internal`): `api/` (HTTP y consumidor AMQP) → `service/` → `repository/` y `mailer/`. Solo hay interfaces donde existe una integración externa que simular (`Mailer`, `Contacts`).
- **Por qué:** el flujo es entrada → validación → persistencia → envío, con pocas reglas. Un hexágono no aportaría.
- **Alternativa considerada:** hexagonal en todos los servicios. Sería consistente, pero no cumple el requisito de patrones distintos y no aporta donde hay pocas reglas.

### Gateway: componente de infraestructura

- **Qué hace** (`gateway/cmd`): valida el JWT HS256 (ADR-014), borra y reinyecta `X-Patient-Id` y `X-User-Role`, aplica un token bucket por usuario o IP, y balancea Turnos en round-robin con chequeo activo de `/healthz` (ADR-012). Tiene dos escuchas: `8080` para el portal y `8088` para socios con API key.
- **Por qué centralizar la autenticación acá:** los servicios no necesitan la librería ni el secreto y confían en headers que solo el gateway puede escribir.
- **Alternativas de autenticación consideradas:** Keycloak (pesado para un TP con pocos roles), Auth0/Cognito (dependencia externa y datos de pacientes en un tercero), sesiones con cookie (requieren estado compartido y protección CSRF), RS256 (innecesario con un solo emisor y un solo verificador).
- **Alternativa de balanceo considerada:** NGINX o Traefik delante de Turnos (válido, pero suma otro componente) y DNS round-robin de Docker (no detecta instancias caídas).

## 5. Decisiones transversales que conviene poder explicar

| Tema | Decisión | Por qué | Alternativa descartada |
|---|---|---|---|
| Concurrencia en reservas (ADR-004) | Bloqueo pesimista ordenado con `booking_locks` + versión optimista para cancelar | Una restricción única en `(médico, inicio)` no detecta solapamientos de distinta duración. El orden alfabético de claves evita deadlocks | Aislamiento SERIALIZABLE (mucha contención), Redlock en Redis (más complejidad y menos garantías) |
| Eventos (ADR-005) | Outbox transaccional + publisher confirms + inbox idempotente, reintentos a 5/30/120 s y DLQ | El evento nace en la misma transacción que la reserva y no se pierde si RabbitMQ cae | Publicar directo a RabbitMQ (la reserva falla o el evento se pierde) |
| Búsqueda (ADR-006) | OpenSearch como índice derivado de Médicos, sincronizado por eventos, retraso máximo 5 s p95 | Texto completo, relevancia y filtros; la reserva siempre valida contra Turnos | `LIKE` en MySQL, doble escritura desde la API |
| Caché (ADR-007) | Redis cache-aside de disponibilidad, TTL 30 s, invalidación tras el commit | Es la lectura más repetida en picos. La caché nunca confirma una reserva | Caché en memoria por instancia (cada réplica vería datos distintos) |
| Resiliencia (ADR-010) | Cada dependencia tiene timeout y comportamiento definido; los avisos pueden atrasarse, las reservas no se detienen | Una falla de correo o de broker no debe revertir una reserva | Reintentos infinitos, `requeue` inmediato |
| Proveedor externo (ADR-009) | Puerto `EnergyEstimator`, llamada después del commit, circuit breaker, estado `pending` si falla | La reserva no depende de un servicio de otro grupo | Llamar al proveedor dentro de la transacción |

## 6. Limitaciones que hay que reconocer (los profesores suelen preguntar)

- No hay transacciones distribuidas: la consistencia entre servicios es eventual (avisos, índice de búsqueda).
- El gateway es un punto único de falla y sus límites de tráfico son locales a cada instancia.
- JWT sin revocación inmediata. Los controles de reserva y de historia clínica sí consultan la habilitación vigente.
- El outbox de Médicos replica el de Turnos en lugar de compartirlo (deuda técnica).
- Las cifras de k6 de caché y concurrencia son antecedentes sin reejecución validada (ver `docs/VERIFICACION.md`). Conviene no presentarlas como medición firme.

## 7. Preguntas probables y respuesta corta

- **¿Por qué no un monolito?** Picos de demanda en Turnos, almacenamiento distinto por dato y aislamiento de fallos. Aceptamos latencia y consistencia eventual a cambio.
- **¿Por qué hexagonal solo en Turnos y Médicos?** Es donde hay reglas críticas o adaptadores intercambiables. En el resto, capas dan el mismo resultado con menos código.
- **¿Qué pasa si cae Notificaciones o RabbitMQ?** Las reservas siguen; los eventos quedan en la outbox y se publican al volver.
- **¿Cómo evitan la doble reserva?** Bloqueo ordenado por médico y paciente más verificación de intervalos `[inicio, fin)` dentro de la transacción. Un test con 15 reservas concurrentes confirma exactamente una ganadora.
- **¿Quién es dueño de la disponibilidad?** Turnos. Médicos no guarda agenda; el valor «próximo disponible» del índice es aproximado y el portal consulta a Turnos.
