export function verificationForm(matched=false){return '<form method="post"><button class="cta" name="himaQA" value="'+(matched?'create':'verify')+'">'+(matched?'สร้างรายการจำลอง 1 รายการ':'ยืนยันบัญชีสำหรับทดสอบ HIMA')+'</button></form>'}
const root='blackcard-qa/v1/', options={httpMetadata:{contentType:'application/json'}}, valid=x=>x&&/^[0-9A-F]{12}$/.test(x.code)&&Number.isFinite(x.until)&&x.until>Date.now();
export async function himaAction(bucket,owner,action,excluded){
 const reply=(text,status=200)=>new Response(text,{status,headers:{'content-type':'text/plain;charset=utf-8','cache-control':'private, no-store','referrer-policy':'no-referrer'}});
 if(!/^[a-f0-9]{64}$/.test(owner)||excluded.includes(owner))return reply('บัญชีนี้ใช้ทดสอบไม่ได้',403);
 const dir=root+'accounts/'+owner+'/',key=root+'hima-check/'+owner+'.json',grant=dir+'grant.json',pay=dir+'payment.json';
 if(await bucket.head(pay)||await bucket.head(grant))return reply('บัญชีนี้มีรายการเดิมแล้ว ไม่ได้สร้างรายการเพิ่ม',409);
 const obj=await bucket.get(key);let rec=obj?await obj.json():null;
 if(action==='verify'){
 if(!valid(rec)){rec={code:crypto.randomUUID().replaceAll('-','').slice(0,12).toUpperCase(),until:Date.now()+30*60000,matched:false};const put=await bucket.put(key,JSON.stringify(rec),{...options,onlyIf:obj?{etagMatches:obj.etag}:{etagDoesNotMatch:'*'}});if(!put)return reply('กรุณากดยืนยันอีกครั้ง',409)}
 return reply('รหัสเทียบบัญชี HIMA QA: '+rec.code+'\nส่งเฉพาะรหัสนี้ในแชตภายใน 30 นาที ยังไม่ได้สร้างรายการหรือชำระเงิน')
 }
 if(action!=='create'||!valid(rec)||rec.matched!==true)return reply('ต้องเทียบรหัสให้ตรงก่อน',403);
 const row={owner,ref:'QA-BC-'+crypto.randomUUID().replaceAll('-','').slice(0,20),simulated:true,package:'black_card',status:'pending',createdAt:new Date().toISOString()};
 const put=await bucket.put(pay,JSON.stringify(row),{...options,onlyIf:{etagDoesNotMatch:'*'}});if(!put)return reply('มีรายการอยู่แล้ว ไม่ได้สร้างซ้ำ',409);
 return new Response(null,{status:303,headers:{location:'/qa/kenji-cta/blackcard','cache-control':'private, no-store'}})
}
export async function himaMatched(bucket,owner){const o=await bucket.get(root+'hima-check/'+owner+'.json');const r=o?await o.json():null;return valid(r)&&r.matched===true}