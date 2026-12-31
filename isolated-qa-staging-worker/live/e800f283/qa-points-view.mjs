// Adapt only the two known QA assets, after the origin release check.
// An unknown build must not display an expired entry as pending.
export function pointsView(key, text) {
  function replaceOnce(anchor, value) {
    if (text.split(anchor).length !== 2) throw Error('unknown QA Points view');
    text = text.replace(anchor, () => value);
  }
  if (key === 'bridge.js') {
    replaceOnce('confirmedBalance:f(n.confirmedBalance),',
      'confirmedBalance:f(n.confirmedBalance),carryThb:Number.isFinite(n.carryThb)?n.carryThb:null,pendingBalance:f(n.pendingBalance),expiredBalance:f(n.expiredBalance),');
    replaceOnce('state:b(e.state,["confirmed","pending"],"pending")',
      'state:b(e.state,["confirmed","pending","expired"],"pending")');
  }
  if (key === 'next-runtime.js') {
    replaceOnce("esc(date(t.occurredAt) || '')",
      "esc((t.occurredAt && date(t.occurredAt)) || 'ไม่พบวันที่ทำรายการ')");
    replaceOnce('ledger: ok ? p.ledger : [],',
      'ledger: ok ? p.ledger : [], carry: ok ? p.summary.carryThb : null, pending: ok ? p.summary.pendingBalance : null, expired: ok ? p.summary.expiredBalance : null,');
    replaceOnce('${p.expiring ?', '${p.state === "ready" ? `<div class="quiet-meta"><span>รอยืนยัน</span><strong>${num(p.pending) ?? "—"} pts</strong></div><div class="quiet-meta"><span>หมดอายุ</span><strong>${num(p.expired) ?? "—"} pts</strong></div>${Number.isFinite(p.carry) ? `<div class="quiet-meta"><span>ยอดสะสมไปแต้มถัดไป</span><strong>${p.carry} บาท</strong></div>` : ""}` : ""}${p.expiring ?');
    replaceOnce("(e.delta > 0 ? '+ ' : '− ')", "(e.state === 'expired' || e.delta === 0 ? '' : e.delta > 0 ? '+ ' : '− ')");
  }
  return text;
}
