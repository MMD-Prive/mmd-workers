// Offline candidate. Never publish under the approved origin's identifier.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {buildOrigin} from '../../my-mmd-vfinal-origin/build.mjs';
import {curatedFestiveNow,sigilFestiveNow} from '../../isolated-qa-staging-worker/next-lv/next-lv-assets.mjs';
import {edit, reader, runtime} from './edits.mjs';
import {bindBridge} from './bridge.mjs';

const read = name => readFileSync(new URL(name,import.meta.url),'utf8');
const pins = JSON.parse(read('pins.json'));
const boundary = read('session-boundary.mjs');
function source(files,name) {
  const value = files[name];
  if (!value || createHash('sha256').update(value).digest('hex') !== pins[name])
    throw Error('Review source drift: '+name);
  return value.toString();
}
function once(text,from,to) {
  if (text.split(from).length!==2) throw Error('Unexpected source: '+from);
  return text.replace(from,()=>to);
}

export function home() {
  const {files,release}=buildOrigin();
  if (release!=='d713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45')
    throw Error('Review V Final source');
  const overlay=new Map();
  function patch(name,fn){overlay.set(name,Buffer.from(fn(files.get(name).toString())))}
  patch('bridge.js',bindBridge);
  patch('next-runtime.js',s=>edit(s,runtime));
  patch('next-lv.js',s=>s.replaceAll('สี่หนุ่ม · MMD NOW','สามหนุ่มกับของขวัญคริสต์มาส · MMD NOW')+'\n'+read('member-strip.js'));
  patch('sigil-lv15-hero.js',s=>s.replaceAll('Kenji เปิดประตูต้อนรับในห้องรับรอง SĪGIL','Kenji ในเสื้อคลุมสีแดง · SĪGIL NOW'));
  patch('vfinal-production.css',s=>s+read('compact.css'));
  overlay.set('curated-now.webp',Buffer.from(curatedFestiveNow,'base64'));
  overlay.set('sigil-now.webp',Buffer.from(sigilFestiveNow,'base64'));
  return overlay;
}

// Return changed modules only. Keep all other modules and bindings untouched.
export function memberPages(files) {
  const entry='model-console-live-entrypoint.js', reads='member-reads-3522.mjs';
  const outer=once(source(files,entry),'membership_offers_entrypoint as default','homeOuter as default');
  return {
    [entry]:outer+'\n'+read('member-entry.js.txt'),
    [reads]:edit(source(files,reads),reader),
    'session-boundary.mjs':boundary
  };
}

export function gateway(files) {
  const entry='guide-notification-entry.js', shell='liff-home-return-shell.mjs';
  const anchor='async function endPreviousHome() {';
  return {
    [entry]:once(source(files,entry),'guide_notification_entry_default as default','homeGateway as default')+
      "\nimport {wrap as wrapHome} from './session-boundary.mjs';const homeGateway=wrapHome(guide_notification_entry_default,{forward:true});\n",
    [shell]:once(source(files,shell),anchor,anchor+'\n    notifyAccountChange("switching");'),
    'session-boundary.mjs':boundary
  };
}

export function qaEntry(files) {
  const entry='entry3250.mjs';
  return {
    [entry]:once(source(files,entry),'export default {async fetch','const qaEntry={async fetch')+
      "\nimport {wrap} from './session-boundary.mjs';export default wrap(qaEntry,{qa:true});\n",
    'session-boundary.mjs':boundary
  };
}
