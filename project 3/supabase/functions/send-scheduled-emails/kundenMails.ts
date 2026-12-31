// Kundenmails der Warteschlange, neu nach der abgenommenen Vorschau v2 (Martin 26.09.2026:
// „mach die Mails", roter Faden mit dem Kundenportal, „Bewerbungen erhalten" als Knopf).
// Aus index.ts herausgelöst, weil index.ts beim Import einen Server startet — hier sind die
// Mails testbar (_tests/kundenMails.test.ts).
//
// Jede Mail liefert Betreff, Vorschautext (Posteingang), den HTML-Inhalt OHNE Hülle und die
// Textfassung. Hülle (buildEmailWrapper) und Martas Karte (buildMartaSig, Bewertungsstand pro
// Aufruf) setzt index.ts über den Kontext.
//
// Regeln der Vorschau: Anrede „Guten Tag Frau …", Marta schreibt in Ich-Form, ein Hauptknopf je
// Mail, dieselben vier Punkte wie die Startseite, „Anreise ab 3 Tagen". Der Knopf ins Formular
// (goto=anfragen) heißt seit Registry #198 wie im Portal „Pflegesituation vervollständigen" und ist
// als einziger grün; nach dem Absenden bleibt „Bewerbungen erhalten" (Koralle). Seit Registry #197
// keine Reservierung und keine Frist mehr. Zahlen nur aus echten Daten; fehlt etwas, fällt der Satz weg.
import {
  BESTPREIS_URL,
  MAIL_FARBEN as F,
  TELEFON_HREF,
  TELEFON_TEXT,
  WHATSAPP_HREF,
  mb,
  mBewerbungsKarte,
  mEyebrow,
  mKarte,
  mKlein,
  mKnopf,
  mKnopfGruen,
  mKnopfHell,
  mKontakt,
  mKraftFakten,
  mKraftFoto,
  mp,
  mProfilText,
  mSchritte,
  mTitel,
  mVorschau,
  KRAFT_FOTO_MAIL_KLEIN,
  type BewerbungsAngebot,
  type PflegekraftDaten,
} from "./mailBausteine.ts";
import { esc, zahlwort } from "./empfehlung.ts";
import { portalAngabenAngenommen, portalAngabenHinweisText } from "./herkunft.ts";
import { RUECKMELDUNG_KNOEPFE, rueckmeldungLink } from "./kette.ts";
import { type ErinnerungStufe, genitiv } from "./stopRegeln.ts";

export type Kontext = {
  /** „Guten Tag Frau Müller" (ohne Komma). */
  anrede: string;
  /** Kostenrechner-Basis, z. B. https://kostenrechner.primundus.de */
  site: string;
  /** Portal-Link mit Token und Parametern; ohne Token die Website. */
  portal: (param?: Record<string, string | null | undefined>) => string;
  token: string | null;
  /** Grußformel + Martas Karte (HTML). */
  marta: string;
  /** Bewertungsstand dieses Laufs (wie in Martas Karte); fehlt er, fällt die Sternezeile weg. */
  bewertung?: { schnitt: string; anzahl: number } | null;
};

export type KundenMail = { betreff: string; vorschau: string; html: string; text: string };

/** Portal-Link: `${basis}/?token=…&goto=…&m=…`. Leere Parameter fallen weg. */
export function portalLink(portalBase: string, token: string | null | undefined, siteUrl: string,
  param: Record<string, string | null | undefined> = {}): string {
  if (!portalBase || !token) return siteUrl;
  const teile = [`token=${encodeURIComponent(token)}`];
  for (const [k, v] of Object.entries(param)) if (v) teile.push(`${k}=${encodeURIComponent(v)}`);
  return `${portalBase.replace(/\/$/, "")}/?${teile.join("&")}`;
}

// ── gemeinsame Stücke ─────────────────────────────────────────────────────

const gruss = (k: Kontext) => mp(`${esc(k.anrede)},`, 14);
const euro = (n: number) => Math.round(n).toLocaleString("de-DE");
/** HTML → Text für die Textfassung (Tags raus, Entities zurück). */
export function klartext(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&middot;/g, "·")
    .replace(/&rarr;/g, "→")
    .replace(/&amp;/g, "&")
    .replace(/&#10003;/g, "✓")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/[ \t]+/g, " ")
    .trim();
}

export const MARTA_TEXT = `Mit freundlichen Grüßen
Marta Kapcio, Ihre Ansprechpartnerin bei Primundus
Tel: 089 200 000 830 · WhatsApp: https://wa.me/4989200000830

Primundus Deutschland | www.primundus.de`;

const KONTAKT_TEXT = "Lieber am Telefon? 089 200 000 830 · WhatsApp: https://wa.me/4989200000830";

const pflegekraefte = (n: number) => (n === 1 ? "Pflegekraft" : "Pflegekräfte");

const pkText = mProfilText;

// ── 01 Angebot (eingangsbestaetigung) ─────────────────────────────────────

/** Heim-Vergleich aus der Kalkulation des Kunden — vdek-Bundesdurchschnitt, Stand 01.07.2026.
 *  Bei neuen Werten hier UND im Portal (CustomerPortalPage, HEIM_EIGENANTEIL) ändern. */
export const HEIM_EIGENANTEIL = 3364;
export function heimVergleich(kalk: Record<string, unknown> | null | undefined): { eigen: number; diff: number } | null {
  const e = typeof kalk?.eigenanteil === "number" ? Math.round(kalk.eigenanteil as number) : NaN;
  if (!Number.isFinite(e) || e <= 0 || e >= HEIM_EIGENANTEIL) return null;
  return { eigen: e, diff: HEIM_EIGENANTEIL - e };
}

/* Eigenanteil in der Angebotsmail (Vorschlag 08.10.2026, Martin: „maximal conversionsstark mit infos"; einziger belegter
   Einwand ist „zu teuer"). Posten aus der Kalkulation des Kunden (`zuschüsse.items`, nur `in_kalkulation`) — dieselbe Rechnung
   wie „Kosten im Überblick" im Portal. Martin 03.10.: „eigenanteil betrachtet immer 3 dinge: geldleistungen,
   entlastungsbudget und steuerersparnis"; 18.09.: der Preis bleibt Bruttopreis, die Posten senken nur den Eigenanteil.
   Unbekannter Posten → keine Zeile „Nach Zuschüssen“ (seit #148 auch kein Heimvergleich als Ersatz; lieber nichts als eine
   falsche Zahl). */
const ZUSCHUSS_WORT: Record<string, string> = {
  pflegegeld: "Pflegegeld",
  entlastungsbudget_neu: "Entlastungsbudget",
  steuervorteil: "Steuerersparnis",
};
export type ZuschussPosten = { name: string; wort: string; monat: number; jahr: number };
export type Eigenanteil = { brutto: number; eigen: number; posten: ZuschussPosten[]; pflegegrad: number | null; ehepaar: boolean };

export function eigenanteilAus(kalk: Record<string, any> | null | undefined): Eigenanteil | null {
  const brutto = typeof kalk?.bruttopreis === "number" ? kalk.bruttopreis : 0;
  const items = kalk?.["zuschüsse"]?.items;
  if (!brutto || !Array.isArray(items) || typeof kalk?.eigenanteil !== "number") return null;
  const drin = items.filter((z: any) => z?.in_kalkulation && Number(z.betrag_monatlich) > 0);
  if (!drin.length || drin.some((z: any) => !ZUSCHUSS_WORT[z.name])) return null;
  const posten = drin.map((z: any) => ({
    name: String(z.name), wort: ZUSCHUSS_WORT[z.name], monat: Math.round(Number(z.betrag_monatlich)), jahr: Math.round(Number(z.betrag_jaehrlich)),
  }));
  // Angezeigter Eigenanteil = Preis minus die GERUNDETEN Posten, damit die Rechnung mit den Posten im Portal aufgeht. Weicht
  // das um mehr als 2 € von der Kalkulation ab, stimmt etwas nicht → keine Zeile.
  const eigen = brutto - posten.reduce((s: number, p: ZuschussPosten) => s + p.monat, 0);
  if (eigen <= 0 || eigen >= brutto || Math.abs(eigen - kalk.eigenanteil) > 2) return null;
  const pg = Number(kalk?.formularDaten?.pflegegrad);
  return { brutto, eigen, posten, pflegegrad: Number.isFinite(pg) ? pg : null, ehepaar: kalk?.formularDaten?.betreuung_fuer === "ehepaar" };
}

