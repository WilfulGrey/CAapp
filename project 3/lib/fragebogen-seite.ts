/* HTML des Fragebogens /bewerbung/<token> (Registry #226). Eigene kleine Seite statt React unter app/layout.tsx: dort hängen
 * GTM, Clarity, Pixel und unsere Besucherzählung. Bewerber gehören nicht in die Kundenzahlen, und die Adresse trägt einen Schlüssel. */
import { esc, vorname } from './bewerbung-mails';
import { FRAGEN, KEIN_TERMIN, terminText, type Antworten, type FbFrage, type TerminTag } from './fragebogen';

const CSS = `*{box-sizing:border-box}[hidden]{display:none!important}
body{margin:0;background:#FBF9F6;color:#2D1F0F;font:16.5px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Inter,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;-webkit-text-size-adjust:100%}
main{max-width:560px;margin:0 auto;padding:22px 24px 24px}
.s{min-height:calc(100vh - 46px);min-height:calc(100dvh - 46px);display:flex;flex-direction:column}
.kopf{display:flex;justify-content:space-between;align-items:center}.kopf img{width:122px;height:auto;mix-blend-mode:multiply}.kopf span{font-size:13.5px;color:#6f655b}
.balken{display:flex;gap:5px;margin:18px 0 30px}.balken i{flex:1;height:3px;border-radius:2px;background:#E8E1D8}.balken i.v{background:#8B7355}
.thema{font-size:12.5px;font-weight:600;letter-spacing:.09em;text-transform:uppercase;color:#7d6649;margin:0 0 10px}
h1{font:500 27px/1.22 ui-serif,"New York",Newsreader,Georgia,serif;letter-spacing:-.012em;margin:0 0 10px;text-wrap:balance;overflow-wrap:break-word}h1:focus{outline:0}
.gross h1{font-size:34px;line-height:1.14;margin-top:52px;margin-bottom:18px}.gross p{margin:0 0 16px;color:#4d4136}
.lage{background:#fff;border-radius:14px;padding:15px 17px;margin:0 0 20px;box-shadow:0 1px 3px rgba(60,43,31,.08);font-size:16px}
.h{color:#6f655b;font-size:15px;margin:0 0 18px}
.o{display:flex;gap:13px;align-items:center;background:#fff;border:1px solid #E5DDD3;border-radius:13px;padding:12px 15px;min-height:52px;margin:0 0 9px;line-height:1.35;font-size:16px;cursor:pointer}
.o input,.zeit input{position:absolute;opacity:0;width:1px;height:1px}.o b{flex:none;width:21px;height:21px;border:1.5px solid #BDB1A3;border-radius:50%;font-size:13px;line-height:18px;text-align:center;color:#fff}.o.m b{border-radius:6px}
.o:has(input:checked){border-color:#8B7355;box-shadow:0 0 0 1px #8B7355}.o:has(input:checked) b{background:#8B7355;border-color:#8B7355}.o:has(input:checked) b:before{content:"✓"}
.o:has(input:focus-visible),.zeit:has(input:focus-visible){outline:3px solid #dccdb8;outline-offset:2px}
textarea,.ein{display:block;width:100%;background:#fff;border:1px solid #DDD3C7;border-radius:14px;padding:14px 16px;font:inherit;font-size:16.5px;color:inherit}textarea{min-height:170px;resize:vertical}.ein{min-height:54px;margin:10px 0 20px}
textarea:focus,.ein:focus{outline:2px solid #8B7355;border-color:#8B7355}::placeholder{color:#867a6d;opacity:1}
.tag{border:0;margin:0 0 18px;padding:0;min-width:0}.tag legend{padding:0;margin:0 0 8px;font-weight:600;font-size:15.5px}.zeiten{display:grid;grid-template-columns:repeat(5,1fr);gap:7px}
.zeit{display:flex;align-items:center;justify-content:center;min-height:46px;background:#fff;border:1px solid #E5DDD3;border-radius:11px;font-size:15px;font-variant-numeric:tabular-nums;cursor:pointer}.zeit:has(input:checked){background:#8B7355;border-color:#8B7355;color:#fff;font-weight:600}
.wann{display:none}#termine:has([value="${KEIN_TERMIN}"]:checked) .wann{display:block}
.mehr{background:none;color:#7d6649;border:0;font:inherit;font-weight:600;padding:8px 0;margin:0 0 14px;cursor:pointer;text-decoration:underline;text-underline-offset:3px}
.unten{margin-top:auto;padding-top:26px;display:flex;gap:18px;align-items:center}
.w{flex:1;background:#E76F63;color:#fff;font:inherit;font-weight:600;font-size:17px;border:0;border-radius:999px;min-height:54px;padding:12px 20px;cursor:pointer}.w:disabled{opacity:.6}.z{background:none;border:0;color:#6f655b;font:inherit;font-weight:500;min-height:48px;padding:0;cursor:pointer}
.w:focus-visible,.z:focus-visible,.mehr:focus-visible{outline:3px solid #dccdb8;outline-offset:2px}
.e{color:#b3261e;font-size:15px;margin:14px 0 0}.e:empty{display:none}.gross .fuss{font-size:12.5px;line-height:1.5;color:#6f655b;margin:16px 0 0}.fuss a,.gross a{color:inherit}
@media(max-width:350px){main{padding-left:18px;padding-right:18px}.zeiten{gap:5px}.zeit{font-size:14px}}`;

