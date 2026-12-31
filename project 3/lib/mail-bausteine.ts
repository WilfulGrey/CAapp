// Gemeinsame Bausteine aller Kundenmails (Martin 26.09.2026: „mach die Mails“,
// abgenommene Vorschau v2). Optik wie die Kundenportal-Karten: weiße Karten mit feinem Rand
// statt beiger Kästen, Koralle nur für den Hauptknopf, Bernstein-Chip für den Countdown,
// überall dieselben vier Punkte der Startseite.
//
// ⚠️ ZWEI IDENTISCHE KOPIEN: project 3/lib/mail-bausteine.ts (Next, Sofort-Mails) und
// project 3/supabase/functions/send-scheduled-emails/mailBausteine.ts (Deno, geplante Mails).
// Keine Imports — beide Laufzeiten laden die Datei ohne Pfad-Aliase. Gleichheit prüft
// src/__tests__/mails/mailBausteine.test.ts (Ausgaben beider Kopien + HERO_PUNKTE gegen
// project 3/lib/hero-punkte.ts).

export const MAIL_FARBEN = {
  ink: '#2D1F0F', text: '#4A4540', muted: '#6B6B6B', line: '#E5E3DF', shell: '#F2EDE6',
  chip: '#C9BCA8', taupe: '#8B7355', taupeInk: '#6B5A44', green: '#3D7A5C', greenDeep: '#2A5C3F',
  mint: '#E8F5EE', coral: '#E76F63', amberTint: '#FDF1E2', amberInk: '#8B5A12', grau: '#F7F5F1',
} as const;
const F = MAIL_FARBEN;
const SCHRIFT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/** Die Punkte der Startseite (Spiegel von project 3/lib/hero-punkte.ts, Parity-Test). */
export const MAIL_HERO_PUNKTE = [
  'Keine Vermittlungsgebühr',
  'Kein Vertrag vor Ihrer Auswahl',
  'Täglich kündbar, taggenau abgerechnet',
] as const;
export const BESTPREIS_URL = 'https://kostenrechner.primundus.de/bestpreisgarantie';
export const TELEFON_HREF = 'tel:+4989200000830';
export const TELEFON_TEXT = '089&nbsp;200&nbsp;000&nbsp;830';
export const WHATSAPP_HREF = 'https://wa.me/4989200000830';

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** „Guten Tag Frau Müller" / „Guten Tag Herr X" / „Guten Tag Familie X", sonst „Guten Tag".
 *  Nie der Vorname (Martin: Anrede-Konsistenz). Nachname kommt schon bereinigt. */
export function anredeZeile(anrede: string | null | undefined, nachname: string | null | undefined): string {
  const n = (nachname ?? '').trim();
  if (n && (anrede === 'Frau' || anrede === 'Herr' || anrede === 'Familie')) return `Guten Tag ${anrede} ${n}`;
  return 'Guten Tag';
}

export const mp = (html: string, unten = 16): string =>
  `<p style="font-size:16px;line-height:1.65;color:${F.text};margin:0 0 ${unten}px;">${html}</p>`;
export const mb = (t: string): string => `<strong style="color:${F.ink};">${t}</strong>`;
export const mKlein = (t: string, unten = 16, mitte = false): string =>
  `<p style="margin:0 0 ${unten}px;font-size:14.5px;line-height:1.6;color:${F.muted};${mitte ? 'text-align:center;' : ''}">${t}</p>`;
export const mEyebrow = (t: string, unten = 6): string =>
  `<p style="margin:0 0 ${unten}px;font-size:12px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:${F.taupe};">${t}</p>`;
export const mTitel = (t: string, unten = 12, gross = 22): string =>
  `<p style="margin:0 0 ${unten}px;font-size:${gross}px;font-weight:800;line-height:1.25;letter-spacing:-.01em;color:${F.ink};">${t}</p>`;
export const mLink = (url: string, t: string): string =>
  `<a href="${url}" target="_blank" style="color:${F.taupeInk};font-weight:700;text-decoration:underline;">${t}</a>`;
