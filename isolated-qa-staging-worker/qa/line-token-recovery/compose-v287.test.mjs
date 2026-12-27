import test from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {
  BASE_VERSION,BEFORE_SHA256,AFTER_SHA256,MODULE,
  rewriteExpiredLineShell,patchLiveV287
} from "./compose-v287.mjs";

const fixture=[
  '  const recoveryKey = "mmd-qa-line-recover:" + config.entryPath + (config.vfinalParity ? ":vfinal" : "");',
  '  const switchKey = "mmd-qa-home-account-selection" + (config.vfinalParity ? ":vfinal" : "");',
  '  function pendingFreshLogin() {',
  '  }',
  '      if (config.switching && !(config.vfinalParity && pendingFreshLogin())) {',
  '      }',
  '      if ((!config.switching || config.vfinalParity) && pendingFreshLogin()) {',
  '      }',
  '        trace("sdk_token_expired");',
  '        offerRetry("เซสชัน LINE หมดอายุ กรุณายืนยัน LINE ใหม่เพื่อกลับมายังรายการเดิม");',
  '      if (expiredToken) {',
  '        offerRetry("เซสชัน LINE หมดอายุ กรุณายืนยัน LINE ใหม่เพื่อกลับมายังรายการเดิม");',
  '        return;',
  '      }',
  '      if (!confirmed) throw new Error("LINE verification failed");',
  '      openVerifiedHome();'
].join("\n");

test("scope is pinned exclusively to active QA v287, never generic repository staging",()=>{
  assert.equal(BASE_VERSION,"b9c81c22-f639-4c86-9426-198f6897834a");
  assert.equal(MODULE,"liff-home-return-shell.mjs");
  assert.match(BEFORE_SHA256,/^[0-9a-f]{64}$/);
  assert.match(AFTER_SHA256,/^[0-9a-f]{64}$/);
  assert.throws(()=>patchLiveV287(fixture),/SHA mismatch/);
  assert.throws(()=>rewriteExpiredLineShell(fixture.replace('sdk_token_expired','different_stage')),/unexpected live QA anchor/);
});

test("server-rejected token_expired and client-expired token take the same guarded recovery",()=>{
  const updated=rewriteExpiredLineShell(fixture);
  assert.match(updated,/trace\("sdk_token_expired"\);\n        if \(autoRecoverExpired\(inLiff\)\) return;/);
  assert.match(updated,/if \(expiredToken\) \{\n        if \(autoRecoverExpired\(inLiff\)\) return;/);
  assert.match(updated,/if \(config.switching && !pendingFreshLogin\(\)\) \{/);
  assert.match(updated,/if \(pendingFreshLogin\(\)\) \{/);
  assert.match(updated,/if \(!confirmed\) throw new Error\("LINE verification failed"\);\n      window.sessionStorage.removeItem\(autoRefreshKey\);/);
});

test("relogin is automatic at most once per 2 minutes, preserves destination, and never opens the in-LIFF browser on its own",()=>{
  const updated=rewriteExpiredLineShell(fixture);
  const begin=updated.indexOf("  function autoRecoverExpired(inLiff) {");
  const end=updated.indexOf("  function pendingFreshLogin()",begin);
  assert.ok(begin>=0&&end>begin);
  let now=1000000,logoutCount=0;
  const redirects=[],stages=[],saved=new Map();
  const destination="https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/member/liff?intent=status&return_to=%2Fmy-mmd%2Fentry";
  const win={
    sessionStorage:{
      getItem:k=>saved.has(k)?saved.get(k):null,
      setItem:(k,v)=>saved.set(k,v),
      removeItem:k=>saved.delete(k)
    },
    liff:{logout:()=>{logoutCount++}},
    location:{replace:url=>redirects.push(url)}
  };
  const fn=runInNewContext("(() => {\n"+updated.slice(begin,end)+"\nreturn autoRecoverExpired;\n})()",{
    window:win,
    autoRefreshKey:"qa:attempt",
    recoveryKey:"qa:recovery",
    destination:{href:destination},
    Date:{now:()=>now},
    trace:stage=>stages.push(stage)
  });
  assert.equal(fn(true),false);
  assert.equal(logoutCount,0);
  assert.equal(fn(false),true);
  assert.equal(logoutCount,1);
  assert.deepEqual(redirects,[destination]);
  assert.equal(saved.get("qa:recovery"),"1");
  assert.equal(saved.get("qa:attempt"),"1000000");
  assert.equal(fn(false),false);
  assert.equal(logoutCount,1);
  now+=120001;
  assert.equal(fn(false),true);
  assert.equal(logoutCount,2);
  assert.deepEqual(stages,["sdk_token_auto_relogin","sdk_token_auto_relogin"]);
});