/* Angebotsmail wie das Portal (Registry #148; Martin 08.11.2026: „Ich finde, das haben wir jetzt ganz gut gemacht mit dem
   kompakten Preis und dann direkt die Pflegekräfte … Ich würde das genauso machen wie im Portal. Machst du die Mail mit einem
   Einleitungssatz und dann …“). Aufbau wie der Minimal-Einstieg des Portals (Registry #147, live 08.11.): Anrede, ein Satz,
   Kasten „Ihr persönliches Angebot“ (Preis, grün „Nach Zuschüssen“, grau Pflegeheim-Vergleich, vier Punkte, Kennzahlen),
   eingekaufte Leads den Hinweis zu den Angaben, die passenden Pflegekräfte als Zeilen mit Foto, Preis und „Ansehen“ (ins
   Profil) und dem Textlink „Alle Pflegekräfte anzeigen“, die Erklärung zum Portal, EIN Knopf „Angebot & Pflegekräfte
   anzeigen →“ (oben ins Portal, Registry #163; seit Registry #165 ohne Zeile darunter; bis 14.11.2026 „Bewerbungen erhalten →“ ins
   Formular), Gruß und Kontakt. Wortlaute aus dem Portal (Gleichlauf-Test
   src/__tests__/mails/angebotsmailWortlaut.test.ts); Betreff und Vorschau wie vorher. Das Siegel steht weiter im Kopf der Hülle. */
export type AngebotKraft = { caregiverId: number; vorname: string; alter: number | null; erfahrungJahre: number; deutschWort: string | null; cid: string | null };
export type AngebotEingabe = {
  kalkulation: Record<string, any> | null | undefined;
  /** Anzeigename des Portals bei eingekauften Leads, sonst null. */
  herkunft: string | null;
  /** `kalkulation.angenommene_felder` (api/portal-lead), roh. Nur mit `herkunft` gelesen: leere Liste = „übernommen",
   *  sonst (auch fehlend, Altbestand) „vorsichtig angenommen". */
  angenommeneFelder?: unknown;
  portalBetreff: string;
  resubmit: boolean;
  /** Passende Pflegekräfte aus der Empfehlung (mamamia), bis zu fünf, mit `cid` des angehängten Fotos; null → kein Abschnitt. */
  empfehlung?: { sichtbar: number; kraefte?: AngebotKraft[] } | null;
};

/** Wortlaute wie im Portal (src/components/portal/EinstiegMinimal.tsx: ANGEBOT_TITEL, GARANTIE_*, VERTRAUEN, FEST_*). */
export const ANGEBOT_TITEL = "Ihr persönliches Angebot";
export const GARANTIE_PUNKTE = ["Bestpreisgarantie", "Eigenes Personal mit A1-Schein", "Keine Vermittlungsgebühr", "Keine Mindestlaufzeit"] as const;
/** Hauptknopf (Registry #163, 14.11.2026, Martin: „in der Mail würde ich den Buttontext machen: Angebot & Pflegekräfte anzeigen“);
 *  führt seitdem oben ins Portal (Angebot und Liste), bis dahin „Bewerbungen erhalten“ ins Formular. */
export const KNOPF_TITEL = "Angebot & Pflegekräfte anzeigen";
export const ALLE_KRAEFTE = "Alle Pflegekräfte anzeigen";
/** Über dem Knopf: was im Portal passiert (Martin 08.11.: „erklären, dass man im Portal nicht nur das Angebot sieht, sondern
 *  auch passende Pflegekräfte. Diese können sich auch direkt bei Ihnen bewerben. Sie müssen nur die Situation einmal kurz
 *  beschreiben …“; Fassung OpenAI 08.11., ohne „nicht nur … sondern auch“, Handlung direkt vor dem Knopf). */
export const PORTAL_ERKLAERUNG = "Im Kundenportal sehen Sie Ihr Angebot und passende Pflegekräfte. Beschreiben Sie einmal kurz die Pflegesituation, das dauert etwa 2\u00a0Minuten. Danach können sich Pflegekräfte direkt bei Ihnen bewerben. Erste Rückmeldungen kommen häufig innerhalb von 60\u00a0Minuten.";
/** So viele Pflegekräfte zeigt die Mail höchstens; index.ts lädt nur für diese Fotos. */
export const ANGEBOT_KRAEFTE_MAX = 5;
const GOLD = "#D4A843";

/** „1 Jahr Erfahrung" / „12 Jahre Erfahrung", „Deutsch Gut" — wie `zeilenFakten` im Portal. */
export function kraftFakten(k: Pick<AngebotKraft, "erfahrungJahre" | "deutschWort">): string[] {
  const teile: string[] = [];
  if (k.erfahrungJahre > 0) teile.push(k.erfahrungJahre === 1 ? "1 Jahr Erfahrung" : `${k.erfahrungJahre} Jahre Erfahrung`);
  if (k.deutschWort) teile.push(`Deutsch ${k.deutschWort}`);
  return teile;
}

/** Kasten „Ihr persönliches Angebot" wie die Angebotskarte im Portal. Tabellen und Inline-Stile (Outlook: eckig). */
function angebotKasten(brutto: number, eigen: Eigenanteil | null, bewertung: Kontext["bewertung"], unten = 14): string {
  const heim = eigen && HEIM_EIGENANTEIL > eigen.eigen ? HEIM_EIGENANTEIL - eigen.eigen : 0;
  const zuschuss = eigen
    ? `<p style="margin:8px 0 0;font-size:16px;font-weight:700;line-height:1.4;color:${F.green};">Nach Zuschüssen <span style="white-space:nowrap;">ca. ${euro(eigen.eigen)}&nbsp;€ im Monat</span></p>${heim
      ? `<p style="margin:2px 0 0;font-size:14.5px;line-height:1.45;color:${F.muted};">rund ${euro(heim)}&nbsp;€ weniger als im Pflegeheim</p>` : ""}`
    : "";
  const haken = `<span style="color:${F.green};font-weight:700;">&#10003;</span>`;
  const punkte = GARANTIE_PUNKTE.map((p, i) => `<tr><td width="22" style="width:22px;padding:${i ? 5 : 0}px 0 0;vertical-align:top;font-size:15px;line-height:1.4;">${haken}</td><td style="padding:${i ? 5 : 0}px 0 0;font-size:15px;line-height:1.4;color:${F.greenDeep};">${i === 0
    ? `<a href="${BESTPREIS_URL}" target="_blank" style="color:${F.greenDeep};text-decoration:none;">${p}</a>` : p}</td></tr>`).join("");
  const spalte = (gross: string, klein: string, rand: boolean) =>
    `<td valign="top" style="padding:0 ${rand ? 0 : 8}px 0 0;"><p style="margin:0;font-size:15px;font-weight:700;line-height:1.35;color:${F.ink};white-space:nowrap;">${gross}</p><p style="margin:1px 0 0;font-size:12.5px;line-height:1.35;color:${F.muted};white-space:nowrap;">${klein}</p></td>`;
  const sterne = bewertung
    ? spalte(`${esc(bewertung.schnitt)} <span style="color:${GOLD};font-size:12px;letter-spacing:1px;">&#9733;&#9733;&#9733;&#9733;&#9733;</span>`, `${bewertung.anzahl} Bewertungen`, false)
    : "";
  return `
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="margin:0 0 ${unten}px;border:1px solid ${F.line};border-radius:18px;background:#ffffff;border-collapse:separate;">
      <tr><td style="padding:16px 16px 14px;">
        <p style="margin:0;font-size:14.5px;line-height:1.4;color:${F.muted};">${ANGEBOT_TITEL}</p>
        <p style="margin:2px 0 0;line-height:1.15;"><span style="font-size:32px;font-weight:800;letter-spacing:-.01em;color:${F.ink};">${euro(brutto)}&nbsp;€</span><span style="font-size:16px;color:${F.muted};">&nbsp;/ Monat</span></p>
        ${zuschuss}
        <table width="100%" cellpadding="0" cellspacing="0" role="presentation" bgcolor="${F.mint}" style="margin:14px 0 0;background-color:${F.mint};border-radius:14px;border-collapse:separate;">
          <tr><td style="padding:12px 14px;"><table cellpadding="0" cellspacing="0" role="presentation">${punkte}</table></td></tr>
        </table>
        <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="margin:14px 0 0;border-top:1px solid ${F.line};">
          <tr><td style="padding:12px 0 0;"><table width="100%" cellpadding="0" cellspacing="0" role="presentation"><tr>
            ${sterne}${spalte("20 Jahre", "Erfahrung", false)}${spalte("6× in Folge", "Testsieger", true)}
          </tr></table></td></tr>
        </table>
      </td></tr>
    </table>`;
}

/** Foto als Hochformat-Rechteck wie im Portal (Registry #195, vorher rund 56 px), sonst Initialen auf Taupe. In der
 *  Angebotsmail das kleine Maß (56 × 72 px, ab 390 px Breite 72 × 93 px), weil rechts Preis und „Ansehen“ stehen. */
function kraftFoto(k: AngebotKraft): string {
  return mKraftFoto(k.cid ? `cid:${k.cid}` : null, k.vorname, KRAFT_FOTO_MAIL_KLEIN);
}

/** Karte „Passende Pflegekräfte" mit Zeilen wie im Portal: Foto, Vorname und Alter, Erfahrung, Deutsch, rechts Preis und
 *  „Ansehen“ (öffnet im Portal das Profil dieser Pflegekraft, `cg=`). In der Mail „Ansehen“ statt „Einladen“ (Martin 08.11.:
 *  „ob Einladen nicht immer verwirrend ist, vor allen Dingen in so einer Mail … weil die das noch gar nicht verstehen, was
 *  Einladen bedeutet“; der Tipp lädt auch niemanden ein, er öffnet das Profil). Darunter der Textlink „Alle Pflegekräfte
 *  anzeigen“ (Martin: „damit es nach mehr klingt“) zur Liste im Portal. */