export const mTrenner = (oben = 18, unten = 18): string =>
  `<div style="border-top:1px solid ${F.line};margin:${oben}px 0 ${unten}px;line-height:0;font-size:0;">&nbsp;</div>`;
export const mAbstand = (h: number): string => `<div style="height:${h}px;line-height:${h}px;font-size:0;">&nbsp;</div>`;
/** Vorschautext im Posteingang (unsichtbar im Body). */
export const mVorschau = (t: string): string =>
  `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#ffffff;">${esc(t)}</div>`;
export const mAbschnitt = (eyebrow: string, titel: string): string => `${mAbstand(8)}${mEyebrow(eyebrow)}${mTitel(titel, 14)}`;

/** Weiße Karte mit feinem Rand (Portal: rounded-card). */
export function mKarte(inhalt: string, o: { rand?: string; unten?: number; breite?: string } = {}): string {
  const rand = o.rand ?? F.line;
  return `
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="margin:0 0 ${o.unten ?? 24}px;border:${o.breite ?? '1.5px'} solid ${rand};border-radius:20px;background:#ffffff;border-collapse:separate;">
      <tr><td style="padding:22px 18px 20px;">${inhalt}</td></tr>
    </table>`;
}

/** Hauptknopf über die volle Breite, Koralle. Innenabstand am <td>, damit Outlook ihn zeigt. */
export function mKnopf(url: string, label: string, oben = 6, unten = 12, o: { schrift?: number; innen?: number; farbe?: string } = {}): string {
  const farbe = o.farbe ?? F.coral;
  return `
    <table width="100%" role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:${oben}px 0 ${unten}px;border-collapse:separate;">
      <tr><td align="center" bgcolor="${farbe}" style="background-color:${farbe};border-radius:999px;padding:15px ${o.innen ?? 16}px;">
        <a href="${url}" target="_blank" style="display:block;color:#ffffff;text-decoration:none;font-weight:700;font-size:${o.schrift ?? 17}px;line-height:1.3;font-family:${SCHRIFT};text-align:center;">${label}</a>
      </td></tr>
    </table>`;
}

/** Knopf ins Formular der Pflegesituation. Grün wie im Portal: Dort ist nur der Knopf zum
 *  Vervollständigen grün (Martin 09.12.2026), alle anderen Hauptknöpfe bleiben Koralle. */
export const mKnopfGruen = (url: string, label: string, oben = 6, unten = 12): string =>
  mKnopf(url, label, oben, unten, { farbe: F.green });

/** Zweiter Knopf: weiß mit Rand (Portal: „Vielleicht später" / „Passt nicht"). */
export function mKnopfHell(url: string, label: string, unten = 12): string {
  return `
    <table width="100%" role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 ${unten}px;border-collapse:separate;">
      <tr><td align="center" bgcolor="#ffffff" style="background-color:#ffffff;border:1.5px solid ${F.chip};border-radius:999px;padding:13px 16px;">
        <a href="${url}" target="_blank" style="display:block;color:${F.taupeInk};text-decoration:none;font-weight:700;font-size:16px;line-height:1.3;font-family:${SCHRIFT};text-align:center;">${label}</a>
      </td></tr>
    </table>`;
}

/** „Lieber am Telefon? 089 … · WhatsApp" unter dem Knopf. */
export const mKontakt = (): string => mKlein(
  `Lieber am Telefon? <a href="${TELEFON_HREF}" style="color:${F.taupeInk};font-weight:700;text-decoration:none;">${TELEFON_TEXT}</a> &middot; <a href="${WHATSAPP_HREF}" style="color:${F.taupeInk};font-weight:700;text-decoration:none;">WhatsApp</a>`,
  24, true);

