import test from 'node:test';
import assert from 'node:assert/strict';
import {composeCareBackEntry} from './compose-care-back-entry.mjs';

const fixture = {
  'entry3250.mjs': `import {skin} from './hardlock-home.mjs';
if (uRecent.origin === QA_MEMBER_ORIGIN) {
  if (audience !== (access.privateMember ? 'sigil' : 'public')) return denied();
  return new Response(null,{status:303,headers:{...headers,Location:'/my-mmd/home'}});
}`,
  'hardlock-home.mjs': `const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
if(url.pathname==='/my-mmd/entry')return page(localizeAd(ad.replace(a,b),privateMember));
if(url.pathname==='/my-mmd/' && !privateMember)return page(localizeAd(ad.replace(a,b),false));
if(url.pathname==='/my-mmd/')return page(ad.replace(a,'sample=undated'));
if(url.pathname===root)return page(ad);`,
  'locale-home-qa.mjs':'renderCareBackAd(html,isPrivate)',
  'entry-brand.mjs':'2026-12-31T23:59:00+07:00',
  'hardlock-art.mjs':"location.replace('/qa/my-mmd-home/home')"
};
test('change only the verified success response and existing ad routes',()=>{
  const delta=composeCareBackEntry(fixture);
  assert.deepEqual(Object.keys(delta).sort(),['entry3250.mjs','hardlock-home.mjs']);
  assert.match(delta['entry3250.mjs'],/return denied\(\);\s+return verifiedEntryAd\(access.privateMember\);/);
  const home=delta['hardlock-home.mjs'];
  assert.ok(home.includes('if(url.pathname===root)return page(localizeAd(ad,false))'));
  assert.ok(home.includes("location.replace('/my-mmd/home?sample=undated')"));
  assert.ok(home.includes("location.replace('/my-mmd/home')"));
  assert.ok(home.includes('close),privateMember)'));
  assert.throws(()=>composeCareBackEntry({...fixture,...delta}));
});
for(const name of Object.keys(fixture)) test('reject missing adapter '+name,()=>{
  assert.throws(()=>composeCareBackEntry({...fixture,[name]:''}));
});
