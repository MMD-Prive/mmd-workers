// Read-only, offline. Summarises an Owner-supplied Settings API projection of
// member-dashboard-chat-worker: binding count, Next LV flag and fingerprints.
// (The dry run in kenji-care-back-upload.mjs reads Settings itself; this stays
// for checking a projection by hand.)
// The projection holds internal IDs: keep it out of git and pass its path only.
//   node scripts/care-back-settings-fingerprint.mjs /path/to/projection.json
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {pins,settingsFingerprint,bindingsFingerprint} from './kenji-care-back-upload.mjs';

export function unwrap(json){
  const x=json?.result??json;
  if(Array.isArray(x))return {bindings:x};
  assert.ok(x&&Array.isArray(x.bindings),'projection has no bindings array');
  return x;
}
export function report(json){
  const s=unwrap(json),L=pins.latest_settings,g=pins.next_lv_flag;
  const names=new Set();
  for(const b of s.bindings){
    assert.ok(b?.name&&b?.type,'binding without name/type');
    assert.ok(!names.has(b.name),'duplicate binding '+b.name);names.add(b.name);
  }
  const leaked=s.bindings.filter(b=>['secret_text','secret_key'].includes(b.type)&&Object.keys(b).some(k=>!['name','type'].includes(k)));
  const types={};for(const b of s.bindings)types[b.type]=(types[b.type]??0)+1;
  const flag=s.bindings.find(b=>b.name===g.name);
  const line=s.bindings.find(b=>b.name==='LINE_AUTO_REPLY_ENABLED');
  const fp={settings_sha256:s.compatibility_date?settingsFingerprint(s):null,bindings_sha256:bindingsFingerprint(s.bindings)};
  return {binding_count:s.bindings.length,expected_count:L.binding_count,types,
    secret_bindings_with_extra_fields:leaked.map(b=>b.name),
    fingerprints:fp,
    next_lv_flag:flag?{type:flag.type,text:flag.text}:null,
    line_auto_reply:line?{type:line.type,text:line.type==='plain_text'?line.text:undefined}:null};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const file=process.argv[2];
  assert.ok(file,'usage: care-back-settings-fingerprint.mjs <projection.json>');
  const r=report(JSON.parse(readFileSync(file,'utf8')));
  console.log(JSON.stringify(r,null,2));
  process.exitCode=r.binding_count===r.expected_count&&r.next_lv_flag?.text===pins.next_lv_flag.text&&!r.secret_bindings_with_extra_fields.length?0:1;
}
