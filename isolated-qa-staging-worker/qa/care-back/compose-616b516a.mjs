// Offline delta for the isolated QA Worker. The old git artifact lacks QA D1
// and the Modeling switcher. Never replace the running Worker with that tree.
// node compose-616b516a.mjs <exported modules directory> <new delta directory>
import {readFileSync, mkdirSync, writeFileSync, existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {PHASE2_CONFIRMED_BEFORE_MS} from '../../../scripts/care-back-phase2-premium-preview.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const sha = data => createHash('sha256').update(data).digest('hex');
const version = '616b516a-6449-44b7-be4c-444fad7fa5b9';
const planner = 'scripts/care-back-phase2-premium-preview.mjs';
const pins = {
  'entry3250.mjs':'de7840a162d91e843e8f66674d2ea449585843c53e3478f7b6f91c0f00be1615',
  'ui.mjs':'68ab2ebe0bf64e843c16747ecedc5c6c0cea33a9f9a3d9d77ee0c31e6bcf7b30',
  'premium-d1-qa.mjs':'267285a5ee8489f464a284aeff642b33e759ca227016cb19a9bfd5d91b29d539',
  'care-qa-scenarios.mjs':'bee614b5a58c0383305c6148229cdeaa154f9498b2961ee5f14c30f8e6059a2c',
  'qa-home-wallet-readers.mjs':'63ed9c41f251656310ee36800a630922db1e8131710ba8ae09307a8b3b6c104b',
  'staging-access.mjs':'c7ed93dd4536e6daa9dc1b0f92ea58e667dca3e32f0010d6370f584718cf2e74',
  'premium-official-verify-sandbox.mjs':'16b49358e7dce07e3ee51299aec15dbf2e0bc24d767bed95866b7b9003bee28b',
  'private-handoff/customer-identity.mjs':'bf450d5bf67855813ad1d44fd589d148a0782edb88df2ab93332b6dcd11e1365',
  'auth-worker/src/paid-term-scope.mjs':'fcd4c38a3425870787d2a5eacbbb537dbd0f7741748674f28e95f6a4a94770fc',
  'payments-worker/care-back-premium90-authority.mjs':'8fc33ff29a5904b69ce8f395625238513efbd4acb6e808f0a7c1e4aedd1f3dc1',
  [planner]:'946c71e7f3d8ceb10c3859bc23d2dd0e7c3ddbe90286bed0a947d8a507a0733d',
};

function replaceOnce(source, needle, update) {
  if (source.split(needle).length !== 2) throw Error('Unexpected QA source');
  return source.replace(needle, () => update);
}

export function updateCheckoutDeadline(source) {
  const prefix = 'รับโบนัส +90 วันครั้งเดียวเมื่อยืนยันยอดภายใน ';
  const suffix = ' เวลา 23:59 น. ตามเวลาไทย';
  const day = new Intl.DateTimeFormat('th-TH', {
    timeZone:'Asia/Bangkok', day:'numeric', month:'short', year:'numeric'
  }).format(PHASE2_CONFIRMED_BEFORE_MS - 1);
  return replaceOnce(source, prefix + '13 ธ.ค. 2569' + suffix, prefix + day + suffix);
}

// Only the hosted QA checkout has the D1/legacy MY STATUS reader. Reuse
// that exact code path rather than synthesizing a receipt from the wallet.
export function withCouponCheckout(source) {
  const anchor = 'export async function premiumCheckoutStatusResponse(request, env, ref) {';
  return replaceOnce(source, anchor, `
export async function readCouponCheckout(request,env,accountKey) {
  const account = await receiptStoreForAccount(request,env);
  if (!account || account.accountKey !== accountKey) throw Error('QA account changed');
  const {record} = await readReceipt(account,'premium');
  if (!record) return null;
  const d1 = premiumD1Qa(env.QA_PREMIUM90_DB,accountKey,record,false);
  const reader = d1 ?? premiumCheckoutSandbox(account.storage,accountKey,record,'before');
  if (!reader) throw Error('QA checkout unavailable');
  return await reader.status() ?? {pending:true};
}
` + anchor);
}

export function compose(base, output) {
  const original = {};
  for (const [name,hash] of Object.entries(pins)) {
    const raw = readFileSync(join(base,name));
    if (sha(raw) !== hash) throw Error('Unexpected ' + name + ' for ' + version);
    original[name] = raw.toString();
  }
  for (const name of ['vfinal-coupons.mjs','shared/renewal-final-call.mjs']) {
    if (existsSync(join(base,name))) throw Error('Unexpected existing module ' + name);
  }
  // Keep the deployed isTemporaryQa safeguard and import only #3525's cutoff.
  const cutoff = new Date(PHASE2_CONFIRMED_BEFORE_MS).toISOString();
  const entry = "import {readCouponCheckout} from './kenji-cta-qa.mjs';\nimport {vfinalCoupons} from './vfinal-coupons.mjs';\n" +
    replaceOnce(original['entry3250.mjs'], '  const auto = await autoRenewal',
      "  if (uRecent.pathname === '/api/member/app/coupons') return vfinalCoupons(r,e,stageAccess,readCouponCheckout);\n  const auto = await autoRenewal");
  const labels = replaceOnce(original['ui.mjs'], "eligible:'มีสิทธิ์ +90 วัน'",
    "eligible:'มีสิทธิ์ +90 วัน',recorded:'มีประวัติรับสิทธิ์ · รอตรวจใบรับ'");
  const message = replaceOnce(labels,'ยืนยันยอดทดสอบ 2 ธ.ค. 2569','พบหลักฐานยืนยันยอดทดสอบ');
  const ui = replaceOnce(message, "c.premium90==='applied'?'พบใบรับสิทธิ์เดิม · ไม่เพิ่มวันซ้ำ'",
    "c.premium90==='recorded'?'ไม่เพิ่มวันซ้ำ':c.premium90==='applied'?'ใช้ได้ถึง '+c.expiresAt+' · ไม่เพิ่มวันซ้ำ'");
  const delta = {
    'kenji-cta-qa.mjs':withCouponCheckout(updateCheckoutDeadline(readFileSync(join(base,'kenji-cta-qa.mjs'),'utf8'))),
    'entry3250.mjs':entry, 'ui.mjs':ui,
    [planner]:replaceOnce(original[planner],"Date.parse('2026-12-14T00:00:00+07:00')",
      "Date.parse('" + cutoff + "')"),
    'shared/renewal-final-call.mjs':readFileSync(join(here,'../../../shared/renewal-final-call.mjs')),
  };
  for (const name of ['account-coupons.mjs','vfinal-coupons.mjs','care-qa-scenarios.mjs','premium-d1-qa.mjs'])
    delta[name] = readFileSync(join(here,name));
  return writeDelta(output,'mmd-isolated-qa-staging',version,delta);
}

// Separate input and output trees. The staging Evidence Worker previously
// dropped receipts even when its grants binding returned one.
export function composeEvidence(base,output) {
  if (sha(readFileSync(join(base,'index.js'))) !== '42188a4f964eecb8e5883172ffe0d7055801f6995d7389070120d7373e91e674' ||
      existsSync(join(base,'evidence-core.mjs'))) throw Error('Unexpected QA evidence service');
  return writeDelta(output,'my-status-care-back-evidence-worker-staging','061e49c7-9fba-4ed5-9fee-73e31190057d',{
    'index.js':readFileSync(join(here,'evidence-staging.mjs')),
    'evidence-core.mjs':readFileSync(join(here,'../../../my-status-care-back-evidence-worker/index.mjs')),
  });
}

function writeDelta(output,worker,baseVersion,delta) {
  mkdirSync(output);
  const files = {};
  for (const [name,data] of Object.entries(delta)) {
    const target = join(output,'modules',name);
    mkdirSync(dirname(target),{recursive:true});
    writeFileSync(target,data,{flag:'wx'});
    files[name] = sha(data);
  }
  const manifest = {worker,baseVersion,deltaOnly:true,files};
  writeFileSync(join(output,'delta.json'), JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
  return manifest;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args=process.argv.slice(2);
  const evidence=args[0]==='--evidence';
  if (evidence) args.shift();
  if (args.length!==2) throw Error('Expected [--evidence] input and new output directories');
  console.log((evidence ? composeEvidence : compose)(resolve(args[0]),resolve(args[1])));
}
