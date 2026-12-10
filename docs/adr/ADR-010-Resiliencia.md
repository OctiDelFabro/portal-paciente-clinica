# ADR-010 — Resiliencia
**Decisión D10 · Estado: aceptada; mecanismos principales implementados en la Entrega 2.** Cada dependencia tiene un comportamiento definido ante falla o lentitud. Ninguna falla de un aviso revierte una decisión de negocio, y ninguna falla de validación permite reservar sin validar.

## Dependencias y comportamiento
| Servicio → dependencia | Si falla o está lenta | Mecanismo | Estado |
|---|---|---|---|
| Gateway → servicios internos | 504 `UPSTREAM_TIMEOUT` (resultado indeterminado) o 502 `UPSTREAM_UNAVAILABLE` | Conexión 500 ms, respuesta 2 s, presupuesto total 5 s; un reintento solo para GET | Implementado |
| Turnos → MySQL | No se reserva ni cancela: 500/503. `/healthz` devuelve 503 | Reintento automático ante deadlock (hasta 3); espera de arranque | Implementado |
| Turnos → RabbitMQ | Las reservas siguen; los eventos esperan en la outbox y se publican al volver el broker | Outbox transaccional + publisher confirms + `mandatory` | Implementado |
| Notificaciones → MySQL (API pública) | 503 `SERVICE_UNAVAILABLE`; el consumidor reintenta con la misma clave | Registro durable antes del 202 | Implementado |
| Notificaciones → MySQL (eventos) | El evento se reintenta a los 5 s, 30 s y 120 s; después, DLQ | Colas de espera con TTL + DLX | Implementado |
| Notificaciones → evento mal formado | Va directo a la DLQ, sin reintentos inútiles | Clasificación `ErrUnprocessable` | Implementado |
| Notificaciones → proveedor de correo | Reintentos a los 5/30/120 s y después `failed`. Tras 5 fallas seguidas se abre el circuito 30 s y no se consumen intentos | Timeout 5 s + backoff + circuit breaker | Implementado |
| Notificaciones → RabbitMQ | Reconexión cada 3 s; los eventos se acumulan en la cola o en la outbox de Turnos | Bucle de reconexión | Implementado |
| Turnos → Pacientes / Médicos | Sin validación no hay reserva: 503 con mensaje claro | Timeout 400 ms por llamada interna, sin reintento de escrituras; 503 `DIRECTORY_UNAVAILABLE` | Implementado |
| Turnos → Redis (D7) | Lectura directa de MySQL, mayor latencia | Timeout 100 ms + fallback (ADR-007) | Implementado |
| Médicos → OpenSearch (D6) | Búsqueda 503; el resto del portal sigue | 503 `SEARCH_UNAVAILABLE` (ADR-006) | Implementado |
| Turnos → proveedor energético (D9) | La reserva se confirma con `energy.status=pending`; el paciente ve «Pendiente» y el costo se completa solo al volver el proveedor | Llamada después del commit, presupuesto de 1.200 ms, circuito (5 fallos, 30 s) y reestimación cada minuto (ADR-009) | Implementado |
| Pacientes → MySQL | Sin registro, ingreso ni consulta de pacientes: 503 `SERVICE_UNAVAILABLE`. Turnos no puede validar y tampoco reserva | Error explícito; espera de arranque | Implementado |
| Médicos → MySQL | Sin perfiles ni especialidades (500 `INTERNAL`); la búsqueda sigue, porque sale de OpenSearch. Turnos no puede validar al médico y tampoco reserva | Error explícito; espera de arranque | Implementado |
| Historia clínica → MongoDB | Sin lectura ni notas: 503 `SERVICE_UNAVAILABLE`. Las reservas siguen; los eventos de turnos se reintentan | Selección de servidor acotada a 3 s; colas de reintento y DLQ | Implementado |
| Historia clínica → Pacientes / Turnos | No se muestra la historia si no se puede autorizar: 503 `AUTHORIZATION_UNAVAILABLE` | Timeout 400 ms; falla cerrado | Implementado |
| Médicos e Historia clínica → RabbitMQ | El índice y la historia se atrasan; las consultas siguen | Reconexión cada 3 s; los eventos esperan en la cola o en la outbox | Implementado |
| Notificaciones → Pacientes / Turnos | El aviso interno se guarda igual; el correo o el recordatorio se reintenta | Timeout 400 ms; reintentos 5/30/120 s y DLQ | Implementado |

## Principios
- **No perder:** todo evento nace en la misma transacción que el cambio (outbox) y se reconoce solo después de persistirlo (inbox). Ante la duda se prefiere un duplicado, que absorbe la idempotencia, a una pérdida.
- **No duplicar efectos:** índice único por `eventId`, idempotencia HTTP por consumidor y clave, versión del turno.
- **No reintentar escrituras sin idempotencia:** una respuesta ausente no prueba que la escritura falló (D5).
- **Degradar, no caer:** los avisos pueden atrasarse; las reservas no se detienen por un problema de correo o de broker.

## Caída provocada (ver [`POSTMORTEM.md`](../POSTMORTEM.md))
Tres ensayos sobre el stack local, sin carga de k6. Los dos primeros, del 2026-12-08, con operaciones enviadas directo a Turnos; el tercero, del 2026-12-09, por el gateway:
1. **RabbitMQ detenido 2 min 30 s:** las 3 reservas se aceptaron, se activaron `ServicioCaido` y `OutboxAtrasada`, y al volver el broker la outbox se vació en 6 s, sin duplicados ni mensajes en DLQ ([registro](../evidence/caida-rabbitmq.txt)).
2. **Mailpit detenido 2 min 40 s:** el circuito se abrió (`email_circuit_open = 1`), se activó `CircuitoCorreoAbierto` y los 6 correos pendientes salieron al recuperarse, sin ninguno en `failed` ([registro](../evidence/caida-mailpit.txt)).
3. **Proveedor energético detenido 1 min 44 s:** las 14 reservas se confirmaron con la energía `pending`, el circuito se abrió en las dos instancias y los costos se completaron solos 18 s después de recuperarlo ([registro](../evidence/caida-proveedor.txt)). Se repitió contra el proveedor real, cortando nuestra conexión: 12 reservas confirmadas y sus costos completados en unos 2 minutos, por la cuota del proveedor ([registro](../evidence/proveedor-real.txt)).

## Alternativas consideradas
- **Publicar directo a RabbitMQ en la solicitud:** si el broker cae, la reserva falla o el evento se pierde. La outbox desacopla ambas cosas.
- **Reencolar inmediatamente (`requeue=true`):** genera un bucle caliente que satura al consumidor; se usan esperas crecientes.
- **Reintentos infinitos de correo:** ocultan una caída del proveedor; con cuatro intentos el estado `failed` queda visible para el consumidor.

## Consecuencias
- Las reservas siguen funcionando ante la caída del broker, del correo o del proveedor energético, y los ensayos del 08/12 y 09/12 lo comprobaron (ver [POSTMORTEM](../POSTMORTEM.md)). A cambio, los avisos, el índice de búsqueda y la historia clínica se atrasan mientras dura la falla.
- La entrega es al menos una vez: puede haber duplicados, que el inbox y la idempotencia absorben, salvo un correo que el proveedor acepte y cuya respuesta se pierda.
- Una escritura cuya respuesta no llega se informa como resultado indeterminado (504) y no se reintenta sola.
- Los mensajes en DLQ requieren inspección y reproceso manual: no hay herramienta de reproceso.
- RabbitMQ es un único nodo con colas `classic`: una caída prolongada del broker no se tolera sin demora de eventos.
