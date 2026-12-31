import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import {compose} from './compose-qa-private-status-hero.mjs';
const src=readFileSync(process.argv[2],'utf8');
const url='https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6b362a52d7a284aa7cae55f9_HIRO-SIGIL-My-Status.webp';
const out=compose(src);
assert.throws(()=>compose(out));
assert.throws(()=>compose(src+' '));
const page=async (s,mode)=>{
  const m=await import('data:text/javascript;base64,'+Buffer.from(s).toString('base64'));
  const req=new Request('https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/member/liff?intent='+mode+'&view='+mode+'22');
  const res=m.handleRc22Qa(req,{QA_ENABLED:'true',QA_LIFF_ID:'2012247942-w3oDpgpB'});
  assert.equal(res.status,200);
  return (await res.text()).replace(/nonce="[a-z0-9]+"/g,'');
};
for (const mode of ['renew','signup']){
  const unchanged=await page(out,mode);
  assert.equal(unchanged,await page(src,mode));
  assert.ok(!unchanged.includes(url));
  if(mode==='renew')assert.ok(unchanged.includes('Hito-SIGIL-Smile.webp'));
}
const html=await page(out,'status'),json=JSON.parse(html.match(/window\.__SIGNUP22__=(.*?);<\/script>/)[1]);
const client=html.split('<script >').at(-1).split('</script>')[0];
new vm.Script(client);
assert.equal(json.statusPortrait,url);
assert.ok(html.includes('object-fit:contain'));
const origClient=(await page(src,'status')).split('<script >').at(-1).split('</script>')[0];
assert.equal(client.slice(client.indexOf('const termText')),origClient.slice(origClient.indexOf('const termText')));
for(const [step,world] of [[5,'private'],[5,'public'],[4,'public'],[7,'private'],[6,'private']]){
  const node=()=>{const n={dataset:{},nodes:[],classList:{toggle(){},add(name){n.className+=' '+name}},replaceChildren(){this.nodes=[]},append(n){this.nodes.push(n)}};return n};
  const main=node(),art=node(),status=node(),plans=node();
  const document={createElement:node,querySelector:s=>s==='#art'?art:node()};
  const test=vm.runInNewContext(client.slice(client.indexOf('function item('),client.indexOf('\nfunction ',client.indexOf('function item(')+4))+'\n'+
    client.slice(client.indexOf('function page('),client.indexOf('const termText'))+';page',
    {main,document,status,plans,MODE:'status',CONFIG:json,SCENES:json.scenes,HEROES:json.heroes,asset:n=>json.assets[n]||''});
  test(step,'',world);
  const hero=art.nodes[1],img=hero.nodes[0];
  assert.equal(hero.className.includes('hiro-status'),step===5&&world==='private');
  if(step===5&&world==='private'){
    assert.equal(img.src,url);
    img.onerror();
    assert.ok(!hero.className.includes('hiro-status'));
    assert.equal(img.src,json.assets['assets/hero/private-welcome.webp']);
    assert.equal(img.onerror,null);
  }else assert.notEqual(img.src,url);
}
console.log('PASS private status, fallback, other scenes, Public, signup, renewal, unchanged membership logic');
console.log(createHash('sha256').update(out).digest('hex'));
