// Each login gets a new opaque Durable Object ID. Only the QA service can
// create/read it. Expiry is enforced on read even if alarm delivery is late.
export const SESSION_SECONDS = 900;

export class QaMemberSession {
  constructor(state) {
    this.storage = state.storage;
  }

  async fetch(request) {
    if (request.method === "POST") {
      const link = await request.json();
      const expiresAt = Date.now() + SESSION_SECONDS * 1000;
      await this.storage.transaction(async tx => {
        await tx.put("session", { link, expiresAt });
        await tx.setAlarm(expiresAt);
      });
      return new Response(null, { status: 204 });
    }
    if (request.method !== "GET") return new Response(null, { status: 405 });
    const row = await this.storage.get("session");
    if (!row || row.expiresAt <= Date.now()) return new Response(null, { status: 401 });
    return Response.json(row.link);
  }

  async alarm() {
    await this.storage.delete("session");
  }
}