function kraefteKarte(kraefte: AngebotKraft[], brutto: number, profil: (k: AngebotKraft) => string, alle: string, unten = 18): string {
  const zeilen = kraefte.map((k) => {
    const link = profil(k);
    const alter = k.alter ? `<span style="font-weight:400;color:${F.muted};">, ${k.alter}</span>` : "";
    const fakten = kraftFakten(k).map((t) => `<p style="margin:1px 0 0;font-size:13.5px;line-height:1.4;color:${F.muted};">${t}</p>`).join("");
    const preis = brutto ? `<p style="margin:0 0 6px;font-size:15px;font-weight:700;line-height:1.3;color:${F.ink};white-space:nowrap;">${euro(brutto)}&nbsp;€</p>` : "";
    return `<tr><td style="border-top:1px solid ${F.line};padding:12px 0;">
      <table width="100%" cellpadding="0" cellspacing="0" role="presentation"><tr>
        <td class="pk-foto-klein-zelle" width="${KRAFT_FOTO_MAIL_KLEIN.breite}" valign="middle" style="width:${KRAFT_FOTO_MAIL_KLEIN.breite}px;"><a href="${link}" target="_blank" style="text-decoration:none;">${kraftFoto(k)}</a></td>
        <td valign="middle" style="padding:0 8px 0 12px;"><a href="${link}" target="_blank" style="text-decoration:none;">
          <p style="margin:0;font-size:16.5px;font-weight:700;line-height:1.3;color:${F.ink};"><span style="text-decoration:underline;text-decoration-color:${F.chip};">${esc(k.vorname)}</span>${alter}</p>${fakten}</a></td>
        <td valign="middle" align="right" style="white-space:nowrap;">${preis}<table role="presentation" cellpadding="0" cellspacing="0" align="right"><tr><td align="center" style="border:1.5px solid ${F.green};border-radius:10px;padding:7px 14px;"><a href="${link}" target="_blank" style="color:${F.greenDeep};font-size:14px;font-weight:700;text-decoration:none;white-space:nowrap;">Ansehen</a></td></tr></table></td>
      </tr></table>
    </td></tr>`;
  }).join("");
  return `
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="margin:0 0 ${unten}px;border:1px solid ${F.line};border-radius:18px;background:#ffffff;border-collapse:separate;">
      <tr><td style="padding:14px 16px 2px;">
        <p style="margin:0 0 10px;font-size:16px;font-weight:700;line-height:1.4;color:${F.ink};">Passende Pflegekräfte <span style="display:inline-block;margin-left:4px;padding:0 8px;border-radius:999px;background:${F.grau};font-size:13px;font-weight:700;color:${F.muted};">${kraefte.length}</span></p>
        <table width="100%" cellpadding="0" cellspacing="0" role="presentation">${zeilen}
          <tr><td style="border-top:1px solid ${F.line};padding:12px 0 14px;"><a href="${alle}" target="_blank" style="color:${F.taupeInk};font-size:15px;font-weight:700;text-decoration:none;">${ALLE_KRAEFTE}&nbsp;&rsaquo;</a></td></tr>
        </table>
      </td></tr>
    </table>`;
}

/** Hauptknopf: „Angebot & Pflegekräfte anzeigen →", eine Zeile (Registry #165, Martin 14.11.2026: „beim Mail-Button ohne dieses
 *  kostenfrei und unverbindlich“; bis dahin darunter „100% kostenfrei & unverbindlich"). Innenabstand 15 px, damit der Knopf
 *  ohne die zweite Zeile nicht flacher als 48 px wird. */
function knopfPortal(url: string, unten = 22): string {
  return `
    <table width="100%" role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 ${unten}px;border-collapse:separate;">
      <tr><td align="center" bgcolor="${F.coral}" style="background-color:${F.coral};border-radius:12px;padding:15px 16px;">
        <a href="${url}" target="_blank" style="display:block;color:#ffffff;text-decoration:none;text-align:center;">
          <span style="display:block;font-size:17px;font-weight:700;line-height:1.3;">${esc(KNOPF_TITEL)}&nbsp;&rarr;</span>
        </a>
      </td></tr>
    </table>`;
}

const kontaktLink = (href: string, t: string) => `<a href="${href}" style="color:${F.taupeInk};font-weight:700;text-decoration:none;white-space:nowrap;">${t}</a>`;

export function angebotMail(k: Kontext, a: AngebotEingabe): KundenMail {
  const kalk = a.kalkulation ?? {};
  const brutto = typeof kalk.bruttopreis === "number" && kalk.bruttopreis > 0 ? kalk.bruttopreis : 0;
  const eigen = brutto ? eigenanteilAus(kalk) : null;
  const n = a.empfehlung ? Math.max(1, Math.min(5, a.empfehlung.sichtbar || 1)) : 0;
  const kraefte = (a.empfehlung?.kraefte ?? []).slice(0, ANGEBOT_KRAEFTE_MAX);
  // Der Hauptknopf führt oben ins Portal (Angebot und Pflegekräfte), die Zeilen zu den Pflegekräften.
  const start = k.portal({ m: "eb" });
  const zuKraeften = k.portal({ m: "eb", goto: "matches" });
  const zumProfil = (x: AngebotKraft) => k.portal({ cg: String(x.caregiverId), m: "eb" });

  // Eingekaufte Leads nennen das Portal (herkunft.ts), erneute Anfragen den angepassten Stand.
  const einstieg = a.herkunft
    ? `vielen Dank für Ihre Anfrage über ${mb(esc(a.herkunft))}. Hier ist Ihr Angebot zur 24-Stunden-Betreuung.`
    : a.resubmit
    ? "vielen Dank für Ihre erneute Anfrage. Ich habe Ihre Angaben übernommen und Ihr Angebot angepasst."
    : "vielen Dank für Ihre Anfrage. Hier ist Ihr Angebot zur 24-Stunden-Betreuung.";
  /* Eingekaufte Leads: woher die Angaben stammen und ob wir Lücken mit dem teureren Wert gefüllt haben (Bedingungen wie
     bis #148 in index.ts: jede `herkunft`, Färbung nach `angenommene_felder`). Rechner-Leads haben keine Herkunft. */
  const hinweis = a.herkunft ? portalAngabenHinweisText(a.herkunft, portalAngabenAngenommen(a.angenommeneFelder)) : null;

  /* Vorschau (Vorschlag 08.10.2026): Preis, Kündbarkeit und der nächste Schritt; der Betreff nennt schon die Pflegekräfte. */
  const vorschau = brutto
    ? `${euro(brutto)} € im Monat, täglich kündbar${n === 0 ? ", ohne Vermittlungsgebühr."
      : `. ${n === 1 ? "Eine passende Pflegekraft ist" : `${zahlwort(n, true)} passende Pflegekräfte sind`} für Sie ausgewählt.`}`
    : "Ihr persönliches Angebot zur 24-Stunden-Betreuung.";

  const html = `${mVorschau(vorschau)}
    ${gruss(k)}
    ${mp(einstieg, 16)}
    ${brutto ? angebotKasten(brutto, eigen, k.bewertung, hinweis ? 10 : 14) : ""}
    ${hinweis ? mKlein(esc(hinweis), 16) : ""}
    ${kraefte.length ? kraefteKarte(kraefte, brutto, zumProfil, zuKraeften) : ""}
    ${mp(PORTAL_ERKLAERUNG, 14)}
    ${knopfPortal(start)}
    <p style="margin:0 0 14px;font-size:16px;line-height:1.55;color:${F.text};">Viele Grüße<br><strong style="color:${F.ink};">Marta Kapcio</strong><br><span style="font-size:14.5px;color:${F.muted};">Pflegeberaterin bei Primundus</span></p>
    ${mKlein(`Fragen? ${kontaktLink(TELEFON_HREF, TELEFON_TEXT)}, täglich <span style="white-space:nowrap;">8–20&nbsp;Uhr</span>, auch per ${kontaktLink(WHATSAPP_HREF, "WhatsApp")}.`, 0)}`;

  const heim = eigen && HEIM_EIGENANTEIL > eigen.eigen ? HEIM_EIGENANTEIL - eigen.eigen : 0;
  const kasten = brutto
    ? `${ANGEBOT_TITEL.toUpperCase()}
${euro(brutto)} € / Monat
${eigen ? `Nach Zuschüssen ca. ${euro(eigen.eigen)} € im Monat\n${heim ? `rund ${euro(heim)} € weniger als im Pflegeheim\n` : ""}` : ""}${GARANTIE_PUNKTE.map((p, i) => `✓ ${p}${i === 0 ? `: ${BESTPREIS_URL}` : ""}`).join("\n")}
${k.bewertung ? `★★★★★ ${k.bewertung.schnitt} · ${k.bewertung.anzahl} Bewertungen · ` : ""}20 Jahre Erfahrung · 6× in Folge Testsieger

`
    : "";
  const kraefteText = kraefte.length
    ? `PASSENDE PFLEGEKRÄFTE (${kraefte.length})
${kraefte.map((x) => `- ${x.vorname}${x.alter ? `, ${x.alter}` : ""}${kraftFakten(x).length ? ` · ${kraftFakten(x).join(" · ")}` : ""}${brutto ? ` · ${euro(brutto)} €` : ""} · Ansehen: ${zumProfil(x)}`).join("\n")}
${ALLE_KRAEFTE}: ${zuKraeften}

`
    : "";
  const text = `${k.anrede},

${klartext(einstieg)}

${kasten}${hinweis ? `${hinweis}\n\n` : ""}${kraefteText}${PORTAL_ERKLAERUNG}

${KNOPF_TITEL}: ${start}

Viele Grüße
Marta Kapcio
Pflegeberaterin bei Primundus

Fragen? 089 200 000 830, täglich 8–20 Uhr, auch per WhatsApp (${WHATSAPP_HREF}).

Primundus Deutschland | www.primundus.de`;

  /* Betreff (Vorschlag 08.10.2026): nennt, was in der Mail steckt — Angebot UND Pflegekräfte. Ohne „– Primundus", der
     Absender heißt schon „Primundus 24h-Pflege". Eingekaufte Anfragen behalten ihren Betreff. */
  const betreff = a.herkunft
    ? a.portalBetreff
    : n === 0
    ? (a.resubmit ? "Ihr aktualisiertes Angebot zur 24-Stunden-Betreuung – Primundus" : "Ihr Angebot zur 24-Stunden-Betreuung – Primundus")
    : `${a.resubmit ? "Ihr aktualisiertes Angebot" : "Ihr Angebot"} und ${n === 1 ? "eine passende Pflegekraft" : `${n} passende Pflegekräfte`}`;
  return { betreff, vorschau, html, text };
}

