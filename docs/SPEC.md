# portal-paciente-clinica — Alcance y requisitos
SPEC.md · Versión 0.3 · Entrega 2
Esta versión registra las decisiones funcionales confirmadas por el grupo. Los puntos todavía no acordados se identifican expresamente como pendientes o propuestas por validar. El documento describe el sistema a construir; no acredita funcionalidades implementadas.
## 1. Dominio y objetivo
Dominio aprobado: portal paciente de una única clínica. El sistema permitirá buscar médicos y especialidades, gestionar turnos propios y de menores a cargo, organizar la agenda médica y consultar o registrar información de la historia clínica según el rol y la relación con el paciente.
## 2. Actores y funciones confirmadas
Paciente
Buscar médicos y especialidades; reservar, cancelar y reprogramar turnos; consultar su historia clínica; gestionar turnos de menores cuyo vínculo haya sido verificado y registrado por recepción. El adulto responsable también podrá consultar la historia clínica del menor vinculado.
Médico
Definir sus horarios de atención, configurar la duración de sus turnos y bloquear su agenda; consultar sus turnos asignados; registrar atenciones en la historia clínica. Podrá consultar la historia clínica de pacientes con quienes tenga o haya tenido turnos. Un turno cancelado no habilita ese acceso por sí mismo.
Recepcionista
Registrar y actualizar pacientes; asignar, cancelar y reprogramar turnos; consultar las agendas de los médicos; verificar y registrar el vínculo entre un menor y su adulto responsable. La cancelación y reprogramación mediante recepción también respetan la anticipación mínima de 24 horas.
## 3. Requisitos funcionales y criterios de aceptación
RF-01 — Búsqueda de médicos y especialidades
El paciente podrá buscar médicos y especialidades de la clínica. Criterio de aceptación: una búsqueda permite identificar profesionales que coincidan con los criterios ingresados. Pendiente: precisar campos, filtros, ordenamiento y presentación de resultados.
RF-02 — Reserva y asignación de turnos
El paciente podrá reservar turnos y recepción podrá asignarlos con una anticipación mínima de 24 horas respecto de su inicio. Los turnos deberán respetar la agenda y la duración configurada por el médico. No podrán existir turnos superpuestos para un mismo médico ni para un mismo paciente. Criterio de aceptación adicional: una reserva o asignación con menos de 24 horas de anticipación es rechazada.
Criterio de aceptación: una solicitud sobre un horario ocupado o bloqueado es rechazada. Ante reservas concurrentes incompatibles, el resultado no deja turnos superpuestos.
RF-03 — Cancelación de turnos
El paciente y recepción podrán cancelar turnos con una anticipación mínima de 24 horas respecto de su inicio. Criterio de aceptación: con 24 horas o más de anticipación se permite la cancelación; con menos de 24 horas se rechaza y se informa el motivo. El bloqueo médico de RF-07 constituye una excepción confirmada a este límite.
RF-04 — Reprogramación de turnos
El paciente y recepción podrán reprogramar turnos con una anticipación mínima de 24 horas respecto del inicio del turno original. El nuevo horario deberá cumplir la anticipación mínima de 24 horas, la disponibilidad y la ausencia de superposiciones.
Criterio de aceptación: con menos de 24 horas se rechaza la reprogramación; un destino ocupado, bloqueado o incompatible también se rechaza. Criterio confirmado: si no puede confirmarse el nuevo horario, se conserva la reserva original y se informa al paciente que su turno original continúa vigente.
RF-05 — Gestión de menores a cargo
Recepción verificará y registrará el vínculo entre el menor y el adulto responsable. El adulto habilitado podrá reservar, cancelar y reprogramar los turnos del menor y consultar su historia clínica.
Criterio de aceptación: un adulto sin vínculo habilitado no puede realizar esas acciones sobre el menor. Un responsable con vínculo habilitado puede realizarlas, respetando las reglas de los turnos. Pendiente: definir los datos para verificar el vínculo y el tratamiento al alcanzar la mayoría de edad.
RF-06 — Configuración de agenda
Cada médico podrá definir sus horarios de atención y la duración de sus turnos mediante el servicio de Turnos, que será propietario de la agenda, disponibilidad y reservas. Médicos administrará los perfiles y especialidades. Criterio de aceptación: la disponibilidad ofrecida responde a la configuración del médico. Criterio confirmado: los cambios de duración se aplican únicamente a nuevas reservas; las reservas existentes conservan su horario y duración. Pendiente: tratamiento de cambios generales de los horarios de atención con reservas previas.
RF-07 — Bloqueo de agenda y cancelación de turnos afectados
Cuando un médico bloquee un horario con turnos reservados, los turnos afectados serán cancelados y los pacientes serán notificados. El médico podrá realizar ese bloqueo dentro de las últimas 24 horas: es una excepción al límite que se aplica a paciente y recepción. Criterio de aceptación: los turnos que se superponen con el bloqueo quedan cancelados y se notifican a los pacientes afectados; los demás turnos conservan su situación.
Si falla el envío del correo luego de una cancelación por bloqueo, los turnos se mantienen cancelados, se publica el aviso dentro del portal y se reintenta el correo. La falla de correo no revierte la decisión de negocio. La política y los límites de reintento se documentarán en las decisiones de comunicación y resiliencia.
RF-08 — Consulta de agendas y turnos
El médico podrá consultar sus turnos asignados y recepción podrá consultar las agendas de los médicos. Criterio de aceptación: cada consulta muestra los turnos y horarios correspondientes a la agenda solicitada.
RF-09 — Registro de atenciones
El médico podrá registrar atenciones en la historia clínica del paciente. Criterio de aceptación: una atención registrada queda asociada al paciente y puede ser consultada por los actores habilitados. Pendiente: campos de la atención y permisos para corregir registros.
RF-10 — Consulta de historia clínica
El paciente podrá consultar su propia historia clínica. El adulto responsable habilitado podrá consultar la del menor vinculado. Los médicos podrán consultar la de pacientes con quienes tengan o hayan tenido turnos. Los turnos cancelados no se consideran un vínculo que habilite por sí mismo el acceso médico.
Criterio de aceptación: las consultas se autorizan según esas relaciones; un usuario que no cumpla ninguna de ellas no obtiene acceso. Si el único turno entre el médico y el paciente fue cancelado, la consulta se rechaza. Si existen otros turnos que habiliten la relación, se evalúan esos vínculos. Recepción no tiene acceso al contenido de la historia clínica; administra únicamente datos de pacientes, vínculos y turnos. Criterio de aceptación: una consulta clínica iniciada por recepción se rechaza.
RF-11 — Registro y actualización de pacientes
Recepción podrá registrar y actualizar pacientes y verificar los datos de quienes se registren por su cuenta antes de habilitarlos. Criterio de aceptación: los datos verificados pueden utilizarse para asignar turnos al paciente. El alta de cuentas se detalla en RF-13. Pendiente: campos obligatorios e identificación de pacientes.
RF-12 — Capacidad compartida de Notificaciones
**Actualización 23/10/2026:** la capacidad compartida es Turnos (ver RF-14). Lo siguiente se conserva como requisito de la API de Notificaciones, que sigue disponible sin consumidor asignado.
La capacidad seleccionada para ofrecer a otro grupo es el microservicio de Notificaciones. El consumidor externo podrá solicitar únicamente correos electrónicos mediante plantillas generales de confirmación, cancelación y recordatorio de operaciones, predefinidas por el grupo; enviará el identificador de la plantilla y sus parámetros. Las notificaciones dentro del portal serán de uso interno. El portal generará avisos de reserva, cancelación y reprogramación, incluidos los turnos cancelados por bloqueo de agenda, y un recordatorio 24 horas antes del turno. Cuando el turno corresponda a un menor, los avisos se dirigirán al menor y al adulto responsable; si el menor no tiene correo propio, el correo se enviará únicamente al responsable.
Decisión inicial de comunicación: API HTTP para el grupo consumidor y RabbitMQ para eventos internos del portal. La API externa tendrá un contrato versionado en OpenAPI. Una solicitud válida se registrará para procesamiento asíncrono; la respuesta HTTP 202 indicará aceptación y devolverá un identificador, sin afirmar que el correo ya fue enviado. Los eventos internos utilizarán plantillas para el correo electrónico y el aviso dentro del portal. Los recordatorios internos se programarán para 24 horas antes del turno. El portal no aceptará reservas con menos de 24 horas. Pendiente técnico: invalidar los recordatorios obsoletos cuando un turno se cancele o reprograme.
Justificación: una API HTTP permite al otro grupo consumir la capacidad con un contrato explícito, sin depender de la topología ni las credenciales del broker interno. RabbitMQ permite que los servicios del portal publiquen eventos y que Notificaciones los procese sin esperar al envío de correo. El mecanismo deberá definir reintentos y deduplicación; la mensajería no garantiza por sí sola ausencia de duplicados.
Criterios iniciales: una plantilla inexistente o con parámetros inválidos no se acepta; el consumidor externo utiliza únicamente el canal de correo y no envía texto libre; aceptar una solicitud no equivale a confirmar su envío. Las fallas de correo posteriores al bloqueo no revierten la cancelación del turno: el aviso se publica en el portal y el correo se reintenta. En turnos de menores, el correo se dirige al menor y al responsable cuando ambos tienen dirección registrada; si el menor no la tiene, se dirige solo al responsable. El contrato inicial define parámetros, clave de API por consumidor, idempotencia de 24 horas, estados, errores y ejemplos; D5 propone los tiempos de espera y reintentos. Pendientes: funcionamiento de cuentas de menores y responsables, implementación real de estados por canal y proveedor de correo. El mock reproduce la versión HTTP con resultados simulados.
RF-13 — Registro de cuenta y habilitación por recepción
El paciente podrá registrarse por su cuenta. Recepción verificará sus datos antes de habilitarlo para utilizar las funciones protegidas del portal. Crear la cuenta no equivale a quedar habilitado; el sistema conservará el estado pendiente de verificación hasta la validación de recepción.
Criterios de aceptación: un paciente recién registrado queda pendiente; recepción puede verificar sus datos y habilitarlo; antes de esa habilitación no puede reservar turnos ni consultar historias clínicas desde su cuenta. Pendiente: datos y documentación exigidos para la validación, tratamiento de registros duplicados y rechazo o corrección de solicitudes.
## 4. Integración con otros grupos
**Actualización 23/10/2026.** Capacidad propia publicada: **Turnos**. Grupo consumidor: **Car Cruds** (concesionaria), cuyo servicio Empleados reserva chequeos de empleados y candidatos. Contrato: docs/contracts/turnos-partner-v1.openapi.json.

