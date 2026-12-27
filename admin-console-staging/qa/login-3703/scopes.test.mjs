// Run the reviewed staging patch's module without the hosted bundle or any credentials.
import { createHash } from 'node:crypto';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { after } from 'node:test';
import assert from 'node:assert/strict';
import test from 'node:test';

const patch = readFileSync(new URL('./staging-3703.patch', import.meta.url));
assert.equal(createHash('sha256').update(patch).digest('hex'),
  'c07a9b9634300bc793087b8e36d998633336f5bb620f4ac5c696114d45ec7e1b');
const cwd = mkdtempSync(join(tmpdir(), 'admin-night-3703-'));
after(() => rmSync(cwd, { recursive: true, force: true }));
execFileSync('git', ['apply', '--include=src/admin-night.mjs', '-'], {cwd, input: patch});
writeFileSync(join(cwd, 'src/login3703.mjs'), 'export const ADMIN_LOGIN_MMS_LOGO_DATA = "fixture";');
const { readFixture, applyNight } = await import(pathToFileURL(join(cwd, 'src/admin-night.mjs')));

const get=(path,role,method='GET')=>readFixture(new Request('https://fixture.invalid/v1/admin/mms/'+path,{method}),{},()=>role?{id:'qa',role}:null);
for (const path of ['snapshot','workspace','ai-ops','catalog','jobs']){
  for(const role of ['owner','mms_partner',null,'admin']){
    test(path+' '+role,async()=>{
      const r=await get(path,role);
      if(!role||role==='admin')return assert.equal(r.status,403);
      assert.equal(r.status,200);
      assert.equal((await r.json()).fixture,true);
    });
  }
  test(path+' writes fall through',async()=>assert.equal(await get(path,'mms_partner','POST'),null));
}
test('unlisted paths fall through',async()=>assert.equal(await get('other','mms_partner'),null));
for(const p of ['login','console','mms','jobs/create-job','payments','model-link','dashboard','kenji','sitemap','mms/relax-spa','../ceo/dashboard']){
 test('HTML scope '+p, async()=>{
 const r=await applyNight(new Request('https://fixture.invalid/internal/admin/'+p), new Response('<html><head><script nonce="safe"></script></head><body></body></html>',{headers:{'content-type':'text/html'}}));
 const text=await r.text();
 if(p.startsWith('mms')) {
   assert.doesNotMatch(text,/night-2027/);
   if(p==='mms')assert.match(text,/id="mms-qa" nonce="safe"/);
 } else assert.match(text,/id="night-2027" nonce="safe"/);
 });
}