/** Die vier Punkte der Startseite (+ optional Sterne), wie unter „Angebot prüfen" im Portal. */
export function mPunkte(bewertung: { schnitt: string; anzahl: number } | null, oben = 4): string {
  const zeile = (t: string) => `<tr><td style="width:26px;padding:0 0 9px;vertical-align:top;color:${F.coral};font-weight:800;font-size:16px;line-height:1.45;">&#10003;</td><td style="padding:0 0 9px;font-size:15px;line-height:1.45;color:${F.ink};">${t}</td></tr>`;
  const sterne = bewertung
    ? `<p style="margin:6px 0 0;font-size:14.5px;color:${F.muted};"><span style="color:#E3A93B;letter-spacing:1px;">&#9733;&#9733;&#9733;&#9733;&#9733;</span>&nbsp; <strong style="color:${F.ink};">${bewertung.schnitt}</strong> von 5 &middot; <a href="https://primundus.de/erfahrungen" style="color:${F.muted};white-space:nowrap;">${bewertung.anzahl} Bewertungen</a></p>`
    : '';
  return `
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:${oben}px 0 2px;">
      ${MAIL_HERO_PUNKTE.map(zeile).join('')}
      ${zeile(`Bestpreisgarantie <a href="${BESTPREIS_URL}" style="color:${F.greenDeep};font-weight:700;text-decoration:underline;">Mehr Infos</a>`)}
    </table>${sterne}`;
}

/** Sterne wie im Kopf von primundus.de („4,9 von 5 aus 126 Bewertungen“), mittig unter einem Knopf.
 *  Gold wie Website (pm-gold) und Martas Karte; wie dort ist nur „126 Bewertungen“ dezent unterstrichen. */
export function mSterneZeile(bewertung: { schnitt: string; anzahl: number }, unten = 18): string {
  const gold = Math.min(5, Math.max(0, Math.round(Number(bewertung.schnitt.replace(",", ".")))));
  const sterne = `<span style="color:#D4A843;letter-spacing:1px;">${"&#9733;".repeat(gold)}</span>` +
    (gold < 5 ? `<span style="color:#E3D9CB;letter-spacing:1px;">${"&#9733;".repeat(5 - gold)}</span>` : "");
  const wort = bewertung.anzahl === 1 ? "Bewertung" : "Bewertungen";
  return `<p style="margin:0 0 ${unten}px;text-align:center;font-size:13.5px;line-height:1.4;color:${F.muted};"><a href="https://primundus.de/erfahrungen" style="color:${F.muted};text-decoration:none;">${sterne}&nbsp; <strong style="color:${F.ink};">${bewertung.schnitt}</strong> von 5 aus <span style="white-space:nowrap;text-decoration:underline;text-decoration-color:#D1C7BB;text-underline-offset:3px;">${bewertung.anzahl} ${wort}</span></a></p>`;
}

/** Bernstein-Chip wie der Countdown im Portal (ohne Datum im Text). */
export const mChip = (t: string, unten = 16): string =>
  `<p style="margin:0 0 ${unten}px;"><span style="display:inline-block;background:${F.amberTint};color:${F.amberInk};font-weight:700;font-size:15px;line-height:1.3;border-radius:999px;padding:9px 16px;">${t}</span></p>`;

export type MailSchritt = { titel: string; text?: string; zustand?: 'fertig' | 'jetzt' | 'offen' };
/** Schritte mit Kreisen wie „Stand heute" / „So geht es weiter" im Portal. */
export function mSchritte(liste: MailSchritt[], linien = false): string {
  const reihe = (s: MailSchritt, i: number) => {
    const z = s.zustand ?? 'offen';
    const kreis = z === 'fertig' ? `background-color:${F.mint};color:${F.greenDeep};`
      : z === 'jetzt' ? `background-color:${F.taupe};color:#ffffff;` : `background-color:${F.shell};color:${F.taupe};`;
    const letzte = i === liste.length - 1;
    const rand = linien && i > 0 ? `border-top:1px solid ${F.line};` : '';
    const unten = letzte ? 0 : linien ? 14 : 16;
    return `
      <tr>
        <td style="vertical-align:top;width:42px;padding:${linien ? 14 : 0}px 12px ${unten}px 0;${rand}">
          <table cellpadding="0" cellspacing="0" role="presentation"><tr>
            <td width="30" height="30" align="center" valign="middle" style="${kreis}width:30px;height:30px;border-radius:15px;font-size:14px;font-weight:800;line-height:30px;text-align:center;">${z === 'fertig' ? '&#10003;' : i + 1}</td>
          </tr></table>
        </td>
        <td style="vertical-align:top;padding:${linien ? 17 : 3}px 0 ${unten}px 0;${rand}">
          <p style="margin:0;font-size:16px;font-weight:700;line-height:1.35;color:${z === 'fertig' ? '#9a8f84' : F.ink};">${s.titel}</p>
          ${s.text ? `<p style="margin:3px 0 0;font-size:14.5px;line-height:1.55;color:${F.muted};">${s.text}</p>` : ''}
        </td>
      </tr>`;
  };
  return `<table width="100%" cellpadding="0" cellspacing="0" role="presentation">${liste.map(reihe).join('')}</table>`;
}

