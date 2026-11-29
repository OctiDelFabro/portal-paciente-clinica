# Paneles de herramientas en Hostinger

Los cambios viven solo en `compose.hostinger.yaml` y `.env.example` (más
`REDIS_PASSWORD` en Turnos). `compose.yaml` y el uso local por `127.0.0.1` no
cambian.

## Qué queda público y qué no

| Panel | URL | Protección |
|---|---|---|
| Mailpit | `mail.<dominio>` | allowlist IP (opcional) + rate limit + cabeceras + basicauth |
| Jaeger | `jaeger.<dominio>` | ídem |
| Prometheus | `prometheus.<dominio>` | ídem |
| Grafana | `grafana.<dominio>` | ídem + login propio, sin anónimo ni registro |
| RedisInsight | `redis.<dominio>` | ídem + Redis con `requirepass` |
| RabbitMQ | `rabbit.<dominio>` | allowlist IP (opcional) + rate limit + cabeceras + login propio (sin basicauth, ver abajo) |

Siguen privados (sin router de Traefik): MySQL, MongoDB, OpenSearch (sin
seguridad interna), Redis (6379), SMTP de Mailpit (1025), OTLP de Jaeger,
provider-stub y notifications-mock. No hay otros paneles de apoyo en
`compose.yaml`.

**Por qué RabbitMQ no lleva basicauth:** su consola envía su propio login en la
cabecera `Authorization`; un basicauth delante la pisa y la consola deja de
funcionar. Queda protegido por su login (usuario `localuser`, clave fuerte
obligatoria), rate limit y, si lo definís, la allowlist de IP.

## Cadena de middlewares (definidos como labels del gateway)

`panels-ipallow` → `panels-ratelimit` → `panels-headers` → `panels-auth`

- **ipallow**: `PANELS_ALLOWED_IPS`; vacío = `0.0.0.0/0,::/0` (sin restricción).
- **ratelimit**: por IP, `PANELS_RATE_AVERAGE` pedidos/min y ráfaga `PANELS_RATE_BURST`.
- **headers**: HSTS 1 año, `nosniff`, `X-Frame-Options: SAMEORIGIN` y CSP
  `frame-ancestors 'self'` (no `DENY`: Mailpit muestra los correos en un iframe
  propio), `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex`.
- **auth**: basicauth con `removeheader` (el `Authorization` no llega a Grafana).
- Cada host tiene además un router en `web` que redirige a HTTPS.

Supuestos sobre el Traefik del VPS (no está en este repo): entrypoints `web` y
`websecure`, resolver `letsencrypt`, red `portal-paciente-clinica_default`,
versión 2.11+ o 3 (usa `ipallowlist`).

## Pasos para aplicar

1. **DNS**: en el proveedor de tu dominio, un registro A por subdominio hacia la
   IP del VPS: `mail`, `jaeger`, `prometheus`, `grafana`, `rabbit`, `redis`
   (o un `*` wildcard). No se puede con `*.hstgr.cloud`: no controlás esa zona.
2. **Secretos** (en el VPS, en `.env`, que no se versiona):
   ```sh
   openssl rand -base64 36   # REDIS_PASSWORD, REDISINSIGHT_ENCRYPTION_KEY, RABBITMQ_PASSWORD, GRAFANA_ADMIN_PASSWORD
   docker run --rm httpd:2.4-alpine htpasswd -nbB admin 'CLAVE_LARGA'
   ```
   Pegá la salida en `.env` entre **comillas simples** y con los `$` tal cual:
   `PANELS_BASIC_AUTH_USERS='admin:$2y$05$...'`. En `.env` no se duplican los
   `$`. El `$$` solo se usa si escribís un `$` literal dentro del YAML (como en
   el `command` de Redis). Varios usuarios: separados por coma.
   Completá también `PANELS_BASE_DOMAIN` y, recomendado, `PANELS_ALLOWED_IPS`.
3. **Aplicar**:
   ```sh
   docker compose -f compose.yaml -f compose.hostinger.yaml up -d --build
   ```
4. **Si el VPS ya tenía datos**: la clave de RabbitMQ solo se aplica al crear
   el volumen. Para cambiarla en un volumen existente:
   `docker compose exec rabbitmq rabbitmqctl change_password localuser "$RABBITMQ_PASSWORD"`.
   Redis y Turnos se recrean con la nueva clave (la caché se vacía sola, TTL 30 s).
   Los servicios que usan `RABBITMQ_PASSWORD` deben reiniciarse con la nueva.
5. En RedisInsight, agregá la base con host `redis`, puerto `6379` y la
   contraseña de `REDIS_PASSWORD`.

## Checklist post-despliegue

- [ ] `curl -sI https://mail.<dominio>` (y los otros 4 con basicauth) → `401` sin credenciales; con `-u usuario:clave` → `200`.
- [ ] `curl -sI https://rabbit.<dominio>` → `200` (pide login en la página); el login con `guest/guest` falla.
- [ ] `http://<panel>.<dominio>` redirige (301/308) a HTTPS y el certificado es válido.
- [ ] Grafana: en ventana privada con el basicauth ya pasado, pide login; `GET /api/dashboards/home` sin sesión → 401.
- [ ] `docker compose exec redis redis-cli ping` → `NOAUTH`; con `-a "$REDIS_PASSWORD"` → `PONG`.
- [ ] Turnos usa Redis: métrica `cache_requests_total{result="hit"}` crece y `result="error"` no, tras consultar disponibilidad dos veces.
- [ ] Rate limit: ráfaga de >100 pedidos seguidos a un panel → `429`.
- [ ] Con `PANELS_ALLOWED_IPS` definida, un acceso desde otra IP → `403`.

## Riesgos residuales

- **RedisInsight** es el panel más riesgoso: quien lo pase puede ejecutar
  comandos en Redis y usar el contenedor para conectarse a otros hosts de la red
  de Docker. Recomendado: restringirlo con `PANELS_ALLOWED_IPS` o no exponerlo y
  usar túnel SSH: `ssh -L 5540:127.0.0.1:5540 usuario@vps`.
- **Mailpit** tiene correos con datos de pacientes: usá allowlist de IP o túnel
  SSH (`-L 8025:127.0.0.1:8025`).
- El basicauth compartido es una sola credencial para todos los paneles; el
  rate limit (300/min) frena la fuerza bruta pero no la impide: usá claves de 32+
  caracteres.
- RabbitMQ depende solo de su login y del rate limit; su usuario es
  administrador del broker.
- Si hay un proxy/CDN delante de Traefik, la IP vista no es la del cliente y la
  allowlist y el rate limit por IP no sirven tal cual.
- OpenSearch sigue sin seguridad (solo red interna). Los puertos `127.0.0.1`
  del host no se tocaron.
