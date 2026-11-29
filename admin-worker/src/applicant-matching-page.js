// Installed on the internal request queue. Event delegation survives its search refresh.
export const applicantMatchingScript = String.raw`
(() => {
  const list = document.getElementById('list');
  const node = (tag, text) => {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    return element;
  };
  async function pages(url, consume) {
    const seen = new Set();
    do {
      const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
      const page = await response.json();
      if (!response.ok || !page.ok) throw Error('โหลดไม่สำเร็จ กรุณาตรวจสิทธิ์และลองอีกครั้ง');
      consume(page);
      if (page.next_cursor === null) return;
      if (!page.next_cursor || seen.has(page.next_cursor)) throw Error('โหลดรายการได้ไม่ครบ กรุณาลองอีกครั้ง');
      seen.add(page.next_cursor);
      url.searchParams.set('cursor', page.next_cursor);
    } while (list.isConnected);
  }

  function renderMatch(row) {
    const li = node('li');
    const time = row.available_at ? row.available_at.slice(0, 16).replace('T', ' ') + ' น. (ไทย)' : 'ต้องยืนยันเวลา';
    li.append(node('strong', row.nickname || 'ไม่ระบุชื่อ'),
      node('p', 'พร้อมตั้งแต่ ' + time + ' · ' + (row.area || 'ไม่ระบุย่าน') +
        ' · ' + (row.area_matches ? 'ตรงย่านที่ขอ' : 'ต้องยืนยันพื้นที่')),
      node('p', 'งานที่รับได้ · ' + (row.work_scope || 'ต้องสอบถาม')),
      node('small', row.job_title + ' · ' + row.application_ref));
    for (const slot of row.media_slots) {
      const a = node('a', ' เปิดสื่อ ' + slot);
      a.href = '/v1/admin/jobs/broadcast/' + encodeURIComponent(row.job_id) + '/candidates/' +
        encodeURIComponent(row.application_ref) + '/media/' + slot;
      a.target = '_blank';
      a.rel = 'noopener';
      li.append(a);
    }
    return li;
  }

  list.addEventListener('click', async event => {
    const start = event.target.closest('[data-start]');
    if (!start) return;
    const section = start.closest('[data-matching]');
    const panel = section.querySelector('[data-panel]');
    const status = node('p', 'กำลังค้นหาประกาศรับสมัคร…');
    status.setAttribute('role', 'status');
    panel.replaceChildren(status);
    start.disabled = true;
    try {
      const jobs = new Map();
      await pages(new URL('/v1/admin/jobs/broadcast?limit=50', location.origin), page => {
        for (const job of page.jobs) {
          if (job.status === 'published' && job.public?.listing_kind === 'recruitment' &&
              job.public.world === section.dataset.audience) jobs.set(job.id, job.public.title || job.id);
        }
      });
      if (!panel.isConnected) return;
      if (!jobs.size) { status.textContent = 'ยังไม่มีประกาศรับสมัครที่เปิดอยู่สำหรับคำขอประเภทนี้'; return; }
      const rows = [];
      for (const [id, title] of jobs) {
        if (!panel.isConnected) return;
        status.textContent = 'กำลังเทียบผู้สมัครจาก ' + title;
        const url = new URL('/v1/admin/my-mmd/your-request', location.origin);
        url.searchParams.set('match_record', section.dataset.record);
        url.searchParams.set('job', id);
        await pages(url, page => {
          for (const row of page.matches) rows.push({ ...row, job_id: id, job_title: title });
        });
      }
      rows.sort((a, b) => b.rank - a.rank || a.job_id.localeCompare(b.job_id) || a.application_ref.localeCompare(b.application_ref));
      status.textContent = rows.length
        ? 'พบ ' + rows.length + ' ใบสมัครจากประกาศที่ตรวจ ' + jobs.size + ' ประกาศ · เรียงตามเวลาที่พร้อมและย่าน'
        : 'ตรวจแล้ว ' + jobs.size + ' ประกาศ ยังไม่มีใบสมัครที่เข้าเงื่อนไข';
      if (rows.length) {
        const results = node('ol');
        for (const row of rows) results.append(renderMatch(row));
        panel.append(node('p', 'ตรวจสเปก ขอบเขตงาน และยืนยันเรทกับผู้สมัครก่อนเสนอให้ลูกค้าครับ'), results);
      }
    } catch (error) {
      status.textContent = error.message;
    } finally {
      start.disabled = false;
    }
  });
})();`;
