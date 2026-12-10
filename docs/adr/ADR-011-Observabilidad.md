# ADR-011 — Observabilidad
**Decisión D11 · Estado: implementada.** Logs JSON correlacionados, métricas Prometheus, trazas OpenTelemetry en Jaeger y un tablero Grafana. Alertas de Prometheus configuradas; la agregación de logs queda pendiente (ver Pendientes).

## Criterio
**Cada señal existe porque responde una pregunta concreta o dispara una decisión.** Si una métrica o un campo de log no cumple eso, no se guarda. También se descarta lo que expone datos de salud o genera series sin límite.

## Objetivos de servicio (SLO) propuestos
| SLO | Objetivo | Por qué |
|---|---|---|
| Disponibilidad de la API (gateway) | ≥ 99 % de solicitudes sin 5xx en 30 días | Un 5xx es una falla nuestra; 409/422 son rechazos de negocio correctos y no cuentan. |
| Latencia de reserva | p95 < 500 ms en `POST /appointments` | La reserva es la operación crítica y la que sufre picos de demanda. |
| Frescura de avisos | p95 < 60 s entre reserva y evento publicado | El paciente espera la confirmación; más de un minuto indica broker caído o relay detenido. |

Los valores son propuestas iniciales; D13 los valida con pruebas de carga.

