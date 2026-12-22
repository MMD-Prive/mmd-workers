// Offline only. Read the original pinned module from stdin, write the merged module to stdout.
// Never replace the 134-module deployment with the smaller Git artifact.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const hash = text => createHash('sha256').update(text).digest('hex');
let base = readFileSync(0,'utf8');
if (hash(base) !== '154e128d6c6ff99859f94f21bddc50dd63d0250cbdfe90c24a06f70af72811a2')
  throw Error('Expected original hardlock-home.mjs from staging 1b932ef7');
const edited = readFileSync(new URL('../next-lv/hardlock-home.mjs',import.meta.url),'utf8');
function section(text,from,to) {
  const start=text.indexOf(from), end=text.indexOf(to,start);
  if (start<0 || end<0 || start!==text.lastIndexOf(from)) throw Error('Ambiguous anchor: '+from);
  return text.slice(start,end);
}
function replace(from,to) {
  if (base.split(from).length!==2) throw Error('Unexpected staging module');
  base=base.replace(from,()=>to);
}
replace('const source=await asset.text();','const source=curatedRuntime(await asset.text());');
replace('   const discoveryPage=body=>{',section(edited,'   let scope;','   const discoveryPage=body=>{')+'   const discoveryPage=body=>{');
const args='privateMember,env.MY_MMD_VFINAL_STAGING_RELEASE';
replace(section(base,"    return page(url.searchParams.get('view')==='discovery'",'   };'),
  section(edited,"    const content=url.searchParams.get('view')==='discovery'",'   };')
    .replace(args,'privateMember,curatedPhotos,env.MY_MMD_VFINAL_STAGING_RELEASE'));
const end='    const app = document?.querySelector';
replace(section(base,'const restoreHome =',end), section(edited,'// The Home reader already validated',end));
if (hash(base)!=='b465a1ebab69236e2710770a5b2ccf29418206982ac244a7ed29a0d355f39fde')
  throw Error('Unexpected candidate digest');
process.stdout.write(base);
