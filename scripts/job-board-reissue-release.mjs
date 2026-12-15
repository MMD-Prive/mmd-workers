// Owner-only reissue of an untouched, revoked Job Board presentation.
import assert from 'node:assert/strict';
import { release, validatePlan } from './job-board-coordinated-release.mjs';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { applicantMatchingScript } from '../admin-worker/src/applicant-matching-page.js';
import { jobBoardCandidateReview } from '../admin-worker/src/job-board-candidate-review.js';

const read=path=>readFileSync(path,'utf8');
const partnerSource=read('partner-shortlist-worker/src/curated-presentation.js');
const reviewHtml=jobBoardCandidateReview();
const once=(s,from,to)=>{
  assert.equal(s.split(from).length,2,'missing or ambiguous anchor '+from.slice(0,70));
  return s.replace(from,()=>to);
};
function section(s,start,end){
  const a=s.indexOf(start),b=s.indexOf(end,a+start.length);
  assert.ok(a>=0&&b>a&&a===s.lastIndexOf(start),'scope not found: '+start);
  return s.slice(a,b);
}
function within(s,start,end,edit){
  const old=section(s,start,end),next=edit(old);
  assert.notEqual(old,next);
  return once(s,old,next);
}
assert.deepEqual(partnerSource.match(/^import .*$/gm),['import {constantTimeEqual} from "../../payments-worker/lib/payment-primitives.js";']);
assert.deepEqual([...partnerSource.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map(m=>m[1]),['isCuratedPath','handleCurated']);
const partnerWrap=source=>'const {isCuratedPath,handleCurated} = (()=>{\n'+source.replace(/^import .*$/gm,'').replace(/^export /gm,'')+'\nreturn {isCuratedPath,handleCurated};})();\n\n';
const candidateHTML='function jobBoardCandidateReview(){return '+JSON.stringify(reviewHtml)+';}\n\n';
const matchingVar='var applicantMatchingScript = '+JSON.stringify(applicantMatchingScript)+';\n\n';
assert.ok(reviewHtml.includes('jbScreening')&&reviewHtml.includes('แก้รายชื่อ Presentation')&&reviewHtml.includes('model_telegram_status'));
export function patch(name,s){
  if(name==='partner-shortlist-worker')return within(s,'// src/curated-presentation.js\n','// src/index.js',()=>'// src/curated-presentation.js\n'+partnerWrap(partnerSource));
  // Admin and ingress must already match the reviewed release. Never republish them here.
  throw Error('unapproved worker');
}

export const pins = [
  {
    "name": "public-access-worker",
    "deploy": "1cd24129-9e68-4607-ba61-1415f7aeba14",
    "base": "06a4558c-c185-42b9-aae6-caf55c35f06c",
    "latest": "06a4558c-c185-42b9-aae6-caf55c35f06c",
    "entry": "index.js",
    "hash": "e43b5a6139031a46f3664bfefeb351aad9d6224f7f8bc59aa454154db0187937",
    "count": 12,
    "expected": "654173ee9d03f1be2bdf22b3c6c5c3e888dd53c3cc60330ab586333a3cdbee50"
  },
  {
    "name": "partner-shortlist-worker",
    "deploy": "9b18070d-c8f4-405e-8644-fb82048cafbe",
    "base": "c1137b3c-02b0-41f2-ac72-a678d264afbb",
    "latest": "c1137b3c-02b0-41f2-ac72-a678d264afbb",
    "entry": "worker.js",
    "hash": "3a94996e3509ad30bf4ee2e146c2926260554b3abc4bec316ce6a6bae1c53e3b",
    "count": 5,
    "expected": "3341b4a3a9380c8b49760bdef13a28e6074416c33aeee7ce8afc38768bc208fe"
  },
  {
    // #3661 retained the exact #3662 applicant matching script. Verify its new full module read-only.
    "name": "admin-worker",
    "deploy": "c6e2d5f9-aa10-4362-bfc0-43454e6a8495",
    "base": "45fe6bda-8f0e-40f7-81df-ebfc316508a6",
    "latest": "45fe6bda-8f0e-40f7-81df-ebfc316508a6",
    "entry": "worker.js",
    "hash": "f6226f9a00411c9b9af7c7e5415c6f633adb078414a7df95ea2aa59a91a11429",
    "count": 153,
    "expected": "c6ec4b2b8180456653d8fd3c1785472f1b43211db6bdb9c5370d3dce0448912b"
  },
  {
    "name": "immigrate-worker",
    "deploy": "30705595-6a00-44f3-bce0-adba969b4fae",
    "base": "e799c116-ecd2-408a-9bcb-bfa39daf70c5",
    "latest": "e799c116-ecd2-408a-9bcb-bfa39daf70c5",
    "entry": "customer-360-live-ingress-wrapper.js",
    "hash": "cbb8d08d18ee28810486eb88ba448f82f74c07845638a2f39117578a35b300eb",
    "count": 36,
    "expected": "e5099e6b18e56edeb7cc3f6eb94d86408a6dd1f68f2a8b928ca2361e89bf3f82"
  }
];
validatePlan(pins);
if(process.argv[2]==='--execute-approved') await release({
  pins, patch, message:'Job Board curated source photo parity with short uploads', receiptName:'job-board-reissue-receipt.json'
});
else if(process.argv[2]==='--test-bundle'){
  for(const source of [partnerWrap(partnerSource), candidateHTML, matchingVar]){
    assert.ok(source.includes('reissue'));
    execFileSync(process.execPath,['--input-type=module','--check'],{input:source});
  }
}
