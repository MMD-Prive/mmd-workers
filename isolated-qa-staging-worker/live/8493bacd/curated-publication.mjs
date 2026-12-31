export const prefix = 'curated-publication/v1/';
export const marker = 'curated-publication-v1';
const events = prefix + 'opened/';
const legacy = new Set(['nine', 'win']);
const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const eventKey = /^([a-z0-9-]+)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.json$/;
const dateFormat = new Intl.DateTimeFormat('th-TH', {timeZone:'Asia/Bangkok', day:'numeric', month:'short', year:'numeric'});
const escape = s => s.replace(/[<>&"']/g, c => '&#' + c.charCodeAt(0) + ';');
export function validProfile(p) {
  return p?.scope === 'curated' && typeof p.id === 'string' && p.id.length <= 64 && slug.test(p.id)
    && !legacy.has(p.id) && typeof p.name === 'string' && p.name.trim().length > 0 && p.name.length <= 80
    && typeof p.intro === 'string' && p.intro.length <= 500
    && (p.image === undefined || (typeof p.image === 'string' && /^\/assets\/curated\/[a-zA-Z0-9_-]+\.(webp|jpeg|jpg|png)$/.test(p.image)));
}
export async function readCuratedPublications(bucket) {
  try {
    const ready = await bucket.get(prefix + 'ready');
    if (!ready || await ready.text() !== marker) throw Error('source not ready');
    const first = new Map();
    let cursor;
    do {
      const list = await bucket.list({prefix:events, limit:100, ...(cursor ? {cursor} : {})});
      if (!Array.isArray(list.objects) || typeof list.truncated !== 'boolean') throw Error('incomplete listing');
      for (const item of list.objects) {
        const match = eventKey.exec(item.key.slice(events.length));
        if (!match || !item.key.startsWith(events)) throw Error('invalid release key');
        const obj = await bucket.get(item.key);
        const profile = await obj?.json();
        if (!validProfile(profile) || profile.id !== match[1]) throw Error('invalid release');
        const time = obj.uploaded.getTime();
        if (!Number.isFinite(time)) throw Error('invalid release time');
        const previous = first.get(profile.id);
        if (!previous || time < previous.time || (time === previous.time && item.key < previous.key)) {
          first.set(profile.id, {...profile, time, key:item.key});
        }
      }
      if (list.truncated && (!list.cursor || cursor === list.cursor)) throw Error('incomplete listing');
      cursor = list.truncated ? list.cursor : undefined;
    } while (cursor);
    return {read:true, profiles:[...first.values()].sort((a,b) => b.time - a.time || a.id.localeCompare(b.id))};
  } catch {
    return {read:false, profiles:[]};
  }
}
function profileMarkup(p) {
  const name = escape(p.name);
  const title = 'เปิดโปรไฟล์ ' + dateFormat.format(p.time);
  const visual = p.image ? '<img src="' + p.image + '" alt="' + name + '">' : '<span class="profile-initial" aria-hidden="true">' + escape(Array.from(p.name.trim())[0]) + '</span>';
  const card = '<a class="model-card" href="?model=' + p.id + '"><div class="portrait">' + visual + '</div><div class="model-meta"><strong>' + name + '</strong><span class="round-arrow">↗</span></div><span class="date">' + title + '</span></a>';
  const detail = '<section class="subview" data-page="profile-' + p.id + '"><a class="back" href="/my-mmd/home">‹ กลับหน้าหลัก</a><h1>' + name + '</h1>' + (p.image ? visual : '') + '<p>' + escape(p.intro) + '</p><p>' + title + '</p></section>';
  return {card,detail};
}
export function curatedResult(url,state,template,catalog,page) {
  const model = url.searchParams.get('model');
  if (model !== null && !legacy.has(model) && !state.profiles.some(p=>p.id===model))
    return page(state.read ? 'ไม่พบโปรไฟล์ตามสิทธิ์' : 'ยังอ่านโปรไฟล์ไม่ได้', state.read ? 404 : 503);
  if (model === null && url.searchParams.get('after') === 'ad' && state.read && !state.profiles.length)
    return new Response(null,{status:303,headers:{location:catalog,'cache-control':'private, no-store','referrer-policy':'no-referrer'}});
  const profiles = state.profiles.map(profileMarkup);
  const empty = state.read ? 'ยังไม่มีนายแบบใหม่ที่ยืนยันวันเปิดโปรไฟล์' : 'ยังอ่านรายชื่อนายแบบใหม่ไม่ได้';
  const grid = profiles.length ? '<div class="models">' + profiles.map(p=>p.card).join('') + '</div>' : '<p role="status">' + empty + '</p>';
  return template.replaceAll('https://www.mmdbkk.com/profiles#profiles',catalog)
    .replace(/<div class="models">(?:<a class="model-card"[\s\S]*?<\/a>)+<\/div>/g,()=>grid)
    .replace(/<p>เปิดโปรไฟล์ [^<]+<\/p>/g,'<p>ยังไม่มีวันที่ยืนยันการเปิดโปรไฟล์</p>')
    .replace('<section class="subview" data-page="kenji">',()=>profiles.map(p=>p.detail).join('') + '<section class="subview" data-page="kenji">')
    .replace("if(empty&&(requested==='home'||requested==='newest')){location.replace(host.dataset.catalog);return}",'')
    .replace(/const sample=new URLSearchParams\(location.search\).get\('sample'\);\s*const empty=[^;]+;/,'')
    .replace('data-count="2"', 'data-count="'+profiles.length+'"')
    .replace('</head>','<style>.profile-initial{display:grid;place-items:center;height:100%;min-height:130px;background:#221d18;color:#e9c784;font:48px Georgia,serif}</style></head>');
}