// ── Pflegekraft ───────────────────────────────────────────────────────────────────────────────────────────────────────
// Registry #195 (Martin 09.12.2026: „in den mails steht noch oft die alte optik und auch NEU bei uns etc. Das muss
// angepasst werden auf das vom kundenportal mit Jahre Erfahrung und optik“): Die Pflegekraft steht in jeder Mail wie die
// Zeile im Kundenportal (PflegekraftZeile in src/components/portal/EinstiegMinimal.tsx, PflegekraftProfil.tsx): Foto als
// Hochformat-Rechteck, „Vorname, Alter“, darunter je eine Zeile „N Jahre Erfahrung“ und „Deutsch Gut“, rechts der Pfeil.
// Keine Stufe („Elite“, „Neu bei uns“), keine „Einsätze bei uns“ (Martin 14.11.2026 zum Portal: „das versteht kein
// Mensch“). Fehlende Angaben entfallen, es steht kein Ersatzwort da. Unter den Angaben der Knopf „Profil ansehen“,
// umrandet wie „Einladen“ in der Liste des Portals (Martin 09.12.2026 zur Abnahme: „Da war ja auch 'n Button Profil
// ansehen. Das würde ich bei den neuen quasi auch machen … der muss ja nicht ausgefüllt sein, sondern vielleicht nur
// umrandet. Also ausgefüllt würde ich nur machen, wenn du Angebot prüfen hast … mit Mouse over … füllbar, aber nicht
// gefüllt“).

function initialen(name: string): string {
  const t = name.trim().split(/\s+/).filter(Boolean);
  if (t.length === 0) return '?';
  if (t.length === 1) return t[0].charAt(0).toUpperCase();
  return (t[0].charAt(0) + t[t.length - 1].charAt(0)).toUpperCase();
}

export type PflegekraftDaten = {
  /** „Maria K." (schon gekürzt); gezeigt wird der Vorname wie im Portal */
  name: string;
  alter?: number | null;
  /** Wort „Grund" | „Mittel" | „Gut" (nie CEFR) */
  deutsch?: string | null;
  jahre?: number | null;
  /** Einsätze bei uns: steht seit Registry #195 in keiner Kundenmail mehr (nur noch in den Daten). */
  einsaetze?: number | null;
  /** Vollständige Bild-URL oder `cid:…`; leer → Initialen */
  foto?: string | null;
};

export type KraftFotoMass = { breite: number; hoehe: number; ecken: number };
/** Foto wie KRAFT_FOTO im Portal (src/components/portal/shared.ts): 96 × 124 px, Ecken 12 px. */
export const KRAFT_FOTO_MAIL: KraftFotoMass = { breite: 96, hoehe: 124, ecken: 12 };
/** Für Zeilen mit Preis und „Ansehen“ rechts (Angebotsmail). Grundmaß 56 × 72 px: so breit wie das runde Foto vorher,
 *  damit auf 360-px-Handys kein Text zusätzlich umbricht (gemessen 09.12.2026: schon 60 px brechen „12 Jahre Erfahrung“
 *  um). Ab 390 px Breite 72 × 93 px, die kleinste Stufe des Portals (KRAFT_MAIL_CSS). */
