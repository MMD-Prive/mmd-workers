// The one page behind every button in the model's LINE card. Two worlds: ivory and red, or lit stone and gold.
import { DIGITS_FONT, MMD_LOGO, SIGIL_LOGO, SIGIL_WALL, THAI_500, THAI_700 } from './model-line-art.mjs';
import { MODEL_TAP_PATH } from './model-line-checkin.mjs';
import { STOPS } from './model-line-steps.mjs';

export const worldOf = lane => lane === 'private_model' ? 'sigil' : 'curated';
// Per's own LINE, already public on mmdbkk.com/per.
export const PER_LINE = 'https://line.me/ti/p/LpWd-MVcJA';

export const JOB_CSS = `*,*:before,*:after{box-sizing:border-box}[hidden]{display:none!important}
:root{--wall:#8c1529;--wall-ink:#fff6ea;--wall-soft:#f0cfc6;--ground:#f8f7f4;--ink:#242621;--soft:#64665d;--line:#cfcfc6;--go:#242621;--go-ink:#fffefa;--sos:#8c1529;--mark:#8c1529}
.sigil{--wall:#1a1510;--wall-ink:#f7f1e3;--wall-soft:#e0d3b8;--ground:#1d1915;--ink:#f7f1e3;--soft:#cbbfa8;--line:#574c3c;--go:#dcbd80;--go-ink:#1a1409;--sos:#dcbd80;--mark:#dcbd80;color-scheme:dark}
body.lost{--wall:#242621;--wall-soft:#cfcfc6}html{background:#1d1915}body{margin:0;min-height:100dvh;display:flex;flex-direction:column;background:var(--ground);color:var(--ink);font:500 18px/1.55 "Job Thai","Noto Sans Thai",system-ui,sans-serif;-webkit-text-size-adjust:100%}
#wall{flex:1;display:flex;flex-direction:column;justify-content:space-between;gap:16px;padding:max(20px,env(safe-area-inset-top)) 26px 52px;background-color:var(--wall);color:var(--wall-ink)}
.top{display:flex;justify-content:flex-end}
.logo{margin-top:4px;height:28px;align-self:flex-start;aspect-ratio:240/103;background:right center/contain no-repeat}.sigil .logo{height:44px;aspect-ratio:420/262}
#time{margin:0;font:400 100px/.9 "Job Digits",Georgia,serif;letter-spacing:-.03em;margin-left:-4px}#time.word{font:700 44px/1.35 "Job Thai","Noto Sans Thai",sans-serif;letter-spacing:0;margin-left:0}
#sub{margin:14px 0 0;color:var(--wall-soft)}#place{margin:16px 0 0;font-size:23px;font-weight:700;line-height:1.4}#scope{margin:4px 0 0}#pay{margin:14px 0 0;font-size:26px;font-weight:700}
#sheet{margin-top:-28px;padding-top:4px;border-radius:28px 28px 0 0;background:var(--ground);position:relative}#way{list-style:none;display:flex;margin:20px 16px 0;padding:0;position:relative}#way:before,#way:after{content:"";position:absolute;top:12px;left:10%;height:2px;background:var(--line)}#way:before{right:10%}#way:after{width:calc(var(--at,0)*20%);background:var(--mark);transition:width .5s ease}
#way li{flex:1;display:flex;flex-direction:column;align-items:center;gap:5px;font-size:14px;color:var(--soft);position:relative;z-index:1}#way li:before{content:"";width:14px;height:14px;margin:6px;border-radius:50%;background:var(--ground);border:2px solid var(--line);transition:background .5s,border-color .5s}
#way li.past:before{background:var(--mark);border-color:var(--mark)}#way li.now{color:var(--ink);font-weight:700}#way li.now:before{width:26px;height:26px;margin:0;background:var(--mark);border:7px solid var(--ground);box-shadow:0 0 0 2px var(--mark)}
#dock{flex:none;padding:18px 22px max(20px,env(safe-area-inset-bottom));display:flex;flex-direction:column;gap:12px}
h1{margin:0;font-size:25px;font-weight:700;line-height:1.4;text-wrap:balance}#note{margin:2px 0 0;color:var(--soft);white-space:pre-line}[role=status]{padding:0 4px 4px}
button,.call{appearance:none;display:flex;align-items:center;justify-content:center;width:100%;min-height:58px;padding:8px 18px;border:1.5px solid var(--line);border-radius:40px;background:transparent;color:var(--ink);font:700 19px/1.4 "Job Thai","Noto Sans Thai",system-ui,sans-serif;text-decoration:none;cursor:pointer;-webkit-tap-highlight-color:transparent}
#buttons{display:flex;flex-direction:column;gap:10px}#buttons button.go{min-height:74px;font-size:24px;background:var(--go);border-color:var(--go);color:var(--go-ink)}button:active{transform:scale(.985)}button:disabled{opacity:.5}
#eta p{margin:4px 4px 8px;color:var(--soft);font-size:16px}#eta div{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}#eta button{min-height:50px;font-size:17px;padding:4px}
#sos{min-height:54px;border-color:var(--sos);color:var(--sos);margin-top:6px;position:sticky;bottom:max(12px,env(safe-area-inset-bottom));background:var(--ground);box-shadow:0 0 0 12px var(--ground);z-index:2}
:focus-visible{outline:3px solid var(--mark);outline-offset:3px}
#place{white-space:pre-line}#ring{min-height:74px;font-size:24px;background:var(--go);border-color:var(--go);color:var(--go-ink)}
.danger{display:block;margin:4px auto 0;padding:12px 20px;color:var(--soft);font-weight:500;font-size:17px;text-underline-offset:6px}#oops{min-height:50px}
.full #time{font-size:72px}.full #wall{gap:10px;padding-top:16px;padding-bottom:44px}.full #sub,.full #place,.full #pay{margin-top:8px}.sigil.full .logo{height:38px}.full #way{margin-top:14px}.full #dock{padding-top:14px;gap:9px}.full #buttons button.go{min-height:64px}.full button{min-height:50px}
@media(max-height:700px){#time{font-size:72px}#wall{gap:8px;padding:16px 24px 44px}#buttons button.go{min-height:62px}#place{margin-top:8px}#sub{margin-top:8px}#way{margin-top:14px}#dock{padding-top:14px;gap:9px}button{min-height:50px}}@media(max-height:600px){#time{font-size:58px}.logo{height:24px}.sigil .logo{height:34px}}@media(min-width:620px){body{max-width:480px;margin:auto}}@media(prefers-reduced-motion:reduce){*{transition:none!important}}`;
// Loaded after the script so a slow phone gets working buttons first.
export const JOB_FONTS = `@font-face{font-family:"Job Digits";src:url(${DIGITS_FONT})format("woff2");font-display:swap}@font-face{font-family:"Job Thai";font-weight:500;src:url(${THAI_500})format("woff2");unicode-range:U+0E00-0E7F;font-display:swap}@font-face{font-family:"Job Thai";font-weight:700;src:url(${THAI_700})format("woff2");unicode-range:U+0E00-0E7F;font-display:swap}`;
export const WALL_CSS = `.sigil #wall{background-image:linear-gradient(#1a15100d,#1a15104d 55%,#1a1510b3),url(${SIGIL_WALL});background-size:cover;background-position:left center}`;
const ART = world => `<style>${JOB_FONTS}
.logo{background-image:url(${world === 'sigil' ? SIGIL_LOGO : MMD_LOGO})}${world === 'sigil' ? WALL_CSS : ''}</style>`;

