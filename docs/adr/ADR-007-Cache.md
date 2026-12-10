# ADR-007 — Caché
**Decisión D7 · Estado: aceptada e implementada. Medida con k6 el 04/12/2026; salidas crudas en [`docs/evidence/k6/`](../evidence/k6).** Redis cachea la disponibilidad de un médico por día, leída en Turnos. Vigencia de 30 s e invalidación explícita al reservar o cancelar.

## Contexto
La característica relevante del dominio son los **picos de demanda**: cuando se abre una agenda, muchos pacientes consultan la disponibilidad del mismo médico a la vez. Calcular la disponibilidad requiere leer la configuración de agenda y los turnos activos del día. Es la lectura más repetida y más costosa del flujo principal, y compite por MySQL con las reservas, que sí necesitan bloqueos (D4).

## Decisión
| Aspecto | Decisión |
|---|---|
| Qué se guarda | Lista de franjas libres de `doctorId` + `fecha`. Clave `availability:v1:{doctorId}:{yyyy-mm-dd}`. Sin datos de pacientes. |
| Vigencia | TTL de 30 s, como red de seguridad si se pierde una invalidación. |
| Invalidación | Turnos borra la clave del día afectado después del commit de una reserva, cancelación o bloqueo. |
| Patrón | Cache-aside en el adaptador de lectura de Turnos. |
| Autoridad | La caché **nunca** confirma una reserva: `POST /appointments` siempre valida bajo bloqueo en MySQL (D3/D4). Una franja mostrada como libre puede estar ocupada; el resultado es 409 `SLOT_UNAVAILABLE`. |
| Falla de Redis | Se lee MySQL directamente con timeout de 100 ms hacia Redis, log WARN `cache.unavailable` y métrica. El portal se degrada en latencia, no en función. |

## Medición k6 (04/12/2026)
Prueba `infra/k6/availability.js`: **200 solicitudes/s durante 30 s** (6.000 solicitudes) sobre `GET /doctors/{id}/availability?date=...`, directamente contra `turnos-1` dentro de la red de Compose, con tres días hábiles futuros y dos médicos. Redis se vacía antes de la corrida con caché. Para la línea base se reinicia `turnos-1` con `CACHE_ENABLED=false`. Salidas crudas: `docs/evidence/k6/availability-cache-on.*` y `availability-cache-off.*`.

| Métrica | Sin caché | Con caché | Variación |
|---|---|---|---|
| Solicitudes / errores | 6.000 / 0 % | 6.001 / 0 % | — |
| Latencia mediana (p50) | 1,54 ms | **0,39 ms** | −75 % |
| p90 | 2,11 ms | **0,59 ms** | −72 % |
| p95 | 2,34 ms | **0,69 ms** | −71 % |
| Máximo | 7,77 ms | 3,45 ms | −56 % |
| Lecturas a MySQL | 6.000 (una por solicitud) | **6** (`cache_requests_total{result="miss"}`) | −99,9 % |
| Aciertos | no aplica | 5.995 de 6.001 (**99,9 %**) | — |

**Lectura.** Con MySQL local y sin contención, una lectura directa ya es barata (1,5 ms), por eso la ganancia absoluta de latencia es de ~1 ms. El beneficio medido es doble: la latencia baja aproximadamente 4 veces y, sobre todo, el 99,9 % de las lecturas deja de llegar a MySQL, que queda libre para las reservas bajo bloqueo (ADR-004). Los totales cierran: 5.995 hits + 6 misses = 6.001 solicitudes. Los 6 misses son los de arranque en frío (2 médicos × 3 días).

**Qué no demuestra.** No mide la contención entre lecturas y escrituras concurrentes, que es el escenario donde más ayudaría Redis. Se aceptó para la presentación; está en [Limitaciones](../ARCHITECTURE.md).

Métricas Prometheus usadas: `cache_requests_total{result="hit|miss"}` y `http_request_duration_seconds{route="GET /doctors/{id}/availability"}`. Los aciertos, los fallos y la tasa de aciertos se ven en los paneles «Cache de disponibilidad» de Grafana.

