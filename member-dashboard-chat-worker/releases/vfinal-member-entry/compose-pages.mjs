// V621 starts LINE in the bundled console entrypoint but reads profiles in #3522.
// Reuse the reviewed source changes in those functions only, without rebuilding unrelated code.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export const pagesVersion = "f4f48123-4f02-4a72-b790-c454f1524b59";
const entry = "model-console-live-entrypoint.js";
const read = "member-reads-3522.mjs";
const pins = {
  [entry]: "048b08304c5ef3227081c63812d07e747ecfcaa4c38790f89a0f2bffb35fce6b",
  [read]: "458d2f1a68f0cbf40a535645164a5dbf74a71fb17084f471fd59211c5f9f4be8",
};
const anchors = {
  adapter: [entry, "function withStatusFirstMemberResolver(", "500327b4434ff95d28387d7366c114fb97b9cc3522bcc92985ffe4fb53b14ea9"],
  resolve: [entry, "async function resolveMemberIdentity2(", "fe49deaa3c16b648cbe7b97eff6492a98fc6672849e00083ed1c3536fa8d3ef2"],
  start: [entry, "async function handleStartTimed(", "91728f0369bc4133c8cb55634ac5d8e25a8552aab70507f2343e2e510fd28f63"],
  readResolver: [read, "async function resolveMemberIdentity(", "31e691cbbcf832fd02d9414c4a28c30c912ce702693013239e2886302d072e24"],
  profile: [read, "async function handleMemberProfile(", "777b211a787977c305ae8d65fb096284876184bad4c408b3ba2853173d86fbb8"],
};
const sha = text => createHash("sha256").update(text).digest("hex");
const source = name => readFileSync(new URL("../../../member-pages-worker/src/" + name, import.meta.url), "utf8");
function once(text, from, to) {
  if (!text.includes(from) || text.indexOf(from) !== text.lastIndexOf(from)) throw new Error("Member Pages source changed");
  return text.replace(from, () => to);
}
function span(text, start, stop) {
  const a = text.indexOf(start);
  const b = text.indexOf(stop, a + start.length);
  if (a < 0 || b < 0) throw new Error("Missing Member Pages source boundary");
  return text.slice(a, b);
}

export function prepareFunctions(original) {
  for (const [key, [, , expected]] of Object.entries(anchors)) {
    if (sha(original[key]) !== expected) throw new Error("Member Pages function drift: " + key);
  }
  const foundation = source("liff-identity-foundation.js");
  const resolver = source("liff-status-first-member-resolver.js");
  const adapter = once(original.adapter, "return jsonResponse({ ok: true, data: { member_exists: false } }, 200);",
    span(resolver, "const response = jsonResponse({ ok: true, data: { member_exists: false }", "\n      }\n      return upstream"));
  const validate = text => once(once(text, 'payload?.ok === false || !data', 'payload?.ok !== true || !data'),
    "if (!data.member_id || !data.profile) {", span(foundation, 'if (typeof data.member_id !== "string"', "\n      console.warn"));
  const resolve = once(validate(original.resolve),
    "if (data.member_exists !== true) return { ok: true, exists: false, member_id: null, profile: null };",
    span(foundation, "if (data.member_exists !== true) {\n      const reason", "\n    if (typeof data.member_id")
      .replaceAll("response.headers", "response6.headers"));
  const start = once(once(original.start, "member_exists: memberState.exists,",
    span(foundation, "member_exists: memberState.exists,", "\n    member_id:")),
    'return json37({ ok: true, data: await diagnostic.step("safe_view", () => safeSessionView2(gatewayStore, session.session)) }, 200, { cookies });',
    span(foundation, "const data = await diagnostic.step('safe_view'", "\n}")
      .replace("safeSessionView(", "safeSessionView2(").replace("keyedDigest(", "keyedDigest9(").replace("return json(", "return json37("));
  const checked = once(original.profile,
    'if (!auth.session.member_exists && refresh.reason === "member_resolver_unavailable") {',
    span(foundation, 'if (homeCheck && ["member_identity_changed"', '\n      return saveRotatedError(env, auth, "MEMBER_PROFILE_RESOLVER_UNAVAILABLE"'));
  const profile = once(once(checked, "if (!auth.ok) return auth.response;",
    "if (!auth.ok) return auth.response;\n  " + span(foundation, 'const homeCheck = request.headers.get(', "\n  if (!auth.session.member_exists")
      .replace("return json(", "return json2(")), "member_binding: memberBinding",
    span(foundation, "member_binding: memberBinding,", " } }, 200"));
  return { adapter, resolve, start, readResolver: validate(original.readResolver), profile };
}

// Deliberately return only the replacements, leaving every other module and binding to the release owner.
export function composePages(version, modules) {
  if (version !== pagesVersion) throw new Error("Member Pages version changed");
  const delta = {};
  for (const [name, hash] of Object.entries(pins)) {
    if (typeof modules[name] !== "string" || sha(modules[name]) !== hash) throw new Error("Member Pages module drift: " + name);
    delta[name] = modules[name];
  }
  const original = Object.fromEntries(Object.entries(anchors).map(([key, [name, prefix]]) =>
    [key, span(delta[name], prefix, "\n}") + "\n}"]));
  for (const [key, changed] of Object.entries(prepareFunctions(original))) {
    const [name] = anchors[key];
    delta[name] = once(delta[name], original[key], changed);
  }
  return delta;
}
