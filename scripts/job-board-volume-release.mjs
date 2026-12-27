// #3669. Public Access deploys on push. Verify its exact build before staging the other three workers.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {release,validatePlan} from './job-board-coordinated-release.mjs';
const pins = [
  {
    "name": "public-access-worker",
    "base": "e91ecd60-de7b-444c-96be-05e7b326e36b",
    "deploy": "254ae3c5-794c-4c9e-a90b-662539b126d9",
    "entry": "index.js",
    "hash": "f881c8a0b11c3753b8eb73ec855787883d3cdf7ce3ba08d4ac8eeed8e1863e94",
    "latest": "e91ecd60-de7b-444c-96be-05e7b326e36b",
    "count": 12,
    "expected": "79523545f27f991f3b919e7e0c9019ce9c437c435cf7fe9f1c1463e912b3bcea"
  },
  {
    "name": "partner-shortlist-worker",
    "base": "cf357644-2835-461f-a8f0-734c0bd1d8d2",
    "deploy": "4a86cffb-f5cc-4301-ae36-9db269d26811",
    "entry": "worker.js",
    "hash": "32f126bdd81cb7201cbfc1a5db1f5290ebb7b5ae00419ecca6f72653c7066daa",
    "latest": "cf357644-2835-461f-a8f0-734c0bd1d8d2",
    "count": 5,
    "expected": "dc3f1534291b2123ae838b3955487ce1c37f0af5389ce6a945073efedea3daf9"
  },
  {
    "name": "admin-worker",
    "base": "e7300042-4a33-4c6c-8c44-004c822e72e1",
    "deploy": "dce0dece-b56d-4f4a-8171-ab957755f3a8",
    "entry": "worker.js",
    "hash": "424e5c2b174c522628a071de2da5944735516426bd17568042c072e1786baa4f",
    "latest": "e7300042-4a33-4c6c-8c44-004c822e72e1",
    "count": 153,
    "expected": "e1b536b3511c332b7f4ec41104983b90ce0b1ff88c0bab84d42f62c823b1d5f9"
  },
  {
    "name": "immigrate-worker",
    "base": "a23138f9-3b0d-46f1-98ce-b022b05c7929",
    "deploy": "492010f7-7da2-4d24-af38-54bc1f0ce04c",
    "entry": "customer-360-live-ingress-wrapper.js",
    "hash": "6c610738d348c0b87e70c5c5e0c34197de1c038ec589b85d743729dbe031d684",
    "latest": "a23138f9-3b0d-46f1-98ce-b022b05c7929",
    "count": 36,
    "expected": "035c21a7c2b4bd1224def860237f7d3939aff83257787dbaadfe1f3bbf75c8c2"
  }
];
validatePlan(pins);
const base = '49a10fd5cb411779ee82f07f4c133fea053267ec';
// Historical #3670 release proves only its reviewed patch. Later UI changes
// must not enter that pinned artifact or make this check fail on main.
const reviewed = '596dee443d98cd70f3833b45fb1cd7ea4e52bec7';
function swap(source, before, after, count=1) {
  const parts = source.split(before);
  assert.equal(parts.length, count+1, 'unexpected anchor count: '+before.slice(0,48));
  return parts.join(after);
}
// Only transfer the reviewed lines, never a complete source or compiled bundle.
// Ranges are [old start, old length, new start, new length], one-based lines.
function hunks(path, ranges) {
  const old = execFileSync('git',['show',base+':'+path],{encoding:'utf8'});
  const next = execFileSync('git',['show',reviewed+':'+path],{encoding:'utf8'});
  const lines = (s,i,n) => s.split('\n').slice(i-1,i-1+n).join('\n');
  let proof = old;
  const edits = ranges.map(([a,b,c,d])=>{
    const left=lines(old,a,b), right=lines(next,c,d);
    proof=swap(proof,left,right);
    return [left,right];
  });
  assert.equal(proof===next,true,'unreviewed differences in '+path);
  return edits;
}
const selection = [
  ...hunks('partner-shortlist-worker/src/curated-presentation.js', [
    [18,1,18,10],
    [430,1,439,4],
    [437,2,449,2],
    [452,2,464,3],
    [468,2,481,3],
    [475,3,489,3],
    [489,1,503,2],
    [493,2,508,3],
    [499,1,515,1],
    [502,1,518,1],
    [518,2,534,3],
    [594,1,611,1],
    [635,2,652,3],
    [639,1,657,1],
    [808,1,826,1],
    [827,1,845,1],
    [876,1,894,1]
  ]),
  ...hunks('partner-shortlist-worker/src/curated-presentation-page.js', [
    [273,1,273,1],
    [286,1,286,1],
    [462,1,462,9]
  ])
];
const embedded = hunks('admin-worker/src/applicant-matching-page.js', [
    [226,1,226,1],
    [276,2,276,29],
    [301,1,328,1],
    [305,1,332,1],
    [337,1,364,1]
  ]).map(pair=>pair.map(s=>JSON.stringify(s).slice(1,-1)));
function patch(name, code) {
  assert.ok(['partner-shortlist-worker','admin-worker','immigrate-worker'].includes(name));
  const changes = name==='partner-shortlist-worker'?selection:embedded;
  for (const [before,after] of changes) code=swap(code,before,after,name==='admin-worker'?2:1);
  assert.ok(code.includes('append_volume'));
  return code;
}
if (process.argv[2]==='--test-bundle') {
  for (const {name} of pins.slice(1)) {
    const edits=name==='partner-shortlist-worker'?selection:embedded;
    const fixture=i=>edits.map(pair=>pair[i]).join('\n').concat('\n').repeat(name==='admin-worker'?2:1);
    assert.equal(patch(name,fixture(0)),fixture(1));
    assert.throws(()=>patch(name,fixture(1)));
  }
  assert.throws(()=>patch('public-access-worker',''));
} else {
  assert.deepEqual(process.argv.slice(2),['--execute-approved']);
  await release({pins,patch,message:'Job Board #3669 Presentation Vol. 2',receiptName:'job-board-volume-receipt.json'});
}