export function tapPage({ help, view = false, link }) {
  const world = link?.world === 'sigil' ? 'sigil' : 'curated';
  const plain = { title: 'ปิดหน้านี้ได้เลย', big: link?.kind === 'left' ? 'พักผ่อนนะครับ' : 'โอเคครับ', buttons: [], help: false };
  const text = { ask: 'มีอะไรให้ช่วยครับ', small: 'เรื่องเล็กแค่ไหนก็ทักได้เลย', sending: 'กำลังบอกเปอร์', sent: 'บอกเปอร์แล้วครับ', wait: 'เปิดเสียงมือถือไว้ รอเปอร์โทรกลับนะครับ', unsent: 'ยังส่งไม่ถึงเปอร์', other: 'ทักใน LINE หรือกดอีกครั้งนะครับ', calm: 'ไม่เป็นไรครับ', check: 'เดี๋ยวเปอร์โทรเช็กอีกที', failed: 'สัญญาณสะดุดนิดหน่อย', retry: 'กดอีกครั้ง ถ้ายังไม่ได้ ทักเปอร์นะครับ' };
  return `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>งานของคุณ</title><style>${JOB_CSS}</style></head>
<body class="word ${link ? world : 'lost'}"><main id="wall"><div class="top">${link ? `<div class="logo" role="img" aria-label="${world === 'sigil' ? 'SĪGIL' : 'MMD Privé'}"></div>` : ''}</div><div><p id="time" class="word">${link ? '' : 'ลิงก์เก่าแล้วครับ'}</p><p id="sub"></p><p id="place"></p><p id="scope"></p><p id="pay"></p></div></main>
<div id="sheet"><ol id="way" aria-label="ขั้นตอนงาน" hidden>${STOPS.map(stop => `<li>${stop}</li>`).join('')}</ol>
<section id="dock"><div role="status"><h1 id="h">${link ? 'แป๊บนะครับ' : 'ทักเปอร์ เดี๋ยวส่งให้ใหม่'}</h1><p id="note"></p></div><div id="buttons"></div><div id="eta" hidden><p>จะไปช้า อีกกี่นาทีถึง</p><div></div></div>
<button id="ring" class="go" type="button" hidden>ให้เปอร์โทรหา</button><a id="per" class="call" href="${PER_LINE}"${link ? ' hidden' : ''}>ทักเปอร์</a><button id="back" type="button" hidden>กลับไปหน้างาน</button><a id="call" class="danger" href="tel:191"${link ? ' hidden' : ''}>ฉุกเฉิน โทร 191</a><button id="again" type="button" hidden>ลองอีกครั้ง</button><button id="oops" type="button" hidden>กดผิด</button><button id="sos" type="button" hidden>Help!</button></section></div>
<script>(()=>{const $=i=>document.getElementById(i),t=new URL(location.href).searchParams.get('t'),T=${JSON.stringify(text)};let retry=null,busy=false,red=false;
const post=b=>fetch(${JSON.stringify(MODEL_TAP_PATH)},{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({t,...b}),signal:AbortSignal.timeout(25000)}).then(r=>r.json().then(v=>r.ok&&v.ok===true?v:null)).catch(()=>null);
const put=(i,v)=>{$(i).textContent=v||'';$(i).hidden=!v};const say=(h,n)=>{put('h',h);put('note',n)};
const clear=()=>{for(const i of['eta','sos','ring','per','back','call','again','oops'])$(i).hidden=true;$('buttons').replaceChildren()};
const button=(label,on,go)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=on;if(go)b.className='go';return b};
const show=(v,said)=>{clear();say(v.title,[said,v.note].filter(Boolean).join('\\n'));put('time',v.time||v.big);$('time').className=v.time?'':'word';document.body.classList.toggle('word',!v.time);put('sub',v.sub);put('place',v.place);put('scope',v.scope);put('pay',v.pay);
$('way').hidden=v.stop===undefined;$('way').style.setProperty('--at',v.stop||0);[...$('way').children].forEach((li,i)=>{li.className=i<v.stop?'past':i===v.stop?'now':'';i===v.stop?li.setAttribute('aria-current','step'):li.removeAttribute('aria-current')});
$('buttons').replaceChildren(...v.buttons.map(b=>button(b.label,()=>run(b.action==='refresh'?{a:'view'}:{a:'step',action:b.action}),b===v.buttons[0]&&b.action!=='decline_job')));
$('eta').hidden=!v.eta;document.body.classList.toggle('full',!!(v.eta||v.ask));if(v.eta)$('eta').lastChild.replaceChildren(...v.eta.map(m=>button(m+' นาที',()=>run({a:'step',action:'send_eta',minutes:m}))));$('sos').hidden=!v.help;$('per').hidden=!v.ask};
const run=async b=>{if(busy)return;busy=true;document.querySelectorAll('button:not(#sos)').forEach(x=>x.disabled=true);$('again').hidden=true;const r=await post(b);busy=false;if(red)return;document.querySelectorAll('button').forEach(x=>x.disabled=false);
if(!r){say(T.failed,T.retry);$('buttons').replaceChildren();$('eta').hidden=true;$('sos').hidden=${link?.kind === 'offer'};$('per').hidden=false;retry=()=>run(b.a==='step'?{a:'view'}:b);$('again').hidden=false;return}
show(r.view||${JSON.stringify(plain)},r.said)};
const word=(big,h,n)=>{$('time').className='word';document.body.classList.add('word');put('time',big);put('sub');put('place');put('scope');put('pay');$('way').hidden=true;say(h,n)};
const sos=()=>{red=true;clear();document.body.classList.remove('full');word(T.ask,T.small);for(const i of['ring','per','back','call'])$(i).hidden=false;document.querySelectorAll('button').forEach(x=>x.disabled=false)};
const ring=async()=>{clear();word(T.sending,'');$('per').hidden=$('call').hidden=false;if(await post({a:'help'})){word(T.sent,T.wait);$('oops').hidden=false}else{word(T.unsent,T.other);retry=ring;$('again').hidden=false}$('back').hidden=false};
$('ring').onclick=ring;$('back').onclick=()=>{red=false;busy=false;run({a:'view'})};$('again').onclick=()=>retry&&retry();$('sos').onclick=sos;$('oops').onclick=async()=>{$('oops').hidden=true;if(await post({a:'oops'}))word(T.calm,T.check);else $('oops').hidden=false};
if(${Boolean(link)})${help ? 'sos()' : `run({a:'${view ? 'view' : 'ok'}'})`}})()</script>${ART(world)}</body></html>`;
}
