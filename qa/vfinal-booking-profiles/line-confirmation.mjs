// Offline adapter for the two staging Workers. Keep the pinned baselines immutable.
function once(source, before, after) {
  if (source.split(before).length !== 2) throw Error('Unexpected LINE QA source: ' + before.slice(0, 42));
  return source.replace(before, () => after);
}

// Embedded in the staging start handler. The only destinations are the fixed QA host.
// A failed membership check must never prompt another automatic login.
function qaStartFailure(request, status, code) {
  const approved = code === 'QA_HOME_AUDIENCE_UNCONFIRMED' || code === 'QA_HOME_AUDIENCE_UNAVAILABLE';
  if (!request.headers.get('accept')?.includes('text/html')) {
    return failure(status, code);
  }
  const select = code === 'QA_LINE_ACCOUNT_NOT_VERIFIED' || code === 'QA_LINE_TOKEN_INVALID';
  const title = approved ? 'ยืนยันบัญชี LINE QA แล้ว' : 'ยังยืนยันบัญชี LINE QA ไม่ได้';
  const message = approved ? 'ยังยืนยันข้อมูลสมาชิกสำหรับเข้า Home ไม่ได้'
    : select ? 'กรุณายืนยันด้วยบัญชี LINE ที่ใช้ทดสอบ MY MMD' : 'ระบบยืนยันบัญชียังไม่พร้อม กรุณาลองอีกครั้ง';
  const url = QA_LIFF_ORIGIN + '/member/liff?intent=status&amp;vfinal_parity=1'
    + (select ? '&amp;return_to=%2Fmy-mmd%2Fentry' : '');
  return new Response(`<!doctype html><html lang="th" data-mmd-app="2027"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>MY MMD · LINE QA</title>
    <style>body{margin:12vh auto;padding:24px;max-width:28rem;color:#33241c;background:#faf7f2;font:16px/1.6 system-ui}h1{font-size:22px}a{display:inline-block;color:white;background:#47212a;padding:12px 20px;border-radius:8px}</style>
    <main><h1>${title}</h1><p>${message}</p>
    <a href="${url}">${select ? 'เลือกบัญชี LINE QA' : 'ลองตรวจสอบอีกครั้ง'}</a></main></html>`, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store',
      'referrer-policy': 'no-referrer', 'x-mmd-qa-error': code,
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    },
  });
}

export function confirmLineFirst(modules) {
  const authority = once(modules['vfinal-qa-authority.mjs'], '  async allowsSigilSubject(subject) {',
    `  async isApprovedLineSubject(subject) {
    // Only the existing QA list. No profile reads, audience selection or session issuance here.
    return typeof subject === 'string' && /^U[0-9a-f]{32}$/i.test(subject) &&
      qaCustomerLinks(this.env).some(([candidate]) => candidate === subject);
  }
  async allowsSigilSubject(subject) {`);
  let entry = once(modules['vfinal-line-qa-entry.mjs'], 'async function verifyQaToken(token, authority, fetchLine, signal) {',
    qaStartFailure.toString() + '\n\nasync function verifyQaToken(token, fetchLine, signal) {');
  entry = once(entry, '  const claims = response.ok ? await response.json().catch(() => null) : null;',
    `  if (response.status === 400 || response.status === 401 || response.status === 403) return null;
  if (response.status !== 200) throw Error('LINE verification unavailable');
  const claims = await response.json();`);
  entry = once(entry, "  if (!/^U[0-9a-f]{32}$/i.test(claims?.sub || '')",
    "  if (typeof claims?.sub !== 'string' || !/^U[0-9a-f]{32}$/i.test(claims.sub)");
  entry = once(entry, '  if (!await laneFor(authority,claims.sub)) return null;\n', '');
  entry = once(entry, 'verifyQaToken(token, env.VFINAL_QA_AUTHORITY, fetchLine,', 'verifyQaToken(token, fetchLine,');
  entry = once(entry, `        return failure(502, 'QA_LINE_VERIFICATION_UNAVAILABLE');
      }
      if (!verified) return failure(401, 'QA_LINE_ACCOUNT_NOT_VERIFIED');`,
    `        return qaStartFailure(request, 502, 'QA_LINE_VERIFICATION_UNAVAILABLE');
      }
      if (!verified) return qaStartFailure(request, 401, 'QA_LINE_TOKEN_INVALID');
      const authority = env.VFINAL_QA_AUTHORITY;
      try {
        if (await authority.isApprovedLineSubject(verified.sub) !== true) {
          return qaStartFailure(request, 401, 'QA_LINE_ACCOUNT_NOT_VERIFIED');
        }
      } catch {
        return qaStartFailure(request, 503, 'QA_LINE_AUTHORITY_UNAVAILABLE');
      }
      // Only now may the existing Home policy consult the member profile.
      // A valid LINE QA account alone never authorizes a session or a Home.
      try {
        if (!await laneFor(authority, verified.sub)) {
          return qaStartFailure(request, 409, 'QA_HOME_AUDIENCE_UNCONFIRMED');
        }
      } catch {
        return qaStartFailure(request, 503, 'QA_HOME_AUDIENCE_UNAVAILABLE');
      }`);
  const result = {'vfinal-qa-authority.mjs': authority, 'vfinal-line-qa-entry.mjs': entry};
  const shell = 'liff-home-return-shell.mjs';
  if (Object.hasOwn(modules, shell)) result[shell] = adaptParityShell(modules[shell]);
  return result;
}

// The isolated QA parity route used to pass switching=false even on return_to.
// Only the existing validated Home selector can request the account chooser.
function adaptParityShell(shell) {
  shell = once(shell, '  needsFreshHomeIdentity,', '  isHomeAccountSwitch,\n  needsFreshHomeIdentity,');
  shell = once(shell, '  const config = JSON.stringify({',
    '  if (vfinalParity) switching = isHomeAccountSwitch(request);\n  const config = JSON.stringify({');
  shell = once(shell, '  const switchKey = "mmd-qa-home-account-selection";',
    '  const switchKey = "mmd-qa-home-account-selection" + (config.vfinalParity ? ":vfinal" : "");');
  shell = once(shell, '  const recoveryKey = "mmd-qa-line-recover:" + config.entryPath;',
    '  const recoveryKey = "mmd-qa-line-recover:" + config.entryPath + (config.vfinalParity ? ":vfinal" : "");');
  shell = once(shell, '      if (config.switching) {',
    '      if (config.switching && !(config.vfinalParity && pendingFreshLogin())) {');
  shell = once(shell, '      if (!config.switching && pendingFreshLogin()) {',
    '      if ((!config.switching || config.vfinalParity) && pendingFreshLogin()) {');
  return once(shell, '      memberState.textContent = "กำลังตรวจสอบ";\n      if (config.vfinalParity) {',
    '      if (!config.vfinalParity) memberState.textContent = "กำลังตรวจสอบ";\n      if (config.vfinalParity) {');
}
