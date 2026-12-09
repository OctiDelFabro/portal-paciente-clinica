# ADR-013 — Capacidad y costos
**Decisión D13 · Estado: aceptada. Resultados medidos con k6 el 04/12/2026; salidas crudas en [`docs/evidence/k6/`](../evidence/k6).**

## Método
Pruebas de carga automatizadas con **k6** (`infra/k6/availability.js` y `infra/k6/booking-peak.js`) ejecutadas dentro de la red del stack de `docker compose`, con Prometheus y Grafana como fuentes de evidencia de métricas.

## Resultados (04/12/2026)

### 1. Lectura de disponibilidad, con y sin caché
200 req/s durante 30 s sobre `turnos-1`. Resumen: p50 1,54 → 0,39 ms, p95 2,34 → 0,69 ms y 6.000 → 6 lecturas a MySQL. Tabla completa y análisis en [ADR-007](ADR-007-Cache.md).

### 2. Pico de reservas y contención transaccional
`infra/k6/booking-peak.js`: rampa a 20 usuarios virtuales (5 s), 10 s sostenidos y 5 s de descenso, por el gateway de socios (`POST /v1/appointments`, `Idempotency-Key` única). El 60 % de las solicitudes apunta al mismo turno; el resto se reparte entre 15 días × 8 turnos de `doc-001`. Hay dos corridas:

| | Límite de socio en 60/min (por defecto) | Límite elevado (`TURNOS_PARTNER_RATE=100000`) |
|---|---|---|
| Solicitudes | 2.944 (147/s) | 2.762 (138/s) |
| 201 Created | 35 | **120** |
| 409 Conflict (`SLOT_UNAVAILABLE`) | 85 | **2.642** |
| 429 Too Many Requests | 2.824 | 0 |
| Errores 5xx / otros | 0 | 0 |
| p95 de las reservas 201 | 19,0 ms | 16,5 ms |
| p95 general / máximo | — | 15,2 ms / 94,9 ms |

- **Consistencia verificada en la base:** tras las corridas, `SELECT` agrupado por `(doctor_id, start_at)` entre turnos no cancelados devuelve **0 duplicados** (`docs/evidence/k6/booking-peak-consistencia.txt`). Con límite elevado, los 120 éxitos coinciden exactamente con los 120 turnos disponibles (15 × 8): cada turno se asignó una sola vez y todos los demás intentos recibieron 409.
- **El límite de 60/min es el que domina la corrida por defecto:** el 96 % de las solicitudes recibe 429, lo que confirma que la protección por consumidor funciona, pero esa corrida mide el limitador y no el sistema. Por eso se repitió con el límite elevado para medir la contención real.
- **Espera por bloqueo:** `booking_lock_wait_seconds` p95 ≈ 9,9 ms durante las corridas.
- Una primera versión del script usaba `pat-003` (menor) y el 47 % de las solicitudes terminaba en 422 `MINORS_NOT_ACCEPTED` sin llegar a competir. Se corrigió y no se usan esas cifras.

### Principal límite identificado
Con 20 usuarios virtuales y ~138 req/s **no se alcanzó saturación**: los 201 tardan ~10 ms y la espera por bloqueo es de ~10 ms. El límite que sí se observó es de **diseño de negocio**: todas las reservas de un mismo médico se serializan en MySQL (bloqueo por recurso en `booking_locks`), de modo que el rendimiento por médico está acotado por el tiempo de una transacción (~10 ms ⇒ del orden de cien reservas/s por médico), y escalar réplicas de Turnos no lo mejora. El techo del sistema completo no fue medido: requeriría subir los usuarios virtuales hasta que `booking_lock_wait_seconds` y el p95 crezcan.

## Hipótesis del principal límite
El cuello esperado **no es la CPU de Turnos**: es la serialización por médico en MySQL. Todas las reservas del mismo médico esperan el mismo bloqueo de recurso, y el pool de 20 conexiones por instancia se llena con transacciones en espera. Se confirma si, al subir la carga, `booking_lock_wait_seconds` p95 crece mientras la CPU de Turnos se mantiene baja.

## Alternativas de escalado
1. **Réplicas de Turnos (D12):** ayudan para médicos distintos, no para el mismo médico, porque el bloqueo es por recurso.
2. **Caché de disponibilidad (D7):** saca las lecturas del camino de MySQL y deja las conexiones a las reservas.
3. **Acortar la transacción:** validar actores antes de abrir la transacción (ya implementado) y mantener solo lectura y escritura bajo bloqueo.
4. **Cola de reservas por médico:** solo si las anteriores no alcanzan; cambia la experiencia a asíncrona.

## Consecuencias
- Con 20 usuarios virtuales no se llegó a saturación, pero el rendimiento por médico queda acotado por la transacción serializada en MySQL: más réplicas de Turnos no lo mejoran.
- El techo del sistema completo no está medido; habría que subir la carga hasta que `booking_lock_wait_seconds` y el p95 crezcan.
- La protección por consumidor (límite de 60 solicitudes por minuto) evita que un socio sature la capacidad, y a cambio devuelve 429 a quien la excede.
- Costos y tarifa son estimaciones iniciales que se confirmarán con costos medidos.

## Estimación de costos inicial (a validar)
Despliegue mínimo de la capacidad publicada (Turnos + MySQL + RabbitMQ + Notificaciones + gateway) para la presentación:
- Una VM pequeña (2 vCPU, 4 GB) con Docker Compose, o el plan gratuito o de estudiantes de un proveedor de contenedores.
- MySQL en la misma VM para el TP; en producción, una base gestionada pasaría a ser el principal costo fijo.
- Correo: plan gratuito de un proveedor transaccional; el volumen del TP es bajo.

Los montos se confirmarán con las tarifas vigentes del proveedor elegido al desplegar.

## Tarifa al consumidor (23/10/2026)
La capacidad publicada se cobra **por reserva creada**: precio inicial ARS 25.000,00 (`TURNOS_PARTNER_PRICE_CENTS=2500000`), a confirmar con Car Cruds. Por qué esta unidad: una reserva es lo que consume capacidad escasa (la agenda del médico y el bloqueo en MySQL de D4) y lo que el consumidor obtiene de valor; las consultas y los reintentos son baratos, y cobrarlos castigaría el comportamiento correcto ante fallas. El precio se guarda en cada reserva y `GET /v1/usage` permite conciliar los cargos. El monto todavía no se deriva de costos medidos: cuando haya resultados de carga, se verificará que cubra el costo de infraestructura por reserva al volumen esperado. Reglas en [ADR-008](ADR-008-Contrato-propio.md).