## Métricas
| Métrica | Qué responde | Decisión o alerta que habilita |
|---|---|---|
| `http_requests_total{service,route,method,status}` | ¿Cuántas solicitudes fallan y dónde? Separa rechazos de negocio (409/422) de fallas (5xx). | SLO de disponibilidad. Alerta si 5xx > 2 % en 5 min. |
| `http_request_duration_seconds` (histograma) | ¿Cuánto tarda cada ruta en p95/p99? Los promedios esconden los picos. | SLO de latencia de reserva; insumo de D13. |
| `appointments_booked_total` · `appointments_rejected_total{reason}` | ¿Se reserva normalmente? ¿Por qué se rechaza? (`lead_time`, `overlap`, `patient_not_enabled`, `not_found`) | Un pico de `overlap` indica contención por demanda, la característica relevante del dominio. |
| `appointments_cancelled_total` | ¿Cuántas cancelaciones hay? | Contexto para interpretar la carga de Notificaciones. |
| `booking_lock_wait_seconds` | ¿Cuánto espera una reserva por el bloqueo del médico y del paciente? | Es el límite de capacidad esperado (D4, D13). Si sube con la carga, el cuello es la contención y no la CPU. |
| `outbox_pending` · `outbox_oldest_age_seconds` | ¿Se están publicando los eventos? | Si RabbitMQ cae, las reservas siguen pero los avisos se atrasan. Alerta si la antigüedad > 60 s. |
| `outbox_publish_total{result}` | ¿Las publicaciones se confirman, vuelven sin cola o fallan? | `returned` indica que Notificaciones no declaró su cola. |
| `events_consumed_total{result}` | ¿El consumidor procesa, deduplica, reintenta o descarta? | Muestra en vivo que la idempotencia y los reintentos funcionan. |
| `notifications_dlq_depth` | ¿Hay mensajes que requieren intervención humana? | Alerta si > 0: alguien tiene que inspeccionar y reprocesar. |
| `notifications_requests_total{consumer,template,outcome}` | ¿Cómo usa la API el grupo consumidor? | Soporte al otro grupo: ver rechazos, rate limit y uso por plantilla sin pedirles logs. |
| `idempotency_replays_total` · `idempotency_conflicts_total` | ¿El consumidor reintenta bien (replays) o reutiliza claves (conflicts)? | Detectar una integración incorrecta antes de que genere correos duplicados. |
| `email_send_duration_seconds` · `email_send_errors_total` · `email_circuit_open` | ¿El proveedor de correo responde? ¿Está abierto el circuito? | Es la dependencia externa más lenta: define el timeout de 5 s y el umbral del circuit breaker (D10). |
| `notifications_delivered_total{result}` | ¿Cuántos correos se envían, reintentan o fallan definitivamente? | `failed` creciente indica un problema persistente del proveedor. |
| `turnos_partner_requests_total{consumer,operation,outcome}` | ¿Cómo usa Car Cruds la capacidad publicada de Turnos? `outcome`: `ok`, `replayed`, `invalid`, `unauthorized`, `rate_limited` y los motivos de rechazo de negocio. | Soporte al consumidor sin pedirle logs: muchos `replayed` indican reintentos por timeouts; `idempotency_conflict`, claves mal reutilizadas; `unauthorized` sostenido, una clave mal configurada. Es además la base para conciliar lo facturado con lo pedido. |
| `gateway_upstream_errors_total{upstream,kind}` · `gateway_retries_total{upstream}` | ¿Qué servicio interno falla o tarda, visto desde la entrada? | Ubicar la dependencia caída sin revisar cada servicio. |
| `gateway_upstream_requests_total{upstream,instance}` · `gateway_upstream_healthy{instance}` | ¿El balanceo reparte entre `turnos-1` y `turnos-2`? ¿Qué instancia salió de la rotación? | Evidencia de D12: si una instancia concentra todo o figura en 0, revisar su salud antes de culpar a la carga. `instance` toma solo las URLs configuradas. |
| `gateway_rate_limited_total{route}` | ¿Cuántas solicitudes del portal se cortan con 429 por paciente o IP? | Ajustar los límites: un crecimiento sostenido en una ruta legítima indica un límite demasiado bajo; en el login, un intento de fuerza bruta. |
| `cache_requests_total{result}` | ¿La caché de disponibilidad acierta? (`hit`, `miss`, `error`) | Tasa de aciertos de D7 (objetivo > 80 %). `error` creciente indica Redis caído: el portal sigue, pero MySQL recibe todas las lecturas. |
| `search_index_lag_seconds` (histograma) | ¿Cuánto tarda un cambio de perfil de médico en verse en la búsqueda? | Frescura de D6: si el p95 supera unos segundos, el indexador está atrasado u OpenSearch no responde. |
| `medicos_indexer_dlq_depth` · `historia_dlq_depth` | ¿Hay eventos que el indexador o Historia clínica no pudieron procesar? | Igual que `notifications_dlq_depth`: mayor que 0 requiere inspección y reproceso manual. |
| `provider_requests_total{operation,outcome}` · `provider_request_duration_seconds{operation}` · `provider_circuit_state` | ¿Responde el proveedor energético externo, cuánto tarda y está abierto el circuito? (`circuit_open` = rechazado localmente) | Justifica el presupuesto de 1.200 ms y el circuito de 5 fallos (D9/D10); con el circuito abierto los turnos quedan con costo `pending` sin bloquear la reserva. |
| `pacientes_auth_total{operation,outcome}` | ¿Cuántos registros e inicios de sesión fallan y por qué? | Detectar fuerza bruta (bloqueo tras 5 intentos fallidos) o un problema de credenciales tras un despliegue. No guarda el correo ni el ID del paciente. |

**Etiquetas acotadas.** `route` es el patrón registrado (`GET /appointments/{id}`), nunca la URL real. `reason`, `result` y `outcome` tienen valores fijos. `consumer` solo toma los nombres configurados.

**Lo que no se guarda como métrica:** `patientId`, `doctorId`, correos, `appointmentId`. Generarían una serie por persona, Prometheus no escala con esa cardinalidad, y además serían datos de salud asociados a una persona.

Las métricas de caché (D7), retraso del índice de búsqueda (D6) y solicitudes por instancia (D12) se incorporaron para la presentación final y figuran en la tabla.

## Logs
Formato JSON a stdout con `log/slog` (`internal/platform/obs`). Un registro por hecho, no por línea de código.

