# ADR-013 — Capacidad y costos
**Decisión D13 · Estado: aceptada. Resultados medidos con k6 el 04/12/2026 y el 09/12/2026; salidas crudas en [`docs/evidence/k6/`](../evidence/k6).**

## Método
Pruebas de carga automatizadas con **k6** (`infra/k6/availability.js`, `infra/k6/booking-peak.js` e `infra/k6/booking-ramp.js`) ejecutadas dentro de la red del stack de `docker compose`, con Prometheus y Grafana como fuentes de evidencia de métricas.

## Resultados (04/12/2026 y 09/12/2026)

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

### 3. Búsqueda del techo: escalera de usuarios virtuales
`infra/k6/booking-ramp.js`: mismo tráfico que el pico de reservas (todas las solicitudes van a `doc-001`, 60 % al mismo turno), pero con un número fijo de usuarios virtuales durante 20 s por nivel, sin límite de socio (`TURNOS_PARTNER_RATE=100000`), dos réplicas de Turnos y un solo MySQL. Cada nivel usa días distintos para que los 120 turnos disponibles se reserven al comienzo y el resto sean rechazos 409. Salidas crudas en `docs/evidence/k6/booking-ramp-*`.

| Usuarios virtuales | Solicitudes/s | p50 | p95 | Máximo | Reservas 201 | 504 | Espera por bloqueo p95 |
|---|---|---|---|---|---|---|---|
| 20 | 338 | 6 ms | 19 ms | 74 ms | 120 | 0 | 26 ms |
| 50 | 448 | 55 ms | 104 ms | 195 ms | 110 | 0 | ~100 ms |
| 100 | 441 | 161 ms | 292 ms | 704 ms | 120 | 0 | ~190 ms |
| 200 | 429 | 374 ms | 770 ms | 1,56 s | 120 | 0 | ~195 ms |
| 400 | 432 | 786 ms | 1,78 s | 2,05 s | 120 | 238 (2,7 %) | ~205 ms |

- **Errores:** entre 20 y 200 usuarios no hubo ningún 5xx ni 429. Con 400 usuarios aparecen 238 respuestas 504 del gateway (`UPSTREAM_TIMEOUT`, presupuesto de 2 s por respuesta), un resultado indeterminado que el cliente no debe reintentar sin idempotencia.
- **Reparto:** el balanceador repartió por igual entre `turnos-1` y `turnos-2` en los niveles de 20 a 200 usuarios; con 400 se desparejó (46 % contra 54 %). Son proporciones: los conteos de `booking-ramp-*.prometheus.txt` salen de `increase()`, que extrapola la ventana, y no coinciden con el total de k6.
- **Recursos:** en el nivel de 100 usuarios, cada réplica de Turnos usó ~60 % de un núcleo y MySQL ~115 %, sobre un equipo de 28 núcleos lógicos; ningún recurso del equipo estaba saturado.

### Principal límite identificado
**El techo medido es de ~430–450 solicitudes por segundo sobre un mismo médico, alcanzado con unos 50 usuarios virtuales.** Por encima de ese nivel el rendimiento no sube: la latencia crece en proporción a los usuarios (p95 de 104 ms a 1,78 s entre 50 y 400) porque las solicitudes esperan en cola, y a 400 usuarios aparecen los primeros 504.

La causa coincide con la hipótesis de diseño: todas las reservas del mismo médico se serializan en MySQL con un bloqueo por recurso (`booking_locks`), y las dos réplicas de Turnos comparten ese bloqueo. Con la CPU de Turnos, MySQL y el gateway lejos de saturarse y con el reparto parejo entre réplicas, el límite no es de cómputo sino de serialización: ~430 solicitudes por segundo equivalen a ~2,3 ms de transacción bajo bloqueo por solicitud. La espera por bloqueo se mantiene en la banda de 100 a 250 ms del histograma, y el resto de la demora se acumularía antes, esperando una conexión del pool (20 por instancia); esto último es una inferencia, porque no se midió la espera del pool.

