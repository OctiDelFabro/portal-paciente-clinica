# Verificación y límites de evidencia

Revisión del 10/11/2026 sobre una rama alternativa creada desde `main` (`d1c46b0b8375f8af4c49fb838f5be0c0e6159feb`). Ver [matriz de correcciones](CORRECCIONES-REVISION.md) para F01–F17. No se modificó el despliegue público.

## Comprobaciones reproducibles

```sh
go test -race ./...
go vet ./...
go test -tags integration -run '^$' ./...  # SOLO compilación
go test -tags integration -p 1 -timeout 15m ./...  # necesita Docker
cd frontend
npm ci
npm test
npm run build
npx playwright install chromium
npm run test:ui
# Con el stack levantado (docker compose up -d):
npm run test:e2e
```

La suite unitaria cubre contratos HTTP, autorización y habilitación, contacto de cuentas nuevas/responsables, restricciones de agenda, reindexación tras fallos, conexión SQL única, límites de memoria, motivos Unicode y precios conservados. El cliente TypeScript real se empaqueta para probar IDs y envelopes, timeout del cuerpo y respuestas tardías de sesiones anteriores.

Las pruebas de integración con Docker cubren MySQL, RabbitMQ, MongoDB, Redis y OpenSearch. Se agregaron casos de publicación antes de que inicien los consumidores, listas con más de 100 cancelados que no deben ocultar un turno activo, tarifa persistida y motivo de 200 caracteres Unicode. Los fixtures de reserva usan días laborables, horarios de atención y pacientes conocidos/habilitados.

