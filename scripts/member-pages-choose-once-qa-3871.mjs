// Isolated Kenji QA only: PR #3871 device blocker on v394.
// Reviewed baseline module SHA-256: 35b9dbf84d416ffe6fa1b8a2fa323b8c9664e40ac7de76d925d725a9f6840661.
// No production release changes. Preserve the existing QA read-only deny guard,
// exact RC22 client, and all non-target modules/bindings. Deployment code must
// independently verify the active version, module digest, and owner approval.
export function patchQaSignup22Module(source) {
  const target = /const QA3871_ADAPTER = ("(?:[^"\\]|\\.)*");/g;
  const matches = [...source.matchAll(target)];
  if (matches.length !== 1) throw new Error("Expected one QA3871_ADAPTER");
  const match = matches[0];
  const adapter = JSON.parse(match[1]);
  const before = [
    "    const u = new URL(typeof input === 'string' ? input : input.url, location.href);",
    "    const method = String(init.method || 'GET').toUpperCase();",
  ].join("\n");
  const after = [
    "    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url;",
    "    if (typeof rawUrl !== 'string') return reply({ok:false}, 403);",
    "    const u = new URL(rawUrl, location.href);",
    "    const method = String(init.method || input?.method || 'GET').toUpperCase();",
    "    // Only the already CSP-authorized LINE SDK origins may bypass the chosen-plan QA read gate.",
    "    if (C.chosen && u.origin !== location.origin && ['https://api.line.me','https://access.line.me','https://liffsdk.line-scdn.net'].includes(u.origin) && ['GET','POST','HEAD','OPTIONS'].includes(method)) return realFetch(input, init);",
  ].join("\n");
  const deny = "    if (C.chosen && (u.origin !== location.origin || !(method === 'GET' && [C.catalogEndpoint, C.privateCatalogEndpoint].includes(u.pathname) || method === 'POST' && u.pathname === C.startEndpoint))) return reply({ok:false}, 403);";
  if (adapter.split(before + "\n" + deny).length !== 2) throw new Error("Unexpected chosen QA fetch gate");
  const fixed = adapter.replace(before + "\n" + deny, after + "\n" + deny);
  return source.slice(0, match.index) + "const QA3871_ADAPTER = " + JSON.stringify(fixed) + ";" + source.slice(match.index + match[0].length);
}
