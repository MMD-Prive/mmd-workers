// Offline delta against the active Gateway, not the retired release workflow.
// No upload, traffic, KV, bindings or origin changes. Only the four pinned modules are returned.
import { createHash } from "node:crypto";
import { checkHome } from "./home-check.mjs";

export const version = "e9b90343-45c9-4dc6-835b-822b2f9ccd0d";
export const hashes = Object.freeze({
  "member-home.mjs": "53bcdb224eb673c82ba93f7c962ece911f7b76932b30c867b13f054384992f63",
  "my-mmd-home-return.mjs": "05bda032c60ad61b4979fa935cb60eecd8e1c8caad74abd08030e5ecfc4aeb32",
  "liff-home-return-shell.mjs": "268550a7f9d4d897be21e89f3d24fa959a500368b1fc72027bbf9faf3d72c541",
  "my-mmd-production-next-lv.js": "570183ee39cfda3c528296988a30d271f85d9c394743dc908aac165184a1ced4"
});

function once(text, anchor, replacement) {
  if (!text.includes(anchor) || text.indexOf(anchor) !== text.lastIndexOf(anchor)) {
    throw new Error("Unexpected Gateway source layout: " + anchor.slice(0, 48));
  }
  return text.replace(anchor, () => replacement);
}

export function plainHome(url) {
  if (!["/my-mmd", "/my-mmd/", "/my-mmd/home", "/my-mmd/entry"].includes(url.pathname)) return false;
  const allowed = new Map([["view", ["home", "overview", "my_mmd"]], ["lang", ["th", "en", "zh"]]]);
  return [...url.searchParams].every(([k, v]) =>
    url.searchParams.getAll(k).length === 1 && allowed.get(k)?.includes(v));
}

function home(source) {
  let result = once(source, "if (isMyMmdHomeLiffRequest(request)) {",
    `const finalHome = env?.MY_MMD_PRODUCTION_NEXT_LV_ENABLED === 'true';
    if (isMyMmdHomeLiffRequest(request, finalHome)) {`);
  result = once(result, "return renderLiffHomeReturnShell(request);",
    "return renderLiffHomeReturnShell(request, finalHome);");
  return result;
}

function selector(source) {
  let result = once(source, "function isMyMmdHomeLiffRequest(request)",
    "function isMyMmdHomeLiffRequest(request, finalHome = false)");
  const guard = String.raw`if (/(?:^|;\s*)mmd_care_back_wish_link=/.test(request.headers.get("cookie") || "")) return false;`;
  result = once(result, guard, String.raw`const hasWish = /(?:^|;\s*)mmd_care_back_wish_link=/.test(request.headers.get("cookie") || "");`);
  // Leave the selector, callback, nested-state and redirect allowlists intact.
  return once(result, "if (!nested) return false;", `if (!nested) return false;
  if (hasWish && (!finalHome || ![direct,nested].some(params =>
    params.get("intent") === "status" || params.get("liff_intent") === "status" ||
    params.get("return_to") === MY_MMD_ENTRY_PATH || params.get("next") === "/my-mmd/"))) return false;`);
}

function mount(source) {
  const guard = String.raw`if (!asset && !alias && !oldAsset && (url.searchParams.has("session_id") ||
      /(?:^|;\s*)mmd_care_back_wish_link=/.test(request.headers.get("cookie") || ""))) return null;`;
  const result = once(source, guard, String.raw`if (!asset && !alias && !oldAsset) {
    if (url.searchParams.has("session_id")) return null;
    const ordinary = isProductionNextLvEnabled(request, env) && ["GET", "HEAD"].includes(request.method) && plainHome(url);
    if (!ordinary && /(?:^|;\s*)mmd_care_back_wish_link=/.test(request.headers.get("cookie") || "")) return null;
  }`);
  return plainHome.toString() + "\n" + result;
}

function shell(source) {
  let result = once(source, "function renderLiffHomeReturnShell(request)",
    "function renderLiffHomeReturnShell(request, finalHome = false)");
  result = once(result, "    switchAccount: new URL(request.url)", "    finalHome,\n    switchAccount: new URL(request.url)");
  result = once(result, "async function readMember(path, deadline, init = {})",
    "async function readMember(path, deadline, init = {}, homeCheck = null)");
  result = once(result, 'accept: "application/json",',
    'accept: "application/json",\n          ...(homeCheck ? { "x-mmd-home-check": homeCheck } : {}),');
  result = once(result, "return response.ok && payload?.ok === true;",
    "if (homeCheck) return { code: response.status, payload };\n      return response.ok && payload?.ok === true;");
  result = once(result, "      });\n      if (!confirmed) throw new Error(\"LINE verification failed\");\n      openVerifiedHome();",
    `      }, config.finalHome ? "start" : null);
      if (!config.finalHome) {
        if (!confirmed) throw new Error("LINE verification failed");
        openVerifiedHome();
        return;
      }
      if (confirmed.code !== 200 || confirmed.payload?.ok !== true) throw new Error("LINE verification failed");
      await checkHome(confirmed.payload.data, {
        lineState, memberState, heading, status, retry, account: miniApp, openHome: openVerifiedHome,
        readProfile: key => readMember("/member/api/liff/profile", config.profileDeadline, {}, key),
      });`);
  const fn = checkHome.toString();
  if (/[\x60]|\$\{|<\/script/i.test(fn)) throw new Error("Unsafe verification page source");
  return once(result, "  function openVerifiedHome() {", fn + "\n  function openVerifiedHome() {");
}

export function compose(active, modules) {
  if (active !== version) throw new Error("Gateway version changed");
  const changes = {
    "member-home.mjs": home,
    "my-mmd-home-return.mjs": selector,
    "my-mmd-production-next-lv.js": mount,
    "liff-home-return-shell.mjs": shell,
  };
  return Object.fromEntries(Object.entries(changes).map(([name, change]) => {
    const source = modules[name];
    if (typeof source !== "string" || createHash("sha256").update(source).digest("hex") !== hashes[name]) {
      throw new Error("Gateway module drift: " + name);
    }
    return [name, change(source)];
  }));
}
