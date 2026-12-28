/* HTML der Bewerbungsformulare. Bewusst eine eigene kleine Seite statt einer React-Seite unter app/layout.tsx:
 * dort hängen GTM, Clarity, Werbe-Pixel, Cookie-Leiste und unsere Besucherzählung — Bewerber gehören nicht in die
 * Kundenzahlen, und ohne Tracking braucht die (auch polnische) Seite keine Cookie-Leiste. Registry #218. */
import type { Frage, Stelle } from './bewerbung';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function frageHtml(f: Frage, i: number, fehler: string): string {
  const titel = `${i + 1}. ${esc(f.frage)}`;
  if (f.art === 'text') {
    return `<div class="f" data-i="${i}" data-art="text"><label class="q" for="a${i}">${titel}</label><input id="a${i}" type="text" maxlength="120" placeholder="${esc(f.platzhalter ?? '')}" aria-describedby="e${i}"><p class="e" id="e${i}" role="alert"></p></div>`;
  }
  const typ = f.art === 'eine' ? 'radio' : 'checkbox';
  return `<fieldset class="f" data-i="${i}" data-art="wahl" data-fehler="${esc(fehler)}"><legend class="q">${titel}</legend>${f.optionen!.map((o, n) =>
    `<label class="o"><input type="${typ}" name="a${i}" value="${n}"><span class="${typ === 'radio' ? 'b' : 'c'}" aria-hidden="true">${typ === 'radio' ? 'ABCDEF'[n] : ''}</span><span>${esc(o)}</span></label>`).join('')}<p class="e" role="alert"></p></fieldset>`;
}

