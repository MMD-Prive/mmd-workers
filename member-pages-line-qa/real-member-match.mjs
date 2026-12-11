import { readBoundedJsonObject } from "../member-pages-worker/src/bounded-json.js";

// Recorded from the served member-pages-line-qa version 64d806e4. Answers only
// whether the QA real-member reader confirms a LINE subject; it returns no
// member data. Callers authenticate with the QA resolver secret.
export const realMemberMatchURL = "https://member-pages-line-qa.internal/home/real-member-match";
const subject = /^U[a-f0-9]{32}$/;

export async function realMemberMatch(request, env) {
  const reply = (confirmed, status) => Response.json({ confirmed }, {
    status, headers: { "Cache-Control": "private, no-store" },
  });
  if (request.method !== "POST") return reply(false, 405);
  const secret = env.QA_AUTH_RESOLVER_SECRET;
  if (typeof secret !== "string" || secret.length < 32 ||
      request.headers.get("x-mmd-member-resolver-secret") !== secret) return reply(false, 403);
  try {
    const readerSecret = env.QA_REAL_MEMBER_READER_SECRET;
    if (!env.QA_REAL_MEMBER_READER?.fetch || typeof readerSecret !== "string" ||
        readerSecret.length < 32 || readerSecret === secret) return reply(false, 503);
    const body = await readBoundedJsonObject(request, 256);
    if (!body.ok || Object.keys(body.value).length !== 1 || !subject.test(body.value.lineSubject ?? "")) {
      return reply(false, 403);
    }
    const response = await env.QA_REAL_MEMBER_READER.fetch(new Request("https://auth.internal/__internal/qa-member-match", {
      method: "POST", redirect: "manual", signal: AbortSignal.timeout(5000),
      headers: { "Content-Type": "application/json", "x-mmd-qa-reader-secret": readerSecret },
      body: JSON.stringify({ lineSubject: body.value.lineSubject }),
    }));
    if ([403, 409].includes(response.status)) return reply(false, response.status);
    if (!response.ok || (await response.json()).confirmed !== true) return reply(false, 503);
    return reply(true, 200);
  } catch {
    return reply(false, 503);
  }
}