const LOGO = '<img src="/images/Primundus-Logo_V6.png" alt="Primundus">';
const SCHRITTE = FRAGEN.length + 1;
const kopf = (rechts: string, n: number) =>
  `<div class="kopf">${LOGO}<span>${rechts}</span></div><div class="balken" aria-hidden="true">${Array.from({ length: SCHRITTE }, (_, j) => `<i${j < n ? ' class="v"' : ''}></i>`).join('')}</div>`;
const unten = (knopf: string, zurueck = true) =>
  `<p class="e" role="alert"></p><div class="unten">${zurueck ? '<button type="button" class="z">Zurück</button>' : ''}<button type="button" class="w">${knopf}</button></div>`;

function frageHtml(f: FbFrage, i: number, a: Antworten): string {
  const w = a[f.key];
  const titel = `<h1 id="q${i}" tabindex="-1">${esc(f.frage)}</h1>`;
  const ort = f.feld ? `<input class="ein" data-key="ort" type="text" maxlength="120" autocomplete="off" aria-labelledby="q${i}" placeholder="${esc(f.feld)}" value="${esc(String(a.ort ?? ''))}">` : '';
  const eingabe = f.optionen
    ? `<div role="${f.mehrere ? 'group' : 'radiogroup'}" aria-labelledby="${f.feld ? 'h' : 'q'}${i}">${f.optionen.map((o) =>
      `<label class="o${f.mehrere ? ' m' : ''}"><input type="${f.mehrere ? 'checkbox' : 'radio'}" name="${f.key}" value="${esc(o)}"${Array.isArray(w) && w.includes(o) ? ' checked' : ''}><b aria-hidden="true"></b><span>${esc(o)}</span></label>`).join('')}</div>`
    : `<textarea data-key="${f.key}" maxlength="4000" aria-labelledby="q${i}" aria-describedby="h${i}" placeholder="Deine Antwort">${esc(typeof w === 'string' ? w : '')}</textarea>`;
  return `<section class="s" hidden>${kopf(`${i + 1} von ${FRAGEN.length}`, i + 1)}<p class="thema">${esc(f.thema)}</p>${f.lage ? `<div class="lage">${esc(f.lage)}</div>` : ''}${titel}${ort}<p class="h" id="h${i}">${esc(f.hinweis)}</p>${eingabe}${unten('Weiter')}</section>`;
}

/** Terminliste; wird nach „gerade vergeben“ vom Server neu geliefert. */
export function termineHtml(tage: TerminTag[], erreichbar = ''): string {
  const zeige = 4;
  return tage.map((t, i) => `<fieldset class="tag"${i >= zeige ? ' hidden' : ''}><legend>${esc(t.text)}</legend><div class="zeiten">${t.zeiten.map((z) =>
    `<label class="zeit"><input type="radio" name="termin" value="${t.tag}T${z}">${z}</label>`).join('')}</div></fieldset>`).join('')
    + (tage.length > zeige ? '<button type="button" class="mehr">Weitere Tage zeigen</button>' : '')
    + `<label class="o"><input type="radio" name="termin" value="${KEIN_TERMIN}"><b aria-hidden="true"></b><span>Keiner der Termine passt mir</span></label><input class="ein wann" data-key="erreichbar" type="text" maxlength="300" autocomplete="off" aria-label="Wann können wir dich am besten erreichen?" placeholder="Wann erreichen wir dich am besten?" value="${esc(erreichbar)}">`;
}

export function dankeHtml(name: string, termin: string | null): string {
  const v = vorname(name);
  return `<h1 tabindex="-1">Danke${v ? `, ${esc(v)}` : ''}! ${termin ? 'Dein Telefontermin steht fest.' : 'Deine Antworten sind da.'}</h1>${termin
    ? `<p>Wir haben deine Antworten bekommen und rufen dich zu diesem Termin an:</p><p><b>${esc(terminText(termin))}</b></p><p>Dir kommt etwas dazwischen? Schreib uns an <a href="mailto:info@primundus.de">info@primundus.de</a>.</p>`
    : '<p>Wir melden uns bei dir und finden einen Termin, der dir passt.</p>'}`;
}

const seite = (inhalt: string, skript = '') => `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Deine Bewerbung | Primundus</title><link rel="icon" href="/icon.png"><style>${CSS}</style></head><body><main>${inhalt}</main>${skript}</body></html>`;
const danke = (inhalt: string, versteckt: boolean) => `<section class="s gross" id="danke"${versteckt ? ' hidden' : ''}><div class="kopf">${LOGO}</div><div id="dankeText">${inhalt}</div></section>`;

export const fertigSeite = (name: string, termin: string | null) => seite(danke(dankeHtml(name, termin), false));
export const unbekanntSeite = () => seite(`<section class="s gross"><div class="kopf">${LOGO}</div><h1>Diesen Link kennen wir nicht.</h1><p>Öffne bitte den Link aus unserer E-Mail noch einmal. Klappt es nicht, schreib uns an <a href="mailto:info@primundus.de">info@primundus.de</a>.</p></section>`);

