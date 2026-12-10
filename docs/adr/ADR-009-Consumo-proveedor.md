# ADR-009 — Consumo de la capacidad del proveedor
**Estado: aceptada e implementada.**

Decisión D9 aceptada e implementada: Turnos consume `ArquitecturasoftwareRenewableEnergy` para estimar los kWh de los equipos de una consulta. Contrato versionado: `docs/contracts/providers/renewable-energy-v1`.

## Decisión

- El puerto `EnergyEstimator` pertenece a la aplicación Turnos; `adapters/energyprovider` traduce solicitud, respuesta y errores. React y gateway no reciben la clave del proveedor.
- La estimación se ejecuta después del commit, fuera de la transacción y de los bloqueos. Presupuesto inline: 1.200 ms; reestimación en segundo plano: 5 s. El circuito abre tras cinco fallos consecutivos, durante 30 s, y es propio de cada instancia de Turnos. Ante un error de conexión o un 503 hay un único reintento, con una espera de 50 a 250 ms, solo si entra en el presupuesto.
- Caída, timeout, circuito abierto o respuesta inválida dejan `energy.status=pending`. La reserva permanece confirmada. El worker reintenta lotes de hasta 20 turnos futuros pendientes cada minuto y termina el lote ante un fallo del proveedor.
- El cliente rechaza redirecciones, incluidas 307/308, para no reenviar `X-API-Key` a otro destino. Cambiar URL/origen requiere configuración explícita.
- El proveedor entrega kWh, no dinero. Turnos calcula ARS mediante tarifa configurable; cada turno conserva tanto precio base como tarifa por kWh al reservar, incluso si la estimación se completa después. Los turnos anteriores se completan una vez con la configuración vigente al actualizar; no puede reconstruirse un precio que no fue guardado.
- Métricas y trazas permiten distinguir éxito, rechazo, circuito y timeout. Las pruebas HTTP emplean servidores locales y datos sintéticos, incluidas redirecciones entre hosts.

## Operación y límites

`PROVIDER_ENERGY_URL` y `PROVIDER_ENERGY_API_KEY` configuran el adaptador. Compose apunta al servicio real del otro grupo (`https://renewable-consumo-v1.onrender.com`); la clave se recibe por privado y va solo en `.env`. Sin clave, Turnos arranca igual y la energía queda `pending`. No hay un proveedor simulado en el stack: se usó uno hasta recibir la credencial y se retiró el 09/12/2026.

La integración real se verificó esa noche desde el portal ([registro](../evidence/proveedor-real.txt)): seis reservas estimadas en 236 a 738 ms y el test de contrato en vivo aprobado (200 con la clave autorizada, 403 con la clave sin permiso).

El proveedor está en Render Free y se suspende por inactividad: puede tardar 50 s o más en despertar. Mientras tanto las reservas quedan `pending` y se completan solas. Antes de presentar, abrir `https://renewable-consumo-v1.onrender.com/openapi.json` para despertarlo.

Para ensayar la caída sin depender del otro grupo, en PowerShell: `$env:PROVIDER_ENERGY_URL="http://127.0.0.1:9"; docker compose up -d --no-deps turnos-1 turnos-2`. Para volver: `Remove-Item Env:PROVIDER_ENERGY_URL` y repetir el `up`.

## Alternativas consideradas
- **Llamar al proveedor desde el frontend o el gateway:** expondría la clave `X-API-Key` y sacaría la lógica de precio de Turnos, que es el servicio responsable del costo del turno.
- **Estimar dentro de la transacción de reserva:** una caída o lentitud del proveedor bloquearía la reserva y mantendría tomados los bloqueos de agenda. Por eso se estima después del commit y con presupuesto de 1.200 ms.
- **Rechazar la reserva si el proveedor falla:** la capacidad propia dependería de un servicio externo. Se prefiere confirmar con `energy.status=pending` y reestimar en segundo plano.
- **Reintentar sin límite dentro del mismo pedido:** suma latencia al usuario. Se permite un solo reintento dentro de los 1.200 ms; después, el worker reintenta cada minuto y el circuito corta las llamadas tras cinco fallos.
- **Seguir redirecciones del proveedor:** podría reenviar `X-API-Key` a otro origen; se rechazan.

## Consecuencias
- La reserva no depende de la disponibilidad del proveedor: ante una caída el turno queda confirmado con el costo energético `pending` hasta que la reestimación lo completa. Se comprobó en el [ensayo del 09/12/2026](../POSTMORTEM.md); hasta que abre el circuito, cada reserva puede tardar hasta 1,2 s más.
- El precio final de un turno puede conocerse después de la reserva; para que no cambie, cada turno conserva la tarifa por kWh del momento de reservar.
- Hay un worker más que operar en cada instancia (lotes de hasta 20 turnos por minuto; no se coordinan, así que dos réplicas pueden estimar el mismo turno) y métricas del proveedor que vigilar.
- Dependemos de un servicio gratuito ajeno, con una cuota de 60 solicitudes por minuto y ráfaga de 10. Con muchos turnos pendientes, la reestimación recibe 429 y sigue en la vuelta siguiente.
