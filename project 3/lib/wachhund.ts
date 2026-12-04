/*
  Wachhund im Kostenrechner (Registry #192).

  Prüft alle 5 Minuten, ob der Listonosz läuft (`detect_runs`) und ob die Datenbank überhaupt antwortet.
  Läuft im Render-Prozess des Kostenrechners, nicht in Supabase: fällt die Datenbank aus (03.12.2026),
  kann der Alarm aus der Datenbank selbst nicht losgehen. Der GitHub-Watchdog (detect-watchdog.yml)
  läuft im Fork nie nach Zeitplan, deshalb steht die Prüfung hier.

  Pure: kein Netz, keine Datenbank (Test: src/__tests__/wachhund.test.ts).
*/

/** Gleiche Grenzen wie detect-watchdog.yml und pruefeGesundheit (3× Rhythmus + 2 min). */
export const GRENZE_MIN: Record<string, number> = { events: 5, retry: 17 };

export interface DetectRun {
  mode: string;
  last_ok_at: string | null;
}

/** Befund oder null (alles in Ordnung). Ein Modus, der nie ok lief (last_ok_at null), zählt nicht. */
export function befundAus(rows: DetectRun[], jetzt: number): string | null {
  const steht: string[] = [];
  for (const r of rows) {
    const grenze = GRENZE_MIN[r.mode];
    if (!grenze || !r.last_ok_at) continue;
    const ms = jetzt - Date.parse(r.last_ok_at);
    if (ms > grenze * 60_000) steht.push(`Modus ${r.mode} seit ${Math.round(ms / 60_000)} min ohne erfolgreichen Lauf`);
  }
  return steht.length ? `Listonosz steht: ${steht.join(', ')}` : null;
}

export interface WachStand {
  schlecht: number;
  gemeldet: boolean;
}

/**
 * Mail nur beim Wechsel: „gestört“ nach ZWEI schlechten Prüfungen in Folge (ein einzelner Aussetzer der
 * Datenbank soll das Team nicht wecken), „läuft wieder“ bei der ersten guten Prüfung danach.
 * ponytail: Zustand nur im Speicher — ein Neustart während der Störung meldet sie nach 10 min erneut.
 */
export function weiter(stand: WachStand, befund: string | null): { stand: WachStand; mail: 'gestoert' | 'laeuft' | null } {
  if (befund === null) {
    return { stand: { schlecht: 0, gemeldet: false }, mail: stand.gemeldet ? 'laeuft' : null };
  }
  const schlecht = stand.schlecht + 1;
  if (schlecht >= 2 && !stand.gemeldet) return { stand: { schlecht, gemeldet: true }, mail: 'gestoert' };
  return { stand: { schlecht, gemeldet: stand.gemeldet }, mail: null };
}

export function wachhundMail(art: 'gestoert' | 'laeuft', befund: string | null, jetzt: Date): { subject: string; text: string; html: string } {
  const zeit = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'short', timeStyle: 'short' }).format(jetzt);
  const subject = art === 'gestoert'
    ? '🚨 Primundus: Datenbank oder Listonosz gestört'
    : '✅ Primundus: Datenbank und Listonosz laufen wieder';
  const zeilen = art === 'gestoert'
    ? [
        `${befund} (${zeit} Uhr).`,
        'Solange das anhält, können Bewerbungs-Mails fehlen und Anfragen aus dem Kostenrechner verloren gehen.',
        'Bitte im Supabase-Dashboard prüfen (Projekt ycdwtrklpoqprabtwahi); antwortet die Datenbank nicht: ' +
          'Settings → General → Restart project.',
      ]
    : [`Die Prüfung um ${zeit} Uhr war wieder in Ordnung.`];
  zeilen.push('', 'Geprüft vom Kostenrechner (Render), unabhängig von der Datenbank.');
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  return { subject, text: zeilen.join('\n'), html: zeilen.map((z) => (z ? `<p>${esc(z)}</p>` : '')).join('') };
}
