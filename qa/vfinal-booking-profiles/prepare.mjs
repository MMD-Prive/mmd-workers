// Offline patch against the exact staging modules. No secret, upload or configuration commands.
import {confirmLineFirst} from './line-confirmation.mjs';
import fs from 'node:fs';
import {assertSource} from './preflight.mjs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const get = name=>fs.readFileSync(path.join(here,name),'utf8');
function replace(s,from,to) {
  if(s.split(from).length!==2)throw Error('Staging module drift: '+from.slice(0,38));
  return s.replace(from,()=>to);
}
export function adapt(files){
  for (const module of ['front-gate-index.js','qa-native-entry.mjs','vfinal-line-qa-entry.mjs','vfinal-qa-authority.mjs'])assertSource(module,files[module]);
  const out={};
  const gate = '      const vfinalRead =';
  out['front-gate-index.js']="import {forwardQA} from './shared.mjs';\n"+replace(files['front-gate-index.js'],gate,
    '      const preview = forwardQA(request,env);\n      if (preview) return preview;\n'+gate);
  const authority=files['vfinal-qa-authority.mjs'];
  out['vfinal-qa-authority.mjs']="import {qaCustomerLinks} from './private-handoff/customer-identity.mjs';\n"+
    replace(authority,'  async allowsCuratedSubject(',`  async allowsSigilSubject(subject) {
    const links = qaCustomerLinks(this.env);
    if (subject === this.env.QA_LINE_SUBJECT || !links.some(([s])=>s===subject)) return false;
    return await this.env.QA_LINE_PROFILE.readHomeAudience(subject) === 'sigil';
  }
  async allowsCuratedSubject(`);
  let line=files['vfinal-line-qa-entry.mjs'];
  line=replace(line,'!await authority.allowsCuratedSubject(claims.sub)','!await laneFor(authority,claims.sub)');
  out['vfinal-line-qa-entry.mjs']="import {laneFor} from './shared.mjs';\n"+line.replace('QA_CURATED_MEMBER_UNRESOLVED','QA_MEMBER_UNRESOLVED').replace('เปิด CURATED Home','เปิด MY MMD');
  let native=files['qa-native-entry.mjs'];
  native=replace(native,'    const env = this.env;',`    const env = this.env;
    if (routes.has(new URL(request.url).pathname)||isR5Path(new URL(request.url).pathname,env)) return servePreview(request,env,check=>this.fetch(check));
`);
  native=replace(native,'await env.VFINAL_QA_AUTHORITY.allowsCuratedSubject(id)!==true','!(await laneFor(env.VFINAL_QA_AUTHORITY,id))');
  native=replace(native,'await env.VFINAL_QA_AUTHORITY.allowsCuratedSubject(data.line_user_id) !== true) return deny();',
    `!data.line_user_id) return deny();
    const lane=await laneFor(env.VFINAL_QA_AUTHORITY,data.line_user_id);
    if(!lane) return deny();
    // Keep the existing Curated fixture. The other subject must be resolved independently by the QA reader.
    const resolvedSubject=lane==='sigil'?data.line_user_id:fixture;`);
  native=replace(native,'{line_user_id:fixture,','{line_user_id:resolvedSubject,');
  out['qa-native-entry.mjs']="import {laneFor,routes,isR5Path} from './shared.mjs';\nimport {servePreview} from './member-preview.mjs';\n"+native;
  return {...out, ...confirmLineFirst(out)};
}
export function prepareLocal(){
  const base=['qa-native-entry.mjs','vfinal-qa-authority.mjs','vfinal-line-qa-entry.mjs'];
  const original=Object.fromEntries(base.map(x=>[x,get('baseline/'+x)]));
  original['front-gate-index.js']=get('baseline/front-gate-index.slice');
  assertSource('vfinal-staging-mount.mjs',get('baseline/vfinal-staging-mount.mjs'));
  assertSource('qa-session-store.mjs',get('baseline/qa-session-store.mjs'));
  assertSource('private-handoff/customer-identity.mjs',get('../../isolated-qa-staging-worker/private-handoff/customer-identity.mjs'));
  const out=adapt(original);
  const dir=path.join(here,'generated');
  fs.mkdirSync(dir,{recursive:true});
  for (const [name,s] of Object.entries(out))fs.writeFileSync(path.join(dir,name),s);
  for(const x of ['shared.mjs','member-preview.mjs','catalog.mjs','hosted-bindings.mjs','qa-assets.mjs'])fs.copyFileSync(path.join(here,x),path.join(dir,x));
  fs.mkdirSync(path.join(dir,'private-handoff'),{recursive:true});
  fs.copyFileSync(path.join(here,'../../isolated-qa-staging-worker/private-handoff/customer-identity.mjs'),path.join(dir,'private-handoff/customer-identity.mjs'));
  fs.copyFileSync(path.join(here,'baseline/qa-session-store.mjs'),path.join(dir,'qa-session-store.mjs'));
  // Narrow the review copy's origin to staging only. Never alter the original production policy.
  const moduleRoot='../../../member-pages-worker/src/';
  const stageOrigin='https://member-dashboard-chat-worker-staging.malemodel-bkk.workers.dev';
  const flow=get('../../member-pages-worker/src/member-booking-flow.js');
  const search=replace(flow,"['https://mmdbkk.com','https://www.mmdbkk.com']",JSON.stringify([stageOrigin]))
   .replaceAll("from '../../","from '../../../").replaceAll("from './","from '"+moduleRoot);
  fs.writeFileSync(path.join(dir,'qa-booking-search.mjs'),search);
  for(const file of ['private-preview.js','private-teaser.js']){
    let source=get('../../member-pages-worker/src/'+file);
    source=replace(source,'["https://mmdbkk.com", "https://www.mmdbkk.com"]',JSON.stringify([stageOrigin]));
    source=source.replaceAll('from "../../','from "../../../').replace(/from "\.\/(?!private-preview\.js")/g,'from "'+moduleRoot);
    fs.writeFileSync(path.join(dir,file),source);
  }
  fs.writeFileSync(path.join(dir,'member-preview.mjs'),get('member-preview.mjs').replace('./policy/member-app-api.js',moduleRoot+'member-app-api.js').replaceAll('./policy/','./'));
  const assets={};
  for(const name of ['booking.js','booking.css','model-profile.html','model-profile.js','model-profile.css']){
    const src=name.startsWith('model-')?'ui/':'';
    assets[name]=get(src+name);
    if(name==='model-profile.js'){
      assets[name]=replace(assets[name],"hasPrivateMedia(key).then", "if(model.has_private_media===true)showPrivate();\n  hasPrivateMedia(key).then");
      assets[name]=replace(assets[name],"row?.scope === 'public'", "['public','private'].includes(row?.scope)");
      assets[name]=replace(assets[name],"const storageKey = 'my-mmd-profile:'", "const storageKey = 'my-mmd-qa:'+document.documentElement.dataset.partition+':'");
    }
    if(name==='model-profile.css')assets[name]=assets[name].replaceAll('url(assets/','url(/my-mmd/_vfinal/6366b3ab5590d6771110de8abc7ac39c2467a07923e97d13f84f8e3608edafdb/assets/');
  }
  fs.writeFileSync(path.join(dir,'static.mjs'),'export default '+JSON.stringify(assets)+';\n');
  fs.writeFileSync(path.join(dir,'static-hashes.json'),JSON.stringify(Object.fromEntries(Object.entries(assets).map(([k,v])=>[k,createHash('sha256').update(v).digest('hex')])),null,2));
}
if(process.argv[1]===fileURLToPath(import.meta.url))prepareLocal();
