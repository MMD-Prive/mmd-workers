// Apply a single verified LINE-token recovery change to the ACTIVE QA v287 export.
// Never rebuild/replace the other v287 modules, bindings, assets, or handlers from git.
import {createHash} from "node:crypto";
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {join,resolve} from "node:path";
import {fileURLToPath} from "node:url";

export const WORKER="mmd-isolated-qa-staging";
export const BASE_VERSION="b9c81c22-f639-4c86-9426-198f6897834a"; // active v287, 100%
export const MODULE="liff-home-return-shell.mjs";
export const BEFORE_SHA256="ceec04908955d00f7daf4db02c0b83b059c946e0156d9ba60ee7bc4683ff5e8d";
export const AFTER_SHA256="4dfabc5e63f7e9865dd2e892a1d2b9362f9c1c280afdc01f76e739e4c34308ea";
const sha=s=>createHash("sha256").update(s).digest("hex");
const nl=lines=>lines.join("\n");

export function rewriteExpiredLineShell(source){
  let s=source;
  const once=(old,replacement)=>{
    if(s.split(old).length!==2)throw Error("unexpected live QA anchor: "+old.slice(0,80));
    s=s.replace(old,()=>replacement);
  };
  once(
    '  const switchKey = "mmd-qa-home-account-selection" + (config.vfinalParity ? ":vfinal" : "");',
    nl([
      '  const autoRefreshKey = recoveryKey + ":auto-refresh";',
      '  const switchKey = "mmd-qa-home-account-selection" + (config.vfinalParity ? ":vfinal" : "");'
    ])
  );
  once('  function pendingFreshLogin() {',nl([
    '  function autoRecoverExpired(inLiff) {',
    '    if (inLiff) return false;',
    '    try {',
    '      const last = Number(window.sessionStorage.getItem(autoRefreshKey));',
    '      const elapsed = Date.now() - last;',
    '      if (last > 0 && elapsed >= 0 && elapsed < 120000) return false;',
    '      window.sessionStorage.setItem(autoRefreshKey, String(Date.now()));',
    '      window.sessionStorage.setItem(recoveryKey, "1");',
    '      window.liff.logout();',
    '      trace("sdk_token_auto_relogin");',
    '      window.location.replace(destination.href);',
    '      return true;',
    '    } catch { return false; }',
    '  }',
    '  function pendingFreshLogin() {'
  ]));
  // The same-tab recovery marker bypasses only the account-choice presentation,
  // never server-side LINE verification or QA customer allowlists.
  once('if (config.switching && !(config.vfinalParity && pendingFreshLogin())) {',
       'if (config.switching && !pendingFreshLogin()) {');
  once('if ((!config.switching || config.vfinalParity) && pendingFreshLogin()) {',
       'if (pendingFreshLogin()) {');
  once(nl([
    '        trace("sdk_token_expired");',
    '        offerRetry("เซสชัน LINE หมดอายุ กรุณายืนยัน LINE ใหม่เพื่อกลับมายังรายการเดิม");'
  ]),nl([
    '        trace("sdk_token_expired");',
    '        if (autoRecoverExpired(inLiff)) return;',
    '        offerRetry("เซสชัน LINE หมดอายุ กรุณายืนยัน LINE ใหม่เพื่อกลับมายังรายการเดิม");'
  ]));
  once(nl([
    '      if (expiredToken) {',
    '        offerRetry("เซสชัน LINE หมดอายุ กรุณายืนยัน LINE ใหม่เพื่อกลับมายังรายการเดิม");'
  ]),nl([
    '      if (expiredToken) {',
    '        if (autoRecoverExpired(inLiff)) return;',
    '        offerRetry("เซสชัน LINE หมดอายุ กรุณายืนยัน LINE ใหม่เพื่อกลับมายังรายการเดิม");'
  ]));
  once(nl([
    '      if (!confirmed) throw new Error("LINE verification failed");',
    '      openVerifiedHome();'
  ]),nl([
    '      if (!confirmed) throw new Error("LINE verification failed");',
    '      window.sessionStorage.removeItem(autoRefreshKey);',
    '      openVerifiedHome();'
  ]));
  return s;
}

export function patchLiveV287(source){
  if(sha(source)!==BEFORE_SHA256)throw Error("QA v287 module SHA mismatch — stop; no auto-rebase");
  const patched=rewriteExpiredLineShell(source);
  if(sha(patched)!==AFTER_SHA256)throw Error("QA v287 patched SHA mismatch — stop");
  return patched;
}

export async function compose(inputDirectory,outputDirectory){
  const src=await readFile(join(inputDirectory,MODULE),"utf8");
  const patched=patchLiveV287(src);
  await mkdir(outputDirectory,{recursive:false});
  await writeFile(join(outputDirectory,MODULE),patched,{flag:"wx"});
  const manifest={
    worker:WORKER,baseVersion:BASE_VERSION,
    changedModules:{[MODULE]:{before:BEFORE_SHA256,after:AFTER_SHA256}},
    unchangedModules:"inherit from exact ACTIVE v287 export",
    bindings:"preserve all, including QA_STORAGE and QA_PAYMENT_EVIDENCE_*",
    deploy:false,productionPaymentChange:false
  };
  await writeFile(join(outputDirectory,"delta.json"),JSON.stringify(manifest,null,2)+"\n",{flag:"wx"});
  return manifest;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [, ,input,output]=process.argv;
  if(!input||!output)throw Error("usage: node compose-v287.mjs <exact-live-v287-export> <delta-output-directory>");
  console.log(JSON.stringify(await compose(resolve(input),resolve(output)),null,2));
}
