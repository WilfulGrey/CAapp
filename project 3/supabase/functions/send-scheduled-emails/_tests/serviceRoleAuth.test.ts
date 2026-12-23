import { assertEquals } from "https://deno.land/std@0.208.0/assert/mod.ts";
import { isServiceRoleBearer, jwtRole, timingSafeEqual } from "../serviceRoleAuth.ts";

// Unsignierte Test-JWTs: nur die Rolle im Payload zählt hier, die Signatur
// prüft das Gateway (verify_jwt) vorher.
const jwt = (payload: Record<string, unknown>) =>
  `eyJhbGciOiJIUzI1NiJ9.${btoa(JSON.stringify(payload)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_")}.sig`;
const SERVICE_KEY = jwt({ role: "service_role", ref: "test" });

Deno.test("Service-Rolle: genau der Schlüssel oder ein JWT mit role service_role", () => {
  assertEquals(isServiceRoleBearer(`Bearer ${SERVICE_KEY}`, SERVICE_KEY), true);
  assertEquals(isServiceRoleBearer(`Bearer ${jwt({ role: "service_role", ref: "x" })}`, SERVICE_KEY), true);
});

Deno.test("Service-Rolle: Anon-Schlüssel, Nutzer-JWT, leer und kaputt werden abgewiesen", () => {
  assertEquals(isServiceRoleBearer(`Bearer ${jwt({ role: "anon", ref: "test" })}`, SERVICE_KEY), false);
  assertEquals(isServiceRoleBearer(`Bearer ${jwt({ role: "authenticated", sub: "u1" })}`, SERVICE_KEY), false);
  assertEquals(isServiceRoleBearer(null, SERVICE_KEY), false);
  assertEquals(isServiceRoleBearer("", SERVICE_KEY), false);
  assertEquals(isServiceRoleBearer("Bearer ", SERVICE_KEY), false);
  assertEquals(isServiceRoleBearer(SERVICE_KEY, SERVICE_KEY), false); // ohne "Bearer "
  assertEquals(isServiceRoleBearer("Bearer kein.jwt", SERVICE_KEY), false);
  assertEquals(isServiceRoleBearer("Bearer a.b!!.c", SERVICE_KEY), false);
});

Deno.test("jwtRole und timingSafeEqual", () => {
  assertEquals(jwtRole(jwt({ role: "anon" })), "anon");
  assertEquals(jwtRole(jwt({})), null);
  assertEquals(jwtRole("nur-ein-teil"), null);
  assertEquals(timingSafeEqual("abc", "abc"), true);
  assertEquals(timingSafeEqual("abc", "abd"), false);
  assertEquals(timingSafeEqual("abc", "abcd"), false);
});
