// Offline only. Requires the reviewed v374 QA export including the festive assets.
import { createHash } from 'node:crypto';
const digest = source => createHash('sha256').update(source).digest('hex');
const hashes = {
  "kenji-lv15.mjs": [
    "8d791a97a0a933d1c59b8bf50e2d329897ebdd131b79daba18690a6d03ac8df3",
    "657f60a2f7b8836df000f503e532757840a648f7afa08bc4654a682727b74ee6"
  ],
  "staging-access.mjs": [
    "03d508de90f1acbae9319953c817f6d8c79255d40c9575a35a6237dfb017e083",
    "5c87818f94fe24a7e451eef91cce5c9b51b396406d803d60fa290ff13ccb0a81"
  ],
  "hardlock-home.mjs": [
    "f1be2ee82f2f7d54e7b712f4180f66e750bd43e1e9f2323c6c5287b46ceb37c4",
    "c3645f877e5a23b9a7477434a196c51d21cec0cc7c80d184c7bfa23fcbff2c80"
  ],
  "home-grants.mjs": [
    "be211fc78eb4b35139019da536072768e6733b2cff0c4cef840f29db5ee9c9a6",
    "a9088201bc2d7d21181a6442f38cd7882aa00824e3bc33ae6c605f25a1632a63"
  ]
};
export const changes = {
  "kenji-lv15.mjs": [
    [
      " const home=await stageAccess(r,e,false);\n if(home.status!==200)return {error:home.status===401?401:home.status===403?403:503};\n const a=await stageAccess(r,e,true);\n if(a.status!==200||!a.subject||!a.premiumSubject)return {error:403};\n const curated=home.privateMember===false&&a.standard===true&&a.subject!==a.premiumSubject;\n if(!curated&&(!home.privateMember||a.standard||!a.privateMember||a.subject!==a.premiumSubject))return {error:403};\n",
      " // Membership directory validates the original Home and its QA alias together.\n // Keep the independent session and owner check inside skin before returning activity.\n const a=await stageAccess(r,e,true,()=>{});\n if(a.status!==200)return {error:a.status===401?401:a.status===403?403:503};\n if(a.privateMember!==true||!a.subject||!a.premiumSubject||!a.accountKey||!a.qaDirectoryRecord)return {error:403};\n const curated=a.standard===true&&a.subject!==a.premiumSubject;\n if(!curated&&(a.standard!==undefined||a.subject!==a.premiumSubject))return {error:403};\n"
    ],
    [
      "import {stageAccess}",
      "import {kenjiDirectory}"
    ],
    [
      "const a=await stageAccess(r,e,true,()=>{});",
      "const a=await kenjiDirectory(r,e);"
    ],
    [
      "if(u.origin!==origin||e.QA_ENABLED!=='true'||u.search)return reply(404);",
      "const direct=u.pathname===path&&r.method==='GET'&&u.search==='?status=1';\n if(u.origin!==origin||e.QA_ENABLED!=='true'||(u.search&&!direct))return reply(404);\n let page=html;\n if(direct){\n   const started=Date.now();\n   let data=null;\n   try {\n     const p=await profile(r,e,null);\n     if(!p.error && p.qaOnly===true && p.state==='active' && p.summary)data=p;\n   }catch{}\n   console.info('QA_KENJI_MS_376',{total:Date.now()-started});\n   const payload=JSON.stringify(data).replaceAll('<',String.fromCharCode(92)+'u003c');\n   page=html.replace('request().then(p=>',()=> 'Promise.resolve('+payload+').then(p=>');\n }"
    ],
    [
      "return new Response(html,{headers:",
      "return new Response(page,{headers:"
    ],
    [
      "async function statusView(r,e,a,premium=null){",
      "async function statusView(r,e,a,premium=null,ready=null){"
    ],
    [
      "const response=await skin(",
      "const response=await (ready||skin("
    ],
    [
      "}),e,undefined,undefined,true,a);",
      "}),e,undefined,undefined,true,a));"
    ],
    [
      "async function profile(r,e,deferPremium){",
      "async function profile(r,e,deferPremium,ms=null){const startTime=Date.now();"
    ],
    [
      "const a=await kenjiDirectory(r,e);",
      "const a=await kenjiDirectory(r,e);if(ms)ms.ownerDirectory=Date.now()-startTime;"
    ],
    [
      "const m=await e.QA_STANDARD_READER.readMembership(a.subject,a.premiumSubject,true);",
      "\n if(e.QA_LIFF_ID!=='2012247942-w3oDpgpB')return {error:403};\n const t=Date.now();\n const timed=async(name,fn)=>{try{return await fn()}finally{if(ms)ms[name]=Date.now()-t}};\n const [m,ready]=await Promise.all([\n timed('premium',()=>e.QA_STANDARD_READER.readMembership(a.subject,a.premiumSubject,true)),\n ms && !deferPremium ? timed('receiptActivity',()=>skin(new Request(origin+'/qa/next-lv/membership',{\n headers:{cookie:r.headers.get('cookie')||''},redirect:'manual',signal:r.signal\n }),e,undefined,undefined,true,a)):null\n ]);\n if(ms&&!ready)return {error:503};\n"
    ],
    [
      "expiresAt:d});",
      "expiresAt:d},ready);"
    ],
    [
      "let data=null;",
      "let data=null;const ms={};"
    ],
    [
      "const p=await profile(r,e,null);",
      "const p=await profile(r,e,null,ms);"
    ],
    [
      "console.info('QA_KENJI_MS_376',{total:",
      "console.info('QA_KENJI_MS_377',{...ms,total:"
    ]
  ],
  "staging-access.mjs": [
    [
      "export async function stageAccess",
      "\n// One-use object identity, never a cookie, URL or client-provided field.\nconst kenjiProofs = new WeakMap();\nexport async function kenjiDirectory(r,e) {\n const access=await stageAccess(r,e,true,()=>{});\n if(access.status===200 && access.accountKey && access.subject && access.privateMember===true)\n   kenjiProofs.set(access,{cookie:r.headers.get('cookie'),env:e,snapshot:{...access}});\n return access;\n}\nexport async function consumeKenjiDirectory(r,e,owner,start) {\n const proof=kenjiProofs.get(owner);\n kenjiProofs.delete(owner);\n if(!proof || proof.env!==e || !proof.cookie || proof.cookie!==r.headers.get('cookie'))return {status:403};\n const a=proof.snapshot;\n const account=await verifiedHomeAccount(r,e);\n if(!account || account.accountKey!==a.accountKey || account.subject!==a.subject)return {status:403};\n start(a.standard===true,a.accountKey);\n return a;\n}\n\nexport async function stageAccess"
    ]
  ],
  "hardlock-home.mjs": [
    [
      "import {stageAccess}",
      "import {stageAccess,consumeKenjiDirectory}"
    ],
    [
      "const access = await stageAccess(request, env, true, mark, (standard, accountKey) => {",
      "const beginReceipt = (standard, accountKey) => {"
    ],
    [
      "historyPolicy = prepareHistoryPolicy(request,env);\n     });",
      "historyPolicy = prepareHistoryPolicy(request,env);\n     };\n     const access = fromKenji===true && expectedOwner\n       ? await consumeKenjiDirectory(request,env,expectedOwner,beginReceipt)\n       : await stageAccess(request,env,true,mark,beginReceipt);"
    ]
  ],
  "home-grants.mjs": [
    [
      "/member/kenji#my-status",
      "/member/kenji?status=1#my-status"
    ]
  ]
};

export function compose(modules) {
  const result = {};
  for (const [name, [before, after]] of Object.entries(hashes)) {
    let source = modules[name];
    if (typeof source !== 'string') throw Error('Missing QA module ' + name);
    const hash = digest(source);
    if (hash === after) continue;
    if (hash !== before) throw Error('Unexpected QA source ' + name);
    for (const [from, to] of changes[name]) {
      if (source.split(from).length !== 2) throw Error('Unexpected QA anchor ' + name);
      source = source.replace(from, () => to);
    }
    if (digest(source) !== after) throw Error('Unexpected QA output ' + name);
    result[name] = source;
  }
  return result;
}
