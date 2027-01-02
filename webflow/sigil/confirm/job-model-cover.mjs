// New look for /sigil/confirm/job-model. Presentation only: it mirrors what the existing page shows and
// clicks the existing page's own buttons, so LINE identity, rules, revision and confirmation stay where they are.
// If anything here fails, or the model asks for the full page, the existing page is simply shown.
export function coverJobModel({ css, fonts, logo, perLine }) {
  if (window.__jobModelCoverV1) return;
  window.__jobModelCoverV1 = true;
  const start = () => {
    const root = document.getElementById('mmd-model-confirm-v15');
    if (!root || root.dataset.mmdNeutral || new URL(location.href).searchParams.get('full') === '1') return;
    const lang = () => (document.documentElement.lang || 'th').slice(0, 2);
    const T = { th: { ask: 'ทักเปอร์', more: 'ดูแบบเต็ม', map: 'เปิดแผนที่', brief: 'ยังไม่ได้ใส่ว่าทำอะไรบ้าง ถามเปอร์ก่อนนะครับ', job: 'งานนี้สนใจไหมครับ', hello: 'สวัสดีครับ', open: 'เปิดด้วย LINE ของคุณ แล้วจะเห็นรายละเอียดงาน', line: 'เปิดด้วย LINE', take: 'รับงานนี้', done: 'รับงานแล้ว', next: 'ใส่บัญชีรับเงินและดูขั้นต่อไป', wait: 'แป๊บนะครับ', until: 'ถึง', meet: 'จุดนัด', client: 'ลูกค้า', kind: 'งาน', stops: ['รับงาน', 'เดินทาง', 'ถึง', 'ทำงาน', 'กลับ'] },
      en: { ask: 'Message Per', more: 'Full page', map: 'Open map', brief: 'You have not been told what this job includes. Ask Per before accepting', job: 'Interested in this job?', hello: 'Hello', open: 'Open with your LINE to see the job details', line: 'Open with LINE', take: 'Accept this job', done: 'Job accepted', next: 'Add bank account and next steps', wait: 'One moment', until: 'to', meet: 'Meet at', client: 'Client', kind: 'Job', stops: ['Accept', 'Travel', 'Arrive', 'Work', 'Home'] },
      zh: { ask: '联系 Per', more: '完整页面', map: '打开地图', brief: '尚未说明工作内容，请先问 Per 再接单', job: '对这份工作感兴趣吗？', hello: '您好', open: '用您的 LINE 打开即可查看工作详情', line: '用 LINE 打开', take: '接这份工作', done: '已接单', next: '填写收款账户与下一步', wait: '请稍候', until: '至', meet: '集合点', client: '客户', kind: '类型', stops: ['接单', '出发', '到达', '工作', '回家'] } };
    const face = document.createElement('style'); face.textContent = fonts; document.head.appendChild(face);
    const host = document.createElement('div'); host.id = 'job-model-cover'; host.style.cssText = 'position:fixed;inset:0;z-index:2147483100;overflow:auto;overscroll-behavior:contain;background:#1d1915';
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `<style>${css}</style><div class="job sigil word"><main id="wall"><div class="top"><div class="logo" role="img" aria-label="SĪGIL"></div></div><div><p id="time" class="word"></p><p id="sub"></p><p id="place"></p><p id="scope"></p><p id="pay"></p></div></main><div id="sheet"><ol id="way"></ol>
<section id="dock"><div role="status"><h1 id="h"></h1><p id="note"></p></div><div id="buttons"></div><a id="per" class="call" href="${perLine}" target="_blank" rel="noopener"></a><div id="more"><a id="map" target="_blank" rel="noopener"></a><button id="full" type="button"></button></div><div id="langs"></div></section></div></div>`;
    shadow.querySelector('.logo').style.backgroundImage = `url(${logo})`;
    const $ = id => shadow.getElementById(id), put = (id, value) => { $(id).textContent = value || ''; $(id).hidden = !value; };
    const read = name => { const el = root.querySelector(`[data-m-${name}]`); return el && !el.closest('[hidden]') ? el.textContent.trim().replace(/^—$/, '') : ''; };
    const button = (label, on, go, off) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.disabled = Boolean(off); b.onclick = on; if (go) b.className = 'go'; return b; };
    let last = '';
    const reveal = () => { watch.disconnect(); host.remove(); document.documentElement.style.overflow = ''; };
    const draw = () => {
      const t = T[lang()] || T.th, gate = document.querySelector('[data-mmd-direct-first-job-gate]'), state = root.dataset.mmdState || 'loading', confirm = root.querySelector('[data-m-confirm]');
      const done = ['confirmed', 'already_confirmed'].includes(state), loaded = done || ['ready', 'confirming', 'confirm_failed'].includes(state);
      const text = selector => [...gate.querySelectorAll(selector)].map(el => el.textContent.trim()).filter(Boolean);
      const seen = JSON.stringify([lang(), state, gate?.textContent, confirm?.textContent, confirm?.disabled, ...['time', 'date', 'location', 'payout', 'model-remark-text', 'model-meeting-text', 'status', 'confirm-feedback', 'retry', 'paywarn', 'type', 'vip', 'client'].map(read)]);
      if (seen === last) return; last = seen;
      const [from, to] = read('time').split('–'), brief = root.querySelector('[data-m-model-remark-text]')?.textContent.trim() || '', none = /^(ยังไม่มีข้อมูลบรีฟ|No brief|暂无)/i.test(brief) || !brief;
      const shown = loaded && !gate, login = gate && [...gate.querySelectorAll('a')].find(a => a.hostname === 'miniapp.line.me');
      $('time').className = shown && from ? '' : 'word'; shadow.querySelector('.job').classList.toggle('word', !(shown && from));
      put('time', login ? t.hello : gate ? text('h1')[0] : shown ? from || t.job : t.wait); put('sub', shown ? [read('date'), to && `${t.until} ${to}`].filter(Boolean).join(' ') : '');
      put('place', shown ? [read('location'), read('model-meeting-text') && `${t.meet} ${read('model-meeting-text')}`].filter(Boolean).join('\n') : '');
      put('scope', shown ? [[read('client') && `${t.client} ${read('client')}`, read('type') && `${t.kind} ${read('type')}`].filter(Boolean).join('  '), read('vip'), !none && brief].filter(Boolean).join('\n') : ''); put('pay', shown ? read('payout') : '');
      $('way').hidden = !shown; $('way').replaceChildren(...t.stops.map((name, i) => { const li = document.createElement('li'); li.textContent = name; li.className = i ? '' : 'now'; return li; }));
      const warn = read('confirm-feedback') || read('paywarn') || read('status');
      put('h', login ? t.open : gate ? text('p').filter(p => p !== 'MY MODEL')[0] : done ? t.done : shown ? t.job : read('status') || t.wait);
      put('note', login ? '' : gate ? text('p').filter(p => p !== 'MY MODEL').slice(1).join('\n') : done ? '' : shown ? [none && t.brief, warn].filter(Boolean).join('\n') : '');
      const retry = root.querySelector('[data-m-retry]');
      $('buttons').replaceChildren(...(gate ? [...gate.querySelectorAll('a')].map((a, i) => button(a === login ? t.line : a.textContent.trim(), () => a.click(), !i))
        : done ? [button(t.next, reveal, true)]
        // A job without a brief is a question first: the page's own button stays, but asking Per comes before it.
        : shown && confirm ? [button(state === 'ready' ? t.take : confirm.textContent.trim(), () => confirm.click(), !none, confirm.disabled)]
        : retry && !retry.hidden ? [button(retry.textContent.trim(), () => retry.click(), true)] : []));
      const map = root.querySelector('[data-m-map]'); $('map').hidden = !(shown && map && !map.hidden && map.href); if (!$('map').hidden) $('map').href = map.href;
      $('map').textContent = t.map; $('full').textContent = t.more; $('full').hidden = Boolean(gate); $('per').textContent = t.ask; $('per').className = shown && none && !done ? 'call go' : 'call';
      $('dock').classList.toggle('first', shown && none && !done);
      $('langs').replaceChildren(...[...root.querySelectorAll('.mmd-lang button')].map(b => { const copy = button(b.textContent.trim(), () => b.click()); copy.setAttribute('aria-pressed', b.getAttribute('aria-pressed') || 'false'); return copy; }));
    };
    const safely = () => { try { draw(); } catch (error) { console.warn('[job-model-cover]', error); reveal(); } };
    const watch = new MutationObserver(safely);
    $('full').onclick = reveal;
    document.body.appendChild(host); document.documentElement.style.overflow = 'hidden';
    watch.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'disabled', 'data-mmd-state', 'lang', 'aria-pressed', 'href'] });
    safely();
  };
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', start, { once: true }) : start();
}
