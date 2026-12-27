(function(){
  "use strict";

  var root=document.getElementById("sigil-partner-terms-v6");
  if(!root||root.dataset.init==="1")return;
  root.dataset.init="1";

  var WORKER_BASE=(root.getAttribute("data-worker-base")||"").replace(/\/$/,"");
  var TERMS_VERSION=root.getAttribute("data-terms-version")||"modeling_partner_terms_v4_2026-09-21";
  var DASHBOARD_PATH=root.getAttribute("data-dashboard-path")||"/partner/dashboard";
  var params=new URLSearchParams(window.location.search);
  var token=params.get("t")||"";
  var reduced=window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var nav=root.querySelector("[data-pt-nav]");
  var status=root.querySelector("[data-partner-status]");
  var statusTitle=root.querySelector("[data-partner-status-title]");
  var statusCopy=root.querySelector("[data-partner-status-copy]");
  var check=root.querySelector("[data-terms-check]");
  var button=root.querySelector("[data-accept-terms]");
  var message=root.querySelector("[data-terms-message]");
  var tokenLinks=[].slice.call(root.querySelectorAll("[data-token-link]"));
  var branchLinks=[].slice.call(root.querySelectorAll("[data-branch-link]"));
  var sections=[].slice.call(root.querySelectorAll("[data-section]"));
  var busy=false;
  var verified=false;

  function setStatus(mode,title,copy){
    if(!status)return;
    status.classList.remove("is-ready","is-error");
    if(mode)status.classList.add(mode);
    if(statusTitle)statusTitle.textContent=title||"";
    if(statusCopy)statusCopy.textContent=copy||"";
  }

  function setMessage(text,mode){
    if(!message)return;
    message.classList.remove("is-ok","is-error");
    if(mode)message.classList.add(mode);
    message.textContent=text||"";
  }

  function syncButton(){
    if(!button)return;
    button.disabled=busy||!verified||!token||!check||!check.checked;
    button.setAttribute("aria-busy",busy?"true":"false");
  }

  function dashboardFallback(){
    var url=new URL(DASHBOARD_PATH,window.location.origin);
    if(token)url.searchParams.set("t",token);
    return url;
  }

  function safeDashboard(value){
    try{
      var url=new URL(value||DASHBOARD_PATH,window.location.origin);
      if(url.protocol!=="https:")return null;
      if(["mmdbkk.com","www.mmdbkk.com"].indexOf(url.hostname)<0)return null;
      if(url.port||url.username||url.password)return null;
      if(url.pathname!=="/partner/dashboard")return null;
      if(!url.searchParams.get("t")&&token)url.searchParams.set("t",token);
      if(url.searchParams.get("t")!==token)return null;
      return url;
    }catch(_error){
      return null;
    }
  }

  async function fetchJson(url,options,timeoutMs){
    var controller="AbortController" in window?new AbortController():null;
    var timer=controller?setTimeout(function(){controller.abort();},timeoutMs):null;
    var opts=Object.assign({},options||{});
    if(controller)opts.signal=controller.signal;

    try{
      var response=await fetch(url,opts);
      var payload=await response.json().catch(function(){return null;});
      return {response:response,payload:payload};
    }finally{
      if(timer)clearTimeout(timer);
    }
  }

  function bindTokenLinks(){
    tokenLinks.forEach(function(link){
      var path=link.getAttribute("data-path")||DASHBOARD_PATH;
      try{
        var url=new URL(path,window.location.origin);
        if(token)url.searchParams.set("t",token);
        link.setAttribute("href",url.pathname+url.search);
      }catch(_error){
        link.setAttribute("href",DASHBOARD_PATH+(token?"?t="+encodeURIComponent(token):""));
      }
    });
  }

  async function verifyAccess(){
    verified=false;
    if(check){
      check.checked=false;
      check.disabled=true;
    }
    syncButton();

    if(!token){
      setStatus("is-error","เปิดจาก Partner Access ส่วนตัว","ใช้ลิงก์เดิมที่ได้รับจาก SĪGIL เพื่ออ่านและยืนยัน Terms");
      setMessage("เมื่อเปิดจาก Partner Access ระบบจะตรวจสิทธิ์ให้โดยอัตโนมัติ","is-error");
      return;
    }

    setStatus("","กำลังตรวจ Partner Access","ใช้เวลาเพียงครู่เดียวครับ");
    setMessage("");

    try{
      var result=await fetchJson(
        WORKER_BASE+"/v1/partner/verify?t="+encodeURIComponent(token),
        {method:"GET",headers:{Accept:"application/json"},cache:"no-store"},
        12000
      );

      if(!result.response.ok||!result.payload||result.payload.ok!==true){
        var errorMessage=result.payload&&result.payload.error&&(result.payload.error.message||result.payload.error.code);
        throw new Error(errorMessage||"Partner Access ต้องตรวจสอบอีกครั้ง");
      }

      verified=true;
      if(check)check.disabled=false;
      setStatus("is-ready","Partner Access พร้อมแล้ว","อ่าน Terms ให้ครบ แล้วติ๊กยืนยันเพื่อเข้าสู่ Partner Dashboard");
      setMessage("");
      syncButton();
    }catch(error){
      verified=false;
      if(check)check.disabled=true;
      setStatus("is-error","ลิงก์นี้ต้องตรวจสอบอีกครั้ง","เปิด Partner Access จากลิงก์ล่าสุดที่ SĪGIL ส่งให้คุณ");
      setMessage(error&&error.name==="AbortError"?"การตรวจสิทธิ์ใช้เวลานานกว่าปกติ ลองเปิดลิงก์นี้อีกครั้งครับ":"Partner Access ยังไม่พร้อมสำหรับการยืนยัน Terms","is-error");
      syncButton();
    }
  }

  async function acceptTerms(){
    if(busy||!verified||!token||!check||!check.checked)return;
    busy=true;
    syncButton();
    setMessage("กำลังบันทึก Terms V4 เข้ากับ Partner Access ของคุณ…");

    try{
      var result=await fetchJson(
        WORKER_BASE+"/v1/partner/accept-terms",
        {
          method:"POST",
          headers:{"Content-Type":"application/json",Accept:"application/json"},
          body:JSON.stringify({
            t:token,
            agreement_version:TERMS_VERSION,
            accepted_at:new Date().toISOString(),
            source_path:window.location.pathname
          })
        },
        15000
      );

      if(!result.response.ok||!result.payload||result.payload.ok!==true){
        var errorMessage=result.payload&&result.payload.error&&(result.payload.error.message||result.payload.error.code);
        throw new Error(errorMessage||"ยังบันทึก Terms ไม่สำเร็จ");
      }

      setMessage("บันทึก Terms แล้ว กำลังเปิด Partner Dashboard","is-ok");
      if(button){
        var label=button.querySelector("span");
        if(label)label.textContent="บันทึก Terms แล้ว";
      }

      var next=safeDashboard(result.payload.dashboard_url)||dashboardFallback();
      window.setTimeout(function(){window.location.assign(next.toString());},450);
    }catch(error){
      busy=false;
      syncButton();
      setMessage(
        error&&error.name==="AbortError"
          ?"ใช้เวลาบันทึกนานกว่าปกติ ลองกดอีกครั้งได้เลยครับ"
          :"ระบบยังบันทึก Terms ไม่สำเร็จ ลองอีกครั้งหรือเปิด Partner Access จากลิงก์ล่าสุด",
        "is-error"
      );
    }
  }

  if(check)check.addEventListener("change",syncButton);
  if(button)button.addEventListener("click",acceptTerms);

  bindTokenLinks();
  verifyAccess();

  requestAnimationFrame(function(){root.classList.add("is-ready");});
})();

