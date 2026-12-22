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
replace("import {listCuratedFlush,readCuratedFlushPhoto}", "import {syntheticIds} from './standard-qa-fixtures.mjs';\nimport {listCuratedFlush,readCuratedFlushPhoto}");
replace("await listCuratedFlush(env,galleryViewer).catch(()=>[])", "(await listCuratedFlush(env,galleryViewer).catch(()=>[])).filter(row=>!syntheticIds.includes(row.id))");
replace("return await readCuratedFlushPhoto", "if(syntheticIds.includes(url.searchParams.get('new_model_photo')))return page('ไม่พบรูป',404);\n    return await readCuratedFlushPhoto");
replace('const source=await asset.text();','const source=curatedRuntime(await asset.text());');
// Use the same authenticated viewer as the registry, without a second identity lookup.
replace('   const discoveryPage=body=>{', `   if(!privateMember && url.searchParams.has('model')) return page('ไม่พบโปรไฟล์ตามสิทธิ์',404);
   const scope=galleryViewer?.memberRef;
   const discoveryPage=body=>{`);
replace('    const linked=body', '    const linked=(privateMember ? body : flushOnly(body))');
const args='privateMember,env.MY_MMD_VFINAL_STAGING_RELEASE';
replace(section(base,"    return page(url.searchParams.get('view')==='discovery'",'   };'),
  section(edited,"    const content=url.searchParams.get('view')==='discovery'",'   };')
    .replace(args,'privateMember,curatedPhotos,env.MY_MMD_VFINAL_STAGING_RELEASE'));
const end='    const app = document?.querySelector';
replace(section(base,'const restoreHome =',end), section(edited,'// The Home reader already validated',end));
if (hash(base)!=='f1be2ee82f2f7d54e7b712f4180f66e750bd43e1e9f2323c6c5287b46ceb37c4')
  throw Error('Unexpected candidate digest');
process.stdout.write(base);
