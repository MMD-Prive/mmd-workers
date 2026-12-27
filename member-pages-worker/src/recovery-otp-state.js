// One serialized challenge per registered mailbox. No raw addresses or codes in storage.
export function recoveryOtpState(state, { op, scope, proof }) {
  return state.blockConcurrencyWhile(async () => {
    const now = Date.now();
    const saved = await state.storage.get("recoveryOtp");
    const deny = () => Response.json({ok:false}, {status:429});
    if (![scope, proof].every(v => typeof v === "string" && /^[a-f0-9]{64}$/.test(v))) return deny();
    if (op === "send") {
      const sends = (saved?.sends || []).filter(at => at > now - 3600000);
      if (sends.length >= 5 || sends.some(at => at > now - 60000)) return deny();
      await state.storage.put("recoveryOtp", { scope, proof, sends:[...sends,now], until:now+300000, tries:0 });
    } else {
      if (op !== "verify" || !saved || saved.scope !== scope || saved.until <= now || saved.tries >= 5) return deny();
      const ok = saved.proof === proof;
      await state.storage.put("recoveryOtp", ok ? {sends:saved.sends} : {...saved, tries:saved.tries+1});
      if (!ok) return Response.json({ok:false}, {status:400});
    }
    return Response.json({ok:true});
  });
}
