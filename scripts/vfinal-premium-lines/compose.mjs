// Offline composer for the verified QA staging export; never deploy a stale bundle.
import {createHash} from 'node:crypto';

export const baselineVersion='0636379f-a53d-487d-a310-8215b95762a1';
export const release='d713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45';
const bundle='7c47b94aaf266418ff44d42813bbad9f1cbb6b5e7fef4a3f26c9c908fcd94ada';
const styleHash='5771f4bb580f1e43bfc1db900ed89400002ebe5ba389eae0c92c289c3df51490';
const digest=x=>createHash('sha256').update(x).digest('hex');
function once(source,before,after){if(source.split(before).length!==2)throw Error('QA skin anchor mismatch');return source.replace(before,()=>after)}

export function composePremiumLines(activeVersion,files,css){
  if(activeVersion!==baselineVersion||!files||Object.keys(files).length!==167)throw Error('QA staging baseline mismatch');
  if(Object.values(files).some(v=>typeof v!=='string'))throw Error('QA staging modules must be UTF-8 text');
  const actual=digest(Object.entries(files).map(([name,value])=>name+' '+digest(value)).sort().join('\n'));
  if(actual!==bundle)throw Error('QA staging bundle mismatch');
  if(typeof css!=='string'||digest(css)!==styleHash)throw Error('QA style mismatch');
  let src=files['hardlock-home.mjs'];
  const route="if (key === '_sigil-new-year.css' || key === '_sigil-new-year-2027.png') {";
  const add=`if (key === '_premium-lines.css') return new Response(request.method === 'HEAD' ? null : ${JSON.stringify(css)},{headers:{'Content-Type':'text/css; charset=utf-8','Cache-Control':'private, no-store','x-content-type-options':'nosniff'}});\n      `;
  src=once(src,route,add+route);
  const link='<link rel="stylesheet" href="_sigil-new-year.css"></head>';
  src=once(src,link,'<link rel="stylesheet" href="_sigil-new-year.css"><link rel="stylesheet" href="_premium-lines.css"></head>');
  return {...files,'hardlock-home.mjs':src};
}