RF-14 — Capacidad compartida de Turnos
Un consumidor externo autenticado por clave podrá reservar, consultar y cancelar sus turnos y consultar su estado de cuenta. Se aplican las reglas de RF-02/RF-03 (24 h, superposición, paciente habilitado). Criterios de aceptación: sin clave válida se responde 401; un consumidor no puede ver ni cancelar turnos de otro; repetir una reserva con la misma Idempotency-Key y los mismos datos devuelve el mismo turno sin volver a cobrarlo, y con otros datos devuelve 409; cada reserva creada se factura al precio vigente en ese momento y la cancelación no la reintegra. Supuesto: monto inicial ARS 25.000 por reserva, a confirmar con el consumidor.

Antes del 23/10/2026: Capacidad propia seleccionada: Notificaciones. Grupo consumidor: pendiente de asignación. El contrato inicial se define en docs/contracts/notifications-v1.openapi.json; utiliza una clave de API por consumidor, elegida por el grupo. Grupo proveedor y capacidad externa que consumirá el portal: pendientes de definición. No se presupone una integración externa específica.
## 5. Documentación relacionada y próximos acuerdos
El frontend utilizará React y TypeScript. La arquitectura se documenta en docs/ARCHITECTURE.md, apoyada en los diagramas de contexto y contenedores. D1 registra los límites y la propiedad de los datos; D8 registra el contrato propio; D3 inicial justificará la persistencia y D5 inicial la comunicación. El README explicará el proyecto y la ejecución de lo disponible.
El proyecto y el repositorio se llaman portal-paciente-clinica. El repositorio público está disponible en https://github.com/OctiDelFabro/portal-paciente-clinica. Esta especificación está publicada en main junto con el código y deberá mantenerse actualizada. Los puntos pendientes anteriores se resolverán por etapas antes de considerar cerrado el diseño correspondiente.
## 6. Estado de este paquete
Se incorporan las respuestas posteriores a la última versión guardada en Drive y se adjuntan contrato, mock y estructura inicial. Este archivo no acredita funcionalidades clínicas implementadas. El contenido completo de la primera entrega está publicado en main del repositorio público.

