# Evidencia: traza distribuida de una reserva (Jaeger)

Traza `c48e231d821ff3c2e337ad6fd143a7c6` obtenida de la API de Jaeger en el stack local (2026-12-04): 15 spans, 6 servicios, un solo `trace_id`. La reserva respondió 201 en 7 ms. Los hijos `consume` salen del evento publicado en RabbitMQ: la traza no se corta en el broker.

```
gateway | POST /v1/appointments
  gateway | HTTP POST
    turnos | POST /v1/appointments
      turnos | HTTP GET
        medicos | GET /doctors/{id}
      turnos | HTTP GET
        pacientes | GET /internal/patients/{id}
      turnos | publish turnos.reservado.v1
        historia-clinica | consume turnos.reservado.v1
        medicos | consume turnos.reservado.v1
          medicos | HTTP PUT
        notifications | consume turnos.reservado.v1
          notifications | HTTP GET
            pacientes | GET /internal/patients/{id}
          notifications | send email
```

Para reproducirla: reservar un turno y buscar en http://127.0.0.1:16686 el servicio `gateway`, operación `POST /v1/appointments`. Logs y traza se cruzan con `trace_id`; el span de servidor lleva además el tag `correlation.id` (el `X-Correlation-ID` de la respuesta).
