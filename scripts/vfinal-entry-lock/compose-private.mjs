// Offline delta over #3939. Never upload the smaller Git snapshot as staging.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {release} from './curated-qa.mjs';
import {notifySwitch, protectPage, guardBooking} from './private-boundary.mjs';

export const version = '47d45dbe-2d36-4b7d-9435-4823aadec71e';
const before = {
  'booking-qa-gateway.mjs':'3b63151008b32df2fb8bbca3995fdfed49d28bf193422e7ce468395eca09764f',
  'hardlock-home.mjs':'d4a5b99b7b8e39c967f9034f8fff72e6aa3efe047ba2297c846c4e56d37f5e21',
  'liff-home-return-shell.mjs':'3614a1316b9c1d622d29adef93658aa02bbc180e9284bb7f7d92db2c88d8bba9',
  'private-picker-qa.mjs':'85a959a46bdaf78653be50b92386b988f4e4fdb4bf5c8e62b39a8045b5b4da9a',
  'entry3250.mjs':'1066a98952ed59e6f1d256ec03b8bcddd118609303017254275fc3ea10c3b6e9',
  'staging-access.mjs':'b4f105e622a7042cd804495317bd5b03eb44346fd50bd1af910072bb5d2b13ba'
};
function replace(s,from,to) {
  if (!from || s.split(from).length !== 2) throw Error('Unexpected QA source');
  return s.replace(from,()=>to);
}
export function composePrivate({worker,versionId,releaseId,modules}) {
  if(worker!=='mmd-isolated-qa-staging'||versionId!==version||releaseId!==release)
    throw Error('Wrong QA baseline');
  for (const [name,hash] of Object.entries(before)) {
    if (createHash('sha256').update(modules[name] || '').digest('hex') !== hash)
      throw Error('QA source mismatch: '+name);
  }
  const script = '/booking-test/account-boundary.js';
  let gateway = modules['booking-qa-gateway.mjs'];
  // Guard the public alias and the underlying skin URL before any proxy or redirect.
  const entry = "import {identity as bookingIdentity} from './booking-qa-gateway.mjs';\n" +
    guardBooking.toString()+'\n' +
    replace(modules['entry3250.mjs']," fetch(r,e,c){\n  const resolved3931=",` async fetch(r,e,c){
  const target=new URL(r.url);
  if(target.origin==='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev' &&
     target.pathname==='${script}' && e.QA_ENABLED==='true' && r.method==='GET')
    return new Response(${JSON.stringify('('+protectPage.toString()+')()')},{headers:{'content-type':'text/javascript','cache-control':'private, no-store'}});
  const blocked=await guardBooking(r,e,stageAccess,bookingIdentity);
  if(blocked)return blocked;
  const resolved3931=`);
  gateway = replace(gateway,'<link rel="stylesheet" href="/booking-test/private-picker.css">',
    '<script src="'+script+'" data-page="booking"></script><link rel="stylesheet" href="/booking-test/private-picker.css">');
  // A shared booking fixture flag alone must never expose Private in the Curated client.
  gateway = replace(gateway,' return {id:member.member,privateAllowed};',`
 if(privateAllowed && new URL(request.url).pathname==='/booking-test/api/session'){
   const memberAccess=await stageAccess(request,env);
   privateAllowed=memberAccess.status===200 && memberAccess.privateMember===true;
 }
 return {id:member.member,privateAllowed};`);
  const links = gateway.split('\n').find(line=>line.includes('SĪGIL Booking QA'));
  gateway = "import {stageAccess} from './staging-access.mjs';\n" + replace(gateway,links,`  const access=await stageAccess(request,env);
  const body=await response.text();
  const html=access.status!==200 ? body : body.replace('</section>',access.privateMember===true
    ? '<p><a href="/sigil/booking">SĪGIL Booking QA</a></p></section>'
    : '<p><a href="/booking">Curated Booking QA</a></p></section>');`);
  let home = modules['hardlock-home.mjs'];
  home = replace(home,"   if (key === '_home') {","   let audience;\n   if (key === '_home') {");
  home = replace(home,"     key = '';","     audience = access.privateMember === true ? 'private' : 'curated';\n     key = '';");
  home = replace(home,"const shell = body.replace(",`const shell = body.replace('</head>',
           '<script src="${script}" data-page="'+(audience || 'curated')+'"></script></head>').replace(`);
  let login = modules['liff-home-return-shell.mjs'];
  login = replace(login,'const client = String.raw`', 'const client = '+JSON.stringify(notifySwitch.toString()+'\n')+' + String.raw`');
  login = replace(login,"      if(confirmed==='unlinked'){","      if (confirmed) notifySwitch();\n      if(confirmed==='unlinked'){");
  login = replace(login,'  const switchKey =', '  if (config.switching) notifySwitch("pending");\n  const switchKey =');
  const picker = readFileSync(new URL('../../isolated-qa-staging-worker/private-picker-qa.mjs',import.meta.url),'utf8');
  return {'entry3250.mjs':entry,'booking-qa-gateway.mjs':gateway,'hardlock-home.mjs':home,
    'liff-home-return-shell.mjs':login,'private-picker-qa.mjs':picker};
}
