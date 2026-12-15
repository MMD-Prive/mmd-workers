// Apply only the reviewed #3643 changes to a reconstructed live source.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
export const FEATURE_BASE='e76dbcf9cb7e14f595b27046ee327ad9adc39116';
export const FEATURE_SOURCE='af234fa290ed49bc64bb9f76f406014b6e1948df';
export const FEATURE_MERGED='f814725f6c019354eacd62b62c2ac4383a4f5cf3';
export const ADMIN_PATH='admin-worker/src/job-board-owner-publish.js';
export const REVIEW_PATH='admin-worker/src/job-board-candidate-review.js';
const regions={
  [ADMIN_PATH]:[[90,90,0,1],[91,92,1,1],[131,132,0,4],[151,156,0,11]],
  [REVIEW_PATH]:[[6,6,1,2],[32,33,1,1],[38,39,1,1],[109,110,1,1],[117,118,1,25],[126,151,1,1],[132,157,1,1],[136,161,2,2]]
};
export const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
export const git=(repo,...args)=>execFileSync('git',args,{cwd:repo,maxBuffer:32*1024*1024,stdio:['ignore','pipe','pipe']});
function replace(source,from,to){
  assert.equal(source.split(from).length,2,'missing or ambiguous reviewed anchor: '+from.slice(0,72));
  return source.replace(from,()=>to);
}
function apply(source,anchors){return anchors.reduce((s,a)=>replace(s,a.before,a.after),source)}
export function overviewOnly({repo,path,live,sha}){
  assert.ok(regions[path]);
  git(repo,'merge-base','--is-ancestor',FEATURE_MERGED,sha);
  const before=git(repo,'show',FEATURE_BASE+':'+path).toString('utf8');
  const after=git(repo,'show',FEATURE_SOURCE+':'+path).toString('utf8');
  assert.equal(git(repo,'show',sha+':'+path).toString('utf8'),after,'approved main edited reviewed feature source');
  const b=before.split('\n'),a=after.split('\n');
  const anchors=regions[path].map(([i,j,n,m])=>n?{before:b.slice(i,i+n).join('\n'),after:a.slice(j,j+m).join('\n')}:{before:b[i-1],after:b[i-1]+'\n'+a.slice(j,j+m).join('\n')});
  assert.equal(apply(before,anchors),after,'reviewed source diff does not match');
  // The source currently live predates the unrelated brief-edit feature.
  const normalized=path===REVIEW_PATH?anchors.map(x=>({before:x.before.replace('showBrief(entryJob);',''),after:x.after.replace('showBrief(entryJob);','')})):anchors;
  const original=live.toString('utf8');assert.deepEqual(Buffer.from(original),live);
  if(path===REVIEW_PATH)assert.ok(!original.includes('showBrief(entryJob);'),'unexpected live brief editor');
  const candidate=apply(original,normalized);
  assert.equal(apply(candidate,[...normalized].reverse().map(x=>({before:x.after,after:x.before}))),original,'reverse source proof failed');
  return Buffer.from(candidate);
}
export function compiledDelta(baseline,candidate,expected,start,end){
  assert.equal(digest(baseline),expected,'reconstructed live module mismatch');
  const split=bytes=>{
    const text=bytes.toString('utf8');assert.deepEqual(Buffer.from(text),bytes);
    assert.equal(text.split(start).length,2);assert.equal(text.split(end).length,2);
    const a=text.indexOf(start)+start.length,b=text.indexOf(end);assert.ok(b>a);
    return [text.slice(0,a),text.slice(a,b),text.slice(b)];
  };
  const b=split(baseline),a=split(candidate);
  assert.equal(a[0],b[0],'unrelated compiled prefix changed');
  assert.equal(a[2],b[2],'unrelated compiled suffix changed');
  assert.notEqual(a[1],b[1],'reviewed module unchanged');
  assert.equal(a[0]+b[1]+a[2],baseline.toString('utf8'),'reverse compiled proof failed');
  return {baseline_sha256:expected,candidate_sha256:digest(candidate),only_reviewed_module_changed:true,reverse_restores_live_baseline:true};
}
