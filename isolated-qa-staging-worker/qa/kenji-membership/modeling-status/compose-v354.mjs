// Offline only. Apply to an isolated QA export, never to the older Git runtime
// or a customer Worker. No deployment, bindings, account or entitlement writes.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const digest = source => createHash('sha256').update(source).digest('hex');
const qaLiff = 'https://liff.line.me/2012247942-w3oDpgpB';
const finalHashes = {
  'kenji-lv15.mjs': '0fb1098380ae1045638d39a687faeca908dfabef75303165b120186e832bc09a',
  'kenji-page.mjs': '4453ddd86b8214cfc692e2ea3b0686f591971b9d3f06d7fb98c57e05796c8d17',
  'home-grants.mjs': 'be211fc78eb4b35139019da536072768e6733b2cff0c4cef840f29db5ee9c9a6',
  'hardlock-home.mjs': '29c492ea5d2815db808967e94a90c28f581f1bef24e4918c43bd6fa9a04edb07'
};

function once(source, anchor, replacement) {
  if (source.split(anchor).length !== 2) throw Error('Unexpected QA source or duplicate anchor');
  return source.replace(anchor, () => replacement);
}

// Changes introduced in v351. Keep the authenticated Home audience unchanged.
export function verifiedStatusLink(source) {
  return once(source, "rt.qaHome[0]?.qaSummary?'<a", "(rt.qaHome[0]?.qaSummary || (rt.qaHome.length===1 && rt.qaHome[0]?.verified===true))?'<a");
}

export function standardHome(source) {
  const profile = `    if(world==='private'){
      const res=await fetch('/member/api/liff/profile'`;
  source = once(source, profile, `    if(world==='public'){
      const profile=await fetch('/member/kenji/profile',{headers:{'X-Kenji':'15','X-QA-View':'home'},
        credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(13500)});
      if(profile.status!==204){
        if(!profile.ok)throw Error();
        const p=await profile.json();
        if(p.source!=='isolated_qa_receipt'||p.qaOnly!==true||p.lane!=='curated'||p.tier!=='Standard'||
           p.state!=='active'||!p.date||!p.summary)throw Error();
        rt.qaHome=[{label:'Standard · สมาชิกปัจจุบัน',date:p.date,qaSummary:p.summary}];
        rt.qaReadError=null;
        if(badge)badge.textContent='QA · Standard · ถาม Kenji ↗';
        return;
      }
    }
` + profile);
  source = once(source, `        if(r.verified)return`, `        if(r.qaSummary)return '<div class="member-card"><small>MY MMD · QA</small><h2>MY STATUS</h2><p>'+esc(r.qaSummary)+'</p></div>';
        if(r.verified)return`);
  const original = `+'<a class="secondary" href="/member/liff?intent=status&amp;view=overview&amp;world='+
        (sig()?'private':'public')+'">ดู MY STATUS</a>'`;
  return once(source, original, `+(rt.qaHome[0]?.qaSummary?'<a class="secondary" href="/member/kenji#my-status">ดู MY STATUS กับ Kenji</a>':'<a class="secondary" href="/member/liff?intent=status&amp;view=overview&amp;world='+
        (sig()?'private':'public')+'">ดู MY STATUS</a>')`);
}

export function standardPage(html) {
  html = once(html, `function intent(s){`, `function intent(s){
 if(/^my status$/i.test(s.trim()))return 'status';`);
  html = once(html, ` const curated=p?.source===`, ` const standard=p?.qaOnly===true&&p.source==='isolated_qa_receipt'&&p.lane==='curated'&&p.tier==='Standard'&&p.state==='active'&&!!p.summary;
 const curated=p?.source===`);
  html = once(html, ` example=isPrivate?`, ` example=standard?{tier:'Standard · QA',expiry:p.date,points:p.points?.confirmedBalance,qaStatus:true}:isPrivate?`);
  html = once(html, ` notice=isPrivate?`, ` notice=standard?'QA · Standard · ข้อมูลทดสอบ':isPrivate?`);
  html = once(html, `  if(selected==='status')message`, `  if(selected==='status'&&!example?.qaStatus)message`);
  html = once(html, ` message(b.textContent,true);act(b.dataset.action);`, ` if(b.dataset.action==='status'&&example?.qaStatus){
  if(busy)return;
  input.value='MY STATUS';by('form').requestSubmit();
 }else{message(b.textContent,true);act(b.dataset.action)}`);
  html = once(html, `request().then(show).catch(()=>show(null)).finally(()=>lock(false));`, `request().then(p=>{
 show(p);
 if(example?.qaStatus&&location.hash==='#my-status'){
  message(p.summary);
  by('form').closest('section').scrollIntoView({block:'start'});
 }
}).catch(()=>show(null)).finally(()=>lock(false));`);
  html = once(html, `  else message('AI ยังไม่พร้อม กรุณาลองใหม่ครับ');`, `  else if(selected==='status'&&example?.qaStatus){log.replaceChildren();panel.replaceChildren();show(null);message('รอตรวจสอบข้อมูลสมาชิก QA ครับ')}
  else message('AI ยังไม่พร้อม กรุณาลองใหม่ครับ');`);
  return html;
}

