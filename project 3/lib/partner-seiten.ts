/* Kleine HTML-Seiten des Anmeldelinks (/api/partner/anmelden) — pur (Registry #176).
 *
 * Bauart wie die Moderations-Seite der Bewertungen (lib/bewertungen-mails.ts): GET zeigt EINEN Knopf
 * und ändert nichts, denn Mail-Scanner (Outlook SafeLinks, Gmail) öffnen Links von selbst. Erst der
 * Knopf (POST) löst den Token ein. Ohne GTM, ohne fremde Dateien: der Token steht in der Adresse
 * dieser Seite und darf nirgendwohin gemeldet werden (Lehre aus Registry #134).
 *
 * Referrer-Policy `same-origin` statt `no-referrer`: Bei `no-referrer` schicken Browser zum POST des
 * Formulars `Origin: null`, und die Herkunftsprüfung der Route würde die eigene Seite abweisen.
 */
import { ANMELDE_SEITE } from './partner-texte';

const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

function esc(wert: unknown): string {
  return String(wert ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function seite(titel: string, inhalt: string): string {
  return `<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(titel)}</title>
<style>
  body { margin:0; background:#F2F1EE; font-family:${SANS}; color:#2E2E2E; line-height:1.55; }
  main { max-width:480px; margin:40px auto; background:#fff; border-radius:16px; padding:28px 24px; box-shadow:0 1px 2px rgba(28,28,28,.04), 0 14px 38px -16px rgba(28,28,28,.18); }
  h1 { font-size:20px; margin:0 0 12px; color:#1C1C1C; }
  p { margin:0 0 18px; font-size:15px; }
  button { font:inherit; font-size:16px; font-weight:700; color:#fff; background:#E76F63; border:0; border-radius:999px; padding:14px 22px; cursor:pointer; width:100%; }
  a { color:#8B7355; font-weight:600; }
  @media (max-width:520px) { main { margin:0; border-radius:0; min-height:100vh; } }
</style></head>
<body><main data-clarity-mask="true">${inhalt}</main></body></html>`;
}

export function anmeldeKnopfSeite(token: string): string {
  return seite(
    ANMELDE_SEITE.titel,
    `<h1>${esc(ANMELDE_SEITE.titel)}</h1>
    <p>${esc(ANMELDE_SEITE.text)}</p>
    <form method="post" action="/api/partner/anmelden">
      <input type="hidden" name="token" value="${esc(token)}">
      <button type="submit">${esc(ANMELDE_SEITE.knopf)}</button>
    </form>`,
  );
}

export function hinweisSeite(titel: string, text: string, mitLink = true): string {
  return seite(titel, `<h1>${esc(titel)}</h1><p>${esc(text)}</p>${mitLink ? `<p><a href="/partner">${esc(ANMELDE_SEITE.zurSeite)}</a></p>` : ''}`);
}

export const SEITEN_HEADER: Record<string, string> = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'same-origin',
};

export function htmlSeite(html: string, status = 200): Response {
  return new Response(html, { status, headers: SEITEN_HEADER });
}
