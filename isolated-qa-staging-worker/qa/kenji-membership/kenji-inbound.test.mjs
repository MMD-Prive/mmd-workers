import {test} from "node:test";
import assert from "node:assert/strict";
import {verifyQA,qaMedia,qaReceiptPreview} from "./kenji-inbound.mjs";
import worker from "../../../services/mmd-line-slip-intake/cloudflare/worker.mjs";
const id="U"+"a".repeat(32),dest="U"+"b".repeat(32),links=[["first","qa-private-line-fixture"],[id,"qa-private-line-second-fixture"]];
const env={QA_ENABLED:"true",QA_LIFF_ID:"2012247942-w3oDpgpB",QA_LINE_SUBJECT:"first",QA_KENJI_LINE_CHANNEL_SECRET:"fixture",QA_KENJI_LINE_ACCESS_TOKEN:"test-access"};
const image={mode:"active",timestamp:Date.now(),type:"message",source:{type:"user",userId:id},message:{type:"image",contentProvider:{type:"line"},id:"12"},deliveryContext:{isRedelivery:false},replyToken:"fixture"};
async function sign(events){
 const raw=new TextEncoder().encode(JSON.stringify({events,destination:dest})).buffer;
 const key=await crypto.subtle.importKey("raw",new TextEncoder().encode("fixture"),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 return [raw,Buffer.from(await crypto.subtle.sign("HMAC",key,raw)).toString("base64")];
}
test("signature required before opening events",async()=>{
 const [raw,sig]=await sign([image]);
 assert.equal((await verifyQA(env,links,raw,"")).status,400);
 assert.equal((await verifyQA(env,links,new ArrayBuffer(1),sig)).status,401);
 assert.equal((await verifyQA({...env,QA_ENABLED:"false"},links,raw,sig)).status,503);
});
test("only private fresh Hiright images reach staging OCR and reply",async t=>{
 const messages=[];
 t.mock.method(globalThis,"fetch",async(url,opt)=>{
  if(url.endsWith("/info"))return Response.json({basicId:"@009aubub",displayName:"KenjiQA",userId:dest});
  if(url.endsWith("/profile/"+id))return Response.json({userId:id,displayName:"Hiright"});
  if(url.endsWith("/12/content"))return new Response("test",{headers:{"content-type":"image/png"}});
  assert.ok(url.endsWith("/message/reply"));
  const body=JSON.parse(opt.body);assert.equal(body.replyToken,"fixture");messages.push(body.messages[0].text);
  return Response.json({});
 });
 const check=(r,s)=>verifyQA(env,links,r,s);
 for(const events of [[],[{...image,source:{type:"group",userId:id}}],[{...image,source:{type:"user",userId:dest}}],[{...image,deliveryContext:{isRedelivery:true}}],[{...image,timestamp:1}]]){
  assert.deepEqual((await check(...await sign(events))).ids,[]);
 }
 for(const amount of [1199,2999,1000,2500,12]){
  const [raw,sig]=await sign([image]),pending=[];
  const r=await worker.fetch(new Request("https://mmd-line-slip-intake-staging.malemodel-bkk.workers.dev/v1/staging/kenji-line",{method:"POST",body:raw,headers:{"content-type":"application/json","x-line-signature":sig}}),
   {MMD_RUNTIME_SCOPE:"staging",KENJI_QA:{check,image:async(r,s,i)=>qaMedia(await check(r,s),i),preview:async(r,s,...a)=>qaReceiptPreview(await check(r,s),...a)},
    MMD_SLIP_EXTRACTOR_TOKEN:"fixture",SLIP_EXTRACTOR:{fetch:async req=>{assert.ok(req.url.endsWith("/v1/extract/ocr"));return Response.json({result:{amount_thb:amount,paid_at:"2027-01-01T10:30:00Z"}});}}},
   {waitUntil:p=>pending.push(p)});
  assert.equal(r.status,200);assert.deepEqual(await Promise.all(pending),[true]);
  assert.match(messages.at(-1),amount===12?/กรุณาตรวจ/:amount===1199||amount===2999?/สมัครใหม่/:/ต่ออายุ/);
 }
 assert.equal(messages.length,5);
});

test("signed verification is independent of bot profile availability",async t=>{
 const spy=t.mock.method(globalThis,"fetch",async()=>{throw Error("unavailable")});
 const [raw,sig]=await sign([]);
 assert.deepEqual(await verifyQA(env,links,raw,sig),{status:200,ids:[]});
 assert.equal((await verifyQA(env,links,raw,"A".repeat(43)+"=")).status,401);
 assert.equal(spy.mock.calls.length,0);
});

test("explain incomplete QA OCR without claiming payment, fulfillment or package",async t=>{
  const messages=[];
  t.mock.method(globalThis,"fetch",async(url,opt)=>{
    assert.equal(url,"https://api.line.me/v2/bot/message/reply");
    messages.push(JSON.parse(opt.body).messages[0].text);
    return Response.json({});
  });
  const at="2027-01-01T05:45:00Z";
  for(const [amount,time,pattern] of [
    [2500,"",/2500 บาท แต่ไม่พบเวลาโอน/],[1000,"invalid",/ไม่พบเวลาโอน/],
    [null,at,/12:45:00 แต่ไม่พบยอดเงิน/],[null,"",/ไม่พบยอดเงินและเวลาโอน/],
    [5,at,/ราคายังระบุแพ็กเกจไม่ได้/]
  ]){
    await qaReceiptPreview({events:[image],headers:{}},image.message.id,amount,time);
    const message=messages.at(-1);
    assert.match(message,pattern);
    assert.match(message,/ยังไม่ยืนยันเงินเข้า ไม่มีการเปิดสิทธิ์จริง/);
    assert.doesNotMatch(message,/ผ่าน|สมัครใหม่|ต่ออายุ/);
  }
});
