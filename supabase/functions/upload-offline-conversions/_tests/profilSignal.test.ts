import { assertEquals } from "@std/assert";
import { klickIdsVomLead, pickClickId } from "../conversions.ts";
import { istTestAnfrage } from "../../_shared/echterLead.ts";

/*
 * Registry #200: Die Profil-Kampagne bietet auf „Qualifizierter Lead“ — jedes
 * Profil, das Google nicht erreicht oder fälschlich erreicht, verzerrt ihr Gebot.
 */

Deno.test("klickIdsVomLead: Klick-ID der Anfrage hat Vorrang vor dem Klick-Cookie", () => {
  assertEquals(
    klickIdsVomLead({ gclid: "aus-der-anfrage", gclid_cookie: "aus-dem-cookie" }),
    { gclid: "aus-der-anfrage", wbraid: null, gbraid: null },
  );
  // Auch wbraid/gbraid der Anfrage schlagen das Cookie (iOS-Klick der Sitzung ist der echte).
  assertEquals(
    klickIdsVomLead({ wbraid: "ios", gclid_cookie: "aus-dem-cookie" }),
    { gclid: null, wbraid: "ios", gbraid: null },
  );
});

Deno.test("klickIdsVomLead: ohne Klick-ID der Anfrage gilt die gclid aus dem Cookie", () => {
  const ids = klickIdsVomLead({ gclid: null, wbraid: "", gbraid: null, gclid_cookie: "Cj0KCQiA_cookie-123" });
  assertEquals(ids, { gclid: "Cj0KCQiA_cookie-123", wbraid: null, gbraid: null });
  assertEquals(pickClickId(ids), { type: "gclid", id: "Cj0KCQiA_cookie-123" });
});

Deno.test("klickIdsVomLead: weder Anfrage noch Cookie → kein Upload", () => {
  assertEquals(pickClickId(klickIdsVomLead({})), null);
  assertEquals(pickClickId(klickIdsVomLead({ gclid_cookie: null })), null);
});

Deno.test("istTestAnfrage: Admin-Markierung, Testnamen und interne Adressen gehen nie zu Google", () => {
  assertEquals(istTestAnfrage({ ist_test: true, vorname: "Erika", email: "erika@web.de" }), true);
  assertEquals(istTestAnfrage({ vorname: "Test", email: "erika@web.de" }), true);
  assertEquals(istTestAnfrage({ vorname: "Erika", email: "x@primundus.de" }), true);
  assertEquals(istTestAnfrage({ vorname: "Erika", email: "erika@mailinator.com" }), true);
  assertEquals(istTestAnfrage(null), true);
  assertEquals(istTestAnfrage({ ist_test: false, vorname: "Erika", nachname: "Muster", email: "erika@web.de" }), false);
});
