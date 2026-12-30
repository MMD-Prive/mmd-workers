import {verifiedPublicOnly} from './admin-welcome-lane.mjs';
import {notices} from './job-diagnostics.mjs';
import {foldCopy, languages} from './fold-copy.mjs';
import {assets,root,r5Assets,esc as escape,link as href,strings,bar,welcome,dock,panels,dashboardItem,consoleItem,tartItem} from './r5-ui.mjs';

const paths = new Map([[root,'dashboard'],[root+'/job','console'],[root+'/tart','tart']]);
const files = [...r5Assets,'r5-language.css','fold-ui.css','fold-brand-public.webp','fold-brand-sigil.webp',
  'tart-dash-public.webp','tart-dash-sigil.webp','tart-ask-public.webp','tart-ask-sigil.webp',
  'tart-console-public.webp','tart-console-sigil.webp'];
export const foldAssets = Object.freeze(files);

const tz = 'Asia/Bangkok';

const sideOf = job => {
  if (job?.payout_terms?.money_lane != null && job.payout_terms.money_lane !== job.model_work_lane) return null;
  if (job?.model_work_lane === 'private_model') return 'sigil';
  if (job?.model_work_lane === 'public_model') return 'public';
  return null;
};
const clock = value => {
  const text = String(value ?? '').trim();
  if (/^\d{1,2}:\d{2}$/.test(text)) return text.padStart(5,'0');
  const date = new Date(text);
  return text.includes('T') && !Number.isNaN(date.getTime())
    ? new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:tz}).format(date) : '';
};
function day(job, locale) {
  const raw = String(job.job_date ?? '').trim() || (String(job.start_time ?? '').includes('T') ? String(job.start_time) : '');
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw+'T12:00:00+07:00' : raw);
  return raw && !Number.isNaN(date.getTime())
    ? new Intl.DateTimeFormat(locale,{weekday:'short',day:'numeric',month:'short',timeZone:tz}).format(date) : '';
}

function facts(job, full, text) {
  const start = clock(job.start_time), end = clock(job.end_time);
  const when = [day(job,text.locale), start ? (end ? start+'–'+end : start)+text.timeSuffix : ''].filter(Boolean).join(' · ');
  const pay = Number(job.pay_model_thb);
  const values = [when, job.location_name || job.city];
  if (full) values.push(job.client_name, Number.isFinite(pay) && pay > 0
    ? new Intl.NumberFormat(text.locale).format(pay)+text.currency : '');
  const rows = values.map((value,index) => String(value ?? '').trim()
    ? '<dt>'+text.facts[index]+'</dt><dd>'+escape(value)+'</dd>' : '').join('');
  return rows ? '<dl class="fold-facts">'+rows+'</dl>' : '';
}


const headers = {'Cache-Control':'private, no-store','Content-Type':'text/html; charset=utf-8',
  'Content-Security-Policy':"default-src 'none'; img-src 'self'; font-src 'self'; style-src 'self'; script-src 'self'; connect-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const mime = {css:'text/css',js:'text/javascript',png:'image/png',svg:'image/svg+xml',
  webp:'image/webp',woff2:'font/woff2',ttf:'font/ttf'};
const styles = ['r5-home.css','r5-console.css','r5-worker.css','r5-language.css'].map(file =>
  '<link rel="stylesheet" href="'+assets+file+'">').join('');