El entorno de edición no dispone de Docker. **Compilación de integración no significa ejecución de integración.** `.github/workflows/verify.yml` ejecuta unitarias con detector de carreras, análisis Go, tests/build de React e integración real en GitHub Actions; consultar el resultado concreto del PR antes de integrar. En la ejecución [42893377415](https://github.com/OctiDelFabro/portal-paciente-clinica/actions/runs/42893377415), ninguno de los tres jobs llegó a iniciar: GitHub informó un bloqueo de cuenta por facturación. Los estados rojos de esa ejecución no son fallos de tests ejecutados.

## Recorrido manual con el stack local

1. Iniciar Compose y React como indica el README; configurar las dos claves internas/JWT y contraseñas locales.
2. Registrar una cuenta nueva e iniciar sesión. Reserva e historia deben rechazarse antes de la habilitación.
3. Iniciar sesión como recepción y verificar la cuenta. Su JWT de paciente previo puede reservar después de esa verificación.
4. Buscar “pediatría” y seleccionar un profesional. La consulta de disponibilidad debe contener su ID real, nunca `undefined`.
5. Reservar un horario ofrecido a más de 24 h. Ver el turno en la lista y el correo para la cuenta nueva en Mailpit. Verificar también el rechazo de un domingo o una hora fuera de la ventana mediante API.
6. Como médico asignado, consultar agenda, abrir la historia y registrar una nota. Como otro médico sin relación, comprobar 403. Como paciente habilitado, leer la nota. Como recepción, comprobar 403 en clínica.
7. Cancelar con un motivo de hasta 200 caracteres y comprobar lista, evento y correo. No repetir automáticamente escrituras cuando la respuesta indique resultado incierto: consultar primero su estado.
8. Detener y recuperar OpenSearch para verificar que la reentrega completa la indexación pendiente. En un broker vacío, publicar antes de iniciar consumidores y comprobar todas las colas.

## Techo de carga (09/12/2026)

`infra/k6/booking-ramp.js` se corrió con 20, 50, 100, 200 y 400 usuarios virtuales (20 s por nivel, límite de socio elevado, dos réplicas de Turnos). El rendimiento se estabiliza en ~430–450 solicitudes por segundo desde los 50 usuarios, la latencia p95 pasa de 104 ms a 1,78 s entre 50 y 400 usuarios y a 400 aparecen 504 del gateway (2,7 %). Tabla, análisis y límites de la medición en [ADR-013](adr/ADR-013-Capacidad-y-costos.md); salidas crudas en `docs/evidence/k6/booking-ramp-*`.

## Tests de integración (09/12/2026)

`go test -tags integration -p 1 ./...` se ejecutó el 09/12/2026 con Docker contra MySQL, RabbitMQ, MongoDB, Redis y OpenSearch reales (testcontainers): los 30 paquetes con pruebas pasaron, sin fallos. Las pruebas más largas fueron las de Turnos sobre MySQL (139 s) y Notificaciones (63 s), que levantan contenedores reales.

## Test e2e contra el stack real (09/12/2026)

`frontend/tests/e2e.mjs` recorre, sin respuestas simuladas, navegador → frontend compilado → gateway → Pacientes, Médicos (OpenSearch) y Turnos → RabbitMQ → Notificaciones → Mailpit:

1. Registra una cuenta nueva y la habilita desde recepción (por API).
2. Ingresa desde el navegador y ve el listado de profesionales.
3. Reserva el primer horario libre y recibe "Turno confirmado".
4. Comprueba que el correo de confirmación llegó a Mailpit.
5. Cancela el turno desde "Mis turnos".
6. Comprueba que el correo de cancelación llegó a Mailpit.

Se ejecutó dos veces seguidas el 09/12/2026 sobre el stack local y pasó las seis comprobaciones en ambas. Cada corrida usa una cuenta nueva y deja el horario libre. No se ejecuta en GitHub Actions: requiere el stack completo.

## Cobertura de tests unitarios (09/12/2026)

Medida con `go test -cover ./...`. Se listan los paquetes con reglas de negocio; los adaptadores de MySQL, Mongo, Redis y OpenSearch se verifican con las pruebas de integración contra dependencias reales (`-tags integration`), no con pruebas unitarias.

| Paquete | Cobertura |
|---|---|
| Turnos, dominio (`turnos/internal/domain`) | 83,5 % |
| Turnos, aplicación (`turnos/internal/app`) | 73,9 % |
| Médicos, dominio y aplicación | 97,0 % y 80,6 % |
| Pacientes, servicio | 82,4 % |
| Historia clínica, acceso y servicio | 83,7 % y 75,0 % |
| Notificaciones, servicio | 51,1 % |
| Gateway | 81,6 % |

Notificaciones, servicio, es el valor más bajo: el envío (`RunDelivery`) y el manejo de eventos (`HandleEvent`) se cubren con las pruebas de integración y con el ensayo de caída de Mailpit.

## Mediciones de carga (04/12/2026)

Los k6 se reejecutaron sobre el stack local de Compose; resultados y análisis en [ADR-007](adr/ADR-007-Cache.md) y [ADR-013](adr/ADR-013-Capacidad-y-costos.md), salidas crudas en [`docs/evidence/k6/`](evidence/k6). Resumen: caché 6.000 → 6 lecturas a MySQL y p95 2,34 → 0,69 ms; 2.762 solicitudes de reserva sin errores, 120 éxitos para 120 turnos, 0 duplicados. Las cifras anteriores a esta fecha quedan reemplazadas.

No hay garantía general de cero deadlocks ni de cero errores durante failover. MySQL tiene reintentos de errores de bloqueo y el gateway puede recibir escrituras fallidas antes de retirar una réplica. El proveedor usa 1.200 ms inline, 5 s en segundo plano y circuito tras cinco fallos.

La API de socios de Hostinger se conserva desde `main`. Una comprobación de salud no prueba reserva/cancelación real ni integración con otro grupo. No se ejecutaron llamadas facturadas contra producción ni contra el proveedor real.

## Reejecución después de desbloquear GitHub Actions

La ejecución 42894115834 pudo iniciar y ejecutar los tests. Pasaron Go con detector de carreras, `go vet`, los tests del cliente y el build. La primera ejecución real detectó dos errores en los fixtures: selección del radio cubierto por la etiqueta en Chromium e IDs constantes compartidos por eventos distintos en MySQL. Ambos fixtures se corrigieron conservando sus comprobaciones.

MongoDB 8.0 rechazó además el kernel del runner Ubuntu 24.04. Integración usa temporalmente Ubuntu 22.04 (kernel 6.8), conservando la imagen MongoDB 8.0 de la aplicación y sin omitir pruebas. El problema upstream y su corrección para Ubuntu están documentados en [SERVER-131779](https://jira.mongodb.org/browse/SERVER-131779); revisar el runner cuando el parche de MongoDB 8 esté publicado y probado. El workflow muestra `uname -r` para conservar evidencia del kernel utilizado. Consultar el resultado del último commit del PR para el estado final de la reejecución.

## Regresiones de la auditoría funcional del 11/11/2026

Se amplían las pruebas existentes sin omitir casos de infraestructura. [Matriz y límites de las nuevas pruebas](AUDITORIA-FUNCIONAL-CORRECCIONES.md#verificación). Los tests del navegador usan HTTP simulado; los de integración usan contenedores reales. El resultado del último commit del PR determina qué ejecuciones pasaron; una compilación local de integración no es ejecución.
