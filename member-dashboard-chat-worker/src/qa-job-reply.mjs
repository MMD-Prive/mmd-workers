import {withCategoryReplyGrant,categoryReplyTransportAllowed} from './kenji-reply-category-gate.mjs';
import {oaMembershipChoice,oaMembershipDecision} from './kenji-oa-membership.mjs';


const mode={KENJI_LINE_REPLY_CATEGORY_MODE:'approved_qa_promo',KENJI_LINE_LIFF_MEMBERSHIP_ENABLED:'true'};
const cases=new Map([['ราคาเท่าไหร่ครับ','price'],['มัดจำงาน','deposit'],
  ['ชำระเงินเรียบร้อยครับ','reported'],['ชำระส่วนที่เหลือ','balance']]);
const command=e=>{
  if(e.type!=='message'||e.message?.type!=='text'||e.source?.type!=='user')return;
  const value=e.message.text?.trim();
  if(!value?.startsWith('[QA] '))return;
  const input=value.slice(5), kind=cases.get(input);
  if(kind==='price'||(kind&&oaMembershipChoice({...e,message:{type:'text',text:input}},mode)===kind))return kind;
};
const copy=(kind,count)=>{
  if(kind==='reported')return oaMembershipDecision('reported').text;
  if(kind==='price')return 'ขอทราบวันและรายละเอียดงานที่สนใจ เพื่อให้ผมเช็กราคาให้ได้ไหมครับ';
  if(count>1)return (kind==='deposit'?'ก่อนแจ้งยอดมัดจำ':'ก่อนเช็กยอดคงเหลือ')+' ขอทราบว่างานวันไหนครับ ยังไม่ต้องโอนเพิ่มนะครับ';
  return oaMembershipDecision('wait_job').text;
};
export async function handleQa(e,env,{windowStatus,claim,rpc,deadline}){
  const kind=command(e), id=e.source?.userId;
  const live=async()=>{
    const w=await windowStatus(), now=Date.now(), until=Number(env.LINE_QA_MENU_UNTIL);
    return env.MMD_FIXTURE_ONLY==='true'&&env.LINE_FIXTURE_CHANNEL_ID==='2011839389'&&
      env.LINE_FIXTURE_PROVIDER_ID==='2004492377'&&env.LINE_FIXTURE_EMERGENCY_STOP==='false'&&
      env.LINE_AUTO_REPLY_ENABLED==='true'&&env.LINE_KENJI_AI_ENABLED==='true'&&
      w.active===true&&w.mode==='idle'&&w.handoff_required===false&&w.expires_at===deadline&&
      now<deadline&&deadline<=until&&until<=now+900000&&Math.abs(now-e.timestamp)<=60000;
  };
  if(!kind||!/^U[0-9a-f]{32}$/i.test(id)||e.mode!=='active'||e.deliveryContext?.isRedelivery||
     !Number.isFinite(e.timestamp)||typeof e.replyToken!=='string'||!e.replyToken||!await live())return;
  const record=(outcome,http)=>rpc('rm18-log',{button:'job-'+kind,outcome,http:http||null,at:Date.now()});
  const line=(path,init={})=>fetch('https://api.line.me/v2/bot/'+path,{...init,
    headers:{authorization:'Bearer '+env.LINE_CHANNEL_ACCESS_TOKEN,'content-type':'application/json'},
    redirect:'manual',signal:AbortSignal.timeout(4200)});
  const review=await env.MY_STATUS_QA.fetch('https://line-status-qa.internal/create-job-review',{
    method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({line_user_id:id}),
    signal:AbortSignal.timeout(5500)});
  if(!review.ok)return record('review_blocked',review.status);
  const data=await review.json();
  if(data.ok!==true||!Number.isSafeInteger(data.count)||data.count<0)return record('invalid_read');
  const profile=await line('profile/'+id);
  const p=profile.ok&&await profile.json();
  if(p?.userId!==id||String(p.displayName).normalize('NFC').replaceAll('\uFE0F','').trim()!=='MMD Privé ♠ Modeling')return record('wrong_account');
  const reviewLink='https://liff.line.me/2012247942-w3oDpgpB/?intent=continue_payment';
  const showReview=data.paymentReview===true && data.count>0 && ['deposit','balance'].includes(kind);
  const text='[STAGING]\n'+(showReview?
    (data.count>1?'เลือกงานที่ต้องการตรวจยอดในรายการของคุณ':'ดูยอดตามเอกสารงานของคุณ')+
    'ได้ที่นี่ครับ หากโอนแล้วไม่ต้องโอนซ้ำครับ\n'+reviewLink:copy(kind,data.count));
  const grant=withCategoryReplyGrant(mode,e.replyToken,{text,intent:'approved_command',reply_source:'category_jobs'});
  if(!categoryReplyTransportAllowed(grant,e.replyToken,text)||!await live()||!await claim(e.webhookEventId))return;
  if(!(await rpc('job-reserve',{kind,deadline})).reserved||!await live())return record('stopped');
  const response=await line('message/reply',{method:'POST',body:JSON.stringify({replyToken:e.replyToken,messages:[{type:'text',text}]})});
  return record(response.ok?(data.count>1?'accepted_multiple':data.count===1?'accepted_one':'accepted_none'):'rejected',response.status);
}