export const KRAFT_FOTO_MAIL_KLEIN: KraftFotoMass = { breite: 56, hoehe: 72, ecken: 12 };
/** Regeln für die Mail-Hüllen (buildEmailWrapper in send-scheduled-emails/index.ts, caregiverMailShell in lib/email.ts).
 *  Mail-Programme ohne Media-Queries zeigen die Grundmaße aus dem `style`-Attribut. Großes Foto (`pk-foto`): unter
 *  360 px Breite 72 × 93 statt 96 × 124 px wie im Portal. Kleines Foto (`pk-foto-klein`): ab 390 px 72 × 93 px.
 *  Knopf „Profil ansehen“ (`pk-knopf`): füllt sich beim Überfahren mit Koralle wie „Einladen“ im Portal; Programme
 *  ohne `:hover` (Handy, Outlook) zeigen ihn umrandet. */
export const KRAFT_MAIL_CSS =
  '@media only screen and (max-width:359px){.pk-foto{width:72px !important;height:93px !important;line-height:93px !important;}.pk-foto-zelle{width:72px !important;}}'
  + '@media only screen and (min-width:390px){.pk-foto-klein{width:72px !important;height:93px !important;line-height:93px !important;}.pk-foto-klein-zelle{width:72px !important;}}'
  + '.pk-knopf:hover{background-color:#E76F63 !important;}.pk-knopf:hover a{color:#ffffff !important;}';

/** Foto der Pflegekraft als Hochformat-Rechteck, ohne Foto die Initialen auf Taupe. Der Ausschnitt sitzt wie im Portal
 *  etwas über der Mitte (Gesicht). Outlook am Computer kennt weder runde Ecken noch `object-fit`: dort steht das Bild
 *  unbeschnitten in voller Breite (dasselbe Muster wie bisher). Nie die rohe S3-URL, nur `cid:` oder eine feste URL. */
export function mKraftFoto(foto: string | null | undefined, name: string, m: KraftFotoMass = KRAFT_FOTO_MAIL): string {
  const klasse = m === KRAFT_FOTO_MAIL ? ' class="pk-foto"' : m === KRAFT_FOTO_MAIL_KLEIN ? ' class="pk-foto-klein"' : '';
  if (!foto) {
    return `<div${klasse} style="width:${m.breite}px;height:${m.hoehe}px;border-radius:${m.ecken}px;background-color:#B5A184;color:#ffffff;font-size:18px;font-weight:700;line-height:${m.hoehe}px;text-align:center;">${esc(initialen(name))}</div>`;
  }
  const bild = `src="${foto}" alt="${esc(name)}" width="${m.breite}"`;
  return `<!--[if mso]><img ${bild} style="display:block;border:0;" /><![endif]--><!--[if !mso]><!--><img${klasse} ${bild} height="${m.hoehe}" style="display:block;width:${m.breite}px;height:${m.hoehe}px;border-radius:${m.ecken}px;border:0;background-color:#F2F1EE;object-fit:cover;object-position:center 20%;box-shadow:0 0 0 1px ${F.line};-ms-interpolation-mode:bicubic;outline:none;" /><!--<![endif]-->`;
}

/** Mehr als 25 Jahre Erfahrung liest kein Kunde (Martin, 31.12.2026: „nie … mehr als 25 Jahre“, „plausibel zum Alter“). */
export const JAHRE_HOECHSTENS = 25;

/** Was ein Kunde als Jahre Erfahrung sieht (Registry #233). Die Angabe ist Selbstauskunft und wird bei mamamia nicht geprüft:
 *  - passt sie nicht zum Alter (Beginn vor 18), ist sie falsch → 0, die Zeile entfällt; wir raten keine andere Zahl;
 *  - ohne brauchbares Alter ist mehr als 25 nicht prüfbar → ebenfalls 0;
 *  - sonst höchstens 25.
 *  Gleiche Regel in badge.ts, _shared/erfahrung.ts, mailBausteine.ts und mail-bausteine.ts; `glaubhafteJahre.test.ts` vergleicht sie. */