// ── 02–06 Die fünf Mails vor dem Profil (Kette nach der Angebotsmail) ──────
// Fassung 3, Martin 10.12.2026 („MACH“, Registry #198). Der Wortlaut folgt dem Portal
// (src/components/portal/EinstiegMinimal.tsx): Titel der Liste, Zeile darüber und der grüne Knopf
// „Pflegesituation vervollständigen“ stehen hier wortgleich (src/__tests__/mails/mailsVorProfil.test.ts
// prüft den Gleichlauf). Seit Registry #218 (28.12.2026) gilt das auch für den Abschnitt „So finden Sie die
// richtige Pflegekraft“ in Mail 1 (vorher „Ihre Angaben sind noch unvollständig“).
// Ohne Druck (Martin 09.12.2026): keine Frist, keine Verfügbarkeit einzelner Pflegekräfte, kein
// „es fehlen nur 2 Minuten“. Jede Mail sagt in den ersten Zeilen, wer schreibt und worum es geht
// (24-Stunden-Pflege, Angebot von Primundus). „Angebot erhalten“ statt „angefragt“, damit der Satz
// auch für Anfragen über Vergleichsportale stimmt. Mail 4 fragt mit den drei Antwortknöpfen nach,
// Mail 5 dankt und schließt ab.

/** Wortgleich zu LISTE_TITEL / LISTE_ZEILE / LISTE_HINWEIS_TITEL / LISTE_KNOPF im Portal. `hinweis` = LISTE_HINWEIS mit der
 *  Dauer im Text statt „kurz“: In der Mail steht unter dem Knopf das Telefon und nicht „ca. 2 Minuten“. */
export const VOR_PROFIL = {
  listeTitel: "Ihre Pflegekräfte-Auswahl",
  listeZeile: "Diese Pflegekräfte sind verfügbar und passen zu Ihrer Anfrage",
  hinweisTitel: "So finden Sie die richtige Pflegekraft",
  hinweis: "Vervollständigen Sie Ihre Angaben, damit die Pflegekräfte verstehen, worauf es bei Ihnen ankommt. Das dauert ca. 2 Minuten. Dann laden Sie Ihre Favoriten ein, und alle anderen passenden Pflegekräfte können sich bewerben.",
  knopf: "Pflegesituation vervollständigen",
} as const;

/** „Dienstag“ = Wochentag der Angebotsmail, für „am Dienstag haben Sie … erhalten“. Null, wenn der
 *  Zeitpunkt fehlt, heute ist oder mehr als sechs Tage zurückliegt: Dann wäre der Wochentag falsch
 *  oder mehrdeutig, und der Satz kommt ohne ihn aus. */
export function angebotsTag(angebotMs: number | null | undefined, jetztMs: number = Date.now()): string | null {
  if (angebotMs == null || !Number.isFinite(angebotMs)) return null;
  const tage = (jetztMs - angebotMs) / 86_400_000;
  if (tage < 0 || tage > 6) return null;
  if (BERLIN_TAG.format(new Date(angebotMs)) === BERLIN_TAG.format(new Date(jetztMs))) return null;
  return wochentagBerlin(angebotMs);
}

// ── 02 Nudge 1 (profil_nudge_1, +4 h): Ihre Pflegekräfte-Auswahl ───────────

export type FuenfListe = { html: string; text: string; vornamen: string[] };

/** Ersatzwert aus empfehlung.ts, wenn einer Kraft der Vorname fehlt. Kein Name für den Betreff. */
const OHNE_VORNAME = "Ihre Pflegekraft";

/** „Maria, Ewa und drei weitere“ (wie die Liste darunter); leer ohne Namen. Gleiche Vornamen
 *  stehen nur einmal da („Anna, Ewa und drei weitere“, nie „Anna, Anna und …“), Kräfte ohne
 *  Vornamen zählen nur bei „weitere“ mit. */
function namenKurz(vornamen: string[]): string {
  const n = vornamen.length;
  const [a, b] = [...new Set(vornamen.map((v) => v.trim()).filter((v) => v && v !== OHNE_VORNAME))];
  if (a === undefined) return "";
  const weitere = (rest: number) => (rest === 1 ? "eine weitere" : `${zahlwort(rest)} weitere`);
  if (b === undefined) return n === 1 ? a : `${a} und ${weitere(n - 1)}`;
  return n === 2 ? `${a} und ${b}` : `${a}, ${b} und ${weitere(n - 2)}`;
}

export function nudge1Betreff(vornamen: string[]): string {
  const namen = namenKurz(vornamen);
  return namen
    ? `${VOR_PROFIL.listeTitel}: ${namen}`
    : "Ihre Angaben zur 24-Stunden-Pflege sind noch unvollständig";
}

export const NUDGE1_VORSCHAU = "Beschreiben Sie kurz die Pflegesituation, dann können sich Pflegekräfte für Ihre 24-Stunden-Pflege bei Ihnen bewerben.";

export function nudge1Mail(k: Kontext, liste: FuenfListe | null): KundenMail {
  const vornamen = liste?.vornamen ?? [];
  const n = vornamen.length;
  const url = k.portal({ goto: "anfragen", m: "pn1" });
  const erhalten = "Sie haben von Primundus Ihr Angebot zur 24-Stunden-Pflege erhalten.";
  const einstieg = n === 0 ? erhalten
    : n === 1 ? `${erhalten} Diese Pflegekraft ist verfügbar und passt zu Ihrer Anfrage:`
    : `${erhalten} ${VOR_PROFIL.listeZeile}:`;
  const danach = "Jede Bewerbung bekommen Sie per E-Mail, mit Anreisedatum und Preis. Ein Vertrag entsteht erst, wenn Sie zusagen.";
  const html = `${mVorschau(NUDGE1_VORSCHAU)}
    ${gruss(k)}
    ${n ? `${mp(einstieg, 4)}${liste!.html}` : mp(einstieg)}
    <p style="margin:0 0 6px;font-size:16px;font-weight:700;line-height:1.4;color:${F.ink};">${VOR_PROFIL.hinweisTitel}</p>
    ${mp(VOR_PROFIL.hinweis.replace("ca. 2 Minuten", "ca.&nbsp;2&nbsp;Minuten"), 12)}
    ${mp(danach, 20)}
    ${mKnopfGruen(url, VOR_PROFIL.knopf, 0, 14)}
    ${mKontakt()}
    ${k.marta}`;
  const text = `${k.anrede},

${einstieg}

${n ? `${liste!.text}\n\n` : ""}${VOR_PROFIL.hinweisTitel}
${VOR_PROFIL.hinweis}

${danach}

${VOR_PROFIL.knopf}: ${url}

${KONTAKT_TEXT}

${MARTA_TEXT}`;
  return { betreff: nudge1Betreff(vornamen), vorschau: NUDGE1_VORSCHAU, html, text };
}

// ── 03 Nudge 2 (profil_nudge_2, +28 h): Hilfe am Telefon ───────────────────

