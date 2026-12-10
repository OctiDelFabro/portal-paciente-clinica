#!/bin/sh
# Puesta en marcha local completa: crea .env si falta y levanta todo el sistema.
# Uso: sh scripts/start.sh
set -eu
cd "$(dirname "$0")/.."

rnd() { od -An -N"$1" -tx1 /dev/urandom | tr -d ' \n'; }

if [ ! -f .env ]; then
  (
    umask 077
    while IFS= read -r line || [ -n "$line" ]; do
      line=$(printf '%s' "$line" | tr -d '\r')
      case "$line" in
        '#'*) ;;
        DEMO_PATIENT_PASSWORD=) line="DEMO_PATIENT_PASSWORD=$(rnd 8)" ;;
        *=*REEMPLAZAR_*) line="${line%%REEMPLAZAR_*}$(rnd 24)" ;;
      esac
      printf '%s\n' "$line"
    done < .env.example > .env.tmp
  )
  mv .env.tmp .env
  echo "Se creo .env con claves locales aleatorias."
fi

docker compose up -d --build

echo "Esperando a que el portal responda..."
# Turnos (dos instancias), Pacientes, Medicos, Historia clinica, Notificaciones y el portal.
ready() {
  for port in 8081 8091 8082 8083 8084 8085; do
    curl -fs -m 5 -o /dev/null "http://127.0.0.1:$port/healthz" || return 1
  done
  curl -fs -m 5 -o /dev/null http://127.0.0.1:5173/api/medicos/search
}
i=0
until ready; do
  i=$((i + 1))
  if [ "$i" -ge 90 ]; then
    echo "El portal no respondio a tiempo. Revisar: docker compose ps; docker compose logs" >&2
    exit 1
  fi
  sleep 2
done
echo "Portal listo: http://127.0.0.1:5173"
echo "Cuentas demo en README.md; su clave es DEMO_PATIENT_PASSWORD, en .env."