export function glaubhafteJahre(jahre: number | null | undefined, alter: number | null | undefined): number {
  const j = typeof jahre === 'number' && Number.isFinite(jahre) ? jahre : 0;
  if (j <= 0) return 0;
  const a = typeof alter === 'number' && alter >= 18 && alter < 100 ? alter : null;
  if (a === null ? j > JAHRE_HOECHSTENS : j > a - 18) return 0;
  return Math.min(j, JAHRE_HOECHSTENS);
}

/** „12 Jahre Erfahrung“ und „Deutsch Gut“, wortgleich zu `zeilenFakten` im Portal; fehlende Angaben entfallen.
 *  Die Jahre laufen auch hier durch `glaubhafteJahre`: wartende Mails tragen noch die ungeprüfte Zahl. */
export function mKraftFakten(pk: Pick<PflegekraftDaten, 'jahre' | 'deutsch' | 'alter'>): string[] {
  const teile: string[] = [];
  const j = glaubhafteJahre(pk.jahre, pk.alter);
  if (j > 0) teile.push(j === 1 ? '1 Jahr Erfahrung' : `${j} Jahre Erfahrung`);
  const d = (pk.deutsch ?? '').trim();
  if (d && d !== '—') teile.push(`Deutsch ${d}`);
  return teile;
}

/** Vorname wie auf der Zeile im Portal („Maria K.“ → „Maria“). */
export function mKraftVorname(name: string): string {
  return name.trim().split(/\s+/)[0] || name.trim();
}

/** Schrift des umrandeten Knopfes: dunkle Koralle wie `pm-coral-ink` im Portal, auf Weiß gut lesbar. */
const KORALLE_TINTE = '#8B3E2F';
export const PROFIL_KNOPF = 'Profil ansehen';

/** „Profil ansehen“ unter den Angaben: 40 px hoch, Ecken 10 px, Rand 1,5 px Koralle, weiß gefüllt (Maße wie „Einladen“
 *  in der Liste des Portals, EinstiegMinimal.tsx). Gefüllt ist in den Mails nur der eine Hauptknopf (mKnopf). */
export function mProfilKnopf(profilUrl: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:12px 0 0;border-collapse:separate;"><tr><td class="pk-knopf" bgcolor="#ffffff" style="background-color:#ffffff;border:1.5px solid ${F.coral};border-radius:10px;padding:9px 16px;"><a href="${profilUrl}" target="_blank" style="display:block;color:${KORALLE_TINTE};text-decoration:none;font-weight:700;font-size:15.5px;line-height:19px;font-family:${SCHRIFT};white-space:nowrap;">${PROFIL_KNOPF}</a></td></tr></table>`;
}

/** Die Pflegekraft als Zeile wie im Kundenportal, in jeder Mail gleich. Alles verlinkt aufs Profil. */
export function mProfil(pk: PflegekraftDaten, profilUrl: string, unten = 0): string {
  const a = (inhalt: string, farbe: string = F.ink) => `<a href="${profilUrl}" target="_blank" style="color:${farbe};text-decoration:none;">${inhalt}</a>`;
  const alter = pk.alter && pk.alter > 0 ? `<span style="font-weight:400;color:${F.muted};">, ${pk.alter}</span>` : '';
  const fakten = mKraftFakten(pk).map((t) => `<p style="margin:2px 0 0;font-size:16px;line-height:22px;color:${F.ink};">${a(esc(t))}</p>`).join('');
  // Abstand Foto → Text als eigene Spalte: Mehrere Mail-Programme verwerfen den Innenabstand an einer Zelle mit fester Breite.
  return `
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="margin:0 0 ${unten}px;">
      <tr>
        <td class="pk-foto-zelle" width="${KRAFT_FOTO_MAIL.breite}" style="width:${KRAFT_FOTO_MAIL.breite}px;vertical-align:middle;">${a(mKraftFoto(pk.foto, pk.name))}</td>
        <td width="16" style="width:16px;font-size:0;line-height:0;">&nbsp;</td>
        <td style="vertical-align:middle;">
          <p style="margin:0;font-size:18px;font-weight:600;line-height:24px;color:${F.ink};">${a(esc(mKraftVorname(pk.name)))}${alter}</p>${fakten}
          ${mProfilKnopf(profilUrl)}
        </td>
        <td width="20" style="width:20px;vertical-align:middle;text-align:right;font-size:26px;line-height:26px;font-weight:400;">${a('&rsaquo;', F.muted)}</td>
      </tr>
    </table>`;
}

