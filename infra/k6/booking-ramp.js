import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';

// Cuenta las respuestas por codigo para poder analizar el resultado, no solo "paso/fallo".
const CODES = [201, 400, 401, 404, 409, 422, 429, 500, 502, 503, 504];
const byStatus = {};
for (const c of CODES) byStatus[c] = new Counter(`resp_${c}`);
const other = new Counter('resp_other');

// Busca el techo de capacidad: se corre una vez por nivel de usuarios virtuales
// (VUS) para comparar rendimiento, latencia y espera por bloqueo entre niveles.
//   docker run --rm --network portal-paciente-clinica_default -v "${PWD}/infra/k6:/scripts" //     -e VUS=100 -e DURATION=20s grafana/k6 run /scripts/booking-ramp.js
// Requiere TURNOS_PARTNER_RATE alto en turnos-1 y turnos-2; si no, mide el limitador (429).
export const options = {
  scenarios: {
    booking_ramp: {
      executor: 'constant-vus',
      vus: Number(__ENV.VUS || 50),
      duration: __ENV.DURATION || '20s',
      gracefulStop: '5s',
    },
  },
};

const BASE_URL = __ENV.TARGET_URL || 'http://gateway:8088';
const API_KEY = __ENV.API_KEY || 'dev-carcruds-key';
// pat-001 es el unico adulto habilitado de la semilla. pat-003 es menor y doc-001 no atiende menores (422).
const PATIENT = 'pat-001';
const START_DAY = Number(__ENV.DAY_OFFSET || 3);

// Dias habiles futuros a partir de START_DAY; cada uno tiene 8 turnos de 30 min desde las 09:00 ART.
const WEEKDAYS = (() => {
  const out = [];
  const d = new Date(Date.now() + START_DAY * 86400000);
  d.setUTCHours(12, 0, 0, 0); // 09:00 ART
  while (out.length < 15) {
    if (d.getUTCDay() >= 1 && d.getUTCDay() <= 5) out.push(d.getTime());
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
})();

export default function () {
  // 60% de las solicitudes compiten por el mismo turno (contencion de bloqueo y 409);
  // el resto se reparte entre 15 dias x 8 turnos.
  const isContended = Math.random() < 0.6;
  const base = isContended ? WEEKDAYS[0] : WEEKDAYS[Math.floor(Math.random() * WEEKDAYS.length)];
  const slot = isContended ? 0 : Math.floor(Math.random() * 8);
  const startAt = new Date(base + slot * 30 * 60000).toISOString();

  const payload = JSON.stringify({
    doctorId: 'doc-001',
    patientId: PATIENT,
    startAt: startAt,
  });

  const params = {
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': API_KEY,
      'Idempotency-Key': `ramp-${__ENV.RUN_ID || 'r'}-${__VU}-${__ITER}`,
    },
  };

  const res = http.post(`${BASE_URL}/v1/appointments`, payload, params);

  (byStatus[res.status] || other).add(1);
  if (res.status !== 201 && res.status !== 409 && res.status !== 429 && __ITER < 2) console.log(`inesperado ${res.status}: ${String(res.body).slice(0, 160)}`);

  check(res, {
    'valid booking outcome (201, 409 or 429)': (r) => r.status === 201 || r.status === 409 || r.status === 429,
  });

  if (__ENV.THINK !== '0') sleep(0.05);
}