// Keep the HIMA destination from the input release. Only the MY MMD links
// should use LIFF while the account is unknown or the session is expired.
export function guestPage(html) {
  const banner = html.split('\n').find(line => line.includes("if(!example){const a=el('a',' · เปิด MY MMD ↗')"));
  if (!banner) throw Error('Missing Guest entry');
  const guest = once(once(banner, 'if(!example)', 'if(guest)'), "a.href='/my-mmd/entry'", 'a.href=qaLiff');
  html = once(html, banner, '');
  html = once(html, 'function render(){', `const qaLiff='${qaLiff}';
function renderEntryLinks(){
 const guest=root.dataset.lane==='guest';
 for(const a of root.querySelectorAll('[data-qa-mmd-entry]'))a.href=example?'/my-mmd/entry':qaLiff;
${guest}
}
function render(){`);
  html = once(html, " by('qa').textContent=notice;", " by('qa').textContent=notice;\n renderEntryLinks();");
  const href = 'href="/my-mmd/entry"';
  if (html.split(href).length !== 5) throw Error('Unexpected MY MMD links');
  return html.replaceAll(href, `data-qa-mmd-entry href="${qaLiff}"`);
}

export function flexibleCard(source) {
  return once(source, 'if(r.qaSummary)return \'<div class="member-card">',
    'if(r.qaSummary)return \'<div class="member-card qa-standard-status">');
}

export function cardStyles(source) {
  const end = `system-ui;white-space:nowrap}`;
  const rules = [
    '.member-card.qa-standard-status{box-sizing:border-box;display:block;height:auto;min-height:0;max-height:none;aspect-ratio:auto;padding:22px 20px 24px;isolation:isolate}',
    '.member-card.qa-standard-status>*{position:relative;inset:auto;z-index:1;display:block;height:auto;max-height:none;white-space:normal;overflow-wrap:anywhere}',
    '.member-card.qa-standard-status h2{font-size:25px;line-height:1.25;margin:10px 0 16px}',
    '.member-card.qa-standard-status p{font:400 15px/1.7 system-ui;letter-spacing:normal;text-transform:none;margin:0;overflow:visible;text-wrap:pretty}'
  ];
  return once(source, end, end + rules.join(''));
}

const decodePage = source => JSON.parse(source.slice('export default '.length).trim().replace(/;$/, ''));
const encodePage = html => 'export default ' + JSON.stringify(html) + ';\n';

// The reviewed v353 export already has the v351 Standard reader. Earlier
// exports keep their own HIMA route. Refuse any unreproduced output.
export function composeModelingStatus(modules) {
  const output = {};
  const reader = 'kenji-lv15.mjs', home = 'home-grants.mjs';
  const skin = 'hardlock-home.mjs', page = 'kenji-page.mjs';
  for (const name of Object.keys(finalHashes)) {
    if (typeof modules[name] !== 'string') throw Error('Missing QA module ' + name);
  }
  const oldPage = digest(modules[page]);
  const earlierHima = [
    'b70f991b1c8ff7ac73c58a999541e34221b371030e5bdeb824b8751b5d9ce24d',
    '4fb878f38222d90b95b01348e7a962a4179cfb7298aac67d325a09fedc0c0c93',
    '81b68b4a270f8d485bfcab7c3d54db958afaea2f04f294e1ce1a7204a50b4052'
  ];
  const expected = {...finalHashes};
  if (earlierHima.includes(oldPage)) expected[page] = '4fb878f38222d90b95b01348e7a962a4179cfb7298aac67d325a09fedc0c0c93';
  if (digest(modules[reader]) === 'deec55bf182f775d5e52ed983e8c4d32cef0958ccdb6dcf39867a8381d629cec') {
    output[reader] = readFileSync(new URL('./kenji-lv15.mjs', import.meta.url), 'utf8');
  }
  if (digest(modules[home]) !== expected[home]) {
    const base = digest(modules[home]) === '9b761d7d281322815782c4320df4e3c8f261d73ccde53a7f8398e3cc72e15240'
      ? standardHome(modules[home]) : modules[home];
    // v374 also accepts the already styled v354 Home module.
    const styled = digest(base) === 'e229bd81dc83a58892d574959eee3e6de15d60b426192df3d2aa2891a68db'
      ? base : flexibleCard(base);
    output[home] = verifiedStatusLink(styled);
  }
  if (digest(modules[skin]) !== expected[skin]) output[skin] = cardStyles(modules[skin]);
  if (oldPage !== expected[page]) {
    const html = decodePage(modules[page]);
    output[page] = encodePage(guestPage(oldPage === earlierHima[0] ? standardPage(html) : html));
  }
  for (const [name, hash] of Object.entries(expected)) {
    if (digest(output[name] ?? modules[name]) !== hash) throw Error('Unrecognized QA module ' + name);
  }
  return output;
}
