const MIN = 60000;
const CHAT = "-1003983259792";
const KEY = "private-lead";
const ID = /^[a-f0-9]{24}$/;
const signup = /^(?:(?:ผม|เรา|หนู|ฉัน)?(?:สนใจ|อยาก|ขอ|ต้องการ|อยากจะ)?สมัคร(?:สมาชิก|membership)?(?:private|ไพรเวท|ไพรเวต)?(?:membership)?(?:เลย|ด้วย|ได้ไหม|ยังไง|ทำยังไง)?|สนใจ(?:สมัคร)?(?:private|ไพรเวท|ไพรเวต)(?:membership)?)(?:นะ)?(?:ครับ|ค่ะ|คะ|คับ|ฮะ)?[.!?]*$/u;

export function intent(e) {
  if (e?.type !== "message" || e.source?.type !== "user" || !e.source.userId ||
      e.message?.type !== "text" || e.mode === "standby" || !Number.isSafeInteger(e.timestamp)) return;
  const s = e.message.text.trim().toLowerCase().replace(/\s+/g,"");
  if (s === "🔑") return "key";
  if (signup.test(s) && !/^สนใจ(?:private|ไพรเวท|ไพรเวต)(?:ครับ|ค่ะ|คะ)?$/.test(s)) return "signup";
  if (/^(?:ยกเลิก|ไม่สมัคร|ไม่สนใจ|apply|สมัครงาน|สมัครนายแบบ|สมัครpublic|สนใจ)/.test(s)) return "clear";
}

export function nextOpen(t) {
  const local = (t + 420 * MIN) % (1440 * MIN);
  if (local >= 720 * MIN && local < 1380 * MIN) return t;
  return t - local + (local < 720 * MIN ? 720 : 2160) * MIN;
}

export async function dispatch(env, input) {
  if (!ID.test(input.subject)) return false;
  const ns = env.KENJI_MODEL_DEDUPE;
  const stub = ns.get(ns.idFromName("private-lead:" + input.subject));
  const result = await stub.fetch("https://lead.local/private-lead", {
    method:"POST", body:JSON.stringify(input)
  });
  return result.ok && (await result.json()).ok === true;
}

export async function observe(env, events, hash) {
  for (const e of events) {
    const action = intent(e);
    if (!action || e.deliveryContext?.isRedelivery === true) continue;
    try {
      const subject = (await hash("private-lead:" + e.source.userId)).slice(0,24);
      await dispatch(env,{subject,action,at:e.timestamp});
    } catch { console.warn("private_lead_unavailable"); }
  }
}

export function change(storage, input, now = Date.now()) {
  return storage.transaction(async tx => {
    const old = await tx.get(KEY);
    if (!ID.test(input.subject)) return {ok:false};
    if (input.action === "ack") {
      if (!old?.token || old.token !== input.token || old.subject !== input.subject) return {ok:false};
      await tx.put(KEY,{last:old.last,expires:now+1440*MIN});
      await tx.setAlarm(now+1440*MIN);
      return {ok:true};
    }
    const at = input.at;
    if (!Number.isSafeInteger(at) || at <= (old?.last || 0) || at < now-30*MIN || at > now+MIN || old?.token)
      return {ok:false};
    if (input.action === "key") {
      await tx.put(KEY,{last:at,expires:at+30*MIN,armed:true});
      await tx.setAlarm(at+30*MIN);
    } else if (old?.armed && at < old.expires && now < old.expires && input.action === "signup") {
      const due = nextOpen(now);
      await tx.put(KEY,{subject:input.subject,last:at,token:crypto.randomUUID().replaceAll("-",""),count:0,due});
      await tx.setAlarm(due);
    } else if (input.action === "clear" && old?.armed) {
      await tx.put(KEY,{last:at,expires:old.expires});
    } else return {ok:false};
    return {ok:true};
  });
}

export async function ring(storage,env,now=Date.now()) {
  const lead = await storage.transaction(async tx => {
    const s = await tx.get(KEY);
    if (!s) return null;
    if (!s.token) {
      if (now >= s.expires) await tx.delete(KEY);
      else await tx.setAlarm(s.expires);
      return {};
    }
    const due = nextOpen(Math.max(now,s.due));
    if (due > now) { await tx.setAlarm(due); return {}; }
    // Reserve the slot before sending; do not replay a missed burst.
    const count = (s.count+1)%5;
    const next = nextOpen(now + (count ? 1 : 31)*MIN);
    await tx.put(KEY,{...s,count,due:next});
    await tx.setAlarm(next);
    return s;
  });
  if (!lead) return false;
  if (!lead.token) return true;
  try {
    if (!env.AUTH_SERVICE_LINE_TO_TELEGRAM || !env.TELEGRAM_WORKER?.fetch) throw Error();
    const res = await env.TELEGRAM_WORKER.fetch(new Request("https://telegram-worker/telegram/internal/send",{
      method:"POST",headers:{authorization:"Bearer "+env.AUTH_SERVICE_LINE_TO_TELEGRAM,"content-type":"application/json"},
      body:JSON.stringify({chat_id:CHAT,private_lead:true,
        text:"เปอร์ครับ มีลูกค้าสนใจสมัคร Private ใน LINE OA ครับ\nเคส "+lead.token.slice(0,8)+" · "+(lead.count+1)+"/5",
        reply_markup:{inline_keyboard:[[{text:"รับเรื่อง",callback_data:"pl|"+lead.subject+"|"+lead.token}]]}
      }),signal:AbortSignal.timeout(4000)
    }));
    const body = await res.json();
    if (!res.ok || !body.ok || !body.telegram?.ok) throw Error();
  } catch { console.warn("private_lead_delivery_failed"); }
  return true;
}
