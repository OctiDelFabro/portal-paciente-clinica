# portal-paciente-clinica

Proyecto universitario de Arquitectura de Software. Es un trabajo de la facultad, no un producto: lo simple gana.

**Estamos en la entrega final.** El proyecto tiene que estar 100 % terminado: todo lo que piden los requisitos funcionando y verificado, sin pendientes ni "propuestas" sueltas en el código ni en los documentos. Lo que no está pedido no se agrega.

## Regla principal: verificar los requisitos antes de hacer cualquier cosa

Antes de agregar, cambiar o proponer algo, revisá qué pide el proyecto y ajustate a eso:

1. La fuente de verdad es la consigna del profesor: `docs/Enunciado-TP-Final.pdf` (Práctico Integrador 2026). Los requisitos son los de la **entrega final**: presentación grupal y defensa individual (secciones 2, 3, 5 y 6 del enunciado). Después leé `docs/SPEC.md` (alcance y requisitos) y el ADR que corresponda en `docs/adr/`. `docs/ENTREGA-1.md` y `docs/ENTREGA-2.md` son historia: sirven de contexto, no de meta.
2. Si lo que te piden no está en esos documentos, o los contradice, avisá antes de hacerlo. No lo agregues "por las dudas".
3. Hacé lo mínimo que cumpla el requisito y que quede bien hecho. No sumes herramientas, servicios, métricas ni dependencias que nadie pidió.
4. Si un requisito no está en la consigna ni en los documentos, decilo y preguntá: no lo inventes.
5. Si algo pedido quedó a medias o sin verificar, es un pendiente real: reportalo, no lo des por terminado.

Resumen de lo que la consigna exige en observabilidad (2.10 y 6): logs estructurados, métricas, trazas y un tablero, más **una alerta** para usar en la presentación. No exige Alertmanager ni exporters.

Decisión del 09/12/2026: Alertmanager y los exporters (Redis, MySQL, MongoDB) **se mantienen**. Se agregaron sin que la consigna los pidiera, pero ya funcionan, se usaron en el simulacro del POSTMORTEM (la alerta llegó como correo a Mailpit) y quitarlos obligaría a reescribir documentos y repetir el ensayo. Están documentados en el ADR-011. No se agregan más herramientas de observabilidad.

## Datos útiles

- Stack local: `docker compose up -d` (necesita `.env`, ver `.env.example`).
- Servicios Go: gateway, turnos (2 instancias), pacientes, medicos, historia-clinica, notifications.
- Prometheus: `http://127.0.0.1:9090`. Config en `infra/prometheus.yml` y `infra/alerts.yml`.
- Antes de commitear, no incluyas cambios ajenos a la tarea: el árbol suele tener trabajo sin commitear de otras sesiones.
- Repositorio oficial del proyecto: `https://github.com/OctiDelFabro/portal-paciente-clinica`. El remoto `matias-yelicich-ucc/portal-paciente-clinica` ya no se usa: no subir ni abrir PRs ahí.
- Commits y PRs: no incluir a Claude como coautor ni agregar líneas `Co-Authored-By: Claude` ni "Generated with Claude Code". Los commits salen solo a nombre del autor humano, para que Claude no aparezca como contribuidor en GitHub.
