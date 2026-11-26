// Thin fetch wrapper for the gateway. Every service answers errors with
// {"error":{"code","message"}}; anything else (proxy pages, timeouts) is
// normalized so screens never treat an infrastructure reply as success.

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** The dependency behind this call is down or slow (gateway 502/503/504). */
  get unavailable(): boolean {
    return (
      this.status === 0 ||
      this.status === 502 ||
      this.status === 503 ||
      this.status === 504
    );
  }
}

type TokenSource = () => string | null;
type UnauthorizedHandler = () => void;

let tokenSource: TokenSource = () => null;
let onUnauthorized: UnauthorizedHandler = () => {};

export function configureHttp(
  source: TokenSource,
  unauthorized: UnauthorizedHandler,
): void {
  tokenSource = source;
  onUnauthorized = unauthorized;
}

const TIMEOUT_MS = 8000;

// A user action (a click, a form submit, editing a field) groups every request
// it triggers under one X-Correlation-ID and one W3C trace (traceparent with
// the action's trace ID and a new span ID per request), so the gateway, the
// services and the events they publish log the same correlation_id and
// trace_id, and Jaeger shows the whole action as one trace. The action stays
// open ACTION_WINDOW_MS after the gesture and after each of its requests starts
// or finishes, which covers reloads chained after a mutation. Background
// polling outside that window gets fresh IDs from the gateway.
const ACTION_WINDOW_MS = 3000;
type Action = { id: string; traceId: string; until: number };
let action: Action | null = null;

function randomHex(bytes: number): string {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

function newId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const h = randomHex(16).split("");
  h[12] = "4";
  h[16] = "89ab"[Number.parseInt(h[16], 16) & 3];
  const s = h.join("");
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}

/** Opens a new user action; following requests share its correlation and trace IDs. */
export function startAction(): string {
  action = { id: newId(), traceId: randomHex(16), until: Date.now() + ACTION_WINDOW_MS };
  return action.id;
}

function currentAction(): Action | null {
  return action && Date.now() < action.until ? action : null;
}

function extend(a: Action): void {
  a.until = Math.max(a.until, Date.now() + ACTION_WINDOW_MS);
}

/**
 * Starts a new action on page load, on each user gesture and on back/forward
 * navigation. Call once at startup.
 */
export function trackUserActions(): void {
  startAction();
  const onGesture = (e: Event) => {
    if (e.isTrusted) startAction();
  };
  for (const type of ["click", "submit", "change", "input"])
    document.addEventListener(type, onGesture, { capture: true, passive: true });
  window.addEventListener("popstate", onGesture);
}

export async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  timeoutMs = TIMEOUT_MS,
): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const token = tokenSource();
  if (token) headers.Authorization = `Bearer ${token}`;
  const act = currentAction();
  if (act) {
    headers["X-Correlation-ID"] = act.id;
    headers.traceparent = `00-${act.traceId}-${randomHex(8)}-01`;
    extend(act);
  }
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
    const isJson = (response.headers.get("Content-Type") ?? "").includes(
      "application/json",
    );
    let payload: unknown = null;
    if (isJson && response.status !== 204) {
      try {
        payload = await response.json();
      } catch (err) {
        if (controller.signal.aborted) throw err;
      }
    }
    if (controller.signal.aborted) throw new Error("timeout");
    if (response.ok) {
      if (response.status === 204) return undefined as T;
      if (!isJson || payload === null)
        throw new ApiError(
          502,
          "BAD_RESPONSE",
          "Recibimos una respuesta inesperada. Intentá de nuevo en unos segundos.",
        );
      return payload as T;
    }
    const err = (
      payload as { error?: { code?: string; message?: string } } | null
    )?.error;
    const value = Number.parseInt(
      response.headers.get("Retry-After") ?? "",
      10,
    );
    // A late response from an old session must not sign out a newer one.
    if (response.status === 401 && token && tokenSource() === token)
      onUnauthorized();
    throw new ApiError(
      response.status,
      err?.code ?? `HTTP_${response.status}`,
      err?.message ?? defaultMessage(response.status),
      Number.isFinite(value) ? value : undefined,
    );
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(
      0,
      controller.signal.aborted ? "TIMEOUT" : "NETWORK",
      "No pudimos confirmar la respuesta del portal. Revisá el estado antes de repetir una operación.",
    );
  } finally {
    window.clearTimeout(timer);
    // Requests chained after this one (reload after a booking) join the action.
    if (act && action === act) extend(act);
  }
}

function defaultMessage(status: number): string {
  if (status === 401) return "Tu sesión venció. Volvé a ingresar.";
  if (status === 403) return "No tenés permiso para hacer esto.";
  if (status === 404) return "No encontramos lo que buscabas.";
  if (status === 429)
    return "Hiciste muchas solicitudes seguidas. Esperá unos segundos.";
  if (status >= 500) return "El servicio no está disponible en este momento.";
  return "No pudimos completar la operación.";
}
