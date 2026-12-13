import {kenjiIntakeEventKey} from "./kenji-line-intake-receipt.mjs";

async function digest(value) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), x=>x.toString(16).padStart(2,"0")).join("");
}

export const QA_PUBLIC_ENTER = "mmd_action=kenji_ai&entry=public&audience=public&source=public_rich_menu";
const QA_PUBLIC_TTL = 120_000;


// Existing KenjiModelIdempotency fetch protocol. Dedicated per-user objects.
// Persist only digests, expiry and ordering. Never release an uncertain attempt.
export async function coordinateReply(state, input, claimTTL) {
  const {op, mid, hook, stamp, ticket} = input || {};
  const now = Date.now();
  if (!["open","close","reserve","verify"].includes(op) ||
      ![mid,hook].every(s => typeof s === "string" && /^[a-f0-9]{64}$/.test(s)) ||
      !Number.isSafeInteger(stamp) || stamp > now + 5000 || stamp < now - 300000)
    return {ok:false};
  const sessionKey = "claim:public-mode";
  const keys = ["claim:msg:"+mid, "claim:hook:"+hook];
  const result = await state.storage.transaction(async txn => {
    const session = await txn.get(sessionKey);
    const valid = session?.mode === "public" && session.until > now &&
      stamp > session.stamp && stamp < session.until && now >= session.stamp;
    if (op === "verify") {
      const existing = await txn.get(keys[0]);
      return {ok: Boolean(valid && session.start === ticket && ticket &&
        existing?.ticket === ticket && existing.hook === hook && existing.expires_at > now)};
    }
    if (op === "close") {
      if (!session || stamp >= session.stamp)
        await txn.put(sessionKey, {mode:"closed", stamp, expires_at:now + 300000});
      return {ok:true};
    }
    const prior = await txn.get(keys);
    if (prior.size) return {ok:false};
    if (op === "open") {
      if (stamp + QA_PUBLIC_TTL <= now || (session && stamp <= session.stamp)) return {ok:false};
      await txn.put(sessionKey, {mode:"public", start:mid, stamp, until:stamp + QA_PUBLIC_TTL,
        expires_at:now + 300000});
    }
    const granted = op === "reserve" && valid ? session.start : null;
    const mark = {expires_at:now + claimTTL, ticket:granted, hook};
    await txn.put({[keys[0]]:mark,[keys[1]]:mark});
    return {ok:true, ticket:granted};
  });
  if (result.ok && op !== "verify") {
    const alarm = await state.storage.getAlarm();
    if (!alarm || alarm > now + 300000) await state.storage.setAlarm(now + 300000);
  }
  return result;
}

async function qaPost(env, event, op, ticket = null) {
  if (event?.source?.type !== "user" || !/^U[a-f0-9]{32}$/i.test(event.source.userId || "")) return {ok:false};
  const ns = env.KENJI_MODEL_DEDUPE;
  const subject = await digest(event.source.userId);
  const stub = ns.get(ns.idFromName("kenji-qa-reply-v1:" + subject));
  const answer = await stub.fetch("https://kenji-model-dedupe.internal/qa-reply", {
    method:"POST", redirect:"manual", signal:AbortSignal.timeout(1200),
    body: JSON.stringify({op, ticket, stamp:event.timestamp,
      mid:await digest(kenjiIntakeEventKey(event)), hook:await digest(event.webhookEventId)})
  });
  if (answer.status !== 200) throw Error("delivery_lock_offline");
  return answer.json();
}


async function qaReadJSON(url, key) {
  const response = await fetch(url, {method:"GET", redirect:"manual",
    signal:AbortSignal.timeout(1200), headers:{authorization:"Bearer "+key}});
  if (response.status !== 200) throw Error("read_denied");
  return response.json();
}

async function qaFresh(env, event, io) {
  const key = kenjiIntakeEventKey(event);
  if (!/^[A-Za-z0-9_-]{1,96}$/.test(key) ||
      !/^[A-Za-z0-9_-]{1,96}$/.test(event.webhookEventId || "") ||
      (event.type === "message" && key !== event.message?.id)) return false;
  const saved = await io.intakeReceipts.get(key);
  if (!saved?.id || saved.skipped || saved.deduped !== false || saved.inbox_id !== "line_"+key) return false;
  const table = io.table;
  if (!table || !env.AIRTABLE_BASE_ID || !env.AIRTABLE_API_KEY ||
      io.eventId !== "kai_line_"+key) return false;
  const url = new URL("https://api.airtable.com/v0/"+env.AIRTABLE_BASE_ID+"/"+encodeURIComponent(table));
  url.searchParams.set("filterByFormula", '{event_id}="kai_line_'+key+'"');
  url.searchParams.set("fields[]", "event_id");
  url.searchParams.set("pageSize","1");
  const history = await qaReadJSON(url, env.AIRTABLE_API_KEY);
  return Array.isArray(history?.records) && !history.records.length && !("offset" in history);
}

async function qaAssigned(env, event) {
  const expected = env.KENJI_QA_PUBLIC_RICH_MENU_ID;
  if (!/^richmenu-[a-f0-9]{32}$/.test(expected || "") || !env.LINE_CHANNEL_ACCESS_TOKEN) return false;
  const path = "https://api.line.me/v2/bot/user/"+event.source.userId+"/richmenu";
  const data = await qaReadJSON(path, env.LINE_CHANNEL_ACCESS_TOKEN).catch(()=>null);
  if (data?.richMenuId === expected) return true;
  await qaPost(env,event,"close");
  return false;
}

async function qaStillPublic(env,event,ticket) {
  return await qaAssigned(env,event) && (await qaPost(env,event,"verify",ticket)).ok === true;
}


export async function revokeOtherMenu(env, events) {
  if (env.LINE_KENJI_MODEL_ENABLED !== "true") return;
  for (const event of events) {
    if (event?.type === "postback" && event.source?.type === "user" &&
        (events.length !== 1 || event.postback?.data !== QA_PUBLIC_ENTER)) {
      if ((await qaPost(env,event,"close")).ok !== true) throw Error("qa_revoke_failed");
    }
  }
}

// One closure per signed event. The event's ticket never enters telemetry or model input.
export function replyEvidence(env, event, io) {
  let ticket;
  async function eligible() {
    return io.single && env.LINE_KENJI_MODEL_ENABLED === "true" &&
      event.mode === "active" && event.deliveryContext?.isRedelivery === false &&
      event.source?.type === "user" && /^U[a-f0-9]{32}$/i.test(event.source.userId || "") &&
      await digest(event.source.userId) === env.LINE_KENJI_MODEL_CANARY_HASHES &&
      !io.replied && await qaFresh(env,event,io) && await io.perReady();
  }
  return {
    async open() {
      return event.type === "postback" && event.postback?.data === QA_PUBLIC_ENTER &&
        await eligible() && await qaAssigned(env,event) && (await qaPost(env,event,"open")).ok === true;
    },
    async reserve() {
      if (event.type !== "message" || !await eligible()) return false;
      const mark = await qaPost(env,event,"reserve");
      ticket = mark.ok === true ? mark.ticket : null;
      return Boolean(ticket && await qaStillPublic(env,event,ticket));
    },
    async verify() {
      return Boolean(ticket && await io.perReady() && await qaStillPublic(env,event,ticket));
    },
    async reserveStatus() {
      return !io.replied && event.deliveryContext?.isRedelivery === false &&
        await qaFresh(env,event,io) && (await qaPost(env,event,"reserve")).ok === true;
    }
  };
}
