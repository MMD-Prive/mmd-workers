import test from 'node:test';
import assert from 'node:assert/strict';
import {lineIntakeCommand,lineIntakeTopic,resolveLineIntakeReply} from '../src/kenji-line-intake-commands.mjs';
const now=Date.now();
const event=text=>({type:'message',mode:'active',timestamp:now,source:{type:'user',userId:'U'+'1'.repeat(32)},message:{type:'text',text}});
const context=state=>({available:true,matrix:{payload_json:{rich_menu_v1:state}}});
test('interest preserves lane and partial answers; negative interest and model applications do not start the form',()=>{
 for(const raw of ['ไม่สนใจ','not interested','สนใจสมัครงาน'])assert.equal(lineIntakeCommand(event(raw)),'');
 const key=resolveLineIntakeReply(event('🔑'),{},null,now);
 assert.match(key.text,/ราคาล่าสุดยังตรวจไม่ได้/);
 const form=resolveLineIntakeReply(event('สนใจ Premium'),context(key.rich_menu_state),null,now);
 assert.equal(form.rich_menu_state.membership_lane,'private');
 assert.equal(form.rich_menu_state.selected_package,'premium');
 const name=resolveLineIntakeReply(event('อเล็กซ์'),context(form.rich_menu_state),null,now);
 const reopen=resolveLineIntakeReply(event('สนใจ'),context(name.rich_menu_state),null,now);
 assert.equal(reopen.rich_menu_state.answers.nickname,'อเล็กซ์');
 assert.equal(reopen.rich_menu_state.field_index,1);
 const other=resolveLineIntakeReply(event('Interested'),{},null,now);
 assert.equal(other.rich_menu_state.membership_lane,'curated');
 assert.equal(other.rich_menu_state.answers.nickname,undefined);
 assert.match(other.text,/preferred name/);
});
test('expired session, group and takeover cannot capture form answers',()=>{
 const form=resolveLineIntakeReply(event('สนใจ'),{},null,now);
 for(const continuity of [context({...form.rich_menu_state,expires_at:new Date(now-1).toISOString()}),{...context(form.rich_menu_state),decision:'stale_refresh'}, {available:true,matrix:{handoff_required:true,payload_json:{rich_menu_v1:form.rich_menu_state}}}]){
  assert.equal(lineIntakeTopic(event('อเล็กซ์'),continuity,now),'');
 }
 assert.equal(lineIntakeCommand({...event('🔑'),source:{type:'group'}}),'');
});
test('contact format validation keeps the same field, skips remain optional and Thai residence is not inferred',()=>{
 let state=resolveLineIntakeReply(event('สนใจ'),{},null,now).rich_menu_state;
 for(const raw of ['เจมส์','ข้าม'])state=resolveLineIntakeReply(event(raw),context(state),null,now).rich_menu_state;
 const invalid=resolveLineIntakeReply(event('not-a-phone'),context(state),null,now);
 assert.equal(invalid.rich_menu_state.field_index,2);
 for(const raw of ['ข้าม','james@example.test','สุภาพ','ดินเนอร์','Google','ไทย'])state=resolveLineIntakeReply(event(raw),context(state),null,now).rich_menu_state;
 assert.equal(state.closed,true);
 assert.equal(state.answers.gender,'');
 assert.equal(state.answers.residence,undefined);
});
test('payment claim during the form enters payment review and cannot grant rights',()=>{
 const form=resolveLineIntakeReply(event('🔑 สนใจ'),{},null,now);
 const reply=resolveLineIntakeReply(event('โอนแล้ว ส่งสลิป'),context(form.rich_menu_state),null,now);
 assert.equal(reply.handoff_required,true);
 assert.match(reply.text,/ยังไม่ยืนยัน/);
 assert.equal(reply.rich_menu_state.closed,true);
});