export function fragebogenSeite(name: string, a: Antworten, tage: TerminTag[]): string {
  const v = vorname(name);
  const start = `<section class="s gross"><div class="kopf">${LOGO}</div><h1 tabindex="-1">${v ? `${esc(v)}, schön` : 'Schön'}, dass du Vertriebspartner werden willst.</h1>
<p>Als Vertriebspartner von Primundus bist du selbstständig und bekommst ein eigenes Gebiet. Dort gewinnst du Familien, die eine 24-Stunden-Pflege zu Hause suchen, und bist ihr Ansprechpartner.</p>
<p>Damit wir uns auf unser Gespräch vorbereiten können, haben wir ${FRAGEN.length} Fragen an dich. Das dauert 10 bis 15 Minuten. Am Ende suchst du dir einen Termin für das Gespräch aus.</p>
<p>Schreib einfach so, wie du sprichst.</p>${unten('Los geht’s', false)}<p class="fuss">Wir nutzen deine Antworten nur für deine Bewerbung. Bitte nenne keine Namen von Kunden oder anderen Personen. <a href="https://www.primundus.de/datenschutz" target="_blank" rel="noopener">Datenschutz</a></p></section>`;
  const termin = `<section class="s" hidden>${kopf('Termin', SCHRITTE)}<p class="thema">Unser Gespräch</p><h1 id="qt" tabindex="-1">Wann dürfen wir dich anrufen?</h1><p class="h">Such dir einen Tag und eine Uhrzeit aus. Wir rufen dich unter der Nummer an, die du bei deiner Bewerbung angegeben hast.</p><div id="termine" role="group" aria-labelledby="qt">${termineHtml(tage, String(a.erreichbar ?? ''))}</div>${unten('Antworten absenden')}</section>`;
  const skript = `<script>(function(){
var S=[].slice.call(document.querySelectorAll('main>.s')),D=S.pop(),n=0,letzte='',kette=Promise.resolve(),zu=false,ziel='/api'+location.pathname.replace(/\\/$/,'');
function lies(){var a={};document.querySelectorAll('[data-key]').forEach(function(x){a[x.dataset.key]=x.value});
document.querySelectorAll('.o input:checked').forEach(function(x){if(x.name!=='termin')(a[x.name]=a[x.name]||[]).push(x.value)});return a}
function post(b,bleib){return fetch(ziel,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b),keepalive:!!bleib})}
function sichern(bleib){var a=lies(),j=JSON.stringify(a);if(zu||j===letzte)return;letzte=j;
kette=kette.then(function(){return post({antworten:a},bleib)}).then(function(r){if(!r.ok)letzte=''},function(){letzte=''})}
function zeig(i){n=i;S.forEach(function(s,k){s.hidden=k!==i});window.scrollTo(0,0);S[i].querySelector('h1').focus({preventScroll:true})}
function fehler(t){S[n].querySelector('.e').textContent=t}
letzte=JSON.stringify(lies());history.replaceState({n:0},'');
window.addEventListener('popstate',function(e){if(!zu){sichern();zeig((e.state&&e.state.n)||0)}});
document.addEventListener('visibilitychange',function(){if(document.visibilityState==='hidden')sichern(true)});
document.addEventListener('click',function(e){var t=e.target;
if(t.closest('.z'))return history.back();
if(t.closest('.mehr')){document.querySelectorAll('.tag').forEach(function(x){x.hidden=false});return t.closest('.mehr').remove()}
var w=t.closest('.w');if(!w||zu)return;
if(n<S.length-1){sichern();zeig(n+1);history.pushState({n:n},'');return}
var g=document.querySelector('[name=termin]:checked');if(!g)return fehler('Bitte such dir einen Termin aus oder tippe auf „Keiner der Termine passt mir“.');
fehler('');w.disabled=true;w.textContent='Wird gesendet …';
kette.then(function(){return post({antworten:lies(),termin:g.value,fertig:true})}).then(function(r){return r.json().then(function(d){
if(r.ok){zu=true;document.getElementById('dankeText').innerHTML=d.html;S.forEach(function(s){s.hidden=true});D.hidden=false;window.scrollTo(0,0);D.querySelector('h1').focus({preventScroll:true});return}
if(d.termine){document.getElementById('termine').innerHTML=d.termine;return fehler('Dieser Termin ist gerade vergeben worden. Bitte such dir einen anderen aus.')}
throw 0})}).catch(function(){fehler('Das Absenden hat nicht geklappt. Bitte prüfe deine Internetverbindung und tippe noch einmal auf den Knopf.')}).then(function(){w.disabled=false;w.textContent='Antworten absenden'})});
})();</script>`;
  return seite(`<noscript><p>Bitte schalte JavaScript ein oder schreib uns an info@primundus.de.</p></noscript>${start}${FRAGEN.map((f, i) => frageHtml(f, i, a)).join('')}${termin}${danke('', true)}`, skript);
}
