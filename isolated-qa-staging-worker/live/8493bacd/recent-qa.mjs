import { verifiedHomeAccount } from './kenji-cta-qa.mjs';
import { fixture } from './cases.mjs';

const catalogs = {
  public: 'https://www.mmdbkk.com/profiles#profiles',
  private: 'https://sigil.mmdbkk.com/sigil/booking?scope=private&mode=search'
};
const profiles = {
  public: [['Cedar QA','2026-11-24'],['Cloud QA',null],['Coral QA','2026-11-27']],
  private: [['Onyx QA','2026-11-23'],['Opal QA',null],['Orion QA','2026-11-28']]
};

export async function recentQa(request,env,ctx,base,world,onlyUndated) {
  if(env.QA_ENABLED!=='true')return new Response(null,{status:404});
  const account=await verifiedHomeAccount(request,env);
  if(!account?.subject)return new Response(null,{status:403});
  const resolved=await base.fetch(new Request('https://line-status-qa.internal/resolve',{
    method:'POST', body:JSON.stringify({line_user_id:account.subject})
  }),env,ctx);
  if(!resolved.ok)return new Response(null,{status:resolved.status===403?403:503});
  const member=fixture((await resolved.json()).scenario);
  const lane=member?.membership?.level==='private_standard' && member.membership.lifecycle==='active'
    ? 'private' : member?.membership?.lifecycle==='expired' || member?.customer_status==='prospect' ? 'public' : null;
  if(!lane || lane!==world)return new Response(null,{status:403});
  const items=profiles[lane].filter(([,date])=>date && !onlyUndated)
    .sort((a,b)=>b[1].localeCompare(a[1])).map(([name,date])=>({name,date}));
  return Response.json({items,catalog:catalogs[lane]},{headers:{'cache-control':'private,no-store'}});
}

export function recentClient() {
  const button=document.querySelector('[data-recent]');
  const result=document.querySelector('[data-recent-result]');
  button.onclick=async()=>{
    button.disabled=true;
    try {
      const url=new URL(location.href);
      url.searchParams.set('recent','1');
      const response=await fetch(url,{credentials:'same-origin',cache:'no-store',redirect:'error'});
      if(!response.ok)throw Error();
      const {items,catalog}=await response.json();
      result.replaceChildren();
      if(!items.length){location.assign(catalog);return;}
      for(const {name,date} of items){
        const p=document.createElement('p');
        p.textContent=name+' · '+new Intl.DateTimeFormat('th-TH',{dateStyle:'long',timeZone:'Asia/Bangkok'}).format(new Date(date+'T00:00:00Z'));
        result.append(p);
      }
    }catch{result.textContent='อ่านรายชื่อตามสิทธิ์ไม่ได้ กรุณากลับ Home และยืนยัน LINE QA';}
    finally{button.disabled=false;}
  };
}
