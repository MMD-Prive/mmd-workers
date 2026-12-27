import assert from "node:assert/strict";
import test from "node:test";
import {handleJobBoardTelegramStart} from "../src/job-board-telegram-contact.js";
test("private Start acknowledges once and alerts the configured team thread with job references only",async()=>{
 const m={chat:{type:"private",id:12345678},from:{id:12345678,is_bot:false,username:"fixture_private"}};
 const input={update:{message:m},message:m,chatId:String(m.chat.id),startArg:"jbt_"+"a".repeat(43)};
 let first=true;
 const env={TELEGRAM_WEBHOOK_SECRET_TOKEN:"fixture",TELEGRAM_CHAT_ID:"-1000000000",TG_THREAD_CONFIRM:"19",TELEGRAM_BIND_AUTHORITY:{fetch:async()=>Response.json({ok:true,telegram_verified:true,newly_verified:first,state:first?"verified":"already_verified",job_id:"JOB-TEST-A",application_ref:"APP-TEST-A"})}};
 const sent=[],send=async data=>{sent.push(data);return {ok:true}};
 const result=await handleJobBoardTelegramStart(input,env,send);
 assert.equal(result.team_notified,true);assert.equal(sent[0].chat_id,String(m.chat.id));assert.match(sent[0].text,/เช็กคิว/);
 assert.equal(sent[1].message_thread_id,19);assert.match(sent[1].text,/APP-TEST-A/);assert.doesNotMatch(sent[1].text,/12345678|fixture_private|jbt_/);
 first=false;await handleJobBoardTelegramStart(input,env,send);assert.equal(sent.length,2);
});
