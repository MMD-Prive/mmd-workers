// Trusted local lookup by exact source digest. Missing thumbnail means no image.
import {readFileSync} from 'node:fs';
const previews=JSON.parse(readFileSync(new URL('thumbnails.json',import.meta.url)));
const {r5}=JSON.parse(readFileSync(new URL('../r5-lock.json',import.meta.url)));
// Side is resolved from a verified model record. A URL, theme or filename from
// the client cannot request the other lane's rendition.
export function thumbBytes(sha,side){
  if(!['public','sigil'].includes(side) || !Object.hasOwn(previews,sha))return null;
  const role=['dash','ask','opening'].find(k=>r5['tart-'+k+'-'+side+'-r5.png']===sha);
  if(!role)return null;
  const b=Buffer.from(previews[sha],'base64');
  const portrait=role==='opening';
  const [w,h]=side==='public' ? [360,450] : (portrait?[64,80]:[96,64]);
  return b.length>24 && b.readUInt32BE(16)===w && b.readUInt32BE(20)===h ? b:null;
}
export function sampleThumbnail(role,side){
  const b=thumbBytes(r5['tart-'+role+'-'+side+'-r5.png'],side);
  return b ? 'data:image/png;base64,'+b.toString('base64') : '';
}