export async function foldJobPage(request,env,profileWorker,ctx) {
  const url = new URL(request.url);
  if (url.pathname.startsWith(assets)) {
    const name = url.pathname.slice(assets.length);
    if (!files.includes(name)) return new Response(null,{status:404});
    if (!['GET','HEAD'].includes(request.method)) return new Response(null,{status:405});

    const binding=env.VERIFY_FOLD_ASSETS;
    if (!binding?.fetch) return new Response(null,{status:503});
    const result=await binding.fetch(new Request(new URL('/'+name,url),{method:request.method}));
    if (!result.ok) return new Response(null,{status:result.status});
    const type=name==='fold-brand-public.webp'?'image/svg+xml':mime[name.split('.').pop()];
    const h={'Content-Type':type,'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'};
    if (typeof env.CF_VERSION_METADATA?.id==='string') h['X-Worker-Version-Id']=env.CF_VERSION_METADATA.id;
    return new Response(request.method==='HEAD'?null:result.body,{status:result.status,headers:h});
  }
  const privateEntry=url.pathname==='/sigil/model/console/private-jobs';
  // POST stays on the queue-guarded, HOLD-only path (no confirmation RPC).
  if (privateEntry && request.method!=='GET') return null;
  const ref=url.searchParams.get('booking_ref');
  const target=url.searchParams.get('session_id');
  const targeted=ref!==null || target!==null;
  const view=privateEntry ? (targeted?'console':'dashboard') : paths.get(url.pathname);
  if (!view) return null;
  if (request.method!=='GET') return new Response(null,{status:405});
  const {lang,htmlLang,text}=foldCopy(url.searchParams.get('lang'));
  const c=strings(lang);
  const title=text.title[['dashboard','console','tart'].indexOf(view)];
  const session=privateEntry && ref!==null ? 'job_'+ref : target ?? undefined;
  const switchLabel={th:'เลือกภาษา',en:'Choose language',zh:'切换语言'}[lang];
  const languageLinks=(sid,opening=false)=>'<nav class="locale-strip '+(opening?'opening-lang':'r5-lang')+'" aria-label="'+switchLabel+'">'+languages.map(([key,label,name])=>
    '<a lang="'+(key==='zh'?'zh-Hans':key)+'" href="'+href(url.pathname,key,sid)+'" aria-label="'+name+'"'+
    (lang===key?' aria-current="true"':'')+'>'+label+'</a>').join('')+'</nav>';
  const reply=(content,status=200,world='neutral')=>new Response(
    '<!doctype html><html lang="'+htmlLang+'" data-world="'+(world==='public'?'curated':world)+'"><head><meta charset="utf-8">'+
    '<meta name="viewport" content="width=device-width, initial-scale=1"><title>'+title+' · MY MODEL</title>'+styles+
    '</head><body data-fold-world="'+world+'"><main class="model-v1-app qa-r5">'+
    (world==='neutral'?'<header class="r5-bar neutral-top"><h1>'+title+'</h1>'+languageLinks()+'</header><div class="neutral">'+content+'</div>':content)+
    '</main></body></html>',{status,headers});
  if (url.searchParams.getAll('session_id').length>1) return reply(text.missing,400);
  const {reason,warnings}=notices(lang,text);
  let profile;
  try {
    const response = await profileWorker.fetch(new Request(new URL('/v1/model/profile',url),{headers:request.headers}),env,ctx);
    if (!response.ok) {
      const error=(await response.json().catch(()=>null))?.error;
      const verify='<p class="error"><a href="/sigil/model/console?lang='+lang+'">'+text.verify+'</a></p>';
      if (response.status===409 && error==='model_link_conflict') return reply(reason('binding_unverified'),409);
      if (response.status===401) return reply(reason('session_required')+verify,401);
      if (response.status===403 && error==='model_link_pending') return reply(reason('binding_unverified')+verify,403);
      return reply(reason(error==='verify_fold_queue_unavailable'?'queue_unavailable':'jobs_unavailable'),response.status);
    }
    profile = await response.json();
  } catch { return reply(reason('jobs_unavailable'),503); }
  if (profile?.ok !== true || !Array.isArray(profile.model?.jobs)) return reply(reason('jobs_unavailable'),503);
  const issues={...profile.foldIssues};
  // Apply the same rule at render time, including old URLs and partial DTOs.
  if (issues.scope_unknown && !verifiedPublicOnly(profile.welcome_context))
    issues.binding_unverified=1;
  // Neither service can certify a single lane for the other.
  if (issues.public_unavailable || issues.private_unavailable)
    return reply(warnings(issues,0),503);
  // The service has already removed every contested Public reference.
  // A different verified job must not disappear with it. The duplicate check
  // on actual rendered rows below remains mandatory for every lane.
  if (issues.duplicate_session && !profile.model.jobs.length) return reply(reason('duplicate_session'),409);
  if (issues.binding_unverified)
    return reply(reason('binding_unverified'),privateEntry?403:view==='dashboard'?200:404);
  if (privateEntry) {
    if (profile.model.private_jobs_enabled!==true) return reply(reason('binding_unverified'),403);
    if (url.searchParams.getAll('booking_ref').length>1 ||
        (ref!==null && target!==null) ||
        (targeted && !/^job_privateqa_[0-9a-f]{64}$/.test(session))) return reply(text.missing,400);
  }
  const laneJobs=[];
  const jobs=[];
  for (const job of profile.model.jobs) {
    const lane=sideOf(job);
    const validSession=typeof job?.session_id==='string' && job.session_id.trim().length>0;
    if (lane) laneJobs.push(job);
    if (!validSession) issues.invalid_session=(issues.invalid_session||0)+1;
    else if (!lane) issues.lane_unknown=(issues.lane_unknown||0)+1;
    else jobs.push(job);
  }
  if (new Set(laneJobs.map(sideOf)).size>1)
    return reply(reason('mixed_lanes',0,laneJobs.length),view==='dashboard'?200:409);
  if (new Set(jobs.map(j=>j.session_id)).size!==jobs.length) return reply(reason('duplicate_session'),409);
  if (privateEntry && jobs.some(job=>sideOf(job)!=='sigil')) return reply(text.missing,404);
  const chosen=view==='dashboard'?jobs:jobs.filter(j=>j.session_id===session);
  const warning=warnings(issues,chosen.length);
  if (!chosen.length) {
    if (issues.evidence_unavailable) return reply(warning,503);
    if (view!=='dashboard') return reply(text.missing,404);
    return reply(warning || reason('no_jobs'));
  }
  const side=sideOf(chosen[0]);
  const common={side,c,text,lang};
  const rows=chosen.map((job,index)=>{
    // Display only the backend-issued list. Never derive permissions from status.
    const keys=Array.isArray(job.allowed_actions)? [...new Set(job.allowed_actions)]:[];
    const labels=keys.filter(k=>text.actions.has(k)).map(k=>[k,text.actions.get(k)]);
    const state=job.normalized_state || job.state || job.status;
    const status=state==='confirmed'?c.confirmed:text.states.get(state) || text.updating;
    const rawName=job.job_type || job.public_format;
    const name=view==='console' && typeof rawName==='string' && rawName.trim().toLowerCase()==='pn' ? 'PN' : rawName;
    const title=escape(typeof name==='string'&&name.trim()?name:c.laneNames[side==='sigil'?1:0]);
    const next=labels.length?text.next+' · '+labels.map(([,label])=>label).join(' / '):'';
    const summary=[title,status,next].filter(Boolean).join(' · ');
    const item={...common,id:job.session_id,title,status,labels,next,summary,
      first:index===0,fresh:state==='offered'||state==='confirmed',details:facts(job,view!=='dashboard',text)};
    return view==='dashboard'?dashboardItem(item):view==='console'?consoleItem(item):tartItem(item);
  });
  const id=chosen[0].session_id;
  const head=bar(side,c,languageLinks(view==='dashboard'?undefined:id),view,text,lang,id);
  const footer=view==='tart'?'':dock(c,lang,id,view);
  if (view!=='dashboard') return reply(head+rows[0]+footer,200,side);
  const more=rows.length>1?'<details class="model-fold" id="other"><summary>'+text.more+' ('+(rows.length-1)+')<span>＋</span></summary>'+rows.slice(1).join('')+'</details>':'';
  const greeting='<div class="max-greeting"><div><p>'+c.hello+'</p><h1>'+escape(profile.model.working_name||'')+'</h1></div><span>✓ &nbsp;'+c.verified+'</span></div>';
  const privateEnabled=!privateEntry && profile.model.private_jobs_enabled===true;
  return reply(welcome(side,c,languageLinks(undefined,true))+head+'<div id="jobs">'+greeting+warning+rows[0]+more+
    panels({...common,id,count:rows.length,privateEnabled})+'</div>'+footer,200,side);
}