export function bewerbungHtml(s: Stelle): string {
  const { t } = s;
  let n = 0;
  const seiten = s.seiten.map((fragen, si) => {
    const letzte = si === s.seiten.length - 1;
    const kontakt = !letzte ? '' : ([['name', t.name, 'text', 'name'], ['telefon', t.telefon, 'tel', 'tel'], ['email', t.email, 'email', 'email']] as const)
      .map(([id, l, typ, ac]) => `<div class="f" data-art="${id}"><label class="q" for="${id}">${esc(l)}</label><input id="${id}" type="${typ}" autocomplete="${ac}" maxlength="200" aria-describedby="e-${id}"><p class="e" id="e-${id}" role="alert"></p></div>`).join('')
      + `<p class="d">${esc(t.datenschutz)} <a href="https://www.primundus.de/datenschutz" target="_blank" rel="noopener">${esc(t.datenschutzLink)}</a></p>`;
    return `<section class="s"${si ? ' hidden' : ''}>${si ? '' : `<h1>${esc(s.titel)}</h1><p class="i">${s.einleitung}<b>${esc(s.einleitungFett)}</b></p>`}${fragen.map((f) => frageHtml(f, n++, t.fWahl)).join('')}${kontakt}
<div class="k">${si ? `<button type="button" class="z">${esc(t.zurueck)}</button>` : ''}<button type="submit" class="w">${esc(letzte ? t.absenden : t.weiter)} <span aria-hidden="true">→</span></button></div><p class="e g" role="alert"></p></section>`;
  }).join('');
  const daten = JSON.stringify({ stelle: s.slug, fText: t.fText, fTelefon: t.fTelefon, fEmail: t.fEmail, fSenden: t.fSenden, fLimit: t.fLimit, sendet: t.sendet }).replace(/</g, '\\u003c');
  return `<!DOCTYPE html><html lang="${s.sprache}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow">
<title>${esc(s.titel)} | Primundus</title><link rel="icon" href="/icon.png"><style>
*{box-sizing:border-box}body{margin:0;background:#fff;color:#191715;font:17px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Inter,Helvetica,Arial,sans-serif;-webkit-text-size-adjust:100%}
main{max-width:650px;margin:0 auto;padding:44px 24px 64px}[hidden]{display:none!important}
h1{font-size:33px;line-height:1.15;letter-spacing:-.02em;margin:0 0 28px;overflow-wrap:break-word}.i{margin:0 0 30px}
.f{border:0;margin:0 0 30px;padding:0;min-width:0}.q{display:block;padding:0;margin:0 0 12px;font-size:18px;font-weight:600;line-height:1.35}
.o{display:flex;width:fit-content;max-width:100%;align-items:center;gap:10px;min-height:44px;padding:8px 14px 8px 11px;margin:0 0 10px;border:1px solid #d9d7d5;border-radius:9px;box-shadow:0 1px 2px rgba(0,0,0,.08);cursor:pointer}
.o input{position:absolute;opacity:0;width:1px;height:1px}.b,.c{flex:none;width:20px;height:20px;border-radius:4px;font-size:12px;font-weight:700;line-height:20px;text-align:center}
.b{background:#474543;color:#fff}.c{border:1.5px solid #8d8a87}.o:has(input:checked){border-color:#d9483a;background:#fdf1ef}
.o:has(input:checked) .b{background:#d9483a}.o:has(input:checked) .c{background:#d9483a;border-color:#d9483a;color:#fff;line-height:17px}.o:has(input:checked) .c:before{content:"✓"}
.o:has(input:focus-visible){outline:3px solid #f0b3ac;outline-offset:1px}
.f>input{width:100%;max-width:420px;height:48px;padding:0 13px;border:1px solid #c9c6c3;border-radius:9px;font:inherit;font-size:17px;color:inherit;background:#fff}.f>input:focus{outline:3px solid #f0b3ac;border-color:#d9483a}
.e{color:#b3261e;font-size:15px;margin:6px 0 0}.e:empty{display:none}.d{font-size:14px;color:#6b6865;margin:0 0 24px}.d a{color:inherit}
.k{display:flex;gap:12px;align-items:center}button{font:inherit;font-weight:600;min-height:48px;border-radius:9px;border:0;padding:0 20px;cursor:pointer}.w{background:#d9483a;color:#fff}.w:disabled{opacity:.6}.z{background:#f1efed;color:#191715}
button:focus-visible{outline:3px solid #f0b3ac;outline-offset:2px}
</style></head><body><main><form novalidate>${seiten}</form><div id="danke" tabindex="-1" hidden><h1>${esc(t.danke)}</h1><p>${esc(t.dankeText)}</p></div><noscript><p>info@primundus.de</p></noscript></main>
<script>(function(){
var T=${daten},form=document.querySelector('form'),S=[].slice.call(document.querySelectorAll('.s')),seite=0,sendet=false,fertig=false;
var id=window.crypto&&crypto.randomUUID?crypto.randomUUID():'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g,function(){return Math.floor(Math.random()*16).toString(16)});
function zeig(n){seite=n;S.forEach(function(s,i){s.hidden=i!==n});window.scrollTo(0,0)}
function wert(f){if(f.dataset.art==='wahl')return[].map.call(f.querySelectorAll('input:checked'),function(x){return+x.value});return f.querySelector('input').value.trim()}
function fehler(f){var a=f.dataset.art,w=wert(f),z;if(a==='wahl')return w.length?'':f.dataset.fehler;if(!w)return T.fText;
if(a==='telefon'){z=w.replace(/\\D/g,'').length;return/^\\+?[\\d ()\\/.-]+$/.test(w)&&z>=8&&z<=15?'':T.fTelefon}
if(a==='email')return/^[^\\s@,;<>"]+@[^\\s@,;<>"]+\\.[^\\s@,;<>"]{2,}$/.test(w)?'':T.fEmail;if(a==='name')return w.length<2?T.fText:'';return''}
function setz(f,m){f.querySelector('.e').textContent=m;var i=f.querySelector('input');if(m)i.setAttribute('aria-invalid','true');else i.removeAttribute('aria-invalid')}
form.addEventListener('input',function(e){var f=e.target.closest('.f');if(f)setz(f,'')});
form.addEventListener('click',function(e){if(e.target.closest('.z'))history.back()});
window.addEventListener('popstate',function(e){if(!fertig&&!sendet)zeig((e.state&&e.state.seite)||0)});
history.replaceState({seite:0},'');
form.addEventListener('submit',function(e){e.preventDefault();if(sendet)return;var erste=null;
S[seite].querySelectorAll('.f').forEach(function(f){var m=fehler(f);setz(f,m);if(m&&!erste)erste=f});
if(erste){erste.scrollIntoView({block:'center'});erste.querySelector('input').focus({preventScroll:true});return}
if(seite<S.length-1){zeig(seite+1);history.pushState({seite:seite},'');return}
var k=S[seite].querySelector('.w'),alt=k.innerHTML,g=S[seite].querySelector('.g'),q=new URLSearchParams(location.search),utm={};
['utm_source','utm_medium','utm_campaign','utm_content'].forEach(function(n){if(q.get(n))utm[n]=q.get(n)});
sendet=true;k.disabled=true;k.textContent=T.sendet;g.textContent='';
var a=[].map.call(document.querySelectorAll('.f[data-i]'),wert),v=function(n){return document.getElementById(n).value};
fetch('/api/bewerbung',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:id,stelle:T.stelle,antworten:a,name:v('name'),telefon:v('telefon'),email:v('email'),utm:utm})})
.then(function(r){if(!r.ok)throw r.status;fertig=true;form.hidden=true;var d=document.getElementById('danke');d.hidden=false;window.scrollTo(0,0);d.focus({preventScroll:true})})
.catch(function(x){g.textContent=x===429?T.fLimit:T.fSenden}).then(function(){sendet=false;k.disabled=false;k.innerHTML=alt})});
})();</script></body></html>`;
}
