import { createHash } from 'node:crypto';

// Complete v871 modules from the verified live backup. Main is not a live base:
// v871 also contains the earlier Home/Care Back and v869 LINE recovery fixes.
export const MEMBER_FLUSH_GATEWAY_BASELINES = Object.freeze({
  'my-mmd-production-next-lv.js': '7e308c36eeab5c81695dc53b99e2bd0eb529ac743e2de7f1623ec812a897c364',
  'member-home.mjs': '63ed1b45fc7ac3cdd1dbbc190d732748f7b1027251ea4ef778ffd5cb0d60954f',
  'my-mmd-home-return.mjs': 'e6fe8ef0978ec9b68a44d6b6dce892e8e3d9ec5267698847059617bcf26581a0',
  'liff-home-return-shell.mjs': '8cde5187628bb3d4184ce295c7b541de8b4287b29c5d281fa7a330dc7a4119cd',
});

const digest = source => createHash('sha256').update(source).digest('hex');
function replaceOnce(source, before, after) {
  const index = source.indexOf(before);
  if (index < 0 || index !== source.lastIndexOf(before)) throw new Error('Gateway composition anchor is missing or ambiguous: ' + before.slice(0, 90));
  return source.slice(0, index) + after + source.slice(index + before.length);
}

export function composeMemberFlushGateway(modules) {
  for (const [name, sha256] of Object.entries(MEMBER_FLUSH_GATEWAY_BASELINES)) {
    if (typeof modules?.[name] !== 'string' || digest(modules[name]) !== sha256) throw new Error('Gateway baseline SHA mismatch: ' + name);
  }
  let gateway = modules['my-mmd-production-next-lv.js'];
  gateway = "import { routeMemberFlushProfiles, memberFlushReturnTarget, attachMemberFlushHomeEntry } from './member-flush-presentation.mjs';\n"
    + "import { myMmdProfileReturnTarget } from './my-mmd-home-return.mjs';\n" + gateway;
  gateway = replaceOnce(gateway,
    'async function previewProxy(request, env, upstreamPath, page, release) {',
    'async function previewProxy(request, env, upstreamPath, page, release, homeEntry = false) {');
  gateway = replaceOnce(gateway,
    '  return new Response(request.method === "HEAD" ? null : upstream.body, {',
    '  let body = request.method === "HEAD" ? null : upstream.body;\n  if (homeEntry && page && request.method === "GET") body = attachMemberFlushHomeEntry(await upstream.text());\n  return new Response(body, {');
  gateway = replaceOnce(gateway,
    '      return previewProxy(request, env, member ? "/membership" : "/", true, VFINAL_RELEASE);',
    '      return previewProxy(request, env, member ? "/membership" : "/", true, VFINAL_RELEASE, !member);');
  gateway = replaceOnce(gateway,
    'export function routeProductionNextLv(request, env) {\n  const url = new URL(request.url);',
    `export function routeProductionNextLv(request, env) {
  const profiles = routeMemberFlushProfiles(request, env, {
    enabled: isProductionNextLvEnabled(request, env) && env.MY_MMD_VFINAL_PREVIEW_RELEASE === VFINAL_RELEASE &&
      typeof env.MY_MMD_VFINAL_PREVIEW_ORIGIN?.fetch === "function",
    assetBase: PREVIEW_MOUNT + VFINAL_RELEASE,
  });
  if (profiles) return profiles;
  const url = new URL(request.url);`);
  gateway = replaceOnce(gateway,
    '  const target = read("return_to");\n  if (target === PREVIEW',
    '  const target = read("return_to");\n  const profileTarget = memberFlushReturnTarget(target);\n  if (profileTarget && myMmdProfileReturnTarget(request, true) === profileTarget) return profileTarget;\n  if (target === PREVIEW');
  gateway = replaceOnce(gateway,
    'export function attachProductionNextLvReturn(html, target) {\n  if (target !== NEXT_ROOT && target !== MEMBERSHIP && target !== PREVIEW) return html;',
    'export function attachProductionNextLvReturn(html, target) {\n  const profileTarget = memberFlushReturnTarget(target);\n  if (target !== NEXT_ROOT && target !== MEMBERSHIP && target !== PREVIEW && !profileTarget) return html;');
  gateway = replaceOnce(gateway,
    '    const entry = target === PREVIEW ? PREVIEW : target === MEMBERSHIP ? "/my-mmd/entry?view=membership" : "/my-mmd/entry";',
    '    const entry = profileTarget || (target === PREVIEW ? PREVIEW : target === MEMBERSHIP ? "/my-mmd/entry?view=membership" : "/my-mmd/entry");');

  let selector = "import { memberFlushReturnTarget } from './member-flush-presentation.mjs';\n" + modules['my-mmd-home-return.mjs'];
  selector = replaceOnce(selector, 'function stateParams(direct) {', 'function stateParams(direct, finalHome = false) {');
  selector = replaceOnce(selector,
    '  try { nested = decodeURIComponent(raw); } catch { return null; }',
    `  // URLSearchParams already removed the outer encoding. Preserve the inner
  // profile query so its encoded scope/lang separator is not split a second time.
  const rawQuery = raw.indexOf("?");
  const profileParams = new URLSearchParams(raw.slice(rawQuery + 1));
  if (finalHome && rawQuery >= 0 && memberFlushReturnTarget(profileParams.get("return_to"))) nested = raw;
  else try { nested = decodeURIComponent(raw); } catch { return null; }`);
  selector = replaceOnce(selector, 'function selectorMatches(key, value) {', 'function selectorMatches(key, value, finalHome = false) {');
  selector = replaceOnce(selector,
    '  if (key === "return_to") return value === MY_MMD_ENTRY_PATH;',
    '  if (key === "return_to") return value === MY_MMD_ENTRY_PATH || (finalHome && Boolean(memberFlushReturnTarget(value)));');
  selector = replaceOnce(selector,
    'function validHomeSelector(key, value, direct, nested) {\n  if (!SELECTORS.includes(key) || !selectorMatches(key, value)) return false;',
    'function validHomeSelector(key, value, direct, nested, finalHome = false) {\n  if (!SELECTORS.includes(key) || !selectorMatches(key, value, finalHome)) return false;');
  selector = replaceOnce(selector, 'function validCallbackRedirect(value, direct, nested) {', 'function validCallbackRedirect(value, direct, nested, finalHome = false) {');
  selector = replaceOnce(selector,
    '      if (!validHomeSelector(key, value, direct, nested)) return false;',
    '      if (!validHomeSelector(key, value, direct, nested, finalHome)) return false;');
  selector = replaceOnce(selector, '  const nested = stateParams(direct);', '  const nested = stateParams(direct, finalHome);');
  selector = replaceOnce(selector,
    '    if (SELECTORS.some(key => params.has(key) && !validHomeSelector(key, params.get(key), direct, nested))) return false;',
    '    if (SELECTORS.some(key => params.has(key) && !validHomeSelector(key, params.get(key), direct, nested, finalHome))) return false;');
  selector = replaceOnce(selector,
    '  return !direct.has("liffRedirectUri") || validCallbackRedirect(direct.get("liffRedirectUri"), direct, nested);',
    '  return !direct.has("liffRedirectUri") || validCallbackRedirect(direct.get("liffRedirectUri"), direct, nested, finalHome);');
  selector += `
// Navigation only. The unchanged shell must still verify LINE and read profile.
export function myMmdProfileReturnTarget(request, finalHome = false) {
  if (!finalHome || !isMyMmdHomeLiffRequest(request, true)) return "";
  const direct = new URL(request.url).searchParams;
  const nested = stateParams(direct, true);
  return memberFlushReturnTarget(direct.get("return_to") ?? nested?.get("return_to") ?? "");
}
`;

  let shell = modules['liff-home-return-shell.mjs'];
  shell = replaceOnce(shell, '  MY_MMD_ENTRY_PATH,\n', '  MY_MMD_ENTRY_PATH,\n  myMmdProfileReturnTarget,\n');
  shell = replaceOnce(shell, 'export function renderLiffHomeReturnShell(request) {', 'export function renderLiffHomeReturnShell(request, finalHome = false) {');
  shell = replaceOnce(shell, '    entryPath: MY_MMD_ENTRY_PATH,', '    entryPath: myMmdProfileReturnTarget(request, finalHome) || MY_MMD_ENTRY_PATH,');
  return {
    'my-mmd-production-next-lv.js': gateway,
    'my-mmd-home-return.mjs': selector,
    'liff-home-return-shell.mjs': shell,
  };
}
