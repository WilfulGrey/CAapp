// Service-Rolle für server-to-server-Aufrufe dieser Function. Kopie von
// supabase/functions/_shared/serviceRoleAuth.ts (die Functions unter
// `project 3` werden mit eigenem --workdir deployt und sehen _shared nicht).
//
// Zwei akzeptierte Formen des Bearer-Tokens:
//   1. exakt der SUPABASE_SERVICE_ROLE_KEY (Vergleich in konstanter Zeit),
//   2. ein JWT mit Claim `role: "service_role"`.
// Zweig 2 prüft KEINE Signatur; das ist nur sicher, weil das Gateway sie
// vorher prüft (verify_jwt). Diese Function nie mit --no-verify-jwt deployen.

export function isServiceRoleBearer(authorization: string | null | undefined, serviceKey: string): boolean {
  const auth = authorization ?? "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!bearer) return false;
  return timingSafeEqual(bearer, serviceKey) || jwtRole(bearer) === "service_role";
}

export function jwtRole(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
    return typeof payload?.role === "string" ? payload.role : null;
  } catch {
    return null;
  }
}

export function timingSafeEqual(a: string, b: string): boolean {
  const ab = new TextEncoder().encode(a);
  const bb = new TextEncoder().encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}
