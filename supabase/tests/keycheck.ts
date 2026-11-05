/**
 * Safety check for the key used by the live tests. The tests must only ever use the PUBLIC anon/publishable key:
 * a service-role (secret) key bypasses row-level security, which would make every security test meaningless and
 * would put an all-powerful secret into shell history and logs.
 */
export type KeyVerdict = { ok: true; kind: string } | { ok: false; reason: string };

function jwtRole(key: string): string | null {
  const parts = key.split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")) as { role?: string };
    return typeof payload.role === "string" ? payload.role : null;
  } catch {
    return null;
  }
}

export function checkAnonKey(rawKey: string): KeyVerdict {
  const key = rawKey.trim();
  if (!key) return { ok: false, reason: "No key was provided." };
  if (key.startsWith("sb_secret_")) return { ok: false, reason: "This is a SECRET key (sb_secret_...). Use the publishable key (sb_publishable_...) instead." };
  if (key.startsWith("sb_publishable_")) return { ok: true, kind: "publishable key" };
  const role = jwtRole(key);
  if (role === "service_role") return { ok: false, reason: "This is the service_role key. It bypasses all security. Use the anon / public key instead." };
  if (role === "anon") return { ok: true, kind: "anon JWT" };
  if (role) return { ok: false, reason: `This key has the role "${role}", not "anon". Use the anon / public key.` };
  return { ok: false, reason: "This does not look like a Supabase anon (JWT) or publishable (sb_publishable_...) key." };
}

export function checkProjectUrl(raw: string): { ok: true } | { ok: false; reason: string } {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(u.hostname)) return { ok: false, reason: "The project URL must be https." };
    if (u.pathname !== "/" && u.pathname !== "") return { ok: false, reason: "Use the bare project URL (https://xxxx.supabase.co) without a path." };
    return { ok: true };
  } catch {
    return { ok: false, reason: "That is not a valid URL." };
  }
}