## 7. Estado de implementación tras la auditoría funcional (11/11/2026)

| Requisito | Implementación y límite |
|---|---|
| RF-01 | Búsqueda y filtros; próximo libre autoritativo de Turnos y orden global antes de paginar, hasta 1000 resultados. |
| RF-02/RF-03 | Reserva/cancelación propias, de menor verificado y por recepción; 24 h, habilitación actual, horarios, bloqueo, edad y no superposición. |
| RF-04 | Reprogramación atómica que conserva el original si falla; nuevo ID, duración/tarifa actuales y eventos transaccionales. |
| RF-05 | Vínculo verificado, selector y gestión de turnos/historia/avisos. El acceso del responsable cesa a los 18 años. |
| RF-06/RF-07 | Configuración persistida por médico, duración para nuevas reservas; rechaza dejar reservas fuera del horario. Bloqueo cancela afectados con excepción de 24 h; levantarlo no restaura reservas. |
| RF-08/RF-09 | Agenda propia, consulta/asignación por recepción y notas del médico asignado desde el inicio del turno. |
| RF-10 | Historia propia y lectura autorizada para médico/responsable; recepción/admin rechazados. |
| RF-11/RF-13 | Registro propio y alta/edición/búsqueda/verificación por recepción. DNI normalizado único para nuevas escrituras; corrección manual de duplicados anteriores. |
| RF-12 | Correo/avisos de reserva, cancelación, reprogramación y recordatorios; bandeja y lectura por dueño/responsable. Generación cada minuto con deduplicación e invalidación de recordatorios obsoletos. |
| RF-14 | API de socios con idempotencia, aislamiento, precio persistido y mismas reglas de reserva. |

Las reglas concretas, compatibilidad con datos anteriores, rutas, pruebas y despliegue están en [AUDITORIA-FUNCIONAL-CORRECCIONES.md](AUDITORIA-FUNCIONAL-CORRECCIONES.md). Esta tabla describe código; el CI y el despliegue deben verificarse por separado. Los pendientes anteriores sobre DNI, mayoría de edad, modificación de horarios con reservas y notas anticipadas quedan resueltos por las reglas de ese documento; correcciones de notas clínicas y verificación documental externa no se agregan a este alcance.

## 8. Bonus incorporado al alcance

Se incorpora un desafío adicional, anunciado en la Entrega 2: **tests e2e**. El recorrido automatizado `frontend/tests/e2e.mjs` (`npm run test:e2e`) cubre registro, habilitación por recepción, ingreso, reserva, correo de confirmación en Mailpit, cancelación y correo de cancelación, sobre el stack real. Detalle y resultados en [VERIFICACION](VERIFICACION.md). El segundo desafío anunciado (actualizaciones en tiempo real) no forma parte del alcance entregado.