export function nudge2Mail(k: Kontext, angebotMs: number | null = null, jetztMs: number = Date.now()): KundenMail {
  const url = k.portal({ goto: "anfragen", m: "pn2" });
  const tag = angebotsTag(angebotMs, jetztMs);
  const vorschau = "Am Telefon gehe ich die Fragen zu Ihrer 24-Stunden-Pflege mit Ihnen durch und trage alles für Sie ein.";
  const tel = `<a href="${TELEFON_HREF}" style="color:${F.taupeInk};font-weight:700;text-decoration:none;">${TELEFON_TEXT}</a>`;
  const wa = `<a href="${WHATSAPP_HREF}" style="color:${F.taupeInk};font-weight:700;text-decoration:none;">WhatsApp</a>`;
  const a1 = `ich bin Marta Kapcio, Pflegeberaterin bei Primundus. ${tag ? `Am ${tag} haben Sie` : "Sie haben"} von uns Ihr Angebot zur 24-Stunden-Pflege erhalten.`;
  const a2 = "Bevor sich Pflegekräfte bei Ihnen bewerben können, brauche ich noch ein paar Angaben zur Pflegesituation. Einiges ist aus Ihren bisherigen Angaben schon übernommen. Den Rest gehe ich am Telefon mit Ihnen durch und trage alles für Sie ein.";
  const a3 = (t: string, w: string) => `Rufen Sie mich an unter ${t}, täglich von 8 bis 20 Uhr, oder schreiben Sie mir per ${w}, wann es Ihnen passt.`;
  const a4 = "Selbst eintragen können Sie die Angaben hier:";
  const html = `${mVorschau(vorschau)}
    ${gruss(k)}
    ${mp(a1)}
    ${mp(a2)}
    ${mp(a3(tel, wa))}
    ${mp(a4, 14)}
    ${mKnopfGruen(url, VOR_PROFIL.knopf, 0, 24)}
    ${k.marta}`;
  const text = `${k.anrede},

${a1}

${a2}

${a3("089 200 000 830", "WhatsApp (https://wa.me/4989200000830)")}

${a4}
${VOR_PROFIL.knopf}: ${url}

${MARTA_TEXT}`;
  return { betreff: "Soll ich die Angaben zur Pflege für Sie eintragen?", vorschau, html, text };
}

// ── 04 Unverbindlich (warum_primundus, +48 h) ─────────────────────────────
// Bis 10.12.2026 „Vier Dinge, die Primundus anders macht“ (vier Punkte mit Beschreibung,
// Bestpreis-Link, Heimvergleich). Jetzt drei Zeilen aus dem Portal („So geht es weiter“,
// Fragen und Antworten): Sie sagen, dass eine Bewerbung zu nichts verpflichtet.

export const UNVERBINDLICH_HAKEN: readonly string[] = [
  "Bewerbungen sind für Sie kostenfrei und unverbindlich",
  "Sie wählen in Ruhe aus, erst danach schließen Sie den Vertrag",
  "Danach können Sie täglich kündigen, ohne Mindestlaufzeit",
];

export function unverbindlichMail(k: Kontext, angebotMs: number | null = null, jetztMs: number = Date.now()): KundenMail {
  const url = k.portal({ goto: "anfragen", m: "wp" });
  const tag = angebotsTag(angebotMs, jetztMs);
  const vorschau = "Für Ihre 24-Stunden-Pflege sehen Sie zuerst, wer sich bewirbt, und wählen in Ruhe aus. Das kostet Sie nichts.";
  const einstieg = `das Angebot zur 24-Stunden-Pflege, das Sie ${tag ? `am ${tag} ` : ""}von Primundus erhalten haben, verpflichtet Sie zu nichts. Das bleibt auch so, wenn sich Pflegekräfte bei Ihnen bewerben:`;
  const schluss = "Wenn Sie sehen möchten, wer sich bewirbt, beschreiben Sie kurz die Pflegesituation, also wer betreut wird und wo. Passende Pflegekräfte bewerben sich dann bei Ihnen, mit Profil, Erfahrung und Anreisedatum.";
  const haken = (t: string, unten: number) => `
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="margin:0 0 ${unten}px;"><tr>
      <td style="vertical-align:top;width:40px;padding:0 12px 0 0;">
        <table cellpadding="0" cellspacing="0" role="presentation"><tr><td width="28" height="28" align="center" valign="middle" style="background-color:${F.mint};color:${F.greenDeep};width:28px;height:28px;border-radius:14px;font-size:14px;font-weight:800;line-height:28px;text-align:center;">&#10003;</td></tr></table>
      </td>
      <td style="vertical-align:middle;padding:2px 0 0;">
        <p style="margin:0;font-size:16.5px;font-weight:800;line-height:1.35;color:${F.ink};">${t}</p>
      </td>
    </tr></table>`;
  const html = `${mVorschau(vorschau)}
    ${gruss(k)}
    ${mp(einstieg, 18)}
    ${UNVERBINDLICH_HAKEN.map((t, i) => haken(t, i === UNVERBINDLICH_HAKEN.length - 1 ? 20 : 12)).join("")}
    ${mp(schluss, 22)}
    ${mKnopfGruen(url, VOR_PROFIL.knopf, 0, 14)}
    ${mKontakt()}
    ${k.marta}`;
  const text = `${k.anrede},

${einstieg}

${UNVERBINDLICH_HAKEN.map((t) => `✓ ${t}`).join("\n")}

${schluss}

${VOR_PROFIL.knopf}: ${url}

${KONTAKT_TEXT}

${MARTA_TEXT}`;
  return { betreff: "Unverbindlich, bis Sie einer Pflegekraft zusagen", vorschau, html, text };
}

// ── 05 Nachfrage (nachfass_2, +72 h): die drei Antwortknöpfe ───────────────

/** Ziel eines Antwortknopfs: mit Token → /rueckmeldung, ohne → Mail an info@ (Lead-Ref im Betreff). */
function antwortLinks(k: Kontext, leadRef: string, mail: "nf2" | "nf3") {
  const mailto = (betreff: string, satz: string) =>
    `mailto:info@primundus.de?subject=${encodeURIComponent(`${betreff} — ${leadRef}`)}&body=${encodeURIComponent(`Guten Tag Frau Kapcio,\n\n${satz}\n`)}`;
  return {
    ja: k.token ? rueckmeldungLink(k.site, k.token, "interesse", mail) : mailto("Habe noch Interesse", "ich habe noch Interesse, bitte melden Sie sich bei mir."),
    spaeter: k.token ? rueckmeldungLink(k.site, k.token, "aktuell-nicht", mail) : mailto("Aktuell nicht — vielleicht später", "aktuell brauche ich noch keine Pflegekraft, vielleicht später."),
    nein: k.token ? rueckmeldungLink(k.site, k.token, "nicht-relevant", mail) : mailto("Nicht mehr relevant", "das Thema ist für mich nicht mehr relevant."),
    oeffnen: k.token ? rueckmeldungLink(k.site, k.token, "interesse", mail) : mailto("Anfrage wieder öffnen", "bitte öffnen Sie meine Anfrage wieder. Ich suche weiter eine Pflegekraft."),
  };
}

/** Die Nachfrage: Sucht der Kunde noch? Drei Antworten mit je einem Klick (bis 10.12.2026 in Mail 5).
 *  Kein Knopf ins Formular: Hier zählt nur die Antwort. */
export function nachfass2Mail(k: Kontext, leadRef: string, angebotMs: number | null = null, jetztMs: number = Date.now()): KundenMail {
  const l = antwortLinks(k, leadRef, "nf2");
  const tag = angebotsTag(angebotMs, jetztMs);
  const geschickt = (von: string) => `${tag ? `am ${tag} habe ich` : "ich habe"} Ihnen das Angebot zur 24-Stunden-Pflege${von} geschickt.`;
  const gross = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const vorschau = `${gross(geschickt(""))} Antworten Sie mir mit einem Klick, auch mit Nein.`;
  const satz = `${geschickt(" von Primundus")} Heute frage ich nach, ob es für Sie noch aktuell ist.`;
  const titel = "Suchen Sie noch eine Pflegekraft?";
  const klick = "Ein Klick genügt. Auch ein Nein hilft mir weiter.";
  const frage = mKarte(`
    ${mEyebrow("Ihre Rückmeldung")}
    ${mTitel(titel, 8)}
    ${mp(klick, 16)}
    ${mKnopf(l.ja, RUECKMELDUNG_KNOEPFE.interesse, 0, 10)}
    ${mKnopfHell(l.spaeter, RUECKMELDUNG_KNOEPFE["aktuell-nicht"])}
    ${mKnopfHell(l.nein, RUECKMELDUNG_KNOEPFE["nicht-relevant"], 0)}`, { rand: "#D8CDBD" });
  const html = `${mVorschau(vorschau)}
    ${gruss(k)}
    ${mp(satz, 20)}
    ${frage}
    ${mKontakt()}
    ${k.marta}`;
  const text = `${k.anrede},

${satz}

${titel} ${klick}

${RUECKMELDUNG_KNOEPFE.interesse}:
${l.ja}

${RUECKMELDUNG_KNOEPFE["aktuell-nicht"]}:
${l.spaeter}

${RUECKMELDUNG_KNOEPFE["nicht-relevant"]}:
${l.nein}

${KONTAKT_TEXT}

${MARTA_TEXT}`;
  return { betreff: "Suchen Sie noch eine Pflegekraft für zu Hause?", vorschau, html, text };
}