## Alternativas consideradas
- **Cachear perfiles de médicos:** cambian poco, pero OpenSearch ya responde rápido (D6); el beneficio sería marginal.
- **Cachear la historia clínica:** se descarta por privacidad y porque los permisos dependen de relaciones que cambian (D1, RF-10).
- **Caché en memoria por instancia:** no requiere Redis, pero con varias réplicas (D12) cada instancia tendría una vista distinta y la invalidación no llegaría a todas.

## Consecuencias
Se acepta mostrar una disponibilidad desactualizada hasta 30 s en el peor caso (invalidación perdida), a cambio de proteger MySQL en los picos. Se agrega Redis como dependencia no crítica.

## Implementación
| Aspecto | Implementación | Evidencia |
|---|---|---|
| Lectura | `GET /doctors/{id}/availability?date=AAAA-MM-DD` devuelve las franjas libres del día (hora de la clínica, UTC-03:00), listas para enviar como `startAt` de una reserva. | `httpapi/availability.go`, `httpapi/availability_test.go` |
| Cálculo | `domain.FreeSlots` divide la agenda semanal del médico según su duración de turno y descarta franjas con menos de 24 h de anticipación o superpuestas con turnos activos del médico: las mismas reglas que `domain.Book`. | `domain/availability_test.go` (incluye "toda franja libre es reservable") |
| Agenda | Configuración inicial en código, reemplazable por `doctor_agendas` y pantalla propia del médico: `doc-001` lun–vie 09:00–13:00 (30 min); `doc-002` lun–vie 14:00–18:00 (20 min); `doc-003` lun–vie 08:00–12:00 (30 min); `doc-004` lun–vie 15:00–19:00 (20 min). | `directory/agenda.go` |
| Cache-aside | Adaptador `rediscache` que decora la consulta a MySQL: clave `availability:v1:{doctorId}:{yyyy-mm-dd}`, TTL 30 s, timeout de 100 ms por operación y sin reintentos. | `rediscache/cache.go`, `cache_integration_test.go` |
| Invalidación | `app.Service` borra la clave del día de inicio (y del día de fin, si difiere) después del commit de reservas y cancelaciones, del portal y de la API de socios. Una repetición idempotente no invalida. | `app/availability_test.go` |
| Falla de Redis | Se lee MySQL, log WARN `cache.unavailable` (campo `op`: get, set o invalidate) y `cache_requests_total{result="error"}`. | `rediscache/cache_test.go` (Redis colgado: respuesta de MySQL en menos de 600 ms) |
| Comparación | `CACHE_ENABLED=false` lee siempre MySQL, para la línea base de k6; `REDIS_ADDR` (por defecto `127.0.0.1:6379`). | `cmd/main.go` |
| Latencia | Se usa `http_request_duration_seconds{service="turnos",route="GET /doctors/{id}/availability"}` del middleware común; no se agregó un histograma propio. | `internal/platform/obs/http.go` |

### Desvíos y limitaciones
- Horarios/bloqueos persistidos en MySQL. Tras el commit se invalidan en lote los días afectados; al editar horario se invalidan los próximos 60 días, y el resto caduca por TTL. Reservas y reprogramaciones releen agenda/bloqueos bajo el bloqueo del médico.
- Portal y socios validan horarios, duración, edad, habilitación, bloqueo y superposición en backend; la cotización valida disponibilidad del médico pero no reserva.
- Carrera conocida del patrón: una lectura que empezó antes del commit puede guardar un valor viejo después de la invalidación. Lo acota el TTL de 30 s; la reserva sigue validándose bajo bloqueo en MySQL y responde 409 `SLOT_UNAVAILABLE`.
- Un valor cacheado se calculó con la hora de ese momento: una franja que deja de cumplir las 24 h puede mostrarse hasta 30 s más y la reserva responde 422 `LEAD_TIME_TOO_SHORT`.
