// WATATRADING · Vinculación de dispositivos por QR (Edge Function de Supabase).
//
// Acciones (POST JSON contra /functions/v1/device-link, cabecera apikey):
//   create  {}                       → { status: "pending", code, expiresAt }
//   poll    { token }                → { status: "pending" | "expired" }
//                                    | { status: "session", session: { access_token, ... } }
//   approve { token } + Bearer JWT   → { status: "approved" | "expired" }
//
// Flujo: el dispositivo SIN sesión pide un código (create) y lo muestra en un QR;
// el dispositivo CON sesión lo aprueba (approve) identificándose con su token de
// usuario; el primero lo canjea (poll) por una sesión nueva y propia del usuario.
// La sesión se emite con la clave service_role (generate_link + verify), que nunca
// sale del servidor. El código caduca a los 120 s y solo puede canjearse una vez.

// La función corre en Supabase Edge Functions (runtime Deno), fuera del tsconfig de la
// app: declaramos lo mínimo que usamos de Deno para que el editor no marque errores.
// `export {}` la hace módulo y evita chocar con los tipos reales de Deno al desplegar.
declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};
export {};

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LEN = 10;
const TTL_SECONDS = 120;
const CLEANUP_AFTER_MS = 24 * 60 * 60 * 1000;

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY =
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY") ?? "";
const ANON_KEY =
  Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "";

const JSON_HEADERS = { "Content-Type": "application/json" };

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function normalizeCode(raw: string): string | null {
  const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (clean.length !== CODE_LEN) return null;
  for (const ch of clean) {
    if (!ALPHABET.includes(ch)) return null;
  }
  return clean;
}

function formatCode(clean: string): string {
  return `${clean.slice(0, 5)}-${clean.slice(5)}`;
}

function generateCode(): string {
  const bytes = new Uint8Array(CODE_LEN);
  crypto.getRandomValues(bytes);
  let out = "";
  // 256 es múltiplo exacto de 32 (longitud del alfabeto): sin sesgo.
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return out;
}

async function hashCode(clean: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`wata-device-link:${clean}`),
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function rest(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
}

async function handleCreate(): Promise<Response> {
  const now = Date.now();
  // Limpieza oportunista de códigos viejos (no bloquea si falla).
  try {
    await rest(`device_links?expires_at=lt.${new Date(now - CLEANUP_AFTER_MS).toISOString()}`, {
      method: "DELETE",
    });
  } catch (_) {
    // sin importancia
  }

  const clean = generateCode();
  const token_hash = await hashCode(clean);
  const expiresAt = new Date(now + TTL_SECONDS * 1000).toISOString();
  const res = await rest("device_links", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ token_hash, status: "pending", expires_at: expiresAt }),
  });
  if (!res.ok) return json(500, { error: "create_failed" });
  return json(200, { status: "pending", code: formatCode(clean), expiresAt });
}

/** Emite una sesión nueva del usuario usando generate_link + verify (solo servidor). */
async function issueSession(userId: string): Promise<Record<string, unknown> | null> {
  const adminHeaders = {
    apikey: SERVICE_KEY,
    Authorization: `Bearer ${SERVICE_KEY}`,
    "Content-Type": "application/json",
  };

  const userRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${userId}`, {
    headers: adminHeaders,
  });
  if (!userRes.ok) return null;
  const user = await userRes.json();
  const email = typeof user?.email === "string" ? user.email : "";
  if (!email) return null;

  const linkRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/generate_link`, {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({ type: "magiclink", email }),
  });
  if (!linkRes.ok) return null;
  const link = await linkRes.json();
  const hashed =
    typeof link?.hashed_token === "string"
      ? link.hashed_token
      : typeof link?.properties?.hashed_token === "string"
        ? link.properties.hashed_token
        : "";
  if (!hashed) return null;

  const verifyRes = await fetch(`${SUPABASE_URL}/auth/v1/verify`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ type: "magiclink", token_hash: hashed }),
  });
  if (!verifyRes.ok) return null;
  const verified = await verifyRes.json();
  if (typeof verified?.access_token !== "string" || typeof verified?.refresh_token !== "string") {
    return null;
  }
  return {
    access_token: verified.access_token,
    refresh_token: verified.refresh_token,
    expires_in: verified.expires_in ?? 3600,
    expires_at: typeof verified.expires_at === "number" ? verified.expires_at : null,
    user: verified.user ?? user,
  };
}

async function handlePoll(token: string): Promise<Response> {
  const clean = normalizeCode(token);
  if (!clean) return json(200, { status: "expired" });
  const token_hash = await hashCode(clean);
  const res = await rest(`device_links?token_hash=eq.${token_hash}&select=id,status,user_id,expires_at`);
  if (!res.ok) return json(500, { error: "poll_failed" });
  const rows = await res.json();
  const row = Array.isArray(rows) ? rows[0] : null;
  if (!row) return json(200, { status: "expired" });

  const expired = new Date(row.expires_at).getTime() <= Date.now();
  if (row.status === "pending") return json(200, { status: expired ? "expired" : "pending" });
  if (row.status !== "approved" || expired || typeof row.user_id !== "string") {
    return json(200, { status: "expired" });
  }

  // Canje de un solo uso: solo una llamada puede pasar de approved a claimed.
  const claim = await rest(`device_links?id=eq.${row.id}&status=eq.approved`, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({ status: "claimed", claimed_at: new Date().toISOString() }),
  });
  if (!claim.ok) return json(500, { error: "claim_failed" });
  const claimed = await claim.json();
  if (!Array.isArray(claimed) || claimed.length === 0) return json(200, { status: "expired" });

  const session = await issueSession(row.user_id);
  if (!session) return json(500, { error: "session_failed" });
  return json(200, { status: "session", session });
}

async function handleApprove(req: Request, token: string): Promise<Response> {
  const bearer = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!bearer) return json(401, { error: "unauthorized" });

  const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${bearer}` },
  });
  if (!userRes.ok) return json(401, { error: "unauthorized" });
  const authUser = await userRes.json();
  const userId = typeof authUser?.id === "string" ? authUser.id : "";
  if (!userId) return json(401, { error: "unauthorized" });

  const clean = normalizeCode(token);
  if (!clean) return json(200, { status: "expired" });
  const token_hash = await hashCode(clean);
  const now = new Date().toISOString();
  const patch = await rest(
    `device_links?token_hash=eq.${token_hash}&status=eq.pending&expires_at=gt.${now}`,
    {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ status: "approved", user_id: userId, approved_at: now }),
    },
  );
  if (!patch.ok) return json(500, { error: "approve_failed" });
  const rows = await patch.json();
  if (!Array.isArray(rows) || rows.length === 0) return json(200, { status: "expired" });
  return json(200, { status: "approved" });
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  if (!SUPABASE_URL || !SERVICE_KEY || !ANON_KEY) return json(500, { error: "not_configured" });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch (_) {
    return json(400, { error: "bad_json" });
  }
  const action = typeof body?.action === "string" ? body.action : "";
  const token = typeof body?.token === "string" ? body.token : "";

  if (action === "create") return await handleCreate();
  if (action === "poll") return await handlePoll(token);
  if (action === "approve") return await handleApprove(req, token);
  return json(400, { error: "bad_action" });
});
