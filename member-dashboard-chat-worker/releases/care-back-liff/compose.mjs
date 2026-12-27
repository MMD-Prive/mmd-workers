// Offline composition for the two active multipart Workers. No deployment or network I/O.
// Reject drift before creating an overlay. Inputs are decoded JS modules keyed by filename.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

const gateway = {
  "my-mmd-production-next-lv.js": "570183ee39cfda3c528296988a30d271f85d9c394743dc908aac165184a1ced4",
  "my-mmd-home-return.mjs": "05bda032c60ad61b4979fa935cb60eecd8e1c8caad74abd08030e5ecfc4aeb32",
  "liff-home-return-shell.mjs": "268550a7f9d4d897be21e89f3d24fa959a500368b1fc72027bbf9faf3d72c541",
  "member-home.mjs": "53bcdb224eb673c82ba93f7c962ece911f7b76932b30c867b13f054384992f63"
};
const pages = {
  "model-console-live-entrypoint.js": "048b08304c5ef3227081c63812d07e747ecfcaa4c38790f89a0f2bffb35fce6b",
  "member-pages-worker/src/member-app-api-runtime.js": "745efd0780a1a5193be2454c6d81d50d1d0a6b22f033e1f0b7cfbd24b1604efb",
  "member-pages-worker/src/member-app-api.js": "c59fc57eea9c61e7e5d1b4c23acbac4fa46148833013986090190d8a43d097ba",
  "member-pages-worker/src/care-back-phase1-recovery.js": "b96e6a58ba4450aa7143a5b321eb4bd36f1351f72564afff8f5579ae4cac0ce5",
  "member-pages-worker/src/care-back-claim-store.js": "17f1a9bbc1fa725d71a8367e5a2f69f9d29f4b0b6ef3f4dae3d9d8c209d47540",
  "member-pages-worker/src/care-back-renewal-status.js": "5a42cc2c7b2d504cd35c52e07963a56421c6ec0b011f8ca973fdbefcbac80b01",
  "shared/care-back-renewal-source.mjs": "d8c73776b42265191010552c2b062fab21ee8524d5da8c2cfb85732e3f816831",
  "shared/renewal-final-call.mjs": "5545c4748b1c345ab4b4fabc973e87ca3d29b3242d43149ab1a1bcd5923fab4b",
  "scripts/care-back-phase2-premium-preview.mjs": "d47a3e52c443d1c20bd60b27ed8d5c6395738825dcdcccde55b91fa8afe7fa65"
};

function check(modules, expected, addition) {
  if (Object.hasOwn(modules,addition)) throw Error('Already composed: '+addition);
  for (const [path, hash] of Object.entries(expected)) {
    if (typeof modules[path]!=='string' ||
        createHash('sha256').update(modules[path]).digest('hex')!==hash) throw Error('Baseline changed: '+path);
  }
}

function replaceOnce(source, before, after) {
  if (source.split(before).length!==2) throw Error('Expected exactly one anchor: '+before);
  return source.replace(before,()=>after);
}

function local(path) {
  return readFileSync(new URL(path,import.meta.url),'utf8');
}

export function composeDashboard(modules) {
  check(modules,gateway,'care-back-gateway.mjs');
  const entry = '    if (isMyMmdHomeLiffRequest(request)) {';
  const home = `import {enabled, routeCareBack} from './care-back-gateway.mjs';
import {previewProxy} from './my-mmd-production-next-lv.js';
` + replaceOnce(modules['member-home.mjs'],entry,
    `    const coupons = routeCareBack(request,env,previewProxy);
    if (coupons) return coupons;
    if (isMyMmdHomeLiffRequest(request,enabled(env))) {`);
  let validator = replaceOnce(modules['my-mmd-home-return.mjs'],
    'new Set(["", "home", "overview", "my_mmd"])',
    'new Set(["", "home", "overview", "my_mmd", "coupon", "coupons"])');
  validator = replaceOnce(validator, 'export function isMyMmdHomeLiffRequest(request) {',
    `export function isCouponReturn(request) {
  const direct = new URL(request.url).searchParams;
  return [direct,stateParams(direct)].some(p => ['coupon','coupons'].includes(p?.get('view')?.trim().toLowerCase()));
}

export function isMyMmdHomeLiffRequest(request, couponEnabled = false) {
  if (!couponEnabled && isCouponReturn(request)) return false;`);
  let shell = "import {isCouponReturn} from './my-mmd-home-return.mjs';\n" + modules['liff-home-return-shell.mjs'];
  shell = replaceOnce(shell,'    entryPath: MY_MMD_ENTRY_PATH,',
    '    entryPath: isCouponReturn(request) ? "/my-mmd/entry?view=coupon" : MY_MMD_ENTRY_PATH,');
  shell = replaceOnce(shell,'destination.searchParams.set("return_to", config.entryPath);',
    `if (config.entryPath === "/my-mmd/entry?view=coupon") destination.searchParams.set("view","coupon");
          else destination.searchParams.set("return_to", config.entryPath);`);
  shell = replaceOnce(shell,'"x-mmd-liff-return-target": MY_MMD_ENTRY_PATH,',
    '"x-mmd-liff-return-target": isCouponReturn(request) ? "/my-mmd/entry?view=coupon" : MY_MMD_ENTRY_PATH,');
  return {...modules,
    'member-home.mjs':home,
    'my-mmd-home-return.mjs':validator,
    'liff-home-return-shell.mjs':shell,
    'my-mmd-production-next-lv.js':modules['my-mmd-production-next-lv.js']+'\nexport {previewProxy};\n',
    'care-back-gateway.mjs':local('care-back-gateway.mjs')
  };
}

export function composeMemberPages(modules) {
  const reader = 'member-pages-worker/src/care-back-line-coupons.js';
  check(modules,pages,reader);
  const name = 'model-console-live-entrypoint.js';
  const anchor = "      const handler3522 = path === '/v1/member/payments/care-back-renewal'";
  const entry = replaceOnce(modules[name],anchor,
    `      if (path === '/api/member/app/coupons' && scopedEnv.MY_MMD_CARE_BACK_LIFF_ENABLED === 'true' &&
          request.headers.get('x-mmd-coupon-view') === 'care-back-v1') {
        return (await import("./${reader}")).lineCoupons(request,scopedEnv);
      }
${anchor}`);
  return {...modules,[name]:entry,[reader]:local('../../../'+reader)};
}
