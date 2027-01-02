// Offline QA composer. Do not replace the currently deployed Worker with a stale export.
import {createHash} from 'node:crypto';

export const baselineVersion='6d9812eb-3b7c-47d1-8d92-b7229850fc1a';
export const release='d713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45';
const baselineBundle='c418791fed77593296a938e19859edce4f58941d7d4b9d3bb38a5646b8818718';
const entryBefore='f5a8b6cbbbdf4056f583a4164d4fcec6745bd263ab14c160c6069b72ebdd5406';
const entryAfter='d4f8278e2300cf2b02aee6130baf2dc344f62a9412b04fba9aeaec6bb06ff05f';
const pins=[
  ['63ac6bddc848bbcfb71ce389c5336dfe6ded9009b8d923580d60c400de82469d','4a9d3c85aea1721ea39b6d4529222834e9a644142db1daf8eb48923884ecb5ed'],
  ['590454b19d757b1c4690a3d16f02d2bad3456ecb4aa75b940cfba4436b62851d','a31d54ce9d6d387323886e5277b66dd8ba269543019d4ea9eef8779fc26f7a1c'],
];
const digest=value=>createHash('sha256').update(value).digest('hex');
export function patchVerifiedEntry(source) {
  if(typeof source!=='string'||digest(source)!==entryBefore)throw Error('QA entry baseline mismatch');
  let result=source;
  for(const [before,after] of pins){
    if(result.split(before).length!==2)throw Error('QA runtime pin mismatch');
    result=result.replace(before,after);
  }
  if(digest(result)!==entryAfter)throw Error('QA entry result mismatch');
  return result;
}
export function composeRuntimePins(activeVersion,files) {
  if(activeVersion!==baselineVersion||!files||Object.keys(files).length!==167)throw Error('QA staging baseline mismatch');
  if(Object.values(files).some(v=>typeof v!=='string'))throw Error('QA staging module must be UTF-8 text');
  const actual=digest(Object.entries(files).map(([name,value])=>name+' '+digest(value)).sort().join('\n'));
  if(actual!==baselineBundle)throw Error('QA staging bundle mismatch');
  return {...files,'entry3250.mjs':patchVerifiedEntry(files['entry3250.mjs'])};
}
