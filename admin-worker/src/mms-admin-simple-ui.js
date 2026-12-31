// Everyday view of the MMS back office: what needs doing now, bookings and Therapists.
// The detailed panels stay in the page untouched and open from "เพิ่มเติม" or "ตั้งค่าละเอียด".
export function wireMmsSimpleUi(page = '') {
  if (!page || page.includes('data-mms-simple')) return page;
  return page
    .replace('</head>', () => `<style>${CSS}</style></head>`)
    .replace(/<body([^>]*)>/, (tag) => tag + SHELL)
    // The bundler wraps inner functions in __name(), which does not exist in the browser.
    .replace('</body>', () => `<script>(function(){var __name=function(f){return f};(${client.toString()})();})();</script></body>`);
}

const SHELL = `<div id="mmsSimple" data-mms-simple="v1">
<header class="ms-top"><div><strong>MMS หลังบ้าน</strong><small id="msStatus" role="status">กำลังอ่านข้อมูล…</small></div><button type="button" class="ms-ghost" id="msRefresh">รีเฟรช</button></header>
<nav class="ms-nav" aria-label="เมนูหลัก"><button type="button" data-ms-view="today" aria-current="page">วันนี้<b id="msTodayCount" hidden></b></button><button type="button" data-ms-view="bookings">การจอง</button><button type="button" data-ms-view="people">หมอ</button><button type="button" data-ms-view="more">เพิ่มเติม</button></nav>
<div id="msBack" hidden><button type="button" class="ms-ghost">← กลับหน้าหลัก</button></div>
<div id="msNotice" role="alert" hidden></div>
<section data-ms-panel="today" aria-label="วันนี้"></section>
<section data-ms-panel="bookings" aria-label="การจอง" hidden></section>
<section data-ms-panel="people" aria-label="หมอ" hidden></section>
<section data-ms-panel="more" aria-label="เพิ่มเติม" hidden></section>
</div>`;