/** Textfassung der Zeile (Nur-Text-Mail), dieselben Angaben wie mProfil. */
export function mProfilText(pk: PflegekraftDaten): string {
  const kopf = mKraftVorname(pk.name) + (pk.alter && pk.alter > 0 ? `, ${pk.alter}` : '');
  const fakten = mKraftFakten(pk).join(' · ');
  return fakten ? `${kopf}\n${fakten}` : kopf;
}

/** Karte mit Kopfleiste (Bewerbung grün, Interesse grün, Empfehlung neutral): Kopf gehört zur Karte,
 *  das Profil steht darin als eigene Einheit. */
export function mKopfKarte(kopf: string, art: 'gruen' | 'neutral', inhalt: string, unten = 22): string {
  const rand = art === 'gruen' ? `2px solid ${F.green}` : `1.5px solid ${F.line}`;
  const kopfStil = art === 'gruen' ? `background:${F.mint};color:${F.greenDeep};` : `background:${F.shell};color:${F.taupeInk};`;
  return `
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="margin:0 0 ${unten}px;border:${rand};border-radius:20px;background:#ffffff;border-collapse:separate;">
      <tr><td style="${kopfStil}border-radius:18px 18px 0 0;padding:12px 18px;font-size:15.5px;font-weight:800;line-height:1.3;">${kopf}</td></tr>
      <tr><td style="padding:16px 16px 18px;">${inhalt}</td></tr>
    </table>`;
}

export type BewerbungsAngebot = {
  /** Tagessatz in € (gerundet) oder null */
  tagessatz: number | null;
  /** „15.10.2026 – 10.12.2026" oder nur Anreise; null → Zeile fehlt */
  zeitraum: string | null;
  /** Reisekosten je Fahrt in € oder null */
  reisekosten: number | null;
};

/** Karte „Neue Bewerbung" wie AppCard im Portal („V"): Kopfleiste, Profil, darunter Tagessatz,
 *  Zeitraum, Knopf „Angebot prüfen" (öffnet die Bewerbung), optional die vier Punkte + Sterne. */
export function mBewerbungsKarte(pk: PflegekraftDaten, angebot: BewerbungsAngebot, url: string,
  punkte: { bewertung: { schnitt: string; anzahl: number } | null } | null): string {
  const zeile = [
    angebot.zeitraum ? `<span style="white-space:nowrap;">${esc(angebot.zeitraum)}</span>` : '',
    angebot.reisekosten != null ? `<span style="white-space:nowrap;">Reisekosten à ${angebot.reisekosten}&nbsp;€</span>` : '',
  ].filter(Boolean).join(' &middot; ');
  const preis = angebot.tagessatz
    ? `<p style="margin:0;font-size:13.5px;color:${F.muted};">Tagessatz</p><p style="margin:2px 0 0;font-size:26px;font-weight:800;color:${F.ink};line-height:1.1;">${angebot.tagessatz}&nbsp;€<span style="font-size:14.5px;font-weight:500;color:${F.muted};">&nbsp;/&nbsp;Tag</span></p>`
    : '';
  const angebotHtml = (preis || zeile)
    ? `<table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="margin:18px 0 16px;"><tr><td style="padding:0 2px;">${preis}${zeile ? `<p style="margin:${preis ? 6 : 0}px 0 0;font-size:14.5px;line-height:1.5;color:${F.text};">${zeile}</p>` : ''}</td></tr></table>`
    : mAbstand(16);
  return mKopfKarte('&#9993;&nbsp; Neue Bewerbung', 'gruen',
    `${mProfil(pk, url)}${angebotHtml}${mKnopf(url, 'Angebot prüfen', 0, punkte ? 16 : 0)}${punkte ? mPunkte(punkte.bewertung) : ''}`);
}