| Campo o regla | Por qué |
|---|---|
| `time`, `level`, `msg` | Ordenar y filtrar. `msg` es legible por personas; para buscar se usa `event`. |
| `service`, `instance` | Saber quién escribió el registro. `instance` (hostname del contenedor) muestra el balanceo de D12. |
| `correlation_id` | Seguir una operación de negocio entre servicios, incluso a través de RabbitMQ y del trabajador de correo. Viene en `X-Correlation-ID` o se genera en el primer servicio. |
| `trace_id`, `span_id` | Saltar del log a la traza en Jaeger y viceversa. |
| `event` (nombre estable) | Buscar por hecho, no por texto: `appointment.booked`, `appointment.rejected`, `outbox.published`, `outbox.broker_unavailable`, `event.processed`, `event.duplicate`, `event.retry`, `message.dead_lettered`, `notification.accepted`, `notification.sent`, `notification.retry`, `notification.failed`, `gateway.upstream_timeout`, `partner.booking_billed`, `partner.disabled`. |
| `route`, `method`, `status`, `duration_ms` | Log de acceso por solicitud: diagnosticar un error sin reproducirlo. |
| `reason`, `attempt`, `retry`, `delay` | Explicar por qué se rechazó o reintentó algo. |
| IDs opacos (`appointment_id`, `notification_id`, `event_id`, `doctor_id`) | Rastrear un caso puntual. En logs sí: no generan cardinalidad, como ocurriría en una métrica. |
| `consumer`, `price_cents`, `currency` (solo en `partner.booking_billed`) | Rastro de auditoría de cada cargo: ante un reclamo del consumidor por un cobro se encuentra la reserva, su precio y su `correlation_id`. `consumer` es un nombre configurado, no un dato personal. |
| `error` | Mensaje técnico de la causa; nunca incluye el cuerpo de la solicitud. |

**Niveles.** INFO para hechos de negocio esperados. WARN para rechazos, reintentos y degradaciones que el sistema maneja solo. ERROR para fallas terminales o mensajes en DLQ, que siempre requieren acción. Si un ERROR no requiere acción, está mal clasificado.

**Nunca se registran:** correos, nombres, contenido clínico, `X-API-Key`, contraseñas, DSN ni cuerpos de solicitud. Son datos personales y de salud; ADR-008 ya exigía no registrar claves.

## Trazas
OpenTelemetry con propagación W3C `traceparent`, exportada por OTLP/HTTP a Jaeger. Traza del flujo principal:

`gateway (servidor)` → `gateway → turnos (cliente)` → `turnos POST /appointments` → *outbox* → `publish turnos.reservado.v1` → `consume turnos.reservado.v1` (notifications) → `send email`

El contexto de traza se guarda junto con el evento en la outbox y en la fila de la notificación. Por eso la traza continúa aunque el relay y el trabajador de correo sean procesos asíncronos que corren más tarde. `/healthz` y `/metrics` se excluyen para no llenar Jaeger de ruido.

- **Correlación:** los logs llevan `trace_id` y `correlation_id`; el span de servidor lleva además el tag `correlation.id`, así que se puede buscar en Jaeger por el `X-Correlation-ID` de una respuesta.
- **Muestreo:** se usa el valor por defecto del SDK (se registran todas las trazas). Con la carga de este proyecto no hace falta muestrear; en producción se usaría una proporción.
- **Almacenamiento:** Jaeger corre con su configuración por defecto, en memoria. Las trazas se pierden al reiniciar el contenedor (se comprobó al reiniciarse el stack local). Es aceptable: se usan para diagnosticar y para la demo, no como registro histórico.
- **Alcance:** solo se trazan las llamadas HTTP y los eventos. No se instrumentan MySQL, Mongo, Redis ni OpenSearch: la latencia de cada base se observa con las métricas, y sumar instrumentación de drivers agregaría dependencias sin que un requisito lo pida. Tampoco se agregan ids de negocio a los spans, por la regla de privacidad de arriba.
- **Evidencia:** `docs/evidence/traza-reserva.md`.

