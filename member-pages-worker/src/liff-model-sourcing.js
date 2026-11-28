export function renderModelSourcingFields() {
  return `<label>ต้องการให้ช่วยแบบไหน<select id="requested-model-mode"><option value="named">ตามหาคนที่ระบุชื่อ</option><option value="new">หาโมเดลใหม่ตามสเปก</option></select></label>
  <fieldset id="model-sourcing-fields" hidden disabled style="border:0;padding:0;min-width:0">
    <label>สเปกที่อยากได้<textarea id="sourcing-spec" maxlength="600" required placeholder="เช่น ขาว ตี๋ สูง หรือสไตล์ที่คุณชอบ"></textarea></label>
    <label>งบประมาณรวม (บาท)<input id="sourcing-budget" type="number" min="1" max="10000000" step="1" required inputmode="numeric"></label>
    <label>วันที่ต้องการ<input id="sourcing-date" type="date" required></label>
    <label>เวลาเริ่ม (เวลาไทย)<input id="sourcing-time" type="time" step="1800" required></label>
    <label>ย่าน / สถานที่โดยประมาณ<input id="sourcing-area" maxlength="120" required></label>
    <p class="form-note">เปอร์จะตรวจคนใหม่และความพร้อม แล้วส่งตัวเลือกให้คุณพิจารณาครับ</p>
  </fieldset>`;
}

// Uses the existing authenticated, idempotent customer-request submission.
export function createModelSourcingUI(form) {
  const get = (id) => form.querySelector('#' + id);
  const mode = get('requested-model-mode');
  const fields = get('model-sourcing-fields');
  const name = get('requested-model-name');
  const reason = get('requested-model-reason');
  const date = get('sourcing-date');
  function refresh() {
    const sourcing = mode.value === 'new';
    fields.hidden = !sourcing;
    fields.disabled = !sourcing;
    name.required = !sourcing;
    reason.required = !sourcing;
    name.closest('label').hidden = sourcing;
    get('requested-model-social').closest('label').hidden = sourcing;
    reason.maxLength = sourcing ? 500 : 1800;
  }
  function open() {
    mode.value = 'new';
    date.value = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
    refresh();
    form.closest('details').open = true;
    get('sourcing-spec').focus();
  }
  mode.addEventListener('change', refresh);
  refresh();
  return {
    open,
    reset: refresh,
    details() {
      if (mode.value !== 'new') return { model_name: name.value, reason: reason.value };
      return {
        model_name: 'หาโมเดลใหม่ตามสเปก',
        reason: [
          'คำขอหาโมเดลใหม่',
          'สเปก ' + get('sourcing-spec').value.trim(),
          'งบรวม ' + Number(get('sourcing-budget').value).toLocaleString('en-US') + ' บาท',
          'วันเวลา ' + date.value + ' ' + get('sourcing-time').value + ' (Asia/Bangkok)',
          'ย่าน ' + get('sourcing-area').value.trim(),
          reason.value.trim().slice(0, 500),
        ].filter(Boolean).join('\n'),
      };
    },
  };
}
