// Within one incoming request, answers an identical Airtable read from the first answer.
// Nothing is kept between requests, a failed read is never reused, and any write clears it.
const AIRTABLE = "https://api.airtable.com/";

// "alongside" is called once, with the first read, to ask at the same time what will be needed next.
export function withRequestReads(env = {}, alongside) {
  const reads = new Map();
  const send = async request => env.AIRTABLE_HTTP?.fetch ? env.AIRTABLE_HTTP.fetch(request) : fetch(request);
  const shared = { ...env, AIRTABLE_HTTP: { async fetch(input, init) {
    const request = new Request(input, init);
    if (!request.url.startsWith(AIRTABLE)) return send(request);
    if (request.method !== "GET") {
      reads.clear();
      try { return await send(request); } finally { reads.clear(); }
    }
    const key = request.url + "\n" + (request.headers.get("authorization") || "");
    // A read that failed or was cut off by its own deadline is asked again, not shared.
    const pending = reads.get(key);
    const earlier = pending && await pending.catch(() => null);
    if (earlier) return new Response(earlier.text, { status: 200, headers: { "content-type": earlier.type } });
    const response = send(request);
    const answer = response.then(async original => {
      if (original.status !== 200) return null;
      const copy = original.clone();
      return { text: await copy.text(), type: original.headers.get("content-type") || "application/json" };
    });
    answer.catch(() => {});
    reads.set(key, answer);
    if (alongside) {
      const start = alongside;
      alongside = null;
      Promise.resolve().then(() => start(shared)).catch(() => {});
    }
    return response;
  } } };
  return shared;
}