// ── 06 Dank und Abschluss (nachfass_3, +120 h, letzte Mail) ────────────────

/** Knopf der Abschluss-Mail. Führt auf /rueckmeldung (Stand „interesse“, Herkunft nf3). */
export const KNOPF_WIEDER_OEFFNEN = "Anfrage wieder öffnen";

/** Dank, Abschluss, ein Knopf. Danach kommt keine Erinnerung mehr (KETTE_NACH_MAIL1 endet hier).
 *  Die Anfrage bleibt im System offen, damit Bewerbungen weiter erkannt werden (detect-caregiver-events
 *  lässt geschlossene Anfragen aus); „abgeschlossen“ heißt: Die Kette ist zu Ende. */
export function nachfass3Mail(k: Kontext, leadRef: string): KundenMail {
  const l = antwortLinks(k, leadRef, "nf3");
  const vorschau = "Bei Primundus schließe ich Ihre Anfrage zur 24-Stunden-Pflege nun ab. Sie bekommen von mir keine Erinnerungen mehr.";
  const dank = "vielen Dank für Ihre Anfrage zur 24-Stunden-Pflege. Ich schließe sie bei Primundus nun ab und schicke Ihnen keine weiteren Erinnerungen. Ich wünsche Ihnen alles Gute.";
  const zurueck = "Wenn Sie weiter eine Pflegekraft suchen, können Sie Ihre Anfrage hier wieder öffnen:";
  const html = `${mVorschau(vorschau)}
    ${gruss(k)}
    ${mp(dank)}
    ${mp(zurueck, 14)}
    ${mKnopf(l.oeffnen, KNOPF_WIEDER_OEFFNEN, 0, 14)}
    ${mKontakt()}
    ${k.marta}`;
  const text = `${k.anrede},

${dank}

${zurueck}
${KNOPF_WIEDER_OEFFNEN}: ${l.oeffnen}

${KONTAKT_TEXT}

${MARTA_TEXT}`;
  return { betreff: "Zum Abschluss: Danke für Ihre Anfrage", vorschau, html, text };
}

// ── 08 Stand nach 2 Tagen (suche_stand_2tage, neu) ────────────────────────

export function sucheStandMail(k: Kontext): KundenMail {
  const url = k.portal({ goto: "matches", m: "st2" });
  const vorschau = "Zwei Wege, mit denen Sie schneller eine Bewerbung bekommen.";
  const wege = [
    { titel: "Pflegekräfte selbst einladen", text: "Laden Sie im Portal ein, wer Ihnen gefällt. Die Pflegekraft meldet sich meist innerhalb von 1–2 Tagen." },
    { titel: "Mit mir sprechen", text: "Wir schauen gemeinsam auf Startdatum und Anforderungen. So finde ich oft schneller jemanden." },
  ];
  const html = `${mVorschau(vorschau)}
    ${gruss(k)}
    ${mp("Ihre Suche läuft seit zwei Tagen, eine Bewerbung ist noch nicht da. Zwei Dinge beschleunigen das:", 20)}
    ${mKarte(mSchritte(wege))}
    ${mKnopf(url, "Pflegekräfte einladen", 0, 14)}
    ${mKontakt()}
    ${k.marta}`;
  const text = `${k.anrede},

Ihre Suche läuft seit zwei Tagen, eine Bewerbung ist noch nicht da. Zwei Dinge beschleunigen das:

${wege.map((w, i) => `${i + 1}. ${w.titel}: ${w.text}`).join("\n")}

Pflegekräfte einladen: ${url}

${KONTAKT_TEXT}

${MARTA_TEXT}`;
  return { betreff: "Noch keine Bewerbung? So geht es schneller", vorschau, html, text };
}

// ── 09 Neue Pflegekräfte (neue_pflegekraefte_verfuegbar) ──────────────────

export function neuePflegekraefteMail(k: Kontext): KundenMail {
  const url = k.portal({ goto: "matches", m: "npk" });
  const vorschau = "Laden Sie ein, wer Ihnen gefällt. Jede Bewerbung kommt per E-Mail.";
  const satz = "ich habe weitere Pflegekräfte gefunden, die zu Ihrer Anfrage passen. Laden Sie ein, wer Ihnen gefällt. Jede Bewerbung bekommen Sie per E-Mail.";
  const html = `${mVorschau(vorschau)}
    ${gruss(k)}
    ${mp(satz, 22)}
    ${mKnopf(url, "Neue Pflegekräfte ansehen", 0, 14)}
    ${mKontakt()}
    ${k.marta}`;
  const text = `${k.anrede},

${satz}

Neue Pflegekräfte ansehen: ${url}

${KONTAKT_TEXT}

${MARTA_TEXT}`;
  return { betreff: "Neue passende Pflegekräfte für Sie", vorschau, html, text };
}

// ── 12–14 Erinnerungen an eine Bewerbung ──────────────────────────────────
// Seit Registry #197 (Martin 09.12.2026) ohne Reservierung, ohne Frist und ohne Countdown:
// „schnelle Antwort, um die Pflegekraft zu sichern“, nichts Negatives. Jede Stufe hat ihren
// eigenen Ton, kein Satz wiederholt sich. Die Zeitpunkte bleiben (erinnerungsplan.ts).

export type ErinnerungEingabe = {
  stufe: ErinnerungStufe;
  pk: PflegekraftDaten;
  angebot: BewerbungsAngebot;
  /** Link „Angebot prüfen" (öffnet die Bewerbung). */
  url: string;
  /** Eingang der Bewerbung (ms); null = unbekannt, dann ohne Wochentag. */
  eingangMs: number | null;
  /** Nur für Tests: „jetzt“ (ms). */
  jetztMs?: number;
};

const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const BERLIN_TAG = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" });

/** „1. Dezember“ aus dem Zeitraum der Bewerbung („01.12.2026 – 26.01.2027“ oder „ab 01.12.2026“).
 *  Nur wenn der Tag heute oder später liegt (Berliner Datum), sonst null: Die zweite Nachfrage
 *  fragt nach einem Termin, und ein vergangener wäre falsch. */
export function anreiseAusZeitraum(zeitraum: string | null | undefined, jetztMs: number = Date.now()): string | null {
  const m = /(\d{2})\.(\d{2})\.(\d{4})/.exec(zeitraum ?? "");
  if (!m) return null;
  const monat = Number(m[2]);
  if (monat < 1 || monat > 12) return null;
  if (`${m[3]}-${m[2]}-${m[1]}` < BERLIN_TAG.format(new Date(jetztMs))) return null;
  return `${Number(m[1])}. ${MONATE[monat - 1]}`;
}

/** Fakten der Pflegekraft für einen Fließtext: wie die Zeile der Karte („12 Jahre Erfahrung“,
 *  „Deutsch Gut“), die Deutsch-Stufe aber als Wort im Satz: „Deutsch gut“, „Deutsch mittel“,
 *  „Deutsch Grundkenntnisse“ (Wörter des Portals). */
const DEUTSCH_IM_SATZ: Record<string, string> = { Gut: "gut", Mittel: "mittel", Grund: "Grundkenntnisse" };
export function kraftFaktenImSatz(pk: Pick<PflegekraftDaten, "jahre" | "deutsch" | "alter">): string[] {
  const d = (pk.deutsch ?? "").trim();
  return mKraftFakten({ jahre: pk.jahre, alter: pk.alter, deutsch: null }).concat(DEUTSCH_IM_SATZ[d] ? [`Deutsch ${DEUTSCH_IM_SATZ[d]}`] : []);
}

/** „Montag“ in Berliner Zeit. */
export function wochentagBerlin(ms: number): string {
  return new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", weekday: "long" }).format(new Date(ms));
}

