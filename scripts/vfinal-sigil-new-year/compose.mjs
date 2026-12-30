import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {bundleHash} from '../vfinal-fast-home/staging.mjs';

// An isolated staging composer. The pinned V Final origin is not rewritten.
export const stagingVersion='6647a282-3eb9-47ec-b764-c1326ef72480';
export const baseline='85386c7ba212da80e36d11c3484f1c91f0b5a6c17f1f5d5b87a35094b259d822';
const image=readFileSync(new URL('./sigil-new-year-2027.png',import.meta.url));
const css=readFileSync(new URL('./sigil-new-year.css',import.meta.url),'utf8');
export const imageSha=createHash('sha256').update(image).digest('hex');
function once(source,anchor,replacement) {
  if(source.split(anchor).length!==2) throw Error('Staging Home source changed');
  return source.replace(anchor,()=>replacement);
}
export function compose(version,modules) {
  if(version!==stagingVersion || Object.keys(modules).length!==158 || bundleHash(modules)!==baseline)
    throw Error('Staging version or modules do not match the reviewed baseline');
  const key='hardlock-home.mjs';
  let source=modules[key].toString();
  const routes=`if (key === '_sigil-new-year.css' || key === '_sigil-new-year-2027.png') {
       const isImage = key.endsWith('.png');
       const data = isImage ? Uint8Array.from(atob(${JSON.stringify(image.toString('base64'))}),c=>c.charCodeAt(0)) : ${JSON.stringify(css)};
       return new Response(request.method === 'HEAD' ? null : data, {headers:{
         'Content-Type':isImage?'image/png':'text/css; charset=utf-8',
         'Cache-Control':'private, no-store','x-content-type-options':'nosniff'}});
     }
     `;
  source=once(source,"if (key === '_quiet-blue.css' || key === '_curated-new-year-2027.png') {",
    routes+"if (key === '_quiet-blue.css' || key === '_curated-new-year-2027.png') {");
  source=once(source,'<link rel="stylesheet" href="_quiet-blue.css"></head>',
    '<link rel="stylesheet" href="_quiet-blue.css"><link rel="stylesheet" href="_sigil-new-year.css"></head>');
  source=once(source,
    ".replaceAll('Kenji เปิดประตูต้อนรับในห้องรับรอง SĪGIL','Kenji ในเสื้อคลุมสีแดง · SĪGIL NOW')",
    ".replaceAll('Kenji เปิดประตูต้อนรับในห้องรับรอง SĪGIL','Kenji · Happy New Year 2027')");
  return {...modules,[key]:Buffer.from(source)};
}