const CSS = `
html[data-ms-mode=simple] #mmsAdmin,html[data-ms-mode=simple] body>:is(.mms-branch,.mobile-branch,.branch-sheet){display:none!important}
html[data-ms-mode=detail] #mmsSimple :is(.ms-nav,[data-ms-panel]){display:none}
html[data-ms-mode=detail]:root .mms-admin .shell{display:block!important;max-width:920px!important;padding-top:8px!important}
html[data-ms-mode=detail] #mmsAdmin :is(.mast,.hero,.lv7-loading,.stats,.desktop-nav,.mms-command){display:none!important}
#mmsSimple{max-width:920px;margin:0 auto;padding:20px 20px 0;color:#1d3328;font-family:Inter,"Noto Sans Thai",system-ui,sans-serif;font-size:16px;line-height:1.55}
html[data-ms-mode=simple] #mmsSimple{padding-bottom:64px}
#mmsSimple *{box-sizing:border-box}#mmsSimple [hidden]{display:none!important}
.ms-top{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:16px}.ms-top strong{display:block;font-size:22px;line-height:1.3}.ms-top small{font-size:14px;color:#54675b}
#mmsSimple button,#mmsSimple a.btn{font:inherit;font-weight:600;min-height:46px;padding:9px 18px;border-radius:12px;border:1px solid #cfdcd3;background:#fff;color:#1d3328;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;text-align:center}
#mmsSimple button:focus-visible,#mmsSimple summary:focus-visible,#mmsSimple a:focus-visible{outline:3px solid #7fae8c;outline-offset:2px}
#mmsSimple button.primary{background:#1f5c3d;border-color:#1f5c3d;color:#fff}#mmsSimple button:disabled{opacity:.5;cursor:default}
.ms-nav{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;padding:6px;border-radius:16px;background:#e9efea;margin-bottom:20px}
#mmsSimple .ms-nav button{border-color:transparent;background:transparent;padding:8px 6px;gap:8px}#mmsSimple .ms-nav button[aria-current=page]{background:#1f5c3d;color:#fff}
.ms-nav b{min-width:24px;padding:0 7px;border-radius:999px;background:#fff;color:#1f5c3d;font-size:14px;line-height:24px}
.ms-title{font-size:26px;line-height:1.3;margin:0 0 4px;letter-spacing:-.01em}.ms-sub{margin:0 0 18px;color:#54675b}
.ms-group{border:1px solid #dbe5de;border-radius:16px;background:#fff;margin-bottom:12px}.ms-group>summary{display:flex;align-items:center;gap:10px;min-height:56px;padding:12px 18px;cursor:pointer;font-weight:700;font-size:17px;list-style:none}
.ms-group>summary::-webkit-details-marker{display:none}.ms-group>summary:after{content:"+";margin-left:auto;font-weight:400;font-size:22px;color:#54675b}.ms-group[open]>summary:after{content:"−"}
.ms-group>summary b{font-size:14px;padding:1px 10px;border-radius:999px;background:#e9efea}.ms-group[data-now=yes]>summary b{background:#1f5c3d;color:#fff}
.ms-row{display:flex;align-items:center;gap:14px;padding:14px 18px;border-top:1px solid #e8eeea}.ms-row>div{flex:1;min-width:0}.ms-row strong{display:block;font-size:17px}.ms-row span{color:#54675b;font-size:15px}.ms-row button{flex:none}.ms-row>.ms-acts{display:flex;gap:8px;flex:none}
.ms-empty{padding:28px 18px;border:1px dashed #cfdcd3;border-radius:16px;text-align:center;color:#54675b}
.ms-people{border-top:1px solid #e8eeea;background:#f8faf8;border-radius:0 0 16px 16px;padding:4px 18px 16px}.ms-person{display:flex;align-items:center;gap:12px;padding:12px 0;border-bottom:1px solid #e1e9e4}.ms-person>div{flex:1;min-width:0}.ms-person small{display:block;font-size:14px;color:#54675b}
.ms-copy{margin:14px 0;padding:14px;border-radius:12px;background:#e7f1ea}.ms-copy textarea{width:100%;min-height:150px;resize:vertical;margin:8px 0;padding:10px;border:1px solid #cfdcd3;border-radius:10px;font:inherit;font-size:15px;background:#fff;color:inherit}
.ms-foot{display:flex;gap:10px;flex-wrap:wrap;margin-top:14px}
.ms-tools{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}#mmsSimple .ms-tools :is(button,a){justify-content:flex-start;text-align:left;min-height:62px;font-size:16px;padding:12px 18px}
#msNotice{margin-bottom:14px;padding:12px 16px;border-radius:12px;background:#f7e8e5;color:#7b2f28}#msNotice[data-ok=yes]{background:#e2f0e6;color:#1f5c3d}#msBack{margin-bottom:12px}
#mmsSimple [data-mms-workspace-admin-v1]{border:0;padding:0;margin:0;background:none;box-shadow:none}#mmsSimple [data-mms-workspace-admin-v1] :is(.section-kicker,.section-head,#workspaceMessage){display:none}
#mmsSimple #workspaceTeam{display:grid;gap:10px;margin:0 0 20px}#mmsSimple .record-card{border:1px solid #dbe5de;border-radius:16px;background:#fff;padding:12px 18px}#mmsSimple .record-card .actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:12px}
#mmsSimple [data-invite-result] textarea{width:100%;min-height:84px;font:inherit;font-size:14px}#mmsSimple .ready-head{list-style:none}#mmsSimple .ready-head::-webkit-details-marker{display:none}
#mmsSimple [data-mms-workspace-admin-v1]>.actions{display:none}
@media(max-width:560px){#mmsSimple{padding:14px 14px 0}.ms-top strong{font-size:19px}.ms-nav{margin-bottom:14px}#mmsSimple .ms-nav button{font-size:15px;padding:8px 2px;gap:5px}.ms-title{font-size:22px}.ms-sub{margin-bottom:12px;font-size:15px}.ms-row{padding:12px 14px;gap:10px}.ms-row strong{font-size:16px}.ms-group>summary{padding:10px 14px;min-height:52px;font-size:16px}.ms-people{padding:4px 14px 14px}#mmsSimple .record-card{padding:10px 14px}#mmsSimple .ms-row button,#mmsSimple .ready-acts button{padding:9px 14px}.ms-two{flex-wrap:wrap}.ms-two>div{flex-basis:100%}.ms-row>.ms-acts{width:100%}#mmsSimple .ms-acts button{flex:1}.ms-tools{grid-template-columns:1fr}}
`;