export function erinnerungMail(k: Kontext, e: ErinnerungEingabe): KundenMail {
  const vorname = e.pk.name.split(/\s+/)[0] || e.pk.name;
  const gen = genitiv(vorname);
  const voll = mb(esc(e.pk.name));
  const v = esc(vorname);
  const jetzt = e.jetztMs ?? Date.now();

  // satz = HTML (Name fett), die Textfassung entsteht daraus per klartext().
  let betreff: string, vorschau: string, satz: string, schluss: string;
  if (e.stufe === "1") {
    const fakten = kraftFaktenImSatz(e.pk);
    betreff = `Passt Pflegekraft ${vorname} zu Ihnen?`;
    vorschau = `${vorname}${e.pk.alter ? `, ${e.pk.alter},` : ""} hat sich für Ihre 24-Stunden-Pflege beworben${fakten.length ? `: ${fakten.join(", ")}.` : "."}`;
    satz = `die Bewerbung von ${voll} liegt in Ihrem Portal. Haben Sie ihr Angebot schon gesehen? Wenn ${v} passt, sagen Sie ihr zu. Auch ein Nein ist eine gute Antwort: Dann suche ich jemanden, der besser passt. ${v} freut sich über eine schnelle Antwort.`;
    schluss = `Fehlt Ihnen etwas für die Entscheidung? Schreiben Sie mir Ihre Frage, ich gebe sie an ${v} weiter.`;
  } else if (e.stufe === "2") {
    const an = anreiseAusZeitraum(e.angebot.zeitraum, jetzt);
    betreff = an ? `Soll Pflegekraft ${vorname} am ${an} zu Ihnen kommen?` : `Soll Pflegekraft ${vorname} zu Ihnen kommen?`;
    vorschau = `${e.pk.name} hat sich bei Ihnen beworben. Im Portal sagen Sie ihr zu oder ab.`;
    satz = `soll ${voll}${an ? ` ab ${an}` : ""} die Betreuung bei Ihnen übernehmen? Dann sagen Sie ihr im Portal zu. Mit Ihrer Zusage ist ${v} für Sie gebucht, und ich stimme die Anreise mit ihr ab. Passt sie nicht, klicken Sie auf Absagen, und ich suche weiter.`;
    schluss = "Möchten Sie vorher mit mir sprechen? Sie erreichen mich täglich von 8 bis 20 Uhr.";
  } else {
    betreff = `Pflegekraft ${vorname}: Kann ich bei der Entscheidung helfen?`;
    vorschau = `Vielleicht ist ${gen} Bewerbung im Alltag untergegangen. Möchten Sie, dass sie zu Ihnen kommt?`;
    satz = `${e.eingangMs != null ? `am ${wochentagBerlin(e.eingangMs)} hat sich ${voll}` : `${voll} hat sich`} für Ihre 24-Stunden-Pflege beworben. Vielleicht ist ihre Bewerbung im Alltag untergegangen. Möchten Sie, dass ${v} zu Ihnen kommt? Dann genügt Ihre Zusage im Portal. Sie bekommen von mir sofort die Bestätigung mit den nächsten Schritten.`;
    schluss = "Sind Sie noch unsicher? Antworten Sie kurz auf diese E-Mail oder rufen Sie mich an.";
  }

  const html = `${mVorschau(vorschau)}
    ${gruss(k)}
    ${mp(satz, 20)}
    ${mBewerbungsKarte(e.pk, e.angebot, e.url, null)}
    ${mp(schluss, 8)}
    ${mKontakt()}
    ${k.marta}`;
  const angebotZeilen = [
    e.angebot.tagessatz ? `Tagessatz: ${e.angebot.tagessatz} € / Tag` : "",
    e.angebot.zeitraum ? `Zeitraum: ${e.angebot.zeitraum}` : "",
    e.angebot.reisekosten != null ? `Reisekosten: ${e.angebot.reisekosten} € je Fahrt` : "",
  ].filter(Boolean).join("\n");
  const text = `${k.anrede},

${klartext(satz)}

NEUE BEWERBUNG
${pkText(e.pk)}
${angebotZeilen ? `${angebotZeilen}\n` : ""}Angebot prüfen: ${e.url}

${klartext(schluss)}

${KONTAKT_TEXT}

${MARTA_TEXT}`;
  return { betreff, vorschau, html, text };
}

// ── 16 Reservierung beendet (neu) ─────────────────────────────────────────
// ACHTUNG (Registry #197, Martin 09.12.2026: „wir reservieren keine 72 Stunden mehr“): Diese Mail
// geht nur nach der automatischen Absage raus (detect-caregiver-events, AUTO_REJECT_ENABLED; auf
// Prod aus, die Mail wurde nie verschickt). Ihr Wortlaut spricht noch von einer Reservierung.
// Vor dem Einschalten der automatischen Absage neu fassen und von Martin freigeben lassen.

/** Nach der automatischen Absage (72 h ohne Antwort). Mehrere Pflegekräfte → eine Mail. */
export function reservierungBeendetMail(k: Kontext, vornamen: string[]): KundenMail {
  const url = k.portal({ goto: "anfragen", m: "rb" });
  const namen = vornamen.filter(Boolean);
  const eine = namen.length <= 1;
  const v = namen[0] ?? "";
  const liste = namen.length <= 1 ? v : `${namen.slice(0, -1).join(", ")} und ${namen[namen.length - 1]}`;
  const vorschau = "Ihre Suche läuft weiter. Neue Bewerbungen bekommen Sie per E-Mail.";
  const s1 = eine
    ? `die Reservierung für ${v ? `${esc(genitiv(v))} Bewerbung` : "die Bewerbung"} ist abgelaufen. Ihre Suche läuft weiter: Neue Bewerbungen bekommen Sie wie gewohnt per E-Mail.`
    : `die Reservierungen für die Bewerbungen von ${esc(liste)} sind abgelaufen. Ihre Suche läuft weiter: Neue Bewerbungen bekommen Sie wie gewohnt per E-Mail.`;
  const s2 = eine
    ? `${v ? `Passte ${esc(v)} nicht?` : "Passte die Pflegekraft nicht?"} Sagen Sie mir kurz, woran es lag. Dann suche ich gezielter.`
    : "Passten die Pflegekräfte nicht? Sagen Sie mir kurz, woran es lag. Dann suche ich gezielter.";
  const html = `${mVorschau(vorschau)}
    ${gruss(k)}
    ${mp(s1)}
    ${mp(s2, 22)}
    ${mKnopf(url, "Stand Ihrer Suche ansehen", 0, 14)}
    ${mKontakt()}
    ${k.marta}`;
  const text = `${k.anrede},

${klartext(s1)}

${klartext(s2)}

Stand Ihrer Suche ansehen: ${url}

${KONTAKT_TEXT}

${MARTA_TEXT}`;
  const betreff = eine && v
    ? `${genitiv(v)} Reservierung ist abgelaufen – Ihre Suche läuft weiter`
    : "Reservierung abgelaufen – Ihre Suche läuft weiter";
  return { betreff, vorschau, html, text };
}

// ── Anreise (Registry #119) ───────────────────────────────────────────────
// Die Agentur hat die Anreise der Pflegekraft in mamamia eingetragen
// (detect-caregiver-events, Modus „anreise"). Wortlaut und Aufbau 1:1 nach der
// Vorlage mail-templates/20-anreise.html. Ändern sich Datum, Uhrzeit oder
// Verkehrsmittel, kommt dieselbe Mail als „Geänderte Anreisedaten".
// OHNE die Zeile „Hinweis" der Vorlage (Michał 09.10.): die Agenturen tragen dort
// Busunternehmen + polnische Disponenten-Nummer ein („Osobus +48 …") oder
// Arbeitsnotizen („Uhrzeitänderung / …") — nichts für den Kunden. Die Notiz
// liegt weiter in der Queue-Zeile (metadata.hinweis) für das Team.

/** Wörter für die drei Verkehrsmittel aus mamamia (ArrivalTypes, gemessen 2026-08-19).
 *  Unbekannte Werte erscheinen so, wie mamamia sie liefert — nichts geraten. */
export const VERKEHRSMITTEL: Record<string, string> = {
  "Minibus": "Minibus",
  "Sindbad": "Reisebus (Sindbad)",
  "Own transport": "Eigene Anreise",
};

