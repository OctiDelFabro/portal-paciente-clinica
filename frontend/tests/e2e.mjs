// Recorrido e2e contra el stack real: navegador -> frontend compilado -> gateway ->
// Pacientes, Médicos, Turnos -> RabbitMQ -> Notificaciones -> Mailpit.
// A diferencia de ui-smoke.mjs no hay respuestas simuladas.
//
// Requisitos: `docker compose up -d` y `npm run build`. La contraseña de las
// cuentas demo se toma de E2E_STAFF_PASSWORD o de DEMO_PATIENT_PASSWORD en ../.env.
import assert from "node:assert/strict";
import { createServer, request as httpRequest } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { chromium } from "playwright";

const gateway = new URL(process.env.E2E_GATEWAY_URL ?? "http://127.0.0.1:8080");
const mailpit = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:8025";
const dist = resolve("dist");

async function staffPassword() {
  if (process.env.E2E_STAFF_PASSWORD) return process.env.E2E_STAFF_PASSWORD;
  try {
    const env = await readFile(resolve("..", ".env"), "utf8");
    const line = env.split(/\r?\n/).find((l) => l.startsWith("DEMO_PATIENT_PASSWORD="));
    if (line) return line.slice(line.indexOf("=") + 1).trim().replace(/^['"]|['"]$/g, "");
  } catch {}
  throw new Error("Falta E2E_STAFF_PASSWORD (o DEMO_PATIENT_PASSWORD en .env)");
}

// Sirve el frontend compilado y reenvía /api al gateway, como hace Vite.
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff": "font/woff", ".woff2": "font/woff2" };
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname.startsWith("/api/")) {
    const up = httpRequest(
      { host: gateway.hostname, port: gateway.port, path: req.url, method: req.method, headers: { ...req.headers, host: gateway.host } },
      (r) => {
        res.writeHead(r.statusCode, r.headers);
        r.pipe(res);
      },
    );
    up.on("error", () => res.writeHead(502).end());
    req.pipe(up);
    return;
  }
  try {
    const path = resolve(dist, "." + url.pathname);
    if (path !== dist && !path.startsWith(dist + sep)) return void res.writeHead(403).end();
    const file = path === dist ? resolve(dist, "index.html") : path;
    res.setHeader("Content-Type", mime[extname(file)] ?? "application/octet-stream");
    res.end(await readFile(file));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const base = `http://127.0.0.1:${server.address().port}`;

async function api(method, path, body, token) {
  const res = await fetch(gateway.origin + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  assert.ok(res.ok, `${method} ${path} -> ${res.status} ${text}`);
  return text ? JSON.parse(text) : {};
}

async function mailTo(email) {
  const res = await fetch(`${mailpit}/api/v1/search?query=${encodeURIComponent("to:" + email)}`);
  assert.ok(res.ok, `Mailpit respondió ${res.status}`);
  return (await res.json()).messages ?? [];
}
async function waitForMail(email, subject, seen) {
  const limit = Date.now() + 45000;
  while (Date.now() < limit) {
    const found = (await mailTo(email)).find((m) => subject.test(m.Subject) && !seen.has(m.ID));
    if (found) return found;
    await new Promise((ok) => setTimeout(ok, 1000));
  }
  throw new Error(`No llegó a Mailpit el correo ${subject} para ${email}`);
}

const checks = [];
const errors = [];
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
  headless: true,
});
try {
  // Preparación por API: cuenta nueva y habilitación por recepción.
  const stamp = Date.now();
  const email = `e2e-${stamp}@example.test`;
  const password = `E2e-${stamp}-clave`;
  const { patientId } = await api("POST", "/api/pacientes/auth/register", {
    email,
    password,
    fullName: "Paciente E2E",
    documentNumber: `E2E${stamp % 1e9}`,
    birthDate: "1990-01-01",
  });
  const staff = await api("POST", "/api/pacientes/auth/login", {
    email: "recepcion@example.test",
    password: await staffPassword(),
  });
  await api("PATCH", `/api/pacientes/patients/${patientId}/verification`, { enabled: true }, staff.accessToken);
  checks.push("cuenta nueva registrada y habilitada por recepción");

  const page = await browser.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/status of (409|422|429)/.test(m.text()) && errors.push(m.text()));

  // 1. Ingreso desde el navegador.
  await page.goto(base);
  await page.getByLabel("Correo electrónico", { exact: true }).fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Ingresar", exact: true }).click();
  await page.getByRole("button", { name: /^Ver disponibilidad de / }).first().waitFor();
  checks.push("login real contra Pacientes y gateway; el listado de profesionales sale de OpenSearch");

  // 2. Búsqueda indexada en OpenSearch y reserva.
  const seen = new Set((await mailTo(email)).map((m) => m.ID));
  await page.getByRole("button", { name: /^Ver disponibilidad de / }).first().click();
  const freeSlot = page.locator("label.slot:has(input:not([disabled]))").first();
  const days = page.locator("label.day");
  const dayCount = await days.count();
  let found = false;
  for (let i = 0; i < dayCount && !found; i++) {
    await days.nth(i).click();
    await page.waitForTimeout(600);
    await page.locator('.slots__msg[aria-busy="true"]').waitFor({ state: "hidden", timeout: 10000 });
    found = (await freeSlot.count()) > 0;
  }
  assert.ok(found, "ningún día de los próximos 10 tiene horarios libres");
  await page.waitForTimeout(500);
  await freeSlot.click({ timeout: 10000 });
  await page.getByRole("button", { name: "Confirmar turno", exact: true }).click();
  await page.getByRole("heading", { name: "Turno confirmado", exact: true }).waitFor();
  checks.push("búsqueda de profesional, disponibilidad y reserva confirmada (201)");

  // 3. Evento por RabbitMQ -> Notificaciones -> correo en Mailpit.
  const confirmation = await waitForMail(email, /Confirmaci/i, seen);
  seen.add(confirmation.ID);
  checks.push("el evento de reserva llegó por RabbitMQ y el correo de confirmación está en Mailpit");

  // 4. El turno figura en Mis turnos y se cancela desde la interfaz.
  await page.getByRole("link", { name: "Ver en mis turnos", exact: true }).click();
  await page.getByRole("heading", { name: "Mis turnos", exact: true }).waitFor();
  await page.getByRole("button", { name: "Cancelar", exact: true }).click();
  await page.getByLabel("Motivo de la cancelación (opcional)").fill("Cancelación del recorrido e2e");
  await page.getByRole("button", { name: /Cancelar turno N°/ }).click();
  await page.getByText("El horario quedó libre para otra persona.", { exact: true }).waitFor();
  checks.push("el turno aparece en Mis turnos y se cancela");

  await waitForMail(email, /Cancelaci/i, seen);
  checks.push("el correo de cancelación también llegó a Mailpit");

  assert.deepEqual(errors, []);
  for (const c of checks) console.log("OK", c);
  console.log(`${checks.length} comprobaciones e2e contra el stack real.`);
} finally {
  await browser.close();
  await new Promise((ok) => server.close(ok));
}
