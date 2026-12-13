import { assertEquals } from "@std/assert";
import { UPLOAD_ALARM_STUNDEN, wartendeUploads, wirdHochgeladen } from "../queries.ts";

/*
 * Registry #200: Der Wächter „Google-Upload“ spiegelt die Auswahl des Uploads.
 * Was der Upload bewusst liegen lässt (Testanfragen), darf hier keinen Alarm
 * auslösen; was er zusätzlich nimmt (gclid aus dem Klick-Cookie), muss der
 * Wächter mitzählen.
 */

Deno.test("wirdHochgeladen: Klick-ID der Anfrage oder aus dem Cookie, aber keine Testanfrage", () => {
  const echt = { vorname: "Erika", email: "erika@web.de" };
  assertEquals(wirdHochgeladen({ ...echt, gclid: "g" }), true);
  assertEquals(wirdHochgeladen({ ...echt, gbraid: "b" }), true);
  assertEquals(wirdHochgeladen({ ...echt, gclid_cookie: "c" }), true);
  assertEquals(wirdHochgeladen({ ...echt }), false);
  assertEquals(wirdHochgeladen({ ...echt, gclid: "g", ist_test: true }), false);
  assertEquals(wirdHochgeladen({ vorname: "Test", email: "erika@web.de", gclid: "g" }), false);
});

Deno.test("wartendeUploads: Alarm erst nach UPLOAD_ALARM_STUNDEN, Upload alle 3 h", () => {
  assertEquals(UPLOAD_ALARM_STUNDEN, 12);
  const jetzt = Date.parse("2026-12-12T12:00:00Z");
  const profile = new Map([
    ["neun-stunden", "2026-12-12T03:00:00Z"], // spätester regulärer Upload: 6 h Mindestalter + 3 h Takt
    ["dreizehn-stunden", "2026-12-11T23:00:00Z"],
    ["test", "2026-12-10T12:00:00Z"],
  ]);
  const zuLaden = new Set(["neun-stunden", "dreizehn-stunden"]); // „test“ fällt bei wirdHochgeladen raus
  assertEquals(wartendeUploads(profile, zuLaden, new Set(), jetzt), [13]);
});