/** „2026-10-12" → „Montag, 12.10.2026" (Wochentag aus dem Kalendertag, nicht aus einer Uhrzeit). */
export function anreiseDatum(iso: string): string {
  const [j, m, t] = iso.slice(0, 10).split("-").map(Number);
  const tag = new Intl.DateTimeFormat("de-DE", { weekday: "long", timeZone: "UTC" }).format(new Date(Date.UTC(j, m - 1, t)));
  return `${tag}, ${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
}

/** „14:00"/„18:00" → „14–18 Uhr", „14:30" bleibt, ohne Ende „ab 14 Uhr". */
export function anreiseZeit(von: string, bis: string | null): string {
  const u = (t: string) => (t.slice(3, 5) === "00" ? String(Number(t.slice(0, 2))) : `${Number(t.slice(0, 2))}:${t.slice(3, 5)}`);
  if (!bis) return `ab ${u(von)} Uhr`;
  if (bis === von) return `${u(von)} Uhr`;
  return `${u(von)}–${u(bis)} Uhr`;
}

export type AnreiseEingabe = {
  /** Vor- + Nachname aus mamamia. Die API maskiert den Nachnamen heute zum Initial („Ewa L.“). */
  name: string;
  fotoCid: string | null;
  /** YYYY-MM-DD */
  datum: string;
  /** HH:MM */
  von: string;
  bis: string | null;
  /** Rohwert aus mamamia */
  verkehrsmittel: string;
  strasse: string | null;
  plzOrt: string | null;
  geaendert: boolean;
};

export function anreiseMail(k: Kontext, a: AnreiseEingabe): KundenMail {
  const vorname = a.name.trim().split(/\s+/)[0] ?? "";
  const datum = anreiseDatum(a.datum);
  const zeit = anreiseZeit(a.von, a.bis);
  const mittel = VERKEHRSMITTEL[a.verkehrsmittel] ?? a.verkehrsmittel;
  const selbst = a.verkehrsmittel === "Own transport";
  const einleitung = a.geaendert
    ? "die Anreisedaten Ihrer Pflegekraft haben sich geändert. Nachfolgend finden Sie die aktuellen Anreisedaten:"
    : "wir haben die Anreise Ihrer Pflegekraft organisiert. Nachfolgend finden Sie die Anreisedaten:";
  const vorschau = `${a.geaendert ? "Geänderte Anreisedaten" : "Ihre Anreisedaten"}: ${datum}, ${zeit}.`;
  const adresse = [a.strasse, a.plzOrt].filter((x): x is string => !!x);
  const hierhin = a.strasse ? (selbst ? `Hierhin reist ${vorname} selbst an.` : `Hierhin wird ${vorname} gebracht.`) : "";

  const zeilen: [string, string][] = [];
  const foto = a.fotoCid
    ? `<td style="padding:0 10px 0 0;vertical-align:middle;"><!--[if mso]><img src="cid:${a.fotoCid}" alt="" width="36" style="display:block;border:0;" /><![endif]--><!--[if !mso]><!--><img src="cid:${a.fotoCid}" alt="" width="36" height="36" style="display:block;width:36px;height:36px;border-radius:18px;object-fit:cover;border:0;outline:none;" /><!--<![endif]--></td>`
    : "";
  zeilen.push(["Pflegekraft", `<table cellpadding="0" cellspacing="0" role="presentation"><tr>${foto}<td style="vertical-align:middle;font-size:15.5px;line-height:1.3;font-weight:700;color:${F.ink};">${esc(a.name)}</td></tr></table>`]);
  if (adresse.length > 0) {
    zeilen.push(["Adresse", adresse.map(esc).join("<br>") + (hierhin ? `<br><span style="font-weight:400;font-size:14px;color:${F.muted};">${esc(hierhin)}</span>` : "")]);
  }
  zeilen.push(["Verkehrsmittel", esc(mittel)]);
  zeilen.push(["Ankunft", `<span style="white-space:nowrap;">${esc(datum)},</span> <span style="white-space:nowrap;">${esc(zeit)}</span>`]);
  const rand = (i: number) => (i === 0 ? "" : "border-top:1px solid #EFEBE5;");
  const tabelle = `
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="margin:0 0 14px;border:1.5px solid ${F.line};border-radius:20px;background:#ffffff;border-collapse:separate;">
      <tr><td style="background:${F.shell};color:${F.taupeInk};border-radius:18px 18px 0 0;padding:12px 18px;font-size:15.5px;font-weight:800;line-height:1.3;">Ihre Anreisedaten</td></tr>
      <tr><td style="padding:4px 18px 4px;">
        <table width="100%" cellpadding="0" cellspacing="0" role="presentation">${zeilen.map(([l, w], i) => `
          <tr>
            <td width="112" style="width:112px;padding:12px 12px 12px 0;vertical-align:top;font-size:14.5px;line-height:1.45;color:${F.muted};${rand(i)}">${l}</td>
            <td style="padding:12px 0;vertical-align:top;font-size:15.5px;line-height:1.45;color:${F.ink};font-weight:700;overflow-wrap:anywhere;${rand(i)}">${w}</td>
          </tr>`).join("")}
        </table>
      </td></tr>
    </table>`;
  const melden = `Sollte etwas nicht stimmen, melden Sie sich bitte bei mir unter <a href="${TELEFON_HREF}" style="color:${F.taupeInk};font-weight:700;text-decoration:none;white-space:nowrap;">${TELEFON_TEXT}</a> (auch per WhatsApp) oder antworten Sie auf diese E-Mail. Ansonsten melde ich mich nach der Anreise bei Ihnen und frage nach, ob alles gut klappt.`;
  const start = `Ich wünsche Ihnen und ${esc(vorname)} einen guten Start.`;

  const html = `${mVorschau(vorschau)}
    ${gruss(k)}
    ${mp(einleitung, 22)}
    ${tabelle}
    <p style="font-size:16px;line-height:1.65;color:${F.text};margin:8px 0 14px;">${melden}</p>
    ${mp(start, 0)}
    ${k.marta}`;

  const textZeilen = [
    `Pflegekraft: ${a.name}`,
    ...(adresse.length > 0 ? [`Adresse: ${adresse.join(", ")}${hierhin ? ` (${hierhin})` : ""}`] : []),
    `Verkehrsmittel: ${mittel}`,
    `Ankunft: ${datum}, ${zeit}`,
  ];
  const text = `${k.anrede},

${einleitung}

Ihre Anreisedaten
${textZeilen.join("\n")}

${klartext(melden)}

Ich wünsche Ihnen und ${vorname} einen guten Start.

${MARTA_TEXT}`;

  return {
    betreff: `${a.geaendert ? "Geänderte Anreisedaten" : "Anreisedaten"} Ihrer Pflegekraft – ${datum}`,
    vorschau,
    html,
    text,
  };
}

// ── Absage nach der Buchung (Registry #221) ───────────────────────────────
// Die gebuchte Pflegekraft kommt nicht, der Job ist schon wieder ausgeschrieben (Regeln:
// supabase/functions/detect-caregiver-events/absage.ts). Wortlaut nach Martin 28.12.2026, gegengelesen mit
// ChatGPT; durchgehend „wir“ (Martin). Bewusst ohne Knopf: Der Kunde muss nichts tun, neue Bewerbungen kommen als eigene Mail.

export type AbsageEingabe = {
  /** Name wie in der Buchungsmail („Anna K."), null = ohne Namen. */
  name: string | null;
  /** false = Grund lag bei Einsatz/Agentur oder ist unklar → „kann nicht kommen" statt „hat abgesagt". */
  pflegekraftHatAbgesagt: boolean;
};

/** Warum die Absage-Mail kurz vor dem Versand doch nicht rausgeht (Registry #225); null = senden. Eine neue Bewerbung ist
 *  kein Grund: Die Absage-Mail geht immer davor raus (Martin, 29.12.2026). */
export function absageMailAbbruch(
  nichtInteressiert: boolean,
  seitDerAbsage: { event_type: string }[],
): "nicht_interessiert" | "neue_buchung" | null {
  if (nichtInteressiert) return "nicht_interessiert";
  return seitDerAbsage.some((e) => e.event_type === "application_accepted_internal") ? "neue_buchung" : null;
}

/** Freigabe der Absage-Mail (Registry #225): Sie steht ab der Absage in der Liste. Raus darf sie nach der Frist (detect hat
 *  noch einmal nachgesehen) oder direkt vor der nächsten Mail zu einer Pflegekraft. Bis dahin wartet sie, längstens bis zum
 *  Ende des geplanten Anreisetags: Danach weiß der Kunde, dass niemand gekommen ist. */
export function absageFreigabe(meta: Record<string, unknown> | null | undefined, jetzt: Date): "senden" | "warten" | "abgelaufen" {
  if (meta?.freigegeben === true) return "senden";
  const bis = Math.max(Date.parse(String(meta?.abgesagt_am)) + 48 * 3_600_000, Date.parse(`${meta?.anreise}T23:00:00Z`));
  return jetzt.getTime() < bis ? "warten" : "abgelaufen";
}

/** Mails der Warteschlange über Pflegekräfte (dazu alle `ERINNERUNG_TYPEN`): Steht für den Kunden noch eine Absage-Mail
 *  aus, geht die zuerst raus. */
export const ERST_NACH_DER_ABSAGE: ReadonlySet<string> = new Set([
  "neue_pflegekraefte_verfuegbar", "suche_stand_2tage", "interest_reminder", "reservierung_beendet",
]);

export function absageNachBuchungMail(k: Kontext, a: AbsageEingabe): KundenMail {
  const wer = a.name ? `Ihre Pflegekraft ${a.name}` : "Ihre Pflegekraft";
  const vorschau = "Wir suchen bereits eine neue Pflegekraft für Sie.";
  const s1 = a.pflegekraftHatAbgesagt
    ? `${wer} hat leider abgesagt. Das hat auch uns überrascht.`
    : `${wer} kann leider nicht zu Ihnen kommen. Das hat auch uns überrascht.`;
  const s2 = "Wir suchen bereits eine neue Pflegekraft für Sie und melden uns, sobald wir einen Vorschlag haben. Sie müssen im Moment nichts tun.";
  const s3 = "Bitte entschuldigen Sie die Unannehmlichkeiten.";
  const frage = `Haben Sie Fragen? Rufen Sie uns an: <a href="${TELEFON_HREF}" style="color:${F.taupeInk};font-weight:700;text-decoration:none;white-space:nowrap;">${TELEFON_TEXT}</a> (auch per WhatsApp) oder antworten Sie auf diese E-Mail.`;
  const html = `${mVorschau(vorschau)}
    ${gruss(k)}
    ${mp(esc(s1))}
    ${mp(s2)}
    ${mp(s3)}
    ${mp(frage, 0)}
    ${k.marta}`;
  const text = `${k.anrede},

${s1}

${s2}

${s3}

${klartext(frage)}

${MARTA_TEXT}`;
  return {
    betreff: a.pflegekraftHatAbgesagt
      ? "Wichtige Information: Ihre Pflegekraft hat leider abgesagt"
      : "Wichtige Information: Ihre Pflegekraft kann leider nicht kommen",
    vorschau,
    html,
    text,
  };
}