function client() {
  var root = document.documentElement, app = document.getElementById('mmsSimple'), view = 'today', snapshot = window.mmsShellSnapshot || null, work = window.mmsWorkspace || null, opened = {}, busy = false;
  if (!app) return;
  root.setAttribute('data-ms-mode', 'simple');
  var $ = function (id) { return document.getElementById(id); }, panel = function (name) { return app.querySelector('[data-ms-panel="' + name + '"]'); };
  var phone = window.matchMedia && window.matchMedia('(max-width:560px)').matches;
  function node(tag, text, cls) { var n = document.createElement(tag); if (text != null) n.textContent = text; if (cls) n.className = cls; return n; }
  function button(text, run, primary) { var n = node('button', text, primary ? 'primary' : ''); n.type = 'button'; n.addEventListener('click', async function () { if (n.disabled) return; n.disabled = true; try { await run(n); } catch (e) { say(ERR[e.message] || 'ทำรายการไม่สำเร็จ ลองอีกครั้ง'); } finally { n.disabled = false; } }); return n; }
  function say(text, ok) { var n = $('msNotice'); n.hidden = !text; n.textContent = text || ''; n.setAttribute('data-ok', ok ? 'yes' : 'no'); if (text && n.scrollIntoView) n.scrollIntoView({ block: 'nearest' }); }
  window.mmsSimpleSay = say;
  var ERR = { BOOKING_DATE_PASSED: 'เลยวันนัดแล้ว ส่งงานไม่ได้', JOB_ALREADY_TAKEN: 'มีหมอรับงานนี้แล้ว', BOOKING_CLOSED: 'คำขอนี้ปิดไปแล้ว', BOOKING_AREA_MISSING: 'คำขอนี้ไม่มีเขต ต้องประสานเอง', BOOKING_TIME_INVALID: 'วันหรือเวลาในคำขอไม่ถูกต้อง ต้องประสานเอง', THERAPIST_DOES_NOT_FIT: 'สถานะหมอเปลี่ยนไปแล้ว รับงานนี้ไม่ได้', OFFER_UNAVAILABLE: 'ยังส่งงานไม่ได้ ลองอีกครั้ง', TIMEOUT: 'ระบบตอบช้า กดรีเฟรชแล้วตรวจก่อนกดซ้ำ' };
  var WHY = { NOT_READY: 'ยังไม่พร้อมรับงาน', AREA: 'ไม่ได้เลือกเขตนี้', SERVICE: 'ไม่ได้ทำบริการนี้', CUSTOMER_GENDER: 'ไม่ได้รับลูกค้ากลุ่มนี้' };
  var PROVINCE = { BKK: 'กรุงเทพฯ', NBI: 'นนทบุรี', PTE: 'ปทุมธานี', SPK: 'สมุทรปราการ', SKN: 'สมุทรสาคร', NPT: 'นครปฐม' };
  var ZONE = { 'Don Mueang / Lak Si': 'ดอนเมือง / หลักสี่', 'Lat Phrao / Ram Inthra': 'ลาดพร้าว / รามอินทรา', 'Riverside / Old Town': 'ริมน้ำ / เมืองเก่า', 'Ari / Chatuchak': 'อารีย์ / จตุจักร', Sukhumvit: 'สุขุมวิท' };
  var SKILL = { 'Aroma Therapy Oil Massage': 'นวดน้ำมันอโรมา', 'Thai Massage': 'นวดไทย', 'Sport Massage': 'นวดสปอร์ต', 'Office Syndrome': 'ออฟฟิศซินโดรม', 'Thai herbal compress massage': 'ประคบสมุนไพร', 'Partner-Present Massage Session': 'นวดแบบมีคู่อยู่ด้วย', 'Women Massage': 'นวดสำหรับผู้หญิง', 'Health and Fitness Advisor': 'ที่ปรึกษาสุขภาพและฟิตเนส' };
  var LEFT = { line: 'ผูก LINE', services: 'บริการ', zones: 'เลือกเขต', online: 'กดเปิดรับงาน' };
  async function api(path, method, body) {
    var c = new AbortController(), timer = setTimeout(function () { c.abort(); }, 20000);
    try {
      var r = await fetch('/v1/admin/mms' + path, { method: method || 'GET', credentials: 'same-origin', headers: body ? { 'content-type': 'application/json' } : { accept: 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: c.signal });
      if (r.status === 401) { location.assign('/internal/admin/login?next=' + encodeURIComponent(location.pathname)); throw Error('SESSION'); }
      var d = await r.json().catch(function () { return {}; });
      if (!r.ok || d.ok === false) throw Error(d.error && d.error.code || d.error || 'FAILED');
      return d;
    } catch (e) { if (e && e.name === 'AbortError') throw Error('TIMEOUT'); throw e; } finally { clearTimeout(timer); }
  }
  function startsAt(b) { return Date.parse(b.service_date + 'T' + b.service_time + ':00+07:00'); }
  function when(b) { var t = startsAt(b); return Number.isFinite(t) ? new Intl.DateTimeFormat('th-TH', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' }).format(t) + ' · ' + b.service_time : 'ยังไม่ระบุวัน'; }
  function clock(iso) { return new Intl.DateTimeFormat('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' }).format(new Date(iso)); }
  function area(b) { return ZONE[b.zone] || (b.zone && b.zone !== 'Other Bangkok' ? b.zone : PROVINCE[String(b.service_zone_code || '').slice(0, 3)] || 'ยังไม่ระบุเขต'); }
  function about(b) { return [area(b), b.duration_minutes ? b.duration_minutes + ' นาที' : ''].filter(Boolean).join(' · '); }
  function name(id) { var t = (work && work.therapists || []).find(function (x) { return x.therapist_id === id; }); return t && t.display_name || 'หมอ'; }
  function jobOf(b) { return (work && work.jobs || []).find(function (j) { return j.prebooking_id === b.prebooking_id && !j.is_test; }); }
  /** One plain sentence about a booking, and whether the owner has to act. */
  function stateOf(b) {
    var job = jobOf(b), s = job && job.bookingState || {};
    if (job && s.service === 'completed') return { text: 'จบงานแล้ว', done: true };
    if (job && s.service === 'in_progress') return { text: name(job.therapist_id) + ' กำลังให้บริการ' };
    if (job && s.assignment === 'accepted') return { text: name(job.therapist_id) + ' รับงานแล้ว' };
    if (job && s.assignment === 'checking') return { text: 'ยังตรวจสถานะงานไม่ได้', act: true };
    var wait = job ? (work.offers || []).filter(function (o) { return o.job_id === job.job_id && o.status === 'Offered' && Date.parse(o.expires_at) > Date.now(); }) : [];
    if (wait.length) return { text: 'รอ ' + wait.map(function (o) { return name(o.therapist_id); }).join(', ') + ' กดรับ ถึง ' + clock(wait[0].expires_at) + ' น.' };
    if (b.status === 'Confirmed') return { text: 'ยืนยันนัดแล้ว' };
    return { text: job ? 'ยังไม่มีใครรับ ต้องส่งใหม่' : 'ยังไม่มีหมอ', act: true };
  }
  function bookings() {
    var open = (snapshot && snapshot.prebookings || []).filter(function (b) { return ['Cancelled', 'Expired'].indexOf(b.status) < 0; }), now = Date.now();
    var by = function (a, b) { return startsAt(a) - startsAt(b); };
    return { next: open.filter(function (b) { return !(startsAt(b) <= now); }).sort(by), past: open.filter(function (b) { return startsAt(b) <= now && !stateOf(b).done && !(jobOf(b) && (jobOf(b).bookingState || {}).assignment === 'accepted'); }).sort(by).reverse() };
  }
  function people() {
    var all = (work && work.therapists || []).filter(function (t) { return t.can_approve && String(t.display_name || '').indexOf('TEST ONLY') !== 0; });
    return { ready: all.filter(function (t) { return t.ready; }), ours: all.filter(function (t) { return t.next_step === 'approval' || t.next_step === 'services'; }).sort(function (a, b) { return (a.steps || []).filter(function (s) { return !s.done; }).length - (b.steps || []).filter(function (s) { return !s.done; }).length; }), theirs: all.filter(function (t) { return t.next_step && t.next_step !== 'approval' && t.next_step !== 'services'; }) };
  }
  function afterApproval(t) { var left = (t.steps || []).filter(function (s) { return !s.done && s.key !== 'approval'; }).map(function (s) { return LEFT[s.key]; }); return left.length ? 'อนุมัติแล้วหมอยังต้อง: ' + left.join(', ') : 'อนุมัติแล้วรับงานได้ทันที'; }
  function row(title, text, action) { var r = node('div', null, 'ms-row'), d = node('div'); d.append(node('strong', title), node('span', text)); r.append(d); if (Array.isArray(action)) { var acts = node('div', null, 'ms-acts'); action.forEach(function (a) { acts.append(a); }); r.append(acts); r.className += ' ms-two'; } else if (action) r.append(action); return r; }
  function group(key, title, rows, now) {
    if (!rows.length) return null;
    var g = node('details', null, 'ms-group'), s = node('summary', title); s.append(node('b', rows.length)); g.append(s); g.setAttribute('data-now', now ? 'yes' : 'no');
    g.open = key in opened ? opened[key] : Boolean(now) && !(phone && rows.length > 3); g.addEventListener('toggle', function () { opened[key] = g.open; }); rows.forEach(function (r) { g.append(r); }); return g;
  }
  function go(next) {
    view = next; root.setAttribute('data-ms-mode', 'simple'); $('msBack').hidden = true;
    app.querySelectorAll('[data-ms-view]').forEach(function (b) { if (b.getAttribute('data-ms-view') === next) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    app.querySelectorAll('[data-ms-panel]').forEach(function (p) { p.hidden = p.getAttribute('data-ms-panel') !== next; });
  }
  function detail() { root.setAttribute('data-ms-mode', 'detail'); $('msBack').hidden = false; say(''); }
  function openOld(tab) { var b = document.querySelector('.desktop-tab[data-tab="' + tab + '"]') || document.querySelector('[data-mms-jobs-tab]'); if (b) b.click(); }
  function openBooking(id) { opened['b:' + id] = true; go('bookings'); drawBookings(); var el = app.querySelector('[data-booking="' + id + '"]'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' }); }

  function drawToday() {
    var p = panel('today'), b = bookings(), t = people(), apps = (snapshot && snapshot.applications || []).filter(function (a) { return a.status === 'Submitted' || a.status === 'Under Review'; }), waiting = b.next.filter(function (x) { return stateOf(x).act; }), moving = b.next.filter(function (x) { return !stateOf(x).act; });
    var count = waiting.length + t.ours.length + apps.length; $('msTodayCount').textContent = count; $('msTodayCount').hidden = !count;
    p.replaceChildren(node('h1', count ? 'ต้องทำ ' + count + ' เรื่อง' : 'ไม่มีเรื่องค้าง', 'ms-title'), node('p', 'หมอพร้อมรับงาน ' + t.ready.length + ' คน' + (t.ready.length ? ' · ' + t.ready.map(function (x) { return x.display_name; }).join(', ') : ''), 'ms-sub'));
    [group('wait', 'ลูกค้ารอหมอ', waiting.map(function (x) { return row(when(x), about(x) + ' · ' + stateOf(x).text, button('หาหมอ', function () { openBooking(x.prebooking_id); }, true)); }), true),
      group('ours', 'หมอรออนุมัติ', t.ours.map(function (x) { return row(x.display_name || x.therapist_id, x.next_step === 'services' ? 'ยังไม่มีบริการที่ยืนยัน' : afterApproval(x), x.next_step === 'services' ? button('ดู', function () { go('people'); }) : [button('ไม่อนุมัติ', function () { return window.mmsRejectTherapist(x); }), button('อนุมัติ', function () { return window.mmsApproveTherapist(x, true); }, true)]); }), true),
      group('apps', 'ใบสมัครใหม่', apps.map(function (x) { return row(x.nickname || x.applicant_name || 'ผู้สมัคร', [ZONE[x.base_zone] || x.base_zone, (x.experience_years || 0) + ' ปี'].filter(Boolean).join(' · '), button('ดูใบสมัคร', function () { openOld('applications'); })); }), true),
      group('moving', 'นัดที่กำลังเดิน', moving.map(function (x) { return row(when(x), about(x) + ' · ' + stateOf(x).text, button('ดู', function () { openBooking(x.prebooking_id); })); })),
      group('theirs', 'รอหมอทำต่อ', t.theirs.map(function (x) { return row(x.display_name || x.therapist_id, { line: 'ยังไม่ผูก LINE', zones: 'ยังไม่เลือกเขต', online: 'ยังไม่กดเปิดรับงาน' }[x.next_step], button('ดู', function () { go('people'); })); })),
      group('past', 'คำขอที่เลยวันแล้ว', b.past.map(function (x) { return row(when(x), about(x), button('ปิดรายการ', function () { return close(x, 'Expired'); })); }))
    ].forEach(function (g) { if (g) p.append(g); });
    if (!count && !moving.length) p.append(node('p', 'มีคำขอจองหรือใบสมัครใหม่เมื่อไหร่ จะขึ้นตรงนี้', 'ms-empty'));
  }
  async function close(b, status) {
    if (status === 'Cancelled' && !window.confirm('ยกเลิกคำขอ ' + when(b) + '? ลูกค้าจะเห็นว่ายกเลิกแล้ว')) return;
    await api('/prebookings/' + b.prebooking_id, 'PATCH', { status: status }); b.status = status; draw(); say(status === 'Cancelled' ? 'ยกเลิกคำขอแล้ว' : 'ปิดรายการแล้ว', true);
  }
  function drawBookings() {
    var p = panel('bookings'), b = bookings(); p.replaceChildren(node('h1', 'การจอง', 'ms-title'), node('p', 'กดที่รายการเพื่อเลือกหมอและส่งงาน', 'ms-sub'));
    b.next.forEach(function (x) {
      var g = node('details', null, 'ms-group'), s = node('summary'), d = node('div'), key = 'b:' + x.prebooking_id, st = stateOf(x); g.setAttribute('data-booking', x.prebooking_id);
      var title = node('span', when(x)); var sub = node('small', about(x) + ' · ' + st.text); sub.setAttribute('data-state', ''); sub.style.cssText = 'display:block;font-weight:400;font-size:15px;color:#54675b'; title.append(sub); s.append(title); g.append(s); d.className = 'ms-people'; g.append(d);
      g.addEventListener('toggle', function () { opened[key] = g.open; if (g.open && !d.childNodes.length) drawOffer(x, d); }); if (opened[key]) { g.open = true; drawOffer(x, d); } p.append(g);
    });
    if (!b.next.length) p.append(node('p', 'ไม่มีนัดที่กำลังจะถึง', 'ms-empty'));
    var old = group('past2', 'คำขอที่เลยวันแล้ว', b.past.map(function (x) { return row(when(x), about(x), button('ปิดรายการ', function () { return close(x, 'Expired'); })); })); if (old) p.append(old);
  }
  async function drawOffer(b, box, sent) {
    box.replaceChildren(node('p', 'กำลังดูว่าใครรับงานนี้ได้…'));
    var d; try { d = (await api('/prebookings/' + b.prebooking_id + '/offer')).data; } catch (e) { box.replaceChildren(node('p', ERR[e.message] || 'ยังอ่านรายชื่อหมอไม่ได้'), button('ลองอีกครั้ง', function () { return drawOffer(b, box); })); return; }
    box.replaceChildren(); if (d.area_label) box.append(node('p', 'เขต: ' + [d.province_label, d.area_label].filter(Boolean).join(' · ') + ' · ลูกค้า: ' + (b.recipient_gender || '–') + ' · ' + ((b.selected_skills || []).map(function (x) { return SKILL[x] || x; }).join(', ') || '–')));
    if (sent) box.append(copyBox(b, d, sent));
    if (d.blocker) box.append(node('p', d.taken_by ? d.taken_by + ' รับงานนี้แล้ว' : ERR[d.blocker] || 'ส่งงานนี้ไม่ได้'));
    else {
      var fit = d.therapists.filter(function (t) { return t.can_offer; }), no = d.therapists.filter(function (t) { return !t.can_offer; });
      if (!fit.length) box.append(node('p', 'ตอนนี้ยังไม่มีหมอที่รับงานนี้ได้ ดูเหตุผลของแต่ละคนด้านล่าง'));
      fit.concat(no).forEach(function (t) {
        var r = node('div', null, 'ms-person'), i = node('div'), o = t.offer && t.offer.state; i.append(node('strong', t.display_name + (t.requested ? ' · ลูกค้าเลือกคนนี้' : '')));
        i.append(node('small', !t.can_offer ? t.reasons.map(function (x) { return WHY[x] || x; }).join(' · ') : o === 'WAITING' ? 'ส่งแล้ว รอกดรับถึง ' + clock(t.offer.expires_at) + ' น.' : o === 'DECLINED' ? 'เคยตอบว่าไม่สะดวก' : o === 'EXPIRED' ? 'ส่งแล้วแต่ไม่ได้กดรับทันเวลา' : 'รับงานนี้ได้')); r.append(i);
        if (t.can_offer) r.append(button(o === 'WAITING' ? 'ข้อความ' : o ? 'ส่งอีกครั้ง' : 'ส่งงานให้', o === 'WAITING' ? function () { return drawOffer(b, box, t.offer.expires_at); } : async function () { var out = (await api('/prebookings/' + b.prebooking_id + '/offer', 'POST', { therapist_id: t.therapist_id })).data; say('ส่งงานให้ ' + out.display_name + ' แล้ว อย่าลืมส่งข้อความบอกเขา', true); await drawOffer(b, box, out.expires_at); var c = box.querySelector('.ms-copy'); if (c && c.scrollIntoView) c.scrollIntoView({ block: 'center' }); reload().catch(function () {}); }, o !== 'WAITING'));
        else if (t.reasons[0] === 'NOT_READY') r.append(button('ดู', function () { go('people'); }));
        box.append(r);
      });
    }
    var f = node('div', null, 'ms-foot'); if (!d.taken_by) f.append(button('ยกเลิกคำขอ', function () { return close(b, 'Cancelled'); })); f.append(button('รายละเอียดทั้งหมด', function () { openOld('prebookings'); var c = document.querySelector('[data-pre-card="' + b.prebooking_id + '"] details'); if (c) { c.open = true; c.scrollIntoView({ block: 'center' }); } })); box.append(f);
  }
  /** The app does not notify Therapists yet, so the owner sends this by LINE. No customer details in it. */
  function copyBox(b, d, until) {
    var c = node('div', null, 'ms-copy'), t = node('textarea'); c.append(node('strong', 'ส่งข้อความนี้ให้หมอทาง LINE'), node('br'), node('span', 'แอปยังไม่แจ้งเตือนหมอเอง'));
    t.readOnly = true; t.value = 'มีงานนวดเข้ามาครับ\n' + when(b) + ' น. · ' + (d.area_label || area(b)) + ' · ' + b.duration_minutes + ' นาที\nกดรับในแอปก่อน ' + clock(until) + ' น. นะครับ\nhttps://miniapp.line.me/2011425652-YqK1F6y8'; c.append(t); setTimeout(function () { t.style.height = t.scrollHeight + 4 + 'px'; }, 0);
    c.append(button('คัดลอกข้อความ', async function (n) { try { await navigator.clipboard.writeText(t.value); n.textContent = 'คัดลอกแล้ว'; } catch (e) { t.focus(); t.select(); } }, true)); return c;
  }
  function drawPeople() { var p = panel('people'); if (p.childNodes.length) return; var w = document.querySelector('[data-mms-workspace-admin-v1]'); p.append(node('h1', 'หมอ', 'ms-title'), node('p', 'กดชื่อเพื่อดูว่าติดขั้นไหน ครบทุกขั้นแล้วจะรับงานได้', 'ms-sub')); if (w) { var fold = w.closest('details'); p.append(w); if (fold) fold.remove(); } }
  function drawMore() {
    var p = panel('more'), tools = node('div', null, 'ms-tools'); p.replaceChildren(node('h1', 'เพิ่มเติม', 'ms-title'), node('p', 'หน้าละเอียดแบบเดิมอยู่ที่นี่ทั้งหมด', 'ms-sub'));
    [['ใบสมัครทั้งหมด', 'applications'], ['เพิ่มใบสมัครเอง', 'intake'], ['ตั้งค่าหมอแบบละเอียด', 'therapists'], ['การจองแบบละเอียด', 'prebookings'], ['งานที่สร้างในระบบ MMD', ''], ['ภาพรวมเดิม และ AI', 'overview']].forEach(function (x) { tools.append(button(x[0], function () { openOld(x[1]); })); });
    [['Relax Spa by 9', '/internal/admin/mms/relax-spa'], ['แอปลูกค้า MY MMS', '/male-massage'], ['แอปหมอ MY THERAPIST', 'https://miniapp.line.me/2011425652-YqK1F6y8']].forEach(function (x) { var a = node('a', x[0], 'btn'); a.href = x[1]; if (x[1] !== '/internal/admin/mms/relax-spa') { a.target = '_blank'; a.rel = 'noopener'; } tools.append(a); }); p.append(tools);
  }
  function draw() {
    if (!snapshot || !work) return; $('msStatus').textContent = (work.complete === false ? 'ข้อมูลยังไม่ครบ กดรีเฟรช' : 'ข้อมูลล่าสุด ' + clock(Date.now()) + ' น.'); drawToday(); drawPeople();
    // An open booking keeps its list and copied message; only its one-line state is refreshed.
    if (!(view === 'bookings' && app.querySelector('[data-booking][open]'))) drawBookings();
    else (snapshot.prebookings || []).forEach(function (b) { var line = app.querySelector('[data-booking="' + b.prebooking_id + '"] [data-state]'); if (line) line.textContent = about(b) + ' · ' + stateOf(b).text; });
  }
  async function reload() { if (busy) return; busy = true; try { var s = await api('/snapshot'); snapshot = s; if (window.mmsAdminApplySnapshot) window.mmsAdminApplySnapshot(s); window.dispatchEvent(new CustomEvent('mms-admin:snapshot', { detail: s })); } finally { busy = false; } }
  app.querySelectorAll('[data-ms-view]').forEach(function (b) { b.addEventListener('click', function () { say(''); go(b.getAttribute('data-ms-view')); if (view === 'bookings') drawBookings(); }); });
  $('msBack').querySelector('button').addEventListener('click', function () { go(view); draw(); });
  $('msRefresh').addEventListener('click', async function () { var n = this; n.disabled = true; say(''); $('msStatus').textContent = 'กำลังอ่านข้อมูล…'; try { await reload(); } catch (e) { $('msStatus').textContent = 'อ่านข้อมูลไม่สำเร็จ'; say('อ่านข้อมูลไม่สำเร็จ กดรีเฟรชอีกครั้ง'); } finally { n.disabled = false; } });
  document.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('.desktop-tab')) detail(); });
  window.addEventListener('mms-admin:snapshot', function (e) { if (e.detail) snapshot = e.detail; draw(); });
  window.addEventListener('mms-admin:workspace', function (e) { work = e.detail; draw(); });
  setTimeout(function () { if (!snapshot || !work) { $('msStatus').textContent = 'อ่านข้อมูลไม่ครบ'; say('ข้อมูลยังมาไม่ครบ กดรีเฟรชอีกครั้ง'); } }, 20000);
  drawMore(); draw();
}
