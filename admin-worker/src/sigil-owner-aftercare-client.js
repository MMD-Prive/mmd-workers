export function mountSigilOwnerAftercare(root, sessionId) {
  const element = (tag, value) => {
    const node = document.createElement(tag);
    if (value) node.textContent = value;
    return node;
  };
  const subjects = { customer: 'ลูกค้า', model: 'นายแบบ' };
  const endpoint = '/v1/admin/jobs/owner-actions?view=sigil-aftercare';
  const status = element('p');
  status.setAttribute('role', 'status');
  const items = element('div');
  const more = element('button', 'ดูรายการเพิ่มเติม');
  more.hidden = true;
  let cursor = '';
  root.append(element('h2', 'รีวิวและเรื่องร้องเรียนถึง SĪGIL'), status, items, more);

  async function request(url, options) {
    const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', ...options });
    if (response.status === 403) {
      root.hidden = true;
      return null;
    }
    const data = await response.json();
    if (!response.ok || data?.ok !== true) throw new Error('เปิดหรือบันทึก Aftercare ไม่สำเร็จ');
    return data;
  }

  function render(item) {
    const row = element('article');
    if (!sessionId) {
      const link = element('a', 'เปิดงาน ' + item.session_id);
      link.href = '/internal/admin/jobs/completion?session_id=' + encodeURIComponent(item.session_id);
      row.append(link);
    }
    const label = item.kind === 'review' ? 'รีวิว' : 'เรื่องร้องเรียน';
    row.append(element('h3', label + ' · ' + subjects[item.role]));
    const text = element('p', item.message);
    text.className = 'review';
    row.append(text);
    if (item.rating != null) row.append(element('p', item.rating + '/5 ดาว'));
    if (item.kind !== 'complaint') return row;
    row.append(element('p', item.reference + ' · ' + (item.status === 'resolved' ? 'ตรวจสอบแล้ว' : 'รอตรวจสอบ')));
    if (item.status === 'resolved') {
      row.append(element('p', item.resolution));
      return row;
    }
    const form = element('form');
    const note = element('textarea');
    note.required = true;
    note.minLength = 5;
    note.maxLength = 1000;
    note.setAttribute('aria-label', 'บันทึกผลตรวจสอบ');
    const button = element('button', 'บันทึกผลและปิดเรื่อง');
    form.append(note, button);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      button.disabled = true;
      try {
        const data = await request(endpoint, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ id: item.id, resolution: note.value }),
        });
        if (!data) return;
        row.replaceWith(render(data.case));
        status.textContent = 'บันทึกผลตรวจสอบแล้ว';
      } catch (error) { status.textContent = error.message; }
      finally { button.disabled = false; }
    });
    row.append(form);
    return row;
  }

  async function load() {
    const filters = new URLSearchParams({ view: 'sigil-aftercare' });
    if (sessionId) filters.set('session_id', sessionId);
    if (cursor) filters.set('cursor', cursor);
    more.disabled = true;
    try {
      const data = await request('/v1/admin/jobs/owner-actions?' + filters);
      if (!data) return;
      items.append(...data.items.map(render));
      cursor = data.next_cursor || '';
      more.hidden = !cursor;
      status.textContent = items.children.length ? '' : 'ยังไม่มีรายการ';
    } catch (error) { status.textContent = error.message; }
    finally { more.disabled = false; }
  }

  more.addEventListener('click', load);
  load();
}
