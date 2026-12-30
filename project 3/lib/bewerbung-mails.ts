/* Bewerbungsmails (Bestätigung DE, Bestätigung PL, Meldung ans Team). Wortlaut und Look freigegeben von Martin 28.12.2026. */
export interface Mail { subject: string; html: string; text: string }
export interface Bewerbung { name: string; telefon: string; telLink: string; email: string; antworten: [string, string][] }

const BILDER = "https://kostenrechner.primundus.de/images";
const DATENSCHUTZ = "https://www.primundus.de/datenschutz";
const SCHRIFT = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";
const TABELLE = '<table width="100%" cellpadding="0" cellspacing="0" role="presentation"';

export const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/* Freitext aus dem Formular landet in Mails an eine frei eingetippte Adresse. Deshalb hier nur, was wie ein
   Vorname oder eine Nummer aussieht — sonst ließe sich das Formular für fremde Werbung missbrauchen. */
export function vorname(name: string): string {
  const w = name.trim().split(/\s+/)[0] ?? "";
  if (!/^\p{L}[\p{L}'’-]{1,24}$/u.test(w)) return "";
  return w === w.toLowerCase() || w === w.toUpperCase()
    ? w.toLowerCase().replace(/(^|-)\p{L}/gu, (b) => b.toUpperCase())
    : w;
}
export const nummer = (tel: string) => (/^\+?[\d ()/-]{6,24}$/.test(tel.trim()) ? tel.trim() : "");

function rahmen(titel: string, inhalt: string, fuss: string, siegel: boolean): string {
  const rechts = siegel
    ? `<td align="right" style="vertical-align:middle;"><table cellpadding="0" cellspacing="0" role="presentation"><tr><td style="padding-right:10px;border-right:1px solid #f0ebe4;"><img src="${BILDER}/primundus_testsieger-2021.webp" width="34" alt="" style="display:block;width:34px;height:auto;"></td><td style="padding-left:10px;font-size:11px;line-height:1.5;color:#3D2B1F;white-space:nowrap;"><b>6× Testsieger</b><br><span style="color:#8B7355;font-weight:600;">DIE WELT</span></td></tr></table></td>`
    : "";
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(titel)}</title></head>
<body style="margin:0;background:#f4f4f4;${SCHRIFT}color:#333;">${TABELLE} style="background:#f4f4f4;"><tr><td align="center" style="padding:16px 0;">
<table cellpadding="0" cellspacing="0" role="presentation" style="width:100%;max-width:600px;background:#ffffff;border-radius:8px;">
<tr><td style="padding:20px 24px;border-bottom:1px solid #f0ebe4;">${TABELLE}><tr><td style="vertical-align:middle;"><img src="${BILDER}/Primundus-Logo_V6.png" width="150" alt="Primundus" style="display:block;width:150px;height:auto;"></td>${rechts}</tr></table></td></tr>
<tr><td style="padding:28px 24px 30px;font-size:16px;line-height:1.65;">${inhalt}</td></tr>
<tr><td style="background:#f8f9fa;border-top:1px solid #e0e0e0;padding:20px 24px;text-align:center;font-size:12.5px;line-height:1.7;color:#777;">${fuss}</td></tr></table></td></tr></table></body></html>`;
}
const h1 = (t: string) => `<div style="font-size:25px;line-height:1.25;font-weight:700;color:#2D1F0F;margin:0 0 14px;">${t}</div>`;
const p = (t: string, unten = 18) => `<p style="margin:0 0 ${unten}px;">${t}</p>`;
const kasten = (t: string, i: string) =>
  `<div style="border:1px solid #e6e1d8;border-radius:14px;padding:16px 18px;margin:0 0 18px;"><div style="font-weight:700;color:#2D1F0F;font-size:16px;margin-bottom:6px;">${t}</div>${i}</div>`;
const schritte = (titel: string, liste: [string, string][]) =>
  kasten(titel, `${TABELLE}>${liste.map(([a, b], i) =>
    `<tr><td style="width:40px;vertical-align:top;padding:9px 0;"><table cellpadding="0" cellspacing="0" role="presentation"><tr><td align="center" style="width:28px;height:28px;border-radius:14px;background:${i ? "#E7F4EC" : "#2D6A4F"};color:${i ? "#1E5C3A" : "#ffffff"};font-size:14px;font-weight:700;line-height:28px;">${i || "✓"}</td></tr></table></td><td style="padding:9px 0;vertical-align:top;"><b style="color:#2D1F0F;">${a}</b><br><span style="color:#555;font-size:15px;">${esc(b)}</span></td></tr>`
  ).join("")}</table>`);
const fuss = (datenschutz: string) =>
  `<b style="color:#3D2B1F;">PRIMUNDUS Sp. z o.o.</b><br>ul. Poznańska 21/48, 00-685 Warszawa<br><a href="mailto:info@primundus.de" style="color:#8B7355;">info@primundus.de</a> · <a href="${DATENSCHUTZ}" style="color:#8B7355;">${datenschutz}</a>`;

interface Texte { subject: string; titel: string[]; einleitung: string; weiter: string; schritte: [string, string][]; frage: string; gruss: string; team: string; datenschutz: string }
function bestaetigung(t: Texte): Mail {
  return {
    subject: t.subject,
    html: rahmen(t.subject, h1(t.titel.map(esc).join("<br>")) + p(t.einleitung) + schritte(t.weiter, t.schritte) + p(t.frage) +
      p(`${t.gruss}<br><b style="color:#2D1F0F;">${t.team}</b>`, 0), fuss(t.datenschutz), true),
    text: [t.titel.join(" "), t.einleitung, t.weiter + "\n" + t.schritte.map(([a, b], i) => `${i ? i + "." : "✓"} ${a}: ${b}`).join("\n"),
      t.frage, `${t.gruss}\n${t.team}`, `PRIMUNDUS Sp. z o.o., ul. Poznańska 21/48, 00-685 Warszawa\ninfo@primundus.de\n${t.datenschutz}: ${DATENSCHUTZ}`].join("\n\n"),
  };
}

export function bestaetigungPl(b: Bewerbung): Mail {
  const tel = nummer(b.telefon);
  return bestaetigung({
    subject: "Mamy twoje zgłoszenie do Primundus",
    // Ohne Vornamen: Polnisch bräuchte die Anredeform (Anna → Anno).
    titel: ["Dziękujemy!", "Mamy twoje zgłoszenie."],
    einleitung: "Chcesz pracować zdalnie w Primundus i obsługiwać agencje opieki w języku niemieckim. Bardzo nas to cieszy.",
    weiter: "Co dalej?",
    schritte: [
      ["Zgłoszenie dotarło", "Teraz nie musisz nic robić. O CV poprosimy cię później."],
      ["Zadzwonimy do ciebie", tel ? `Pod numer ${tel}. Jeśli jest w nim błąd, odpowiedz na tego maila.` : "Jeśli w numerze jest błąd, odpowiedz na tego maila."],
      ["Porozmawiamy o pracy", "Część rozmowy będzie po niemiecku. Odpowiemy też na twoje pytania."],
    ],
    frage: "Masz pytanie już teraz? Po prostu odpowiedz na tego maila.",
    gruss: "Do usłyszenia!", team: "Zespół Primundus", datenschutz: "Ochrona danych",
  });
}

export function teamMail(stelle: string, b: Bewerbung, bestaetigt: boolean): Mail {
  const hinweis = bestaetigt
    ? "Interne Mail von Primundus. Die Bestätigung an den Bewerber ging automatisch raus."
    : "Achtung: Die Bestätigung an den Bewerber konnte nicht verschickt werden.";
  const name = b.name.replace(/\s+/g, " ").trim().slice(0, 80) || "ohne Namen";
  const zeilen = b.antworten.map(([a, w]) =>
    `<tr><td style="padding:8px 0;border-top:1px solid #f0ebe4;font-size:15px;line-height:1.45;"><span style="color:#777;font-size:13px;">${esc(a)}</span><br><b style="color:#2D1F0F;font-weight:600;">${esc(w)}</b></td></tr>`).join("");
  return {
    subject: `Stellenbewerbung (intern): ${stelle}, ${name}`,
    html: rahmen("Stellenbewerbung (intern)",
      `<div style="display:inline-block;background:#E7F4EC;color:#1E5C3A;font-size:13px;font-weight:700;border-radius:12px;padding:3px 12px;margin-bottom:10px;">${esc(stelle)}</div>` + h1(esc(name)) +
      `${TABELLE} style="margin-bottom:18px;"><tr><td align="center" style="background:#E76F63;border-radius:10px;padding:14px;"><a href="tel:${esc(b.telLink)}" style="color:#ffffff;text-decoration:none;font-weight:700;font-size:17px;">Anrufen: ${esc(b.telefon)}</a></td></tr></table>` +
      p(`E-Mail: <a href="mailto:${esc(b.email)}" style="color:#8B7355;font-weight:600;">${esc(b.email)}</a>`) +
      kasten("Antworten", `${TABELLE}>${zeilen}</table>`), hinweis, false),
    text: [`${stelle}: ${name}`, `Telefon: ${b.telefon}\nE-Mail: ${b.email}`, b.antworten.map(([a, w]) => `${a}: ${w}`).join("\n"), hinweis].join("\n\n"),
  };
}

const FRAGEBOGEN = "https://kostenrechner.primundus.de/bewerbung/";
const knopf = (href: string, t: string) =>
  `${TABELLE} style="margin:0 0 20px;"><tr><td align="center" style="background:#E76F63;border-radius:28px;"><a href="${esc(href)}" style="display:block;padding:16px 20px;color:#ffffff;text-decoration:none;font-weight:700;font-size:17px;">${t}</a></td></tr></table>`;

/** Eingangsbestätigung und Einladung zum Fragebogen in einem (Registry #226). */
export function einladungDe(b: Bewerbung, token: string): Mail {
  const v = vorname(b.name), link = FRAGEBOGEN + token;
  const titel = v ? `Danke für deine Bewerbung, ${v}!` : "Danke für deine Bewerbung!";
  const absatz = [
    "Du hast dich über Facebook als Vertriebspartner von Primundus beworben. Du möchtest ein eigenes Gebiet aufbauen und dort Familien für die 24-Stunden-Pflege zu Hause gewinnen. Darüber freuen wir uns.",
    "Damit wir uns auf unser Gespräch vorbereiten können, haben wir 7 Fragen an dich. Du kannst sie direkt am Handy beantworten, das dauert 10 bis 15 Minuten. Zum Schluss suchst du dir einen Termin für unser Telefonat aus.",
  ];
  const frage = "Du hast schon jetzt eine Frage? Antworte einfach auf diese E-Mail.";
  const subject = "Deine Bewerbung bei Primundus: 7 Fragen und dein Telefontermin";
  return {
    subject,
    html: rahmen(subject, h1(esc(titel)) + absatz.map((t) => p(t)).join("") + knopf(link, "7 Fragen beantworten") + p(frage) +
      p('Bis bald!<br><b style="color:#2D1F0F;">Dein Team von Primundus</b>', 0), fuss("Datenschutz"), true),
    text: [titel, ...absatz, `7 Fragen beantworten: ${link}`, frage, "Bis bald!\nDein Team von Primundus",
      `PRIMUNDUS Sp. z o.o., ul. Poznańska 21/48, 00-685 Warszawa\ninfo@primundus.de\nDatenschutz: ${DATENSCHUTZ}`].join("\n\n"),
  };
}

/** Ausgefüllter Fragebogen ans Team. `termin` null = kein Vorschlag passte. */
export function antwortenMail(stelle: string, b: Bewerbung, termin: string | null, erreichbar = ""): Mail {
  const name = b.name.replace(/\s+/g, " ").trim().slice(0, 80) || "ohne Namen";
  const wann = termin ?? `Kein Termin passte. ${erreichbar ? `Am besten erreichbar: ${erreichbar}` : "Bitte anrufen und einen Termin finden."}`;
  const zeilen = b.antworten.map(([a, w]) =>
    `<tr><td style="padding:10px 0;border-top:1px solid #f0ebe4;font-size:15px;line-height:1.5;"><span style="color:#777;font-size:13px;">${esc(a)}</span><br><span style="color:#2D1F0F;">${esc(w).replace(/\n/g, "<br>")}</span></td></tr>`).join("");
  return {
    subject: `Fragebogen ausgefüllt (intern): ${name}${termin ? `, ${termin}` : ", ohne Termin"}`,
    html: rahmen("Fragebogen ausgefüllt (intern)",
      `<div style="display:inline-block;background:#E7F4EC;color:#1E5C3A;font-size:13px;font-weight:700;border-radius:12px;padding:3px 12px;margin-bottom:10px;">${esc(stelle)}</div>` + h1(esc(name)) +
      kasten("Termin für den Anruf", esc(wann)) + knopf(`tel:${b.telLink}`, `Anrufen: ${esc(b.telefon)}`) +
      p(`E-Mail: <a href="mailto:${esc(b.email)}" style="color:#8B7355;font-weight:600;">${esc(b.email)}</a>`) +
      kasten("Antworten", `${TABELLE}>${zeilen}</table>`), "Interne Mail von Primundus.", false),
    text: [`${stelle}: ${name}`, `Termin für den Anruf: ${wann}`, `Telefon: ${b.telefon}\nE-Mail: ${b.email}`, ...b.antworten.map(([a, w]) => `${a}\n${w}`)].join("\n\n"),
  };
}
