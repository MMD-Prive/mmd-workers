import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {bundleHash} from '../vfinal-fast-home/staging.mjs';

// Applies only to the reviewed staging bundle. This does not modify the origin.
export const stagingVersion='fb84a119-6196-47a8-915c-b06cd24757f2';
export const baseline='d2ed201b9c6cddd0451d39bc23ed3b280a9ac20621c951fa8918a06e6b633a4f';
const image=readFileSync(new URL('./curated-new-year-2027.png',import.meta.url));
const css=readFileSync(new URL('./quiet-blue.css',import.meta.url),'utf8')+
  '\nbody[data-world="curated"] #app.next-lv[data-view="home"] .next-home-hero>img{content:url("./_curated-new-year-2027.png")}';
const sha=b=>createHash('sha256').update(b).digest('hex');
export const imageSha=sha(image);
function once(s,find,replace){
  if(s.split(find).length!==2)throw Error('Staging Home source changed');
  return s.replace(find,()=>replace);
}
export function compose(version,modules){
  if(version!==stagingVersion||Object.keys(modules).length!==158||bundleHash(modules)!==baseline)
    throw Error('Staging version or modules do not match the reviewed baseline');
  const name='hardlock-home.mjs';
  let src=modules[name].toString();
  const routes=`if (key === '_quiet-blue.css' || key === '_curated-new-year-2027.png') {
       const isImage = key.endsWith('.png');
       const data = isImage ? Uint8Array.from(atob(${JSON.stringify(image.toString('base64'))}),c=>c.charCodeAt(0)) : ${JSON.stringify(css)};
       return new Response(request.method === 'HEAD' ? null : data, {headers:{
         'Content-Type':isImage?'image/png':'text/css; charset=utf-8',
         'Cache-Control':'private, no-store','x-content-type-options':'nosniff'}});
     }
     `;
  src=once(src,"if (key === 'curated-now.webp' || key === 'sigil-now.webp') {",
    routes+"if (key === 'curated-now.webp' || key === 'sigil-now.webp') {");
  src=once(src,'<link rel="stylesheet" href="_qa-receipt.css"></head>',
    '<link rel="stylesheet" href="_qa-receipt.css"><link rel="stylesheet" href="_quiet-blue.css"></head>');
  src=once(src,".replaceAll('สี่หนุ่ม · MMD NOW','สามหนุ่มกับของขวัญคริสต์มาส · MMD NOW')",
    ".replaceAll('สี่หนุ่ม · MMD NOW','MMD PRIVÉ · Happy New Year 2027')");
  return {...modules,[name]:Buffer.from(src)};
}
