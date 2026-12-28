// Offline delta for the already-installed locked page. Never reapply the pre-#3887 gateway.
import { sha, pageModule } from './compose.mjs';

const selector = 'my-mmd-home-return.mjs';
const shell = 'liff-home-return-shell.mjs';
const pins = {
  [pageModule]: '3d104cb1efeb16343f6669029da6f6d80ef93ebbc9dc7dd2f7c067a4e2cad784',
  [selector]: '350116811944ba13dbc02b53d985741390d1a1b10a3b1ecbacda17025778e416',
  [shell]: '00c94819453e52d511f28d625a5325a3d81ad7b71a0e6827cd17e18eccb91e2e',
};

export function composeVerifyReturn(modules) {
  for (const [name, hash] of Object.entries(pins)) {
    if (!modules.has(name) || sha(modules.get(name)) !== hash) throw Error('Unexpected baseline: ' + name);
  }
  const result = new Map(modules);
  function edit(name, before, after) {
    const source = result.get(name);
    if (source.split(before).length !== 2) throw Error('Unexpected anchor: ' + name);
    result.set(name, source.replace(before, () => after));
  }
  edit(pageModule, "'/member/liff?intent=status'", "'/member/liff?intent=status&amp;return_to=%2Fmember%2Fkenji'");
  edit(pageModule, 'ยืนยันเสร็จแล้ว กลับมาที่หน้านี้ได้เลยครับ', 'ยืนยันสำเร็จแล้ว ระบบจะพากลับมาที่ Kenji ครับ');

  // Keep the existing origin, intent, duplicate and callback consistency checks.
  edit(selector, '(finalHome && Boolean(memberFlushReturnTarget(value)))',
    '(finalHome && (value === "/member/kenji" || Boolean(memberFlushReturnTarget(value))))');
  edit(selector, '  return memberFlushReturnTarget(direct.get("return_to") ?? nested?.get("return_to") ?? "");',
    `  const target = direct.get("return_to") ?? nested?.get("return_to") ?? "";
  return target === "/member/kenji" ? "/member/kenji" : memberFlushReturnTarget(target);`);

  // Both SDK login and recovery already use config.entryPath. Carry it on the manual LINE link too.
  edit(shell, '    entryPath: myMmdProfileReturnTarget(request, finalHome) || MY_MMD_ENTRY_PATH,',
    '    entryPath,');
  edit(shell, '  const config = JSON.stringify({',
    '  const entryPath = myMmdProfileReturnTarget(request, finalHome) || MY_MMD_ENTRY_PATH;\n  const config = JSON.stringify({');
  edit(shell, '/?intent=status" rel="noreferrer"',
    '/?intent=status${entryPath === "/member/kenji" ? "&amp;return_to=%2Fmember%2Fkenji" : ""}" rel="noreferrer"');
  return result;
}
