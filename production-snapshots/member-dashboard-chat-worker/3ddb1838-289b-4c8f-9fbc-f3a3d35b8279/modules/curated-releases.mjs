const root = 'curated-publication/v1/';
export const catalog = 'https://drive.google.com/drive/folders/1pr8X4sk7A_5vPZxG5syp5fmgEs9fZF77?usp=sharing';
const modelId = /^rec[A-Za-z0-9]{14,24}$/;
const eventId = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.json$/;
const unavailable = () => ({known:false,items:[]});
const escape = value => String(value).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');

async function publicSearch(request,env,query){
  const url=new URL('/member/api/liff/booking/search',request.url);
  url.search=new URLSearchParams({scope:'public',...query}).toString();
  const headers=new Headers({accept:'application/json'});
  if(request.headers.has('cookie'))headers.set('cookie',request.headers.get('cookie'));
  const response=await env.MEMBER_PAGES_WORKER.fetch(new Request(url,{headers,redirect:'manual',signal:AbortSignal.timeout(3500)}));
  if(!response.ok)throw Error('catalog unavailable');
  const result=await response.json();
  if(result?.ok!==true || result.scope!=='public' || !Array.isArray(result.items))throw Error('catalog unverified');
  return result;
}

function publicItem(row){
  return modelId.test(row?.model_id) && row.scope==='public' && typeof row.display_name==='string' && row.display_name.trim().length>0;
}

async function readReleaseTimes(bucket){
  const readiness=await bucket.get(root+'ready');
  const complete=readiness!==null && (await readiness.text())==='curated-publication-v1';
  if(readiness && !complete)throw Error('invalid coverage');
  const first=new Map(),prefix=root+'opened/';
  let cursor;
  do{
    const page=await bucket.list({prefix,limit:100,...(cursor?{cursor}:{})});
    if(!Array.isArray(page.objects)||typeof page.truncated!=='boolean')throw Error('incomplete listing');
    for(const obj of page.objects){
      const parts=obj.key.split('/');
      if(!obj.key.startsWith(prefix)||parts.length!==5||!modelId.test(parts[3])||!eventId.test(parts[4]))throw Error('invalid release');
      const id=parts[3], time=obj.uploaded?.getTime();
      if(!Number.isFinite(time)||time>Date.now())throw Error('invalid release date');
      if(!first.has(id)||time<first.get(id))first.set(id,time);
    }
    if(page.truncated&&(!page.cursor||cursor===page.cursor))throw Error('incomplete listing');
    cursor=page.truncated?page.cursor:undefined;
  }while(cursor);
  return {complete,first};
}

export async function recentCurated(request,env){
  try{
    const {complete,first}=await readReleaseTimes(env.CURATED_PROFILE_PUBLICATIONS);
    const rows=[...first].sort(([a,t],[b,u])=>u-t||a.localeCompare(b));
    const items=[];
    for(let i=0;i<rows.length && items.length<8;i+=4){
      const batch=await Promise.all(rows.slice(i,i+4).map(async ([id,time])=>{
        const result=await publicSearch(request,env,{q:id});
        if(result.items.some(v=>!publicItem(v)||v.model_id!==id)||result.items.length>1)throw Error('unexpected profile');
        return result.items.length?{id,time,name:result.items[0].display_name.slice(0,80)}:null;
      }));
      items.push(...batch.filter(Boolean));
    }
    if(items.length || complete)return {known:true,items:items.slice(0,8)};
    // A fresh local index cannot establish zero. Only accept an explicitly verified
    // production feed or a coverage marker supplied by the authoritative publisher.
    const source=await publicSearch(request,env,{order:'recent'});
    if(source.order!=='recent'||source.items.some(row=>!publicItem(row)||typeof row.opened_at!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(row.opened_at)||!Number.isFinite(Date.parse(row.opened_at))||Date.parse(row.opened_at)>Date.now()))return unavailable();
    if(!source.items.length && source.complete!==true)return unavailable();
    return {known:true,items:source.items.map(row=>({id:row.model_id,time:Date.parse(row.opened_at),name:row.display_name.slice(0,80)})).sort((a,b)=>b.time-a.time||a.id.localeCompare(b.id)).slice(0,8)};
  }catch{return unavailable();}
}

export function addRecentSection(html,state,english){
  const heading=english?'New models':'นายแบบใหม่';
  const missing=english?'New profiles are temporarily unavailable.':'ยังอ่านรายชื่อนายแบบใหม่ไม่ได้';
  const none=english?'No new profiles with a verified opening date.':'ยังไม่มีนายแบบใหม่ที่ยืนยันวันเปิดโปรไฟล์';
  const when=new Intl.DateTimeFormat(english?'en-GB':'th-TH',{timeZone:'Asia/Bangkok',day:'numeric',month:'short',year:'numeric'});
  const list=state.items.length?'<ul>'+state.items.map(p=>'<li><strong data-profile-name>'+escape(p.name)+'</strong> · '+(english?'Opened ':'เปิดโปรไฟล์ ')+when.format(p.time)+'</li>').join('')+'</ul>':'<p role="status" data-mmd-label>'+(state.known?none:missing)+'</p>';
  const panel='<section class="mmd-discovery" style="margin:16px;padding:16px;font:inherit"><h2 data-mmd-label>'+heading+'</h2>'+list+'<a style="color:inherit;text-decoration:underline" href="'+catalog+'">'+'<span data-mmd-label>'+(english?'Public Models':'ดูนายแบบทั้งหมด')+'</span> →</a></section>';
  const anchor='%%POINTS%%</div></section>';
  return html.replace(anchor,()=>anchor+panel);
}
