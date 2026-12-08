export const statusPath = "/fixture/auto-reply-status";
const hostname = "fixture-staging.mmdbkk.com";
const issuer = "https://malemodel-bkk.cloudflareaccess.com";
const audience = "8e7517f0dc17c0c77d6624328d8db709ee953210db7930d7a5c6f2a0c7164f4f";
const ownerEmail = "malemodel.bkk@gmail.com";

const json = (value, status) => Response.json(value, {
  status, headers: { "cache-control": "no-store" },
});

function decode(value) {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("invalid JWT segment");
  return Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
}

async function isOwner(jwt, readKeys) {
  if (!jwt || jwt.length > 8192) return false;
  const parts = jwt.split(".");
  if (parts.length !== 3) return false;
  const [header, claims] = parts.slice(0, 2).map(p => JSON.parse(new TextDecoder().decode(decode(p))));
  const now = Date.now() / 1000;
  if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid
    || claims.iss !== issuer || !Array.isArray(claims.aud) || !claims.aud.includes(audience)
    || claims.email !== ownerEmail || typeof claims.sub !== "string" || !claims.sub
    || !Number.isSafeInteger(claims.exp) || claims.exp <= now
    || !Number.isSafeInteger(claims.iat) || claims.iat > now || claims.exp <= claims.iat
    || (claims.nbf !== undefined && (!Number.isSafeInteger(claims.nbf) || claims.nbf > now))) return false;
  const response = await readKeys(issuer + "/cdn-cgi/access/certs", {
    redirect: "error", signal: AbortSignal.timeout(3000),
  });
  if (!response.ok) throw new Error("Access keys unavailable");
  const { keys } = await response.json();
  const matches = keys.filter(k => k.kid === header.kid && k.kty === "RSA"
    && (!k.alg || k.alg === "RS256") && (!k.use || k.use === "sig"));
  if (matches.length !== 1) return false;
  const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("jwk", matches[0], algorithm, false, ["verify"]);
  return crypto.subtle.verify(algorithm, key, decode(parts[2]), new TextEncoder().encode(parts.slice(0, 2).join(".")));
}

export async function ownerStatus(request, readFlag, readKeys = fetch) {
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== "https://" + hostname || url.pathname !== statusPath) {
    return json({ ok: false }, 404);
  }
  try {
    if (!await isOwner(request.headers.get("cf-access-jwt-assertion"), readKeys)) return json({ ok: false }, 403);
  } catch {
    return json({ ok: false }, 403);
  }
  try {
    const value = await readFlag();
    return typeof value === "boolean" ? json({ line_oa_auto_reply: value }, 200) : json({ ok: false }, 503);
  } catch {
    return json({ ok: false }, 503);
  }
}
