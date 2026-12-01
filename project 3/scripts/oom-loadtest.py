#!/usr/bin/env python3
"""Lasttest für next/image — misst, ob der Rechner unter Bildanfragen Speicher verliert.

Registry #176 (OOM-Kills auf Prod, seit 20.11.2026 fast täglich). Nur gegen STAGING laufen
lassen: auf einem Stand ohne die Korrektur stirbt die Instanz in der neunten Runde.

    python3 scripts/oom-loadtest.py <basis-url> <runden> <pause_s> <q_von> <q_bis>

Je Runde: Startseite laden, alle Bildadressen aus ihrem srcset lesen, jede davon mit jeder
Qualität q_von..q_bis abrufen (4 gleichzeitig), dann <pause_s> warten.

  Besuche:  ... 8 62 71 75   8 Runden, 62 s Pause (länger als der alte 60-s-Cache).
                             Alt: jede Runde STALE = sharp rechnet neu. Neu: ab Runde 2 HIT.
  Sturm:    ... 1 0 31 70    1640 neue Adressen, jede ein MISS: sharp MUSS rechnen,
                             egal wie lange der Cache hält (prüft MALLOC_ARENA_MAX).

Ablesen: die Zeile je Runde zählt x-nextjs-cache; den Speicher zeigen die [mem]-Zeilen
im Render-Log der Instanz (alle 15 s, instrumentation-node.ts). Einen Stand vor dem Merge
auf Staging bringen: CLAUDE.md §Render API (Deploy mit commitId).
Gemessen 01.12.2026: alt 119 → 504 MB, Kill in Runde 9; neu 221 → 233 MB, nach 3895
erzwungenen Läufen (4100 insgesamt) 244 MB.
"""
import sys, re, time, html, collections, urllib.request
from concurrent.futures import ThreadPoolExecutor

base, rounds, gap, q0, q1 = sys.argv[1], int(sys.argv[2]), float(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5])
if 'primundus.de' in base:
    sys.exit('Nur gegen Staging oder lokal: gegen Prod wäre das ein Lasttest auf Kosten der Kunden.')
H = {'Accept': 'image/avif,image/webp,*/*', 'User-Agent': 'oom-loadtest'}


def get(path):
    err = '?'
    for _ in range(3):
        try:
            r = urllib.request.urlopen(urllib.request.Request(base + path, headers=H), timeout=60)
            return r.headers.get('x-nextjs-cache') or str(r.status), r.read()
        except Exception as e:  # 502 während eines Neustarts zählt als Ergebnis, nicht als Abbruch
            err = type(e).__name__ + ':' + str(getattr(e, 'code', ''))
            time.sleep(2)
    return err, b''


total = collections.Counter()
for n in range(1, rounds + 1):
    t0 = time.time()
    _, page = get('/')
    variants = sorted(set(html.unescape(u) for u in re.findall(r'/_next/image\?url=[^" ]+?q=75', page.decode('utf-8', 'replace'))))
    urls = [re.sub(r'q=75$', 'q=%d' % q, v) for v in variants for q in range(q0, q1 + 1)]
    with ThreadPoolExecutor(4) as ex:
        c = collections.Counter(x for x, _ in ex.map(get, urls))
    total += c
    print(time.strftime('%H:%M:%S', time.gmtime()), 'round', n, 'urls', len(urls), dict(c), 'took %.0fs' % (time.time() - t0), flush=True)
    if n < rounds:
        time.sleep(gap)  # nach dem ENDE der Runde: jeder Eintrag dieser Runde ist dann älter als die Pause
print('TOTAL', dict(total))