/* V7 progressive visual enhancement. Does not read or submit Partner credentials. */
(function () {
  'use strict';
  const root = document.getElementById('sigil-partner-terms-v6');
  if (!root || root.dataset.visualInit === '7') return;
  root.dataset.visualInit = '7';
  const q = selector => root.querySelector(selector);
  const qa = selector => Array.from(root.querySelectorAll(selector));
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const chapterMap = [
    { id: 'top', label: 'เริ่มต้น' },
    { id: 'partner-types', label: '3 รูปแบบพาร์ทเนอร์', children: [
      { id: 'bridge', label: 'Bridge · แนะนำ Model' },
      { id: 'co-partner', label: 'Co-Partner · ดูแล Model' },
      { id: 'profit-share', label: 'Profit Share · ร่วมโปรเจกต์' }
    ] },
    { id: 'bridge', label: 'Bridge' },
    { id: 'co-partner', label: 'Co-Partner' },
    { id: 'profit-share', label: 'Profit Share' },
    { id: 'partner-privacy', label: 'สิทธิ์ข้อมูลส่วนตัว' },
    { id: 'dashboard', label: 'Partner Dashboard' },
    { id: 'agreement', label: 'ข้อตกลงและการยืนยัน', children: [
      { id: 'terms-completion', label: 'งานเสร็จและชำระครบ' },
      { id: 'terms-referral', label: 'ใครแนะนำใคร' },
      { id: 'terms-project', label: 'ข้อตกลงเฉพาะงาน' },
      { id: 'terms-privacy', label: 'ข้อมูลส่วนตัวเป็นสิทธิ์ของ Partner' },
      { id: 'terms-earnings', label: 'สรุปรายได้' },
      { id: 'partner-acceptance', label: 'ยืนยันข้อตกลง Partner' }
    ] }
  ];
  const chapters = chapterMap.map(item => ({ ...item, node: q('#' + item.id) })).filter(item => item.node);
  const sheet = q('[data-chapter-sheet]');
  const menu = q('[data-chapter-menu]');
  const dock = q('[data-chapter-dock]');
  const list = q('[data-chapter-list]');
  const title = q('[data-chapter-title]');
  const back = q('[data-chapter-back]');
  const previous = q('[data-chapter-prev]');
  const next = q('[data-chapter-next]');
  let current = 0;
  let frame = 0;
  let closeTimer = 0;
  let parentScroll = 0;
  let activeBranch = null;
  let lastFocus = null;
  let previousOverflow = '';
  let scrollContainer = null;

  function gotoChapter(id) {
    const target = q('#' + id);
    if (!target) return;
    const url = new URL(window.location.href);
    url.hash = id;
    if (window.location.hash !== url.hash) window.history.pushState(null, '', url);
    target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
    target.scrollIntoView({ behavior: motion.matches ? 'auto' : 'smooth', block: 'start' });
  }

  function updateReading() {
    frame = 0;
    const offset = (q('.pt6-nav')?.getBoundingClientRect().height || 72) + (q('.pt6-branch')?.getBoundingClientRect().height || 62) + 40;
    let index = 0;
    chapters.forEach((item, i) => { if (item.node.getBoundingClientRect().top <= offset) index = i; });
    current = index;
    const label = q('[data-chapter-current]');
    const count = q('[data-chapter-count]');
    if (label) label.textContent = chapters[index].label;
    if (count) count.textContent = String(index + 1).padStart(2, '0') + ' / ' + String(chapters.length).padStart(2, '0');
    if (previous) previous.disabled = index === 0;
    if (next) next.disabled = index === chapters.length - 1;
    qa('[data-branch-link]').forEach(link => {
      const active = link.getAttribute('href') === '#' + chapters[index].id;
      link.classList.toggle('is-active', active);
      if (active) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
    const bounds = root.getBoundingClientRect();
    const distance = Math.max(1, bounds.height - window.innerHeight);
    const progress = Math.min(1, Math.max(0, -bounds.top / distance));
    root.style.setProperty('--read-progress', String(progress));
  }
  function requestReading() { if (!frame) frame = window.requestAnimationFrame(updateReading); }

  function renderList(items, returning) {
    list.replaceChildren();
    const layer = document.createElement('div');
    layer.className = 'pt6-sheet-layer' + (returning ? ' is-returning' : '');
    items.forEach((item, index) => {
      const row = document.createElement('div');
      row.className = 'pt6-sheet-row';
      const link = document.createElement('a');
      link.href = '#' + item.id;
      const number = document.createElement('span');
      number.textContent = String(index + 1).padStart(2, '0');
      number.setAttribute('aria-hidden', 'true');
      link.append(number, document.createTextNode(item.label));
      if (item.id === chapters[current].id) link.setAttribute('aria-current', 'location');
      row.append(link);
      if (item.children) {
        const branch = document.createElement('button');
        branch.type = 'button';
        branch.textContent = '›';
        branch.setAttribute('aria-label', 'หัวข้อย่อย: ' + item.label);
        branch.addEventListener('click', function () {
          parentScroll = list.scrollTop;
          activeBranch = item;
          title.textContent = item.label;
          back.hidden = false;
          renderList(item.children, false);
          list.scrollTop = 0;
          back.focus();
        });
        row.append(branch);
      }
      layer.append(row);
    });
    list.append(layer);
  }

  function finishClose(returnFocus) {
    window.clearTimeout(closeTimer);
    sheet.classList.remove('is-closing');
    if (sheet.open) sheet.close();
    if (scrollContainer) scrollContainer.style.overflow = previousOverflow;
    scrollContainer = null;
    menu.setAttribute('aria-expanded', 'false');
    if (returnFocus && lastFocus?.isConnected) lastFocus.focus({ preventScroll: true });
  }
  function closeSheet(returnFocus = true, immediate = false) {
    if (!sheet.open) return;
    if (motion.matches || immediate) { finishClose(returnFocus); return; }
    sheet.classList.add('is-closing');
    window.clearTimeout(closeTimer);
    closeTimer = window.setTimeout(() => finishClose(returnFocus), 280);
  }

  if (sheet && menu && list && typeof sheet.showModal === 'function') {
    dock.hidden = false;
    menu.addEventListener('click', function () {
      if (sheet.open) return;
      activeBranch = null;
      title.textContent = 'เลือกหัวข้อที่อยากอ่าน';
      back.hidden = true;
      lastFocus = menu;
      renderList(chapterMap, false);
      sheet.showModal();
      // Lock only while the native modal is open; restore the prior value on close.
      scrollContainer = document.scrollingElement;
      if (scrollContainer) { previousOverflow = scrollContainer.style.overflow; scrollContainer.style.overflow = 'hidden'; }
      menu.setAttribute('aria-expanded', 'true');
      q('[data-chapter-close]').focus();
    });
    q('[data-chapter-close]').addEventListener('click', () => closeSheet());
    sheet.addEventListener('cancel', event => { event.preventDefault(); closeSheet(); });
    sheet.addEventListener('close', function () {
      if (scrollContainer) { scrollContainer.style.overflow = previousOverflow; scrollContainer = null; }
      menu.setAttribute('aria-expanded', 'false');
    });
    sheet.addEventListener('click', event => {
      if (event.target !== sheet) return;
      const b = sheet.getBoundingClientRect();
      if (event.clientX < b.left || event.clientX > b.right || event.clientY < b.top || event.clientY > b.bottom) closeSheet();
    });
    back.addEventListener('click', function () {
      const label = activeBranch?.label;
      activeBranch = null;
      title.textContent = 'เลือกหัวข้อที่อยากอ่าน';
      back.hidden = true;
      renderList(chapterMap, true);
      list.scrollTop = parentScroll;
      const trigger = Array.from(list.querySelectorAll('button')).find(b => b.getAttribute('aria-label') === 'หัวข้อย่อย: ' + label);
      (trigger || q('[data-chapter-close]')).focus();
    });
    let startY = null;
    const handle = q('[data-sheet-swipe]');
    handle.addEventListener('touchstart', e => { startY = e.touches[0]?.clientY ?? null; }, { passive: true });
    handle.addEventListener('touchend', e => {
      if (startY !== null && (e.changedTouches[0]?.clientY || 0) - startY > 65) closeSheet();
      startY = null;
    }, { passive: true });
    previous.addEventListener('click', () => gotoChapter(chapters[Math.max(0, current - 1)].id));
    next.addEventListener('click', () => gotoChapter(chapters[Math.min(chapters.length - 1, current + 1)].id));
  }

  root.addEventListener('click', function (event) {
    const link = event.target.closest('a[href^="#"]');
    if (!link || !root.contains(link) || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const id = link.getAttribute('href').slice(1);
    if (!id || !q('#' + id)) return;
    event.preventDefault();
    // Keep Webflow's document-level smooth-scroll handler from overriding the sticky-header offset.
    event.stopPropagation();
    if (sheet?.open) closeSheet(false, true);
    gotoChapter(id);
  });
  window.addEventListener('popstate', () => { if (sheet?.open) closeSheet(false, true); requestReading(); });
  window.addEventListener('scroll', requestReading, { passive: true });
  window.addEventListener('resize', requestReading, { passive: true });
  updateReading();

  // Text is visible by default. Hide it for reveals only after observer setup succeeds.
  const reveals = qa('.pt6-reveal');
  if (!motion.matches && 'IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) { entry.target.classList.add('is-visible'); observer.unobserve(entry.target); }
      });
    }, { threshold: 0.04, rootMargin: '0px 0px 30px 0px' });
    reveals.forEach(node => {
      if (node.getBoundingClientRect().top < window.innerHeight) node.classList.add('is-visible');
      else observer.observe(node);
    });
    root.classList.add('is-reveal-ready');
    motion.addEventListener('change', event => {
      if (event.matches) { observer.disconnect(); root.classList.remove('is-reveal-ready'); }
    });
  }
  if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
    qa('[data-spotlight]').forEach(card => {
      let pointerFrame = 0;
      let x = 0;
      let y = 0;
      card.addEventListener('pointermove', event => {
        if (motion.matches) return;
        const box = card.getBoundingClientRect();
        x = event.clientX - box.left; y = event.clientY - box.top;
        if (!pointerFrame) pointerFrame = window.requestAnimationFrame(() => {
          card.style.setProperty('--light-x', x + 'px'); card.style.setProperty('--light-y', y + 'px'); pointerFrame = 0;
        });
      }, { passive: true });
    });
  }
})();

(function () {
  // Rate comparison card: collapsed tap-to-open rows on phones, all open on desktop.
  var rows = document.querySelectorAll('#sigil-partner-terms-v6 .pt6-compare-row');
  if (!rows.length || !window.matchMedia) return;
  var narrow = window.matchMedia('(max-width: 759px)');
  function sync() { rows.forEach(function (row) { row.open = !narrow.matches; }); }
  sync();
  if (narrow.addEventListener) narrow.addEventListener('change', sync);
})();
