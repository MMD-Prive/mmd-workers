import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {RELEASE} from './shared.mjs';
const lock=JSON.parse(readFileSync(new URL('./staging-lock.json',import.meta.url)));
const required={
  VFINAL_QA_BOOKING:'service', VFINAL_QA_BOOKING_SERVICE_KEY:'secret_text',
  VFINAL_QA_CONSOLE:'service', VFINAL_QA_MEDIA:'r2_bucket',
  VFINAL_QA_PREVIEW_GATE:'durable_object_namespace',VFINAL_QA_SLOT_COORDINATOR:'durable_object_namespace',
  VFINAL_QA_AUDIENCE_FIELD:'plain_text',VFINAL_QA_DEPOSIT_MEDIA:'plain_text',VFINAL_QA_FIXTURE_SET:'plain_text'
};
// Read-only checks. A passing metadata check alone cannot establish QA data isolation.
export function readiness({active,release,memberBindings}){
  const errors=[];
  if(release!==RELEASE||RELEASE!==lock.release) errors.push('release');
  for(const [worker,pin] of Object.entries(lock.versions)){
    const live=(active?.[worker]||[]).filter(v=>v.percentage>0);
    if(live.length!==1||live[0].percentage!==100||live[0].version_id!==pin)errors.push(worker);
  }
  for (const [name,type] of Object.entries(required)) {
    const bindings=(memberBindings||[]).filter(b=>b.name===name&&b.type===type);
    if(bindings.length!==1){errors.push(name);continue}
    const b=bindings[0];
    if(name==='VFINAL_QA_FIXTURE_SET'&&b.text!=='vfinal-6366-qa-only')errors.push(name);
    if(name==='VFINAL_QA_DEPOSIT_MEDIA'&&b.text!=='true')errors.push(name);
    if(name==='VFINAL_QA_AUDIENCE_FIELD'&&!b.text?.trim())errors.push(name);
    if(['service','r2_bucket','durable_object_namespace'].includes(type)){
      const target=type==='service'?b.service:type==='r2_bucket'?b.bucket_name:b.script_name;
      if(!target||!/(^|[-_])(qa|staging)([-_]|$)/i.test(target)||/(^|[-_])(prod|production)([-_]|$)/i.test(target))errors.push(name);
    }
  }
  return errors;
}
// Compare the exact front-gate handler, redacted native adapter and five QA modules.
// No script content, credentials or account identifiers are returned or logged.
export function assertSource(name,source){
  if(name==='front-gate-index.js'){
    const start=source.indexOf('var front_gate_index_default = {');
    const end=source.indexOf('\n};',start);
    if(start===-1||end===-1)throw Error('Gateway adapter missing');
    source=source.slice(start,end+3);
  }
  if(name==='qa-native-entry.mjs')source=source.replace(/U[0-9a-f]{32}/ig,'__CURATED_SUBJECT__');
  if(!Object.hasOwn(lock.sources,name)||createHash('sha256').update(source.trim()).digest('hex')!==lock.sources[name])throw Error('QA source changed: '+name);
}
