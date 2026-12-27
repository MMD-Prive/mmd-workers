// Injected only by the local Node harness. No persistent storage or network requests.
import {root} from '../worker/r5-ui.mjs';
import {foldCopy} from '../worker/fold-copy.mjs';
import {applyPreview,customerCard,canSetAudience} from './policy.mjs';
import {render} from './view.mjs';

export const path=root+'/profile';
export function makePreview({model,account,side},tier='premium',integration=null) {
  const media=['dash','opening','ask'].map((role,n)=>({
    model_id:model,media_id:'demo_'+role,role,kind:'photo',scope:'public',
    media_type:n?'public_gallery':'profile_photo',review_status:'approved',
    self_managed:true,can_request_main:true
  }));
  const entry={id:model,side,tier,active:true,media,main:media[0].media_id,groups:['vip'],revision:0};
  const examples={
    first:{tier:'member',earnedTotal:20,completedServices:0},
    returning:{tier:'member',earnedTotal:50,completedServices:1},
    premium:{tier:'premium',earnedTotal:50},vip:{tier:'vip',earnedTotal:120},
    blackcard:{tier:'blackcard',exclusive:true}
  };
  const headers={'Cache-Control':'private, no-store','Content-Type':'text/html; charset=utf-8',
    'Content-Security-Policy':"default-src 'none'; img-src 'self' data:; font-src 'self'; style-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    'Referrer-Policy':'same-origin','X-Content-Type-Options':'nosniff'};
  const denied=status=>new Response(null,{headers,status});
  return {entry,async handle(request,session,folderName=''){
    if(session.modelId!==entry.id || session.accountRef!==account || entry.active!==true ||
        !['sigil','public'].includes(entry.side)) return denied(403);
    const url=new URL(request.url);
    const copy=foldCopy(url.searchParams.get('lang'));
    let error=false;
    if(request.method==='POST'){
      if(request.headers.get('content-type')?.split(';')[0]!=='application/x-www-form-urlencoded')return denied(415);
      const body=await request.text();
      if(body.length>1024)return denied(413);
      const form=new URLSearchParams(body);
      const status=integration ? await integration.save(form,session) : applyPreview(entry,form);
      if(status===422 && canSetAudience(entry.tier) && !form.has('group')) error=true;
      else if(status!==200)return denied(status);
      else return new Response(null,{status:303,headers:{...headers,Location:path+'?lang='+copy.lang}});
    }
    let group,card;
    if(integration){
      ({card,group}=await integration.preview());
    }else{
      // Standalone UI fixture only. Integrated previews always use the same MY MMD reader.
      group=canSetAudience(entry.tier)?entry.groups[0]:'first';
      const example={...examples[group],modelId:entry.id,hidden:false,baseAccess:true,verifiedMember:true};
      card=customerCard(entry,example);
    }
    return new Response(render(entry,copy,card,group,error,folderName),{headers,status:error?422:200});
  }};
}