## Tablero y alertas
Grafana provisionado (`infra/grafana/dashboards/portal-overview.json`) con 14 paneles: tráfico, errores, reservas, bloqueos, outbox, eventos y DLQ, correo, API de Notificaciones, fallas del gateway, balanceo de Turnos (distribución y estado de cada instancia, D12) y caché de disponibilidad (aciertos, fallos y tasa, D7). Las métricas de la tabla que no tienen panel (socios, proveedor energético, índice de búsqueda y autenticación) se consultan en Prometheus.

Alertas configuradas en `infra/alerts.yml` (Prometheus, http://127.0.0.1:9090/alerts), además de `ServicioCaido` (`up == 0`) e `InstanciaFueraDelBalanceador` (`gateway_upstream_healthy == 0`):
- 5xx > 2 % durante 5 min.
- `outbox_oldest_age_seconds` > 60.
- `notifications_dlq_depth` > 0.
- `email_circuit_open` = 1 durante más de 2 min.
- p95 de latencia > 1 s durante 5 min (`LatenciaP95Alta`).
- RabbitMQ con más de 100 mensajes listos (`ColaRabbitAcumulada`), base caída (`BaseDeDatosCaida`: MySQL, Mongo o Redis) y MySQL con más del 80 % de conexiones.

**Alertmanager** (`infra/alertmanager.yml`, http://127.0.0.1:9093) agrupa las alertas y las envía por correo a Mailpit (http://127.0.0.1:8025). Una alerta `ServicioCaido` inhibe las de severidad `warning` del mismo job. Prometheus guarda sus datos en un volumen (retención 15 días) y se recarga con `POST /-/reload`. La infraestructura se mide con el plugin `rabbitmq_prometheus` y los exporters de Redis, MySQL y MongoDB (jobs `rabbitmq`, `redis`, `mysql`, `mongodb`).

**Decisión sobre Alertmanager y exporters (09/12/2026):** la consigna pide "una alerta" y no exige un sistema de notificación ni exporters. Se incorporaron igual y se **mantienen**: la alerta de Prometheus solo se ve en su pantalla, mientras que con Alertmanager llega como correo a Mailpit y puede mostrarse en la presentación; los exporters permiten alertar por la caída de las bases de datos y por las conexiones de MySQL. Ya estaban probados en el simulacro de caída de RabbitMQ (ver [POSTMORTEM](../POSTMORTEM.md)) y quitarlos obligaría a rehacer esa evidencia. Costo asumido: cuatro contenedores más en el stack (Alertmanager y los exporters de Redis, MySQL y MongoDB) y una dependencia del mismo Mailpit que se usa para los correos del portal (limitación declarada en [ARCHITECTURE](../ARCHITECTURE.md)). No se agregan más componentes de observabilidad.

## Alternativas consideradas
- **Logs de texto libre:** más simples, pero no se pueden filtrar por `correlation_id` ni contar eventos.
- **Solo logs, sin métricas:** obliga a contar líneas para ver tasas y percentiles; es caro y lento.
- **Etiquetar métricas por paciente:** se descarta por cardinalidad y privacidad; los casos puntuales se buscan en logs y trazas.

## Consecuencias
- Una operación se puede seguir entre servicios con `correlation_id` y `trace_id`, y las métricas con etiquetas acotadas permiten responder las preguntas de la tabla sin guardar datos personales.
- Mantener esas etiquetas acotadas y la lista de campos de log es una disciplina del equipo: una métrica nueva debe responder una pregunta concreta.
- Los logs no se agregan en un almacén central: se leen con `docker logs` o Dozzle y se pierden al recrear un contenedor.
- Las trazas viven en memoria de Jaeger y se pierden al reiniciarlo. No se trazan las bases de datos.
- Las alertas se notifican solo por correo a Mailpit: sirven para la demostración, no para una guardia real.

## Pendientes
Agregación de logs (Loki o equivalente). OpenSearch no tiene exporter. Alertmanager notifica solo por correo a Mailpit: en producción haría falta un receptor real (SMTP externo, Slack o similar).
