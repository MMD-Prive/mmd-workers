// Offline delta for the pinned QA preview only. Cloudflare Request rejects
// redirect:"error" before the QA membership callback can even run.
import {createHash} from 'node:crypto';
const pins = {
  'member-preview.mjs': '50c4afba880a203cbee59fbbc690e96e1e22ff3cc9d9b349dda19b0ca117595d',
  'qa-receipt-pages.mjs': 'a1c1ffd3d81a64e4f37eacf9558ac9212d400496436ff2c942ec62eb27ccdad3',
  'qa-native-entry.mjs': 'cbeb8e55180ccfc84a2fdccc6b256a0675b7c4fe8817011585c16b71d3e2aab0',
  'model-console-live-entrypoint.js': '46c121b7a377ce19b6313dc15736b46a3068bff7785f1b051dc6a69e3824fb31',
  'shared.mjs': '56ed91b76aa8ee49662e37316bd18659dda4db1af995f14cc3401c6e3d09cbd9',
};
// Only local membership, member search, fixture catalog and QA service requests.
// Keep all three independent identity/record reads and their redirect policies intact.
const requests = [
  'new Request(Wt+"/api/member/app/membership",{headers:{cookie:a[0]},',
  'new Request(s,{headers:{cookie:i},',
  'new Request("https://api.airtable.com/v0/qa_local_only/"+t,{',
  'new Request(i,{method:r.method,headers:{"content-type":"application/json"},body:r.body,',
  'new Request("https://sigil-booking.internal/__internal/member-booking",{method:"POST",headers:c,',
  'new Request(d,{method:l.method,headers:c,body:_,'
];
function once(source,from,to) {
  if (source.split(from).length!==2) throw Error('QA preview call site changed');
  return source.replace(from,()=>to);
}
export function prepareQaBookingRedirect(worker,version,modules) {
  if(worker!=='member-pages-worker-staging'||version!=='8ad4a3e8-ee89-4f1d-b50f-11a728cd04d0')throw Error('Unexpected staging baseline');
  for(const [name,digest] of Object.entries(pins)) {
    if(typeof modules[name]!=='string'||createHash('sha256').update(modules[name]).digest('hex')!==digest)
      throw Error('Unexpected staging module '+name);
  }
  let source=modules['member-preview.mjs'];
  for(const prefix of requests)source=once(source,prefix+'redirect:"error"',prefix+'redirect:"manual"');
  // manual does not follow redirects. Reject 3xx at the binding boundary, too,
  // so the caller never receives a Location or the body of a redirect.
  for(const [name,request] of [['BOOKING',requests[4]],['CONSOLE',requests[5]],['CONSOLE',requests[3]]]) {
    const call='e.VFINAL_QA_'+name+'.fetch('+request;
    source=once(source,call,'qaNoRedirect(e.VFINAL_QA_'+name+','+request);
  }
  source+='\nasync function qaNoRedirect(binding,request){const res=await binding.fetch(request);if(res.status>=300&&res.status<400)throw Error("QA redirect blocked");return res}\n';
  return {'member-preview.mjs':source};
}