Alcance y reservas de esta medición:
- Es el caso más desfavorable: un solo médico recibe todo el tráfico. Con varios médicos las transacciones se bloquean por separado; no se midió cuánto sube el techo total.
- Entre el 96 % y el 99 % de las solicitudes de cada nivel fueron rechazos 409, porque hay solo 120 turnos libres. Un rechazo cuesta menos que una reserva con escritura, así que el techo para reservas efectivamente creadas es menor al medido.
- Una corrida previa interrumpida ya había ocupado turnos: el nivel de 20 usuarios se repitió sobre días libres y el de 50 muestra 110 reservas en lugar de 120, probablemente por la misma causa. No cambia el rendimiento medido.
- No se compararon una y dos réplicas de Turnos: que escalar réplicas no mejora a un mismo médico se deduce del diseño (bloqueo compartido) y de que la CPU no se satura, pero no se midió directamente.

## Alternativas de escalado
1. **Réplicas de Turnos (D12):** ayudan para médicos distintos, no para el mismo médico, porque el bloqueo es por recurso.
2. **Caché de disponibilidad (D7):** saca las lecturas del camino de MySQL y deja las conexiones a las reservas.
3. **Acortar la transacción:** validar actores antes de abrir la transacción (ya implementado) y mantener solo lectura y escritura bajo bloqueo.
4. **Cola de reservas por médico:** solo si las anteriores no alcanzan; cambia la experiencia a asíncrona.

## Consecuencias
- Con 20 usuarios virtuales no se llegó a saturación, pero el rendimiento por médico queda acotado por la transacción serializada en MySQL: más réplicas de Turnos no lo mejoran.
- El techo medido para un mismo médico es de ~430–450 solicitudes por segundo con dos réplicas de Turnos; por encima, la latencia crece sin aumentar el rendimiento y a 400 usuarios virtuales aparecen timeouts del gateway. No se midió el techo con varios médicos a la vez.
- La protección por consumidor (límite de 60 solicitudes por minuto) evita que un socio sature la capacidad, y a cambio devuelve 429 a quien la excede.
- Costos y tarifa son estimaciones iniciales que se confirmarán con costos medidos.

## Estimación de costos inicial (a validar)
Despliegue mínimo de la capacidad publicada (Turnos + MySQL + RabbitMQ + Notificaciones + gateway) para la presentación:
- Una VM pequeña (2 vCPU, 4 GB) con Docker Compose, o el plan gratuito o de estudiantes de un proveedor de contenedores.
- MySQL en la misma VM para el TP; en producción, una base gestionada pasaría a ser el principal costo fijo.
- Correo: plan gratuito de un proveedor transaccional; el volumen del TP es bajo.

**Costo real del trabajo:** el despliegue usa un VPS que un integrante ya tenía contratado para otro proyecto, por lo que el costo incremental para el grupo fue de $0. Un despliegue independiente tendría que sumar el costo de una VM equivalente.

No se incluye el monto de ese despliegue independiente porque depende de la tarifa vigente del proveedor que se elija. Para dimensionar, el techo medido arriba se obtuvo en un equipo de 28 núcleos con CPU holgada, así que en una VM de 2 vCPU el límite de cómputo podría aparecer antes que el de serialización; eso no se midió.

## Tarifa al consumidor (23/10/2026)
La capacidad publicada se cobra **por reserva creada**: precio inicial ARS 25.000,00 (`TURNOS_PARTNER_PRICE_CENTS=2500000`), a confirmar con Car Cruds. Por qué esta unidad: una reserva es lo que consume capacidad escasa (la agenda del médico y el bloqueo en MySQL de D4) y lo que el consumidor obtiene de valor; las consultas y los reintentos son baratos, y cobrarlos castigaría el comportamiento correcto ante fallas. El precio se guarda en cada reserva y `GET /v1/usage` permite conciliar los cargos. El monto todavía no se deriva de costos medidos: cuando haya resultados de carga, se verificará que cubra el costo de infraestructura por reserva al volumen esperado. Reglas en [ADR-008](ADR-008-Contrato-propio.md).
