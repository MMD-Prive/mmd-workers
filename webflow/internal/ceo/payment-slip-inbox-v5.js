(() => {
  'use strict';
  const root = document.getElementById('mmd-slip-inbox');
  if (!root || root.__psi5) return;
  root.__psi5 = true;

  if (!document.getElementById('mmd-payment-headline-contrast-v1')) {
    const style = document.createElement('style');
    style.id = 'mmd-payment-headline-contrast-v1';
    style.textContent = `
      #money-control-v3 h1, #mmd-slip-inbox h1, #mmd-history-backfill h1 {
        background: none !important;
        color: #f4efe6 !important;
        -webkit-text-fill-color: #f4efe6 !important;
        opacity: 1 !important;
        filter: none !important;
        text-shadow: 0 1px 0 rgba(255,255,255,.05), 0 14px 38px rgba(0,0,0,.38) !important;
      }
      #money-control-v3 h2, #mmd-slip-inbox h2, #mmd-history-backfill h2 {
        background: none !important;
        color: #ece5da !important;
        -webkit-text-fill-color: #ece5da !important;
        opacity: 1 !important;
        filter: none !important;
      }
    `;
    document.head.appendChild(style);
  }

  const base = root.dataset.workerBase || '/v1/admin/payments';
  const stageLabels = {
    deposit: 'ค่าจอง / มัดจำ',
    final: 'ค่าจบงาน / ยอดคงเหลือ',
    full: 'จ่ายเต็ม',
    tips: 'Tip / ทิป',
    membership: 'ค่าสมาชิก / ต่ออายุสมาชิก',
    shop: 'MMD Shop / ค่าสินค้า',
  };
  let items = [];
  let filter = 'all';
  let query = '';
  let selected = null;
  let missingProof = '';
  let deepLinkDone = false;

  const live = document.getElementById('psi-live');
  const list = document.getElementById('psi-list');
  const detail = document.getElementById('psi-detail');
  const search = document.getElementById('psi-search');

  function esc(value) {
    const node = document.createElement('div');
    node.textContent = value == null ? '—' : String(value);
    return node.innerHTML.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function id(item) { return item.proof_id || item.id || ''; }
  function text(value) { return String(value == null ? '' : value).trim(); }
  function money(value) { return value == null ? 'ยังอ่านยอดไม่ได้' : `${Number(value).toLocaleString('th-TH', { maximumFractionDigits: 2 })} บาท`; }
  function kind(item) { return item.can_approve ? 'review' : item.context_issues?.length ? 'risk' : 'review'; }
  function label(item) { return item.settlement_recovery ? 'เก็บงานยืนยัน' : item.can_approve ? 'พร้อมยืนยัน' : item.context_issues?.length ? 'ต้องเติมข้อมูล' : 'รอตรวจ'; }
  function setLive(value, className) { live.textContent = value; live.className = `psi-live${className ? ` ${className}` : ''}`; }
  function friendlyReviewError(error) {
    const raw = String(error?.message || error || '').trim();
    if (/airtable|invalid_permissions_or_model_not_found/i.test(raw)) {
      return 'ระบบหลังบ้านบันทึกส่วนต่อท้ายไม่ครบ · กำลังให้หน้าโหลดสถานะ Money Truth ล่าสุดใหม่';
    }
    if (/canonical_payment_context_missing|canonical_session_context_missing|payment_proof_not_reviewable/i.test(raw)) {
      return 'ข้อมูล Payment / Session ยังไม่ครบสำหรับยืนยัน · กรุณารีเฟรชแล้วตรวจรายการอีกครั้ง';
    }
    return raw || 'ระบบบันทึกไม่สำเร็จ';
  }
  function purpose(item) { return stageLabels[text(item.payment_stage).toLowerCase()] || item.inferred_label || 'ยังจัดประเภทไม่ได้'; }
  function searchable(item) {
    return [id(item), item.customer_name, item.payer_name, item.evidence_amount_thb, item.payment_ref, item.channel, item.created_at, item.inferred_label, item.payment_stage]
      .join(' ').toLowerCase();
  }
  function evidenceHref(item) {
    // The admin API supplies this path after checking the proof's private R2 key.
    // Never let a queue field send the operator to another host or proof.
    const proofId = id(item);
    if (!proofId || !item.evidence_preview_url) return '';
    try {
      const url = new URL(item.evidence_preview_url, window.location.origin);
      return url.origin === window.location.origin
        && url.pathname === '/v1/admin/payments/evidence'
        && url.searchParams.get('proof_id') === proofId
        ? url.pathname + url.search : '';
    } catch { return ''; }
  }
  function autoReason(item) {
    const parts = ['ระบบตรวจหลักฐาน'];
    if (item.customer_name || item.payer_name) parts.push(`ลูกค้า ${item.customer_name || item.payer_name}`);
    parts.push(purpose(item));
    if (item.evidence_amount_thb != null) parts.push(`ยอด ${money(item.evidence_amount_thb)}`);
    if (item.payment_ref) parts.push(`Ref ${item.payment_ref}`);
    if (item.session_id) parts.push(`งาน ${item.session_id}`);
    return parts.join(' · ');
  }
  function matchText(item) {
    const flags = item.match_flags || {};
    const matches = [];
    if (flags.linked_payment_present) matches.push('Payment');
    if (flags.linked_session_present) matches.push('Session');
    if (flags.linked_renewal_present) matches.push('Renewal');
    if (flags.linked_member_present) matches.push('Member');
    return matches.length ? matches.join(' · ') : 'ยังไม่ผูก canonical context';
  }

  function installNav() {
    const host = root.querySelector('.psi-head-actions');
    if (host && !host.querySelector('[data-payment-surface]')) {
      [['Money Control', '/internal/admin/payments'], ['Historical Recovery', '/internal/admin/payments/historical-backfill']]
        .forEach(([labelText, href]) => {
          const anchor = document.createElement('a');
          anchor.href = href;
          anchor.textContent = `${labelText} ↗`;
          anchor.dataset.paymentSurface = 'v5';
          if (labelText === 'Historical Recovery') anchor.dataset.histLink = 'v5';
          host.appendChild(anchor);
        });
    }
    fetch('/v1/admin/payments/historical-backfill?limit=100', {
      credentials: 'include',
      headers: { accept: 'application/json' },
      cache: 'no-store',
    })
      .then((response) => response.json())
      .then((payload) => {
        const anchor = root.querySelector('[data-hist-link]');
        const count = Array.isArray(payload.items)
          ? payload.items.filter((item) => item.review_state === 'pending').length
          : 0;
        if (anchor) anchor.textContent = `Historical Recovery · ${count} ↗`;
      })
      .catch(() => {});
  }

  function render() {
    const visible = items.filter((item) =>
      (filter === 'all' || kind(item) === filter) && (!query || searchable(item).includes(query)));
    document.getElementById('psi-all').textContent = items.length;
    document.getElementById('psi-review').textContent = items.filter((item) => item.can_approve).length;
    document.getElementById('psi-risk').textContent = items.filter((item) => !item.can_approve).length;
    list.innerHTML = visible.length
      ? visible.map((item) => {
          const key = id(item);
          const name = item.customer_name || item.payer_name || 'ยังไม่ทราบลูกค้า';
          return `<button type="button" class="psi-item ${String(selected) === String(key) ? 'is-selected' : ''}" data-id="${esc(key)}"><div class="psi-item-top"><strong>${esc(name)}</strong><span class="psi-chip is-${kind(item)}">${esc(label(item))}</span></div><span>${esc(money(item.evidence_amount_thb))} · ${esc(purpose(item))}</span><small>${esc(item.payment_ref || item.created_at || '—')}</small></button>`;
        }).join('')
      : '<p class="psi-empty">ไม่พบรายการที่ตรงกับคำค้นนี้</p>';
    list.querySelectorAll('.psi-item').forEach((button) => {
      button.onclick = () => {
        selected = button.dataset.id;
        missingProof = '';
        render();
        renderDetail();
      };
    });
    if (selected || detail.querySelector('[data-action]')) renderDetail();
  }

  function clientHref(item) {
    const clientId = item.client_record_id || '';
    return clientId
      ? `/internal/admin/member-intelligence?client_id=${encodeURIComponent(clientId)}`
      : '';
  }

  function renderDetail() {
    const item = items.find((candidate) => String(id(candidate)) === String(selected));
    if (!item) {
      // A decided proof leaves the queue; never keep its old buttons live.
      detail.innerHTML = '<p class="psi-sub">รายการนี้ออกจากคิวแล้ว · เลือกรายการถัดไปจากด้านบน</p>';
      return;
    }
    const issues = item.context_issues || [];
    const reason = autoReason(item);
    const preview = evidenceHref(item);
    const client = clientHref(item);
    const source = item.channel === 'line_ofc' ? 'LINE OA' : item.channel || 'ยังไม่ทราบช่องทาง';
    const handoff = item.payment_stage === 'membership'
      ? '<div class="psi-next"><strong>หลังตรวจรับเงิน</strong><p>ตรวจสถานะสมาชิกใน MY MMD จากข้อมูลที่ระบบยืนยันแล้ว หากยังไม่อัปเดตให้ตรวจ Money Control และ Payment reference นี้ก่อน ไม่ปรับสิทธิ์จากสลิปโดยตรง</p></div>'
      : '';
    const review = item.reviewable
      ? `<div class="psi-reviewbox"><label for="psi-reason">สรุปจากระบบ / หมายเหตุเพิ่มเติม</label><textarea id="psi-reason" placeholder="ระบบสรุปให้แล้ว — แก้หรือเพิ่มเฉพาะกรณีจำเป็น">${esc(reason)}</textarea><div class="psi-actions"><button type="button" data-action="approve" ${item.can_approve ? '' : 'disabled'}>ยืนยันรับเงิน · Official Verify</button><button type="button" data-action="issue">บันทึกว่าต้องตรวจต่อ</button><button type="button" data-action="reject">Reject หลักฐาน</button></div><div class="psi-save" id="psi-save">${item.can_approve ? 'ข้อมูล canonical ครบ · พร้อม Official Verify' : `ยังยืนยันไม่ได้ · ${esc(issues.join(' · ') || 'context ไม่ครบ')}`}</div></div>`
      : '';
    detail.innerHTML = `<p class="psi-kicker">CEO · PAYMENT DECISION</p><h2>${esc(item.customer_name || item.payer_name || 'ยังไม่ทราบลูกค้า')}</h2><div class="psi-info"><div><span>ช่องทางรับ</span><strong>${esc(source)}</strong></div><div><span>Proof ID</span><strong>${esc(id(item))}</strong></div><div><span>ประเภทเงิน</span><strong>${esc(purpose(item))}</strong></div><div><span>ยอดในหลักฐาน / ยอดที่รอ</span><strong>${esc(money(item.evidence_amount_thb))} / ${esc(item.expected_amount_thb == null ? 'ยังไม่ผูกยอดที่คาด' : money(item.expected_amount_thb))}</strong></div><div><span>Canonical match</span><strong>${esc(matchText(item))}</strong></div><div><span>Payment reference</span><strong>${esc(item.payment_ref || 'ยังไม่พบ')}</strong></div><div><span>Session / Job</span><strong>${esc(item.session_id || 'ยังไม่ผูก')}</strong></div><div><span>Image / extraction</span><strong>${esc((item.extraction_method || 'not_run') + (item.extraction_error ? ` · ${item.extraction_error}` : ''))}</strong></div></div>${preview ? `<a class="psi-client-link" href="${esc(preview)}" target="_blank" rel="noopener noreferrer">เปิดหลักฐานใน Admin ↗</a>` : '<p class="psi-sub">ยังไม่มีหลักฐานที่เปิดตรวจได้จาก Admin</p>'}<div class="psi-next"><strong>${item.can_approve ? 'สิ่งที่เปอร์ต้องทำ' : 'ระบบยังต้องเติมข้อมูล'}</strong><p>${item.settlement_recovery ? 'Money Truth ยืนยันแล้วจากรอบก่อน · กดเพื่อปิด Proof / Audit ที่ค้าง โดยไม่สร้างยอดซ้ำ' : item.can_approve ? 'ตรวจหลักฐานและสรุปด้านบน แล้วกด “ยืนยันรับเงิน” ได้เลย' : esc(issues.join(' · ') || 'ระบบยังไม่มี canonical context ที่ครบพอ')}</p></div>${handoff}${client ? `<a class="psi-client-link" href="${esc(client)}">เปิด Member Intelligence ↗</a>` : '<p class="psi-sub">ยังไม่ผูก Canonical Client · ตรวจความสัมพันธ์ก่อนเปิดข้อมูลสมาชิก</p>'} <a class="psi-client-link" href="/internal/admin/payments">เปิด Money Control ↗</a>${review}`;
    if (!item.reviewable) return;
    const textarea = document.getElementById('psi-reason');
    const save = document.getElementById('psi-save');
    const buttons = detail.querySelectorAll('[data-action]');
    buttons.forEach((button) => {
      button.onclick = () => {
        const why = textarea.value.trim() || reason;
        if (button.dataset.action === 'approve' && !item.can_approve) return;
        if (button.dataset.action === 'approve') { confirmApprove(item, why, buttons, save); return; }
        reviewDecision(item, button.dataset.action, why, buttons, save);
      };
    });
  }

  function approveSummaryRows(item) {
    return [
      ['ลูกค้า', item.customer_name || item.payer_name || 'ยังไม่ทราบลูกค้า'],
      ['ยอดในหลักฐาน', money(item.evidence_amount_thb)],
      ['ยอดที่รอ', item.expected_amount_thb == null ? 'ยังไม่ผูกยอดที่คาด' : money(item.expected_amount_thb)],
      ['ประเภท', purpose(item)],
      ['Payment reference', item.payment_ref || 'ยังไม่พบ'],
      ['Proof ID', id(item)],
    ];
  }
  function confirmApprove(item, why, buttons, save) {
    document.getElementById('psi-confirm')?.remove();
    const box = document.createElement('div');
    box.id = 'psi-confirm';
    box.className = 'psi-next';
    box.setAttribute('role', 'alertdialog');
    const title = document.createElement('strong');
    title.textContent = 'ตรวจอีกครั้งก่อน Official Verify';
    box.appendChild(title);
    approveSummaryRows(item).forEach(([k, v]) => {
      const row = document.createElement('p');
      row.className = 'psi-sub';
      row.textContent = `${k}: ${v}`;
      box.appendChild(row);
    });
    const note = document.createElement('p');
    note.textContent = 'เมื่อยืนยัน ระบบจะบันทึกเงินเข้าและให้ใบเสร็จ/สิทธิ์ตามรายการนี้ ทำซ้ำไม่ได้';
    box.appendChild(note);
    const actions = document.createElement('div');
    actions.className = 'psi-actions';
    const go = document.createElement('button');
    go.type = 'button'; go.textContent = 'ยืนยันเลย · Official Verify';
    const back = document.createElement('button');
    back.type = 'button'; back.textContent = 'กลับไปตรวจ';
    actions.append(go, back);
    box.appendChild(actions);
    save.parentNode.insertBefore(box, save);
    buttons.forEach((button) => { button.disabled = true; });
    back.onclick = () => { box.remove(); buttons.forEach((b) => { if (b.dataset.action !== 'approve' || item.can_approve) b.disabled = false; }); };
    go.onclick = () => { go.disabled = true; back.disabled = true; box.remove(); reviewDecision(item, 'approve', why, buttons, save); };
  }
  function showReceipt(item, payload, save) {
    const write = payload.membership_write_through;
    const granted = write?.status === 'materialized' || payload.entitlement_materialized === true;
    const lines = [
      'Official Verify สำเร็จ · เงินเข้าระบบแล้ว',
      `ใบเสร็จระบบ: ${text(payload.proof_id) || id(item)} · ${text(item.payment_ref) || 'ไม่มี payment ref'} · ${money(item.evidence_amount_thb)}`,
    ];
    if (granted) {
      const src = write?.status === 'materialized' ? write : payload;
      lines.push(`สิทธิ์ที่ให้: ${src.action === 'renewal' ? 'ต่ออายุ' : 'เปิดสมาชิก'} ${String(src.package_code || '').toUpperCase()}${src.expire_at ? ` · ถึง ${src.expire_at}` : ''}`);
    } else if (/membership|renewal/.test(String(item.payment_stage || ''))) {
      lines.push('สิทธิ์สมาชิก: ระบบยังไม่ยืนยันว่าให้สิทธิ์แล้ว · อย่าบอกลูกค้าว่าได้สิทธิ์จนกว่าจะตรวจใน Member Intelligence');
    } else {
      lines.push('งานนี้ไม่มีสิทธิ์สมาชิกให้เปลี่ยน · ลิงก์ต่อเนื่องส่งตามระบบหลังบ้าน');
    }
    // The queue reloads right after a decision and re-renders the detail pane,
    // so the receipt lives in its own panel that survives that re-render.
    let panel = document.getElementById('psi-receipt');
    if (!panel) {
      panel = document.createElement('div');
      panel.id = 'psi-receipt';
      panel.className = 'psi-next';
      panel.setAttribute('role', 'status');
      detail.parentNode.insertBefore(panel, detail);
    }
    panel.replaceChildren(...lines.map((line, index) => {
      const p = document.createElement(index === 0 ? 'strong' : 'p');
      p.textContent = line;
      return p;
    }));
    save.textContent = lines[0];
  }

  async function reviewDecision(item, decision, reason, buttons, save) {
    const key = `psi5_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    buttons.forEach((button) => { button.disabled = true; });
    save.className = 'psi-save';
    save.textContent = decision === 'approve' ? 'กำลังส่ง Official Verify…' : 'กำลังบันทึกคำตัดสิน…';
    try {
      const response = await fetch(`${base}/review`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json', 'Idempotency-Key': key },
        body: JSON.stringify({ decision, proof_id: id(item), admin_reason: reason, idempotency_key: key }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || payload.ok !== true) throw new Error(payload.error || response.status);
      save.className = 'psi-save is-ok';
      if (decision === 'approve') {
        showReceipt(item, payload, save);
      } else {
        save.textContent = decision === 'issue'
          ? 'บันทึกว่าต้องตรวจต่อแล้ว'
          : 'Reject แล้ว · Money Truth ไม่เปลี่ยน';
      }
      setLive('LIVE QUEUE', 'is-live');
      await load();
    } catch (error) {
      save.className = 'psi-save is-bad';
      save.textContent = `บันทึกไม่สำเร็จ · ${friendlyReviewError(error)}`;
      setLive('SAVE ERROR · REFRESHING STATE', 'is-offline');
      window.setTimeout(() => load(), 700);
      buttons.forEach((button) => {
        if (button.dataset.action !== 'approve' || item.can_approve) button.disabled = false;
      });
    }
  }

  async function load() {
    setLive('CONNECTING', '');
    try {
      const response = await fetch(`${base}/review-queue?limit=50&include_context=1`, {
        credentials: 'include',
        headers: { accept: 'application/json' },
        cache: 'no-store',
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || payload.ok !== true) {
        const error = new Error(payload.error || response.status);
        error.status = response.status;
        throw error;
      }
      items = Array.isArray(payload.items) ? payload.items : [];
      if (selected && !items.some((entry) => id(entry) === selected)) selected = null;
      // A proof_id deep link means "this exact slip". If it is not in the queue
      // never fall back to another customer's slip: show nothing actionable.
      const params = new URLSearchParams(window.location.search);
      const hasDeepLink = params.has('proof_id');
      const requested = params.getAll('proof_id');
      // Exactly one non-empty proof_id is a precise request. Empty or repeated
      // values are ambiguous: never pick a slip for the operator.
      const wanted = requested.length === 1 ? requested[0].trim() : '';
      if (hasDeepLink && !selected && !deepLinkDone) {
        deepLinkDone = true;
        if (wanted && items.some((entry) => id(entry) === wanted)) selected = wanted;
        else missingProof = wanted || 'ambiguous';
      }
      if (!selected && !hasDeepLink && items[0]) selected = id(items[0]);
      setLive('LIVE · UNIFIED PAYMENT QUEUE', 'is-live');
      render();
      if (!selected && missingProof) {
        detail.innerHTML = '<p class="psi-kicker">PAYMENT REVIEW</p><h2>ไม่พบสลิปที่ระบุ</h2><p class="psi-sub">สลิปนี้ไม่อยู่ในคิว หรือลิงก์ระบุสลิปไม่ชัดเจน · ปุ่มยืนยันปิดอยู่จนกว่าเปอร์จะเลือกรายการจากคิวเอง</p>';
      }
    } catch (error) {
      items = [];
      selected = null;
      setLive(error.status === 401 || error.status === 403 ? 'SESSION REQUIRED' : 'WORKER WAITING', 'is-offline');
      list.innerHTML = `<p class="psi-empty">${error.status === 401 || error.status === 403 ? 'เข้าสู่ระบบ Internal Admin เพื่อดูคิวจริง' : 'ยังเชื่อมต่อ payment review backend ไม่ได้'}</p>`;
      detail.innerHTML = '<p class="psi-kicker">PAYMENT REVIEW</p><h2>ยังไม่มีข้อมูลที่ยืนยันได้</h2><p class="psi-sub">หน้านี้ไม่สร้าง payment หรือสถานะจำลองเมื่อ backend ยังไม่พร้อม</p>';
    }
  }

  document.querySelectorAll('[data-filter]').forEach((button) => {
    button.onclick = () => {
      filter = button.dataset.filter;
      document.querySelectorAll('[data-filter]').forEach((node) => node.classList.toggle('is-active', node === button));
      render();
    };
  });
  search?.addEventListener('input', () => {
    query = search.value.trim().toLowerCase();
    render();
  });
  document.getElementById('psi-refresh').onclick = load;
  installNav();
  load();
})();
