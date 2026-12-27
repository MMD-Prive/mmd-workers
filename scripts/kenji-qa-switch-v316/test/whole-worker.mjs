import {readFileSync as read,readdirSync} from 'node:fs';
import {join,posix} from 'node:path';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const dir=process.argv[2];
const json=file=>JSON.parse(read(join(dir,file),'utf8'));
const hashes=json('sha.json');
const hash=s=>createHash('sha256').update(s).digest('hex');
const sources=Object.assign({},...readdirSync(dir).filter(x=>/^part\d+\.json$/.test(x)).map(json));
assert.equal(Object.keys(sources).length,125);
for(const [n,s] of Object.entries(sources))assert.equal(hash(s),hashes[n],n);
const file='kenji-cta-qa.mjs';
assert.equal(hashes[file],'2590ae8f849c6b1d391fc7721a101c4dfad2983c4d66b803e1a3344704271c23');
const lines=sources[file].split('\n');
let at,offset=0;
const local=n=>read(new URL('../'+n,import.meta.url),'utf8');
const changes=[];
for(const l of local('kenji-cta-qa.patch').trimEnd().split('\n').slice(2)){
  if(l.startsWith('@@')){at=Number(l.match(/-(\d+)/)[1])-1+offset;continue}
  if(l.startsWith('+')){lines.splice(at,0,l.slice(1));changes.push([at++,1]);offset++}
  else{assert.equal(lines[at],l.slice(1));if(l.startsWith('-')){changes.push([at,0,lines[at]]);lines.splice(at,1);offset--}else at++}
}
sources[file]=lines.join('\n');
for(const args of changes.reverse())lines.splice(...args);
assert.equal(hash(lines.join('\n')),hashes[file]);
assert.ok(!sources['qa-line-switch.mjs']);
sources['qa-line-switch.mjs']=local('qa-line-switch.mjs');
const candidate=json('candidate.json');
assert.deepEqual(candidate,sources,'assembled modules differ from the local archive');
console.log('verified',Object.keys(hashes).length,'reverse OK',hash(sources[file]),hash(sources['qa-line-switch.mjs']));
export async function assemble(fetch){
 const context=vm.createContext({fetch,crypto,URL,URLSearchParams,Request,Response,Headers,Blob,FormData,File,TextEncoder,TextDecoder,AbortSignal,AbortController,atob,btoa,ReadableStream,WritableStream,TransformStream,structuredClone,performance,setTimeout,clearTimeout,queueMicrotask,console:{log(){},info(){},error(){},warn(){}}});
 const mods=new Map();
 const resolve=(id,from)=>mods.get(id.startsWith('.')?posix.join(posix.dirname(from.identifier),id):id)??assert.fail('Missing '+id);
 const add=(id,s)=>mods.set(id,new vm.SourceTextModule(s,{identifier:id,context,importModuleDynamically:async(spec,parent)=>{
   const m=resolve(spec,parent);if(m.status==='unlinked')await m.link(resolve);await m.evaluate();return m;
 }}));
 add('cloudflare:workers','export class WorkerEntrypoint {}');
 for(const [n,s]of Object.entries(candidate))add(n,s);
 const entry=mods.get('entry3250.mjs');
 await entry.link(resolve);await entry.evaluate();
 console.log('compiled',mods.size-1,'linked/evaluated',Array.from(mods.values()).filter(x=>x.status==='evaluated'&&x.identifier!=='cloudflare:workers').length);
 return entry.namespace.default;
}
