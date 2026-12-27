export const CREATE_JOB_WORKER_PATH = "/internal/admin/jobs/create-job";

export function isCreateJobWorkerPageRequest(path, method = "GET") {
  return (method === "GET" || method === "HEAD") &&
    String(path || "").replace(/\/+$/g, "") === CREATE_JOB_WORKER_PATH;
}

/** Search discovery is separate from an affirmative availability decision. */
export function modelAvailabilityLabel(model = {}) {
  if (model.availability_state === "unavailable") return "ระบุว่าไม่พร้อมตามข้อมูล API";
  if (model.availability_state === "available" || model.available === true) return "พร้อมตามข้อมูล API";
  return "ยังไม่ยืนยันความพร้อม ต้องตรวจวันเวลาที่ตกลง";
}

/** Preserve the signed token while opening the published MMD Payment Mini App. */
export function paymentMiniAppUrl(value) {
  const paymentLiffUrl = "https://miniapp.line.me/2010830159-0n1O3ANK";
  const paymentHosts = new Set(["mmdbkk.com", "www.mmdbkk.com", "sigil.mmdbkk.com"]);
  if (!value) return null;
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" || !paymentHosts.has(url.hostname) ||
      url.username || url.password || url.hash || url.pathname !== "/sigil/pay"
    ) return null;
    if ([...url.searchParams.keys()].some((key) => key !== "t") || [...url.searchParams].length !== 1) return null;
    const token = url.searchParams.get("t") || "";
    if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) return null;
    const miniApp = new URL(paymentLiffUrl);
    miniApp.searchParams.set("t", token);
    return miniApp.toString();
  } catch {
    return null;
  }
}

/** Primary web link for the same signed customer token: the payment confirmation page. */
export function paymentConfirmationUrl(value) {
  const hosts = ["mmdbkk.com", "www.mmdbkk.com", "sigil.mmdbkk.com"];
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || hosts.indexOf(url.hostname) < 0 || url.username || url.password || url.hash || url.pathname !== "/sigil/pay") return null;
    if (Array.from(url.searchParams.keys()).some(function (key) { return key !== "t"; }) || Array.from(url.searchParams).length !== 1) return null;
    const token = url.searchParams.get("t") || "";
    if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) return null;
    const out = new URL("https://www.mmdbkk.com/sigil/confirm/payment-confirmation");
    out.searchParams.set("t", token);
    return out.toString();
  } catch (error) {
    return null;
  }
}

const PAGE = `<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>สร้างงาน | MMD</title>
<style>
:root{font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;color:#29251f;background:#f8f6f2;--orange:#d98238;--line:#e3ddd5;--muted:#716b65;--soft:#fff;--green:#286c39;--red:#9f2e1e}*{box-sizing:border-box}body{margin:0;background:#f8f6f2}.wrap{max-width:920px;margin:0 auto;padding:28px 18px 60px}h1{font-size:28px;margin:0 0 4px}.sub,.hint{color:var(--muted);font-size:14px}.progress{display:grid;grid-template-columns:repeat(6,minmax(70px,1fr));gap:7px;margin:22px 0 16px}.progress button{padding:9px 7px;border:1px solid var(--line);border-radius:10px;background:#fff;color:var(--muted);font:inherit;font-size:12px;text-align:left;cursor:default}.progress button.active{border-color:var(--orange);background:#fff1e3;color:#68401e;font-weight:700}.progress button.done{color:var(--green)}.card{border:1px solid var(--line);border-radius:16px;padding:22px;margin:14px 0;background:#fff;box-shadow:0 2px 8px #29251f08}.card h2{margin:0 0 6px;font-size:21px}.section-intro{margin:0 0 18px;color:var(--muted);font-size:14px}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.full{grid-column:1/-1}label{font-size:14px;font-weight:650;display:block;margin:0 0 6px}input,select,textarea{font:inherit;width:100%;padding:11px 12px;border:1px solid #d8d1ca;border-radius:9px;background:white;color:inherit}input:focus,select:focus,textarea:focus{outline:2px solid #df965b;outline-offset:1px}textarea{min-height:88px;resize:vertical}.results{display:grid;gap:9px;margin-top:12px}.result{border:1px solid var(--line);border-radius:12px;padding:11px 13px;display:flex;gap:12px;align-items:center;text-align:left;background:white;cursor:pointer;width:100%;color:inherit}.result:hover,.result.sel{border-color:var(--orange);background:#fff9f4}.result>img.main{width:72px;height:72px;flex:0 0 72px;border-radius:50%;object-fit:cover;background:#eee}.thumbs{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.thumbs img{width:44px;height:44px;flex:0 0 44px;border-radius:9px;object-fit:cover;background:#eee;border:2px solid transparent;cursor:pointer}.thumbs img.cur{border-color:var(--orange)}.result-copy{min-width:0}.result-title{font-weight:750}.result-meta{font-size:13px;color:var(--muted);overflow-wrap:anywhere}.pill{display:inline-block;margin:2px 5px 0 0;padding:2px 7px;border:1px solid var(--line);border-radius:99px;font-size:11px;color:#685542}.actions{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.searchrow{display:flex;gap:9px;align-items:center}.searchrow input{flex:1}.btn{border:0;border-radius:9px;padding:11px 16px;background:var(--orange);color:#fff;font-weight:700;cursor:pointer;font:inherit}.btn:disabled{opacity:.5;cursor:not-allowed}.btn.secondary{background:#fff4ea;color:#79491f;border:1px solid #f1d7c1}.btn.tertiary{background:#fff;color:#514b45;border:1px solid var(--line)}.notice{padding:12px;border-radius:10px;background:#f5f2ed;white-space:pre-wrap}.error{background:#fff0ed;color:var(--red)}.ok{background:#eff8ef;color:var(--green)}.hide{display:none!important}.check{display:flex;gap:9px;align-items:flex-start;font-weight:500}.check input{width:auto;margin-top:6px}.choice-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.choice{display:flex;gap:10px;align-items:flex-start;padding:13px;border:1px solid var(--line);border-radius:12px;cursor:pointer}.choice:has(input:checked){border-color:var(--orange);background:#fff9f4}.choice input{width:auto;margin-top:5px}.choice b{display:block}.step-actions{display:flex;justify-content:space-between;gap:12px;margin-top:22px}.callout{padding:12px 14px;border-radius:10px;background:#f6f3ef;color:#59534c;font-size:14px}.more{margin-top:12px;border:1px solid var(--line);border-radius:11px;padding:0 13px}.more summary{cursor:pointer;padding:12px 0;font-weight:650;font-size:14px}.more[open]{padding-bottom:13px}
.price-row{padding:12px;border:1px solid var(--line);border-radius:11px;margin-top:10px}.summary{display:grid;gap:9px}.summary-row{display:grid;grid-template-columns:170px 1fr;gap:12px;padding:9px 0;border-bottom:1px solid #eee8e1}.summary-row b{color:#6b6258}.photo-fallback{width:72px;height:72px;flex:0 0 72px;border-radius:50%;display:grid;place-items:center;background:#f0ece7;color:#80776d;font-size:22px}.payment-url{min-height:64px;margin:8px 0;font-size:12px;line-height:1.4;overflow-wrap:anywhere}.total{font-size:19px;font-weight:800}.substep{font-size:12px;color:var(--muted);margin-top:4px}@media(max-width:700px){.progress{grid-template-columns:repeat(3,minmax(0,1fr))}.grid,.choice-grid{grid-template-columns:1fr}.full{grid-column:auto}.wrap{padding:19px 12px 44px}.card{padding:16px}.summary-row{grid-template-columns:1fr;gap:1px}.step-actions .btn{flex:1}}
</style><body><main class="wrap"><h1>สร้างงาน</h1><div class="sub">กรอกตามลำดับ ระบบค้นหาและสร้างผ่านข้อมูลหลักชุดเดิม</div>
<section class="card step" data-step="0">
<h2>เลือกประเภทงาน</h2>
<p class="section-intro">เลือก Public หรือ Private ก่อนค้นหาโมเดล</p>
<label for="initialVisibility">ประเภทงาน</label><select id="initialVisibility"><option value="">เลือก Public / Private</option><option value="public">Public</option><option value="private">Private</option></select>
<div id="initialDiscovery" class="hide">
<h2 style="margin-top:18px">ค้นหาโมเดลก่อนกำหนดงาน</h2>
<p class="section-intro">ตรวจชื่อ รหัส และรูปจากทะเบียนก่อน ระบบจะตรวจว่าใช้กับงานนี้ได้อีกครั้งหลังเลือกลูกค้า</p>
<div id="initialPrivateScope" class="hide"><label for="initialFolder">โฟลเดอร์ Private</label><select id="initialFolder"><option value="standard">Standard</option><option value="premium">Premium</option><option value="exclusive">Exclusive</option></select><label for="initialLane">Lane Private</label><select id="initialLane"><option value="gay">Gay</option><option value="straight">Straight</option></select></div><label for="initialModelQuery">ชื่อหรือรหัสโมเดล</label>
<div class="searchrow"><input id="initialModelQuery" autocomplete="off"><button class="btn secondary" id="initialModelSearch">ค้นหา</button></div>
<div id="initialModelResults" class="results" aria-live="polite"></div>
<div id="initialModelSources" class="results" aria-live="polite"></div>
<button class="btn" id="initialModelNext" disabled>ต่อไป: เลือกลูกค้า</button>
</div></section>
<nav class="progress" aria-label="ขั้นตอนสร้างงาน"><button class="active" data-progress="1">1 · ลูกค้า</button><button data-progress="2">2 · ประเภทงาน</button><button data-progress="3">3 · นายแบบ</button><button data-progress="4">4 · วันและสถานที่</button><button data-progress="5">5 · ราคา</button><button data-progress="7">6 · ตรวจทาน</button></nav>
<section class="card step hide" data-step="1"><h2>1. เลือกลูกค้า</h2><p class="section-intro">ค้นด้วยชื่อปัจจุบัน ชื่อเดิม (Per Rename) หรือข้อมูลติดต่อ แล้วตรวจรูปและต้นทางก่อนเลือก</p><label for="cq">ชื่อ / Per Rename / LINE / เบอร์ / Email / Client ID</label><div class="searchrow"><input id="cq" placeholder="พิมพ์ชื่อลูกค้าหรือข้อมูลติดต่อ" autocomplete="off"><button class="btn secondary" id="cs">ค้นหาลูกค้า</button></div><div id="clients" class="results"></div><div id="clientPicked" class="hint" aria-live="polite"></div><div class="step-actions"><span></span><button class="btn" id="next1" disabled>ต่อไป: ประเภทงาน</button></div></section>
<section class="card step hide" data-step="2"><h2>2. กำหนดขอบเขตงาน</h2><p class="section-intro">เลือกประเภทและสิทธิ์ก่อนค้นหาโมเดล เพื่อให้ผลค้นหาตรงกับงานนี้</p><div class="choice-grid"><label class="choice"><input type="radio" name="visibility" value="private"><span><b>Private</b><span class="hint">ตรวจสิทธิ์ลูกค้าและโฟลเดอร์ก่อนสร้าง</span></span></label><label class="choice"><input type="radio" name="visibility" value="public"><span><b>Public</b><span class="hint">งานสาธารณะ เลือกหมวดงานและข้อมูล brief</span></span></label></div>
<div id="privateScope" class="grid hide" style="margin-top:16px"><div><label for="ptype">ประเภท Private</label><select id="ptype"><option value="">เลือก PN หรือ VIP</option><option value="pn">PN</option><option value="vip">VIP</option></select></div><div><label for="folder">โฟลเดอร์สิทธิ์</label><select id="folder"><option value="">เลือกโฟลเดอร์</option><option value="standard">Standard</option><option value="premium">Premium</option><option value="exclusive">Exclusive</option></select></div><div class="full"><label for="orientation">Lane ลูกค้า</label><select id="orientation"><option value="">เลือก Lane</option><option value="straight">Straight</option><option value="gay">Gay</option></select><span class="hint">ใช้กรองโมเดลที่รับงานใน Lane นี้</span></div></div>
<div id="publicScope" class="grid hide" style="margin-top:16px"><div><button id="showBookings" type="button">แสดงคำขอ Public ของลูกค้า</button><select id="bookingOptions" aria-label="คำขอ Public ของลูกค้า"><option value="">เลือกคำขอ</option></select><label for="bookingRef">เลือกคำขอ Public ด้วยรหัสคำขอเต็ม</label><input id="bookingRef"><button type="button" id="loadBooking">อ่านคำขอ</button><p id="bookingSummary" role="status"></p><label for="publicFormat">หมวดงาน Public</label><select id="publicFormat"><option value="">เลือกหมวดงาน</option><option value="dining">Dining</option><option value="event">Event</option><option value="party">Party</option><option value="travel">Travel</option><option value="guest_care">Guest care</option><option value="social_appearance">Social appearance</option><option value="brand_guest">Brand guest</option><option value="city_companion">City companion</option><option value="other">อื่น ๆ</option></select></div><div><label for="publicFolder">ชุดงานโมเดล</label><select id="publicFolder"><option value="">เลือกชุดงาน</option><option value="travel">Travel</option><option value="extreme">Extreme</option></select></div><div class="full"><label for="publicLane">Lane ลูกค้า (ถ้าต้องการกรอง)</label><select id="publicLane"><option value="">ไม่ระบุ</option><option value="straight">Straight</option><option value="gay">Gay</option></select></div></div>
<div id="addons" class="hide" style="margin-top:18px"><label>บริการเสริม (เลือกเฉพาะที่ตกลงแล้ว)</label><div class="choice-grid"><label class="choice"><input type="checkbox" data-addon value="mk"><span><b>MK</b><span class="hint">เรทจะกรอกในขั้นราคา</span></span></label><label class="choice"><input type="checkbox" data-addon value="burn"><span><b>BURN</b><span class="hint">เรทจะกรอกในขั้นราคา</span></span></label><label class="choice"><input type="checkbox" data-addon value="live"><span><b>LIVE</b><span class="hint">เรทจะกรอกในขั้นราคา</span></span></label><label class="choice"><input type="checkbox" data-addon value="group"><span><b>GROUP</b><span class="hint">เรทจะกรอกในขั้นราคา</span></span></label><label class="choice"><input type="checkbox" data-addon value="gg"><span><b>GG</b><span class="hint">เรทจะกรอกในขั้นราคา</span></span></label><label class="choice"><input type="checkbox" data-addon value="pk"><span><b>PK</b><span class="hint">เรทจะกรอกในขั้นราคา</span></span></label><label class="choice"><input type="checkbox" data-addon value="other"><span>Other</span></label></div><div id="otherFields" hidden><label for="otherName">ชื่อบริการ Other *</label><input id="otherName" maxlength="40"></div></div><div id="scopeNotice" class="notice hide" style="margin-top:14px"></div>
<div class="step-actions"><button class="btn tertiary" data-back="1">ย้อนกลับ</button><button class="btn" id="next2">ต่อไป: ค้นหาโมเดล</button></div></section>
<section class="card step hide" data-step="3"><h2>3. เลือกนายแบบ</h2><p class="section-intro">ผลค้นหาขึ้นหลังเลือกลูกค้าและขอบเขตงานแล้ว ตรวจรูป ชื่อ/รหัส และแหล่งข้อมูลก่อนเลือก</p><label for="mq">ค้นหาชื่อนายแบบหรือ Model ID</label><div class="searchrow"><input id="mq" placeholder="พิมพ์ชื่อ เช่น Ice T" autocomplete="off"><button class="btn secondary" id="ms">ค้นหาโมเดล</button></div><div id="models" class="results"></div><div id="modelPicked" class="hint" aria-live="polite"></div><div class="step-actions"><button class="btn tertiary" data-back="2">ย้อนกลับ</button><button class="btn" id="next3" disabled>ต่อไป: วันและสถานที่</button></div></section>
<section class="card step hide" data-step="4"><h2>4. วัน เวลา และสถานที่</h2><p class="section-intro">กรอกเฉพาะกำหนดการและจุดให้บริการ เวลาสิ้นสุดคำนวณจากเวลาเริ่มและระยะเวลา</p><div class="grid"><div><label for="date">วันที่ให้บริการ *</label><input id="date" type="date"></div><div><label for="time">เวลาเริ่ม *</label><input id="time" type="time"></div><div><label for="duration">ระยะเวลา *</label><select id="duration"><option value="">เลือกระยะเวลา</option><option value="90">1 ชม. 30 นาที</option><option value="120">2 ชั่วโมง</option><option value="150">2 ชม. 30 นาที</option><option value="180">3 ชั่วโมง</option><option value="240">4 ชั่วโมง</option><option value="270">4 ชม. 30 นาที</option><option value="300">5 ชั่วโมง</option><option value="360">6 ชั่วโมง</option></select></div><div><label for="location">สถานที่ *</label><input id="location" placeholder="โรงแรม / สถานที่"></div><div class="full"><label for="map">Google Maps (ไม่บังคับ)</label><input id="map" type="url" placeholder="https://maps.google.com/..."></div><div class="full"><label for="meeting">จุดนัดพบ (ไม่บังคับ)</label><input id="meeting" placeholder="เช่น ล็อบบี้ หรือเลขห้อง"></div>
<div id="publicBrief" class="full hide"><div class="callout" style="margin-bottom:12px">ข้อมูลงาน Public ที่ระบบต้องใช้</div><label for="duties">หน้าที่ / รายละเอียดงาน Public *</label><textarea id="duties" placeholder="ระบุงานที่ต้องทำ"></textarea><div class="grid" style="margin-top:12px"><div><label for="customerCount">จำนวนลูกค้า *</label><input id="customerCount" type="number" min="1" step="1"></div><div><label for="careCount">จำนวนผู้รับการดูแล (ถ้าไม่มีใส่ 0)</label><input id="careCount" type="number" min="0" step="1" value="0"></div></div></div></div><div id="scheduleNotice" class="notice hide" style="margin-top:14px"></div><div class="step-actions"><button class="btn tertiary" data-back="3">ย้อนกลับ</button><button class="btn" id="next4">ต่อไป: ราคา</button></div></section>
<section class="card step hide" data-step="5"><h2>5. ราคา</h2><p class="section-intro">กรอกเรทตามที่ตกลงกันจริง ช่องที่ไม่เกี่ยวข้องจะไม่ถูกส่งเป็นยอดศูนย์แทนการตัดสินใจ</p><div class="grid"><div class="full"><label for="modelWorkLane">รูปแบบค่าตอบแทนโมเดล *</label><select id="modelWorkLane" required><option value="">เลือกรูปแบบค่าตอบแทน</option><option value="public_model">Public Money · เงื่อนไขงาน Public</option><option value="private_model">Private Money · ราคาเฉพาะงาน</option></select><p class="hint">เลือกตามข้อตกลงของงาน แยกจากการเปิดเผยโปรไฟล์และความลับของงาน</p></div><div><label for="amount">ยอดบริการลูกค้า (บาท) *</label><input id="amount" type="number" min="1" step="1" placeholder="กรอกยอดที่ตกลง"><p class="hint" id="minHint" hidden>Public เริ่มที่ ฿4,000 ก่อนลด ไม่รวมค่าเดินทาง · อย่างน้อย 3 ชั่วโมง</p></div><div><label for="payout">Standard Rate โมเดล (บาท)</label><input id="payout" type="number" min="1" step="1" placeholder="ไม่บังคับ เว้นแต่เลือกบริการเสริม"></div><details class="more full"><summary>ปรับเรทโมเดล</summary><div class="grid"><div><label for="modelAdjustType">ปรับเรทโมเดล (+/−)</label><select id="modelAdjustType"><option value="amount">จำนวนเงิน (บาท)</option><option value="percent">เปอร์เซ็นต์ของ Standard Rate</option></select></div><div><label for="modelAdjustValue">ยอดปรับ (+ เพิ่ม / − ลด)</label><input id="modelAdjustValue" type="number" step="1" value="0"></div><div class="full"><label for="modelAdjustReason">เหตุผลปรับเรทโมเดล</label><input id="modelAdjustReason" maxlength="200" placeholder="จำเป็นเมื่อปรับเรท"></div></div></details><details class="more full"><summary>ค่าเดินทางและมัดจำ</summary><label class="check"><input id="travelEnabled" type="checkbox"><span><b>มีค่าเดินทางเพิ่ม</b><br><span class="hint">ติ๊กเมื่อมีค่าเดินทางเพิ่มเติมที่ตกลงกับลูกค้า (เช่น สถานที่ไกลเกิน 25 กม. จากสยามสแควร์ กรุงเทพ) แล้วกรอกยอดที่ตกลงในช่องด้านล่าง</span></span></label><div id="travelField" class="hide" style="margin-top:10px"><label for="travel">ค่าเดินทางเพิ่ม (บาท) *</label><input id="travel" type="number" min="0" step="1" placeholder="กรอกยอดค่าเดินทาง"></div>
<div style="margin-top:14px"><label for="depositRate">มัดจำสำหรับ Private Model (%)</label><select id="depositRate"><option value="20">20%</option><option value="25">25%</option><option value="30" selected>30%</option><option value="35">35%</option><option value="40">40%</option></select><p class="hint">หมายเหตุ: เฉพาะงาน Private Model คิดมัดจำจากยอดบริการหลังลด ไม่รวมค่าเดินทาง เลือกได้ 20–40% ทีละ 5% และปัดขึ้นทีละ ฿500 โดยไม่เกินยอดบริการสุทธิ</p><output id="privateDepositPreview"></output></div></details></div>
<div id="curatedTerms" class="full" hidden>
  <p id="publicDepositLabel">มัดจำ Public</p>
  <div role="radiogroup" aria-labelledby="publicDepositLabel" style="display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px">
    ${[0,10,20,30,50].map(p=>'<button type="button" role="radio" aria-checked="'+(p===20)+'" data-public-deposit="'+p+'" class="btn '+(p===20?'':'tertiary')+'" style="padding:11px 3px">'+p+'%</button>').join('')}
  </div>
  <label for="curatedDeposit" style="margin-top:12px">หรือระบุยอดมัดจำ (บาท)</label>
  <input id="curatedDeposit" type="number" inputmode="numeric" min="500" step="1" aria-describedby="publicDepositHelp publicDepositError">
  <p id="publicDepositError" role="alert" style="color:var(--red)"></p>
  <output id="publicDepositPreview"></output>
  <label for="curatedBalanceDue">กำหนดเก็บยอดที่เหลือ</label>
  <select id="curatedBalanceDue"><option value="">เลือกเวลาชำระยอดคงเหลือ</option><option value="before_start">ชำระก่อนเจอโมเดล</option><option value="after_work">ชำระหลังเจอโมเดล</option></select>
  <p id="publicDepositHelp" class="hint">คิดจากราคาหลังลดรวมค่าเดินทาง ไม่ปัดขึ้นทีละ 500 บาท · มัดจำขั้นต่ำ 500 บาท หรือเลือก 0%</p>
</div>
<div id="addonRates" class="full" style="margin-top:16px"></div><details class="more"><summary>ส่วนลด</summary><label for="discType">ส่วนลด</label><select id="discType"><option value="">ไม่มีส่วนลด</option><option value="percent">ลดเป็น % (5, 10, 15, 20, 25)</option><option value="amount">ลดเป็นบาท (ทีละ 500 ไม่เกิน 25%)</option><option value="manual">กรอกยอดลดเป็นบาทเอง</option></select><div id="discFields" class="grid hide" style="margin-top:10px"><div><label for="discValue">ขนาดส่วนลด *</label><select id="discValue"></select></div><div id="discManualWrap" hidden><label for="discManual">ยอดลดที่ตกลง (บาท) *</label><input id="discManual" type="number" inputmode="numeric" min="1" step="1"><small id="discManualLimit"></small></div><div><label for="discKind">เหตุผลส่วนลด *</label><select id="discKind"><option value="">เลือกเหตุผล</option><option value="coupon">คูปอง</option><option value="discount">ส่วนลด</option><option value="promotion">โปรโมชั่น (MMD กับโมเดลออกคนละครึ่ง)</option><option value="special_price">ราคาพิเศษ (Special price)</option></select></div><div id="discReasonWrap" class="full hide"><label for="discReason">รายละเอียดเหตุผล *</label><input id="discReason" maxlength="120" placeholder="ระบุคูปอง ส่วนลด โปรโมชัน หรือราคาพิเศษ"></div></div><div id="discPreview" class="notice hide" style="margin-top:10px"></div></details><p class="hint">ลูกค้าเลือกวิธีชำระเงินเองในหน้าชำระเงิน</p><details class="more"><summary>หมายเหตุถึงโมเดล / ทีม (ไม่บังคับ)</summary><div class="grid"><div class="full"><label for="brief">คำแนะนำถึงโมเดล (ไม่บังคับ)</label><textarea id="brief" placeholder="รายละเอียดการทำงานที่โมเดลควรทราบ"></textarea></div><div class="full"><label for="note">บันทึกภายในทีม (ไม่บังคับ)</label><textarea id="note" placeholder="ข้อมูลสำหรับทีม MMD เท่านั้น"></textarea></div></div></details><div id="priceNotice" class="notice hide" style="margin-top:14px"></div><div class="step-actions"><button class="btn tertiary" data-back="4">ย้อนกลับ</button><button class="btn" id="next5">ต่อไป: ตรวจทาน</button></div></section>
<section class="card step hide" data-step="7"><h2>6. ตรวจทานก่อนสร้าง</h2><p class="section-intro">ตรวจชื่อบุคคล ขอบเขต สิทธิ์ วันเวลา และราคาอีกครั้ง การกดสร้างจะส่งคำขอจริงหนึ่งครั้ง</p><div id="review" class="summary"></div><div id="creationNext" class="callout" style="margin-top:16px"></div><div class="step-actions"><button class="btn tertiary" data-back="5">ย้อนกลับไปแก้ไข</button><button class="btn secondary" id="recheck" type="button">ตรวจสิทธิ์และงานเดิมอีกครั้ง</button><button class="btn" id="create" disabled>สร้างงาน</button></div><div id="notice" class="notice hide" role="status" aria-live="polite" style="margin-top:14px"></div><div id="grantBox" class="hide" style="margin-top:14px"><div class="callout">ระบบแจ้งว่าไม่พบสิทธิ์ Member ที่เชื่อมกับลูกค้า งานยังไม่ถูกสร้าง เจ้าของสามารถอนุมัติสิทธิ์เฉพาะงานนี้ได้ โดยไม่เปลี่ยนสิทธิ์สมาชิกถาวร</div><label class="check" style="margin-top:10px"><input id="grantConfirm" type="checkbox"> <span>ฉันอนุมัติสิทธิ์เฉพาะงานนี้</span></label><button class="btn secondary" id="grant" disabled>อนุมัติเฉพาะงานนี้</button><div id="grantResult" class="hint"></div></div></section>
</main><script>
(()=>{${paymentMiniAppUrl.toString()};${paymentConfirmationUrl.toString()};${modelAvailabilityLabel.toString()};const $=id=>document.getElementById(id);let client=null,model=null;const selectedAddons=()=>Array.from(document.querySelectorAll('[data-addon]:checked')).map(n=>n.value);const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(path,opts={}){const r=await fetch(path,{...opts,credentials:'include',cache:'no-store',headers:{'content-type':'application/json',...(opts.headers||{})}});let d;try{d=await r.json()}catch{d={}}if(!r.ok||d.ok===false){const e=new Error(d&&d.error&&d.error.message||d.message||d.error||JSON.stringify(d)||('HTTP '+r.status));e.code=d.code||d.error&&d.error.code||d.error;e.body=d;e.status=r.status;throw e}return d}
function sourceText(x,kind){const raw=kind==='client'?(x.lineage_source||x.source||x.source_kind):(x.source_kind==='partner'?(x.partner_name?'Partner · '+x.partner_name:'Partner'):x.source_kind==='direct'?'MMD inventory':x.source||x.source_kind);if(!raw)return 'API ไม่ระบุต้นทาง';const value=String(raw);if(/drive/i.test(value))return 'Google Drive';if(kind==='client'&&/per_rename/i.test(value))return 'LINE OFC · Per Rename';if(kind==='client'&&/canonical_client/i.test(value))return 'ข้อมูลลูกค้าหลัก';if(/canonical_inventory/i.test(value))return 'MMD Model inventory';return value}
function photoUrl(x){const photos=Array.isArray(x.profile_photos)?x.profile_photos:[];return x.profile_image_url||photos[0]||''}
function isHttps(value){try{const u=new URL(value);return u.protocol==='https:'&&Boolean(u.hostname)}catch{return false}}
const PHOTO_MAX=5,photoCache=new Map();let photoSync=Promise.resolve(),syncBudget=0;
function photoList(x){const out=[];(Array.isArray(x.profile_photos)?x.profile_photos:[]).concat(x.profile_image_url?[x.profile_image_url]:[]).forEach(u=>{if(typeof u==='string'&&u&&!out.includes(u))out.push(u)});return out}
function paintPhotos(b,strip,urls){urls=urls.slice(0,PHOTO_MAX);if(!urls.length)return;let main=b.querySelector('.main');if(!main)return;if(main.tagName!=='IMG'){const img=document.createElement('img');img.className='main';img.alt='';main.replaceWith(img);main=img}main.src=urls[0];strip.replaceChildren();if(urls.length<2)return;urls.forEach((u,i)=>{const t=document.createElement('img');t.src=u;t.alt='รูปที่ '+(i+1);t.loading='lazy';t.className=i===0?'cur':'';t.onerror=()=>t.remove();t.onclick=e=>{e.stopPropagation();main.src=u;strip.querySelectorAll('img').forEach(n=>n.classList.toggle('cur',n===t))};strip.append(t)})}
async function driveModelPhotos(x){const id=String(x.model_id||'');if(!/^rec[A-Za-z0-9]+$/.test(id))return [];if(!photoCache.has(id))photoCache.set(id,api('/v1/admin/booking-models/'+encodeURIComponent(id)+'/drive').then(d=>(Array.isArray(d.items)?d.items:[]).filter(i=>i&&i.kind==='photo'&&/^[A-Za-z0-9_-]{10,180}$/.test(String(i.file_id||''))).sort((a,b)=>(Date.parse(b.created_time)||0)-(Date.parse(a.created_time)||0)).slice(0,PHOTO_MAX).map(i=>'/v1/admin/booking-models/'+encodeURIComponent(id)+'/drive/'+i.file_id)).catch(()=>[]));return photoCache.get(id)}
function syncClientPhotos(x){const id=String(x.client_id||'');if(!/^rec[A-Za-z0-9]{8,}$/.test(id)||syncBudget<=0)return Promise.resolve([]);syncBudget--;photoSync=photoSync.then(()=>api('/v1/admin/clients/profile-photo/sync',{method:'POST',body:JSON.stringify({client_id:id})})).then(d=>{const list=Array.isArray(d.profile_photos)?d.profile_photos.filter(u=>typeof u==='string'&&u):[];if(list.length){x.profile_photos=list;x.profile_image_url=list[0]}return list}).catch(()=>[]);return photoSync}
async function hydratePhotos(kind,x,b,strip){let urls=photoList(x);paintPhotos(b,strip,urls);if(urls.length>=PHOTO_MAX)return;try{const more=kind==='client'?(urls.length?[]:await syncClientPhotos(x)):await driveModelPhotos(x);more.forEach(u=>{if(!urls.includes(u))urls.push(u)})}catch{return}paintPhotos(b,strip,urls)}
function rows(root,list,kind){root.replaceChildren();syncBudget=5;(list||[]).slice(0,30).forEach(x=>{const name=kind==='client'?(x.per_rename||x.canonical_name||x.client_name||x.remembered_name||'ลูกค้า'):(x.display_name||x.model_name||'นายแบบ');const id=kind==='client'?x.client_id:x.model_id;const image=photoUrl(x);const b=document.createElement('button');b.type='button';b.className='result';const source=sourceText(x,kind);const match=kind==='client'?[x.current_line_rename?'LINE: '+x.current_line_rename:'',x.matched_on?'ตรงกับ: '+x.matched_on:'',x.matched_value?'ค่า: '+x.matched_value:'',x.identity_status||''].filter(Boolean):[x.model_lookup_key||'',x.status||'',x.visibility||'',x.access_folder||x.folder||x.tier||'',x.orientation||x.lane?'Lane: '+(x.orientation||x.lane):'',modelAvailabilityLabel(x)].filter(Boolean);b.innerHTML=(image?'<img class="main" src="'+esc(image)+'" alt="" loading="lazy">':'<span class="photo-fallback main" aria-label="ไม่มีรูป">ไม่มี<br>รูป</span>')+'<span class="result-copy"><span class="result-title">'+esc(name)+'</span><br><span class="result-meta">'+esc(match.join(' · ')||'ข้อมูลจับคู่เพิ่มเติมไม่มี')+'</span><br><span class="pill">ต้นทาง: '+esc(source)+'</span><span class="pill">'+(id?'ID: '+esc(id):(kind==='client'?'ยังไม่มี Client ID · รอจับคู่ลูกค้าหลัก':'ID: ไม่ระบุ'))+'</span></span>';const strip=document.createElement('span');strip.className='thumbs';b.querySelector('.result-copy').append(strip);hydratePhotos(kind,x,b,strip);b.onclick=()=>{if(kind==='client'){clearBookingSelection();$('bookingOptions').length=1;$('bookingRef').value='';client=x;$('clientPicked').textContent='เลือกลูกค้าแล้ว: '+name+' · '+(id||'ยังไม่มี Client ID (พบจาก Per Rename ที่ยังไม่ผูกลูกค้าหลัก ระบบจะสร้างงานแบบรอจับคู่และพักการยืนยัน)');$('next1').disabled=false;$('clients').querySelectorAll('.result').forEach(n=>n.classList.remove('sel'));b.classList.add('sel')}else{model=x;$('modelPicked').textContent='เลือกโมเดลแล้ว: '+name+' · '+(id||'ID ไม่ระบุ')+' · ต้นทาง: '+source;$('next3').disabled=false;$('models').querySelectorAll('.result').forEach(n=>n.classList.remove('sel'));b.classList.add('sel')}};root.append(b);if(kind==='model')queuePartnerBadge(b,id)})}
function show(msg,error=false){$('notice').textContent=msg;$('notice').className='notice '+(error?'error':'ok');$('notice').classList.remove('hide')}
let readinessSequence=0, readinessKey='', readinessResult=null, approvedOwnerGrantKey='', creationState='idle';
function setCreationState(state){creationState=state;const locked=state!=='idle';$('recheck').disabled=locked;document.querySelectorAll('[data-back]').forEach(button=>button.disabled=locked);if(locked)$('create').disabled=true}
function showCreationRecovery(data={},message='ยังยืนยันผลการสร้างไม่ได้ กรุณาตรวจงานเดิมก่อน ไม่ต้องกดสร้างซ้ำ'){
  show(message,true);
  for(const [label,value] of [['Session',data.session_id],['Payment Ref',data.payment_ref]])if(value){const detail=document.createElement('p');detail.textContent=label+': '+String(value);$('notice').append(detail)}
  const link=document.createElement('a');link.className='btn secondary';const id=String(data.session_id||'');link.href=/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,119}$/.test(id)?'/internal/admin/jobs/all?session_id='+encodeURIComponent(id):'/internal/admin/jobs/all';link.textContent='เปิดงานเดิมเพื่อตรวจผล';$('notice').append(link)
}
function readinessPanel(){$('recheck').onclick=()=>checkReadiness();let panel=$('readiness');if(!panel){panel=document.createElement('div');panel.id='readiness';panel.className='notice';panel.setAttribute('aria-live','polite');$('review').after(panel)}return panel}
function showExistingJobs(jobs){const panel=readinessPanel();for(const job of jobs||[]){if(!String(job.href||'').startsWith('/internal/admin/jobs/all?'))continue;const a=document.createElement('a');a.className='btn secondary';a.href=job.href;a.textContent=job.kind==='existing_job'?'เปิดงานเดิม':'เปิดงานที่คิวทับ';panel.append(document.createElement('br'),a)}$('create').disabled=true}
async function checkReadiness(beforeCreate=false){if(creationState!=='idle'&&!(beforeCreate&&creationState==='checking'))return false;const seq=++readinessSequence;const panel=readinessPanel();let payload;try{payload=readPayload()}catch{ $('create').disabled=true;return false}const key=JSON.stringify(payload);const ack=document.getElementById('availabilityAck');const acknowledged=readinessKey===key&&ack&&ack.checked;$('create').disabled=true;panel.textContent='กำลังตรวจสิทธิ์ โมเดล และงานเดิม…';try{const result=await api('/internal/admin/jobs/create-job/preflight',{method:'POST',body:key});if(seq!==readinessSequence||JSON.stringify(readPayload())!==key||(creationState!=='idle'&&!(beforeCreate&&creationState==='checking')))return false;readinessKey=key;readinessResult=result;panel.textContent=result.message||'ยังตรวจความพร้อมไม่ได้';if(result.jobs)showExistingJobs(result.jobs);$('grantBox').classList.toggle('hide',result.code!=='AUTHORITATIVE_MEMBER_NOT_FOUND'||approvedOwnerGrantKey===key);if(!result.can_create)return false;if(result.availability==='unknown'){const optional=result.availability_ack_optional===true;const label=document.createElement('label');label.className='check';const box=document.createElement('input');box.type='checkbox';box.id='availabilityAck';box.checked=Boolean(acknowledged);label.append(box,document.createTextNode(optional?'บันทึกว่าตกลงวันเวลากับโมเดลแล้ว (ไม่บังคับ)':'ฉันตรวจสอบและตกลงวันเวลานี้กับโมเดลแล้ว'));panel.append(label);if(!optional){box.onchange=()=>{$('create').disabled=creationState!=='idle'||!box.checked};if(!box.checked)return false}}$('create').disabled=beforeCreate;return true}catch(e){if(seq===readinessSequence){const why=String(e&&(e.code||e.message)||'').replace(/\\s+/g,' ').slice(0,120);panel.textContent='ตรวจความพร้อมไม่ได้ กรุณากดตรวจอีกครั้ง'+(why?' · สาเหตุ: '+why:'');$('create').disabled=true}return false}}
document.addEventListener('input',event=>{if(['availabilityAck','grantConfirm'].includes(event.target.id))return;readinessSequence++;readinessKey='';readinessResult=null;$('create').disabled=true});
function visibility(){return document.querySelector('input[name="visibility"]:checked')?.value||''}
function resetModel(){model=null;$('modelPicked').textContent='';$('models').replaceChildren();$('next3').disabled=true}
function setStep(n){document.querySelectorAll('.step').forEach(s=>s.classList.toggle('hide',Number(s.dataset.step)!==n));document.querySelectorAll('[data-progress]').forEach(b=>{const i=Number(b.dataset.progress);b.classList.toggle('active',i===n);b.classList.toggle('done',i<n)});if(n===7)renderReview();window.scrollTo({top:0,behavior:'smooth'})}
let bookingRead=0, importedFormat='', bookingAutofill={};
function clearBookingSelection(){
  bookingRead++;
  if(importedFormat && $('publicFormat').value===importedFormat){$('publicFormat').value='';resetModel()}
  for(const [id,value] of Object.entries(bookingAutofill))if($(id).value===value)$(id).value='';
  bookingAutofill={};importedFormat='';$('bookingSummary').textContent='';
}
function fillBookingField(id,value){
  if(typeof value!=='string')return;
  $(id).value=value;bookingAutofill[id]=value;
}
function fillBookingDuration(minutes){
  if(!Number.isSafeInteger(minutes)||minutes<=0)return;
  const value=String(minutes),select=$('duration');
  if(!Array.from(select.options).some(option=>option.value===value)){
    const hours=Math.floor(minutes/60),rest=minutes%60;
    select.add(new Option([hours?hours+' ชั่วโมง':'',rest?rest+' นาที':''].filter(Boolean).join(' '),value));
  }
  fillBookingField('duration',value);syncMinimums();
}
$('showBookings').onclick=async()=>{
  clearBookingSelection();
  const seq=bookingRead, selectedClient=client?.client_id, options=$('bookingOptions');
  options.length=1;
  if(!selectedClient || visibility()!=='public')return;
  try{
    const data=await api('/internal/admin/jobs/create-job/public-request?'+new URLSearchParams({client_id:selectedClient}));
    if(seq!==bookingRead || client?.client_id!==selectedClient || visibility()!=='public')return;
    for(const row of data.items)options.add(new Option([row.model_name,row.work_type,row.ref.slice(-10)].join(' · '),row.ref));
    if(!data.items.length)$('bookingSummary').textContent='ยังไม่มีคำขอ Public ที่มีหมวดงาน';
  }catch(error){if(seq===bookingRead)$('bookingSummary').textContent=error.message}
};
$('bookingOptions').onchange=()=>{$('bookingRef').value=$('bookingOptions').value;if($('bookingRef').value)$('loadBooking').click();else clearBookingSelection()};
$('bookingRef').oninput=clearBookingSelection;
$('loadBooking').onclick=async()=>{
  clearBookingSelection();
  const seq=bookingRead, selectedClient=client?.client_id, ref=$('bookingRef').value.trim();
  if(!selectedClient || visibility()!=='public')return;
  if(!ref){
    $('bookingSummary').textContent='กรุณาเลือกรายการหรือกรอกรหัสคำขอให้ครบก่อนอ่านคำขอ';
    $('bookingRef').focus();
    return;
  }
  try{
    const data=await api('/internal/admin/jobs/create-job/public-request?'+new URLSearchParams({ref,client_id:selectedClient}));
    if(seq!==bookingRead || client?.client_id!==selectedClient || visibility()!=='public')return;
    $('publicFormat').value=data.work_type;importedFormat=data.work_type;resetModel();
    fillBookingField('date',data.date);fillBookingField('time',data.time);fillBookingDuration(data.duration_minutes);
    fillBookingField('location',data.area);fillBookingField('note',data.note);
    $('bookingSummary').textContent=[data.model_name,data.work_type,data.duration_minutes+' นาที','งบประมาณของลูกค้า '+data.budget_thb.toLocaleString('th-TH')+' บาท',data.date&&data.time?data.date+' '+data.time:'',data.area||'',data.note?'หมายเหตุจากลูกค้า: '+data.note:'','ตรวจข้อมูลก่อนดำเนินการต่อ'].filter(Boolean).join(' · ');
  }catch(error){if(seq===bookingRead)$('bookingSummary').textContent=error.message}
};
function validateScope(){const v=visibility();let error='';if(!v)error='เลือกก่อนว่างานนี้เป็น Private หรือ Public';else if(v==='private'&&(!$('ptype').value||!$('folder').value||!$('orientation').value))error='งาน Private ต้องเลือก PN/VIP, โฟลเดอร์สิทธิ์ และ Lane ลูกค้าให้ครบ';else if(selectedAddons().includes('other')&&!$('otherName').value.trim())error='กรอกชื่อบริการ Other';else if(v==='public'&&(!$('publicFormat').value||!$('publicFolder').value))error='งาน Public ต้องเลือกหมวดงานและชุดงานโมเดล';if(error){$('scopeNotice').textContent=error;$('scopeNotice').className='notice error';$('scopeNotice').classList.remove('hide');return false}$('scopeNotice').classList.add('hide');return true}
function syncMinimums(){
  const pub=visibility()==='public';
  $('amount').min=pub?'4000':'1';
  $('minHint').hidden=!pub;
  for(const opt of $('duration').options)if(opt.value)opt.disabled=pub&&Number(opt.value)<180;
  if(pub&&$('duration').value&&Number($('duration').value)<180){
    $('scheduleNotice').textContent='กรุณาเลือกระยะเวลางาน Public อย่างน้อย 3 ชั่วโมง';
    $('scheduleNotice').className='notice error';
  }
}
function validateSchedule(){let error='';if(!$('date').value||!$('time').value||!$('duration').value||!$('location').value.trim())error='กรอกวันที่ เวลา ระยะเวลา และสถานที่ให้ครบ';else if(visibility()==='public'&&Number($('duration').value)<180)error='งาน Public ต้องมีระยะเวลาอย่างน้อย 3 ชั่วโมง';else if($('map').value.trim()&&!isHttps($('map').value.trim()))error='ลิงก์ Google Maps ต้องขึ้นต้นด้วย https://';else if(visibility()==='public'&&(!$('duties').value.trim()||!Number.isInteger(Number($('customerCount').value))||!(Number($('customerCount').value)>0)||!Number.isInteger(Number($('careCount').value))||Number($('careCount').value)<0||Number($('careCount').value)>Number($('customerCount').value)))error='งาน Public ต้องระบุหน้าที่ จำนวนลูกค้า และจำนวนผู้รับการดูแลเป็นจำนวนเต็มให้ถูกต้อง';if(error){$('scheduleNotice').textContent=error;$('scheduleNotice').className='notice error';$('scheduleNotice').classList.remove('hide');return false}$('scheduleNotice').classList.add('hide');return true}
function addonRateCards(){const chosen=selectedAddons();$('addonRates').innerHTML=chosen.length?'<label>เรทบริการเสริมที่เลือก</label>'+chosen.map(key=>'<div class="price-row"><strong>'+esc(key==='other'?$('otherName').value.trim():key.toUpperCase())+'</strong><div class="grid" style="margin-top:8px"><div><label for="client_'+esc(key)+'">ยอดลูกค้า (บาท)</label><input id="client_'+esc(key)+'" data-addon-client="'+esc(key)+'" type="number" min="0" step="1" placeholder="ว่าง = รวมในเรทเหมา"></div><div><label for="model_'+esc(key)+'">ยอดจ่ายโมเดล (บาท)</label><input id="model_'+esc(key)+'" data-addon-model="'+esc(key)+'" type="number" min="0" step="1" placeholder="ว่าง = รวมในเรทเหมา"></div></div></div>').join(''):'<div class="hint">ไม่มีบริการเสริมที่เลือกไว้ในขอบเขตงาน</div>';if(chosen.length){$('payout').required=true;$('payout').placeholder='จำเป็นเมื่อมีบริการเสริม'}else{$('payout').required=false;$('payout').placeholder='ไม่บังคับ เว้นแต่มีข้อตกลงจ่ายโมเดล'}}
function validatePrice(){let error='';if(!['public_model','private_model'].includes($('modelWorkLane').value))error='เลือกรูปแบบค่าตอบแทนโมเดลตามข้อตกลงของงาน';else if(!Number.isInteger(Number($('amount').value))||!(Number($('amount').value)>0))error='กรอกยอดบริการลูกค้าเป็นจำนวนเต็มที่ตกลงจริง';else if(visibility()==='public'&&Number($('amount').value)<4000)error='งาน Public ต้องมียอดบริการอย่างน้อย 4,000 บาท ก่อนหักส่วนลด ไม่รวมค่าเดินทาง';else if($('travelEnabled').checked&&($('travel').value===''||!Number.isInteger(Number($('travel').value))||Number($('travel').value)<0))error='กรอกค่าเดินทางเป็นจำนวนเต็ม หรือยกเลิกตัวเลือกค่าเดินทาง';else if(selectedAddons().length&&(!Number.isInteger(Number($('payout').value))||!(Number($('payout').value)>0)))error='เมื่อเลือกบริการเสริม ต้องกรอกยอดจ่ายโมเดลตั้งต้นเป็นจำนวนเต็ม';else if(selectedAddons().some(k=>['client_','model_'].some(x=>$(x+k).value!==''&&(!Number.isInteger(Number($(x+k).value))||Number($(x+k).value)<0))))error='เรทบริการเสริมต้องเป็นจำนวนเต็ม หรือเว้นว่างถ้ารวมในเรทเหมา';if(!error){const ds=discountState();if(ds.error)error=ds.error}if(!error){try{if(visibility()==='private')privateDepositRate();else curatedTermsFor(discountState())}catch(e){error=e.message}}if(error){$('priceNotice').textContent=error;$('priceNotice').className='notice error';$('priceNotice').classList.remove('hide');return false}$('priceNotice').classList.add('hide');return true}
function modelAdjustment(){const standard=Number($('payout').value)||0,type=$('modelAdjustType').value,value=Number($('modelAdjustValue').value),reason=$('modelAdjustReason').value.trim();if(!Number.isFinite(value)||!['amount','percent'].includes(type))throw Error('ตรวจยอดปรับเรทโมเดล');const adjustment=Math.round((type==='percent'?standard*value/100:value)*100)/100;if(adjustment!==0&&(!(standard>0)||!reason||!(standard+adjustment>0)))throw Error('กรอก Standard Rate และเหตุผลปรับเรทให้ครบ ยอดหลังปรับต้องมากกว่า 0');return{standard,type,value,reason,adjustment,total:standard+adjustment}}
function readPayload(){if(!client||!model)throw Error('เลือกลูกค้าและโมเดลจากรายการค้นหาก่อน');if(!validateSchedule()||!validatePrice())throw Error('ตรวจข้อมูลวันเวลาและราคาให้ครบก่อน');const date=$('date').value,time=$('time').value,mins=Number($('duration').value),amount=Number($('amount').value),v=visibility(),isPrivate=v==='private',modelRate=modelAdjustment(),payout=modelRate.total,travel=$('travelEnabled').checked?Number($('travel').value):0,selected=selectedAddons();const [h,m]=time.split(':').map(Number),end=String(Math.floor((h*60+m+mins)/60)%24).padStart(2,'0')+':'+String((h*60+m+mins)%60).padStart(2,'0');const addons=selected.map(option=>({option,...(option==='other'?{label:$('otherName').value.trim()}:{}),client_amount_thb:Number($('client_'+option).value||0),model_payout_thb:Number($('model_'+option).value||0)}));const addonClient=addons.reduce((n,a)=>n+a.client_amount_thb,0),addonModel=addons.reduce((n,a)=>n+a.model_payout_thb,0),clientGross=amount+addonClient,ds=discountState(),disc=ds.discount>0&&!ds.error?ds.discount:0,clientTotal=clientGross-disc,modelGross=payout>0?payout+addonModel:null,modelShare=disc>0&&ds.kind==='promotion'&&modelGross!=null?Math.floor(disc*100/2)/100:0,modelTotal=modelGross!=null?modelGross-modelShare:null,discRec=disc>0?{mode:ds.kind==='promotion'?'promotion':'customer_request',type:ds.type==='manual'?'amount':ds.type,...(ds.type==='manual'?{entry_mode:'manual_amount'}:{}),value:ds.type==='percent'?ds.percent:disc,...(ds.type==='percent'?{rounding:'floor_to_500_baht'}:{}),amount_thb:disc,mmd_share_thb:disc-modelShare,model_share_thb:modelShare,kind:ds.kind,reason:ds.reason}:null;const folder=isPrivate?$('folder').value:$('publicFolder').value,orientation=isPrivate?$('orientation').value:$('publicLane').value;const jobType=isPrivate?$('ptype').value:$('publicFormat').value;const terms=isPrivate?null:curatedTermsFor(ds);const paymentType=terms?.deposit_amount_thb===0?'full':'deposit';const base={model_work_lane:$('modelWorkLane').value,job_date:date,start_time:time,end_time:end,location_name:$('location').value.trim(),google_map_url:$('map').value.trim(),amount_thb:clientTotal+travel,service_amount_thb:clientTotal,original_amount_thb:clientGross+travel,...(disc>0?{pricing_adjustment:'discount',discount_kind:ds.kind,customer_discount:discRec}:{}),travel_fee_thb:travel,payment_type:paymentType,...(terms?{curated_payment_terms:terms}:{deposit_percent:isPrivate?privateDepositRate():20}),client_id:client.client_id,client_record_id:client.client_id,client_name:client.per_rename||client.client_name||client.canonical_name||client.remembered_name,model_name:model.model_name||model.display_name,model:{model_id:model.model_id,model_name:model.model_name||model.display_name,model_lookup_key:model.model_lookup_key||model.lookup_key,visibility:model.visibility||model.booking_visibility,folder:model.access_folder||model.folder||folder,telegram_status:model.telegram_status},client_lineage:{...client,client_id:client.client_id},line_identity:{line_user_id:client.line_user_id},job_visibility:v,job_type:jobType,work:{job_visibility:v,job_lane:isPrivate?'private':'public',work_type:jobType,job_type:jobType,model_folder:folder,selected_model_folder:folder,service_options:selected},job_details:{job_date:date,start_time:time,end_time:end,duration_minutes:mins,location_name:$('location').value.trim(),google_map_url:$('map').value.trim(),meeting_point:$('meeting').value.trim(),brief:$('brief').value.trim()},notes:{operation_note:$('note').value.trim()},payment:{amount_thb:clientTotal+travel,service_amount_thb:clientTotal,payment_type:paymentType,travel_fee_thb:travel}};if(!isPrivate){base.public_job={schema_version:'mmd_public_job_v2',format:jobType,duties:$('duties').value.trim(),customer_count:Number($('customerCount').value),care_count:Number($('careCount').value||0),model_count:1,model_assignment_note:'',presentation_note:'',remark:''}}if(isPrivate||selected.length){if(isPrivate)base.private_access={selected_private_folder:folder,selected_orientation:orientation,service_options:selected,service_rates:Object.fromEntries(addons.map(a=>[a.option,{client_amount_thb:a.client_amount_thb,model_payout_thb:a.model_payout_thb}]))};if(payout>0){base.pay_model_thb=modelTotal;base.model_payout_thb=modelTotal;if(isPrivate)base.private_access.settlement_mode='direct';base.service_pricing={version:1,currency:'THB',settlement_mode:'direct',client_base_amount_thb:amount,model_base_payout_thb:payout,model_standard_base_rate_thb:modelRate.standard,model_base_job_adjustment_thb:modelRate.adjustment,model_base_adjustment_type:modelRate.type,model_base_adjustment_value:modelRate.value,model_base_adjustment_reason:modelRate.reason,addons,client_total_amount_thb:clientTotal,model_total_payout_thb:modelTotal,...(disc>0?{client_gross_amount_thb:clientGross,model_gross_payout_thb:modelGross,discount:discRec}:{})}}else{base.private_access.settlement_mode='platform';base.service_pricing={version:1,currency:'THB',settlement_mode:'platform',client_base_amount_thb:amount,model_base_payout_thb:null,addons:[],client_total_amount_thb:clientTotal,model_total_payout_thb:null,...(disc>0?{client_gross_amount_thb:clientGross,discount:discRec}:{})}}}else if(payout>0){base.pay_model_thb=payout;base.model_payout_thb=payout;base.model_rate={amount_thb:payout,standard_amount_thb:modelRate.standard,job_adjustment_thb:modelRate.adjustment,adjustment_type:modelRate.type,adjustment_value:modelRate.value,adjustment_reason:modelRate.reason}}if(initialModelId){if(model.model_id!==initialModelId)throw Error('โมเดลไม่ตรงกับต้นทางที่เลือก');if(!hasInitialModelSource())throw Error('เลือกต้นทางสำหรับงานนี้ก่อน');base.model_source_choice=initialSourceChoice;if(initialSourceChoice==='partner')base.partner_attribution={partner_record_id:initialPartnerId,source_revision:initialSourceRevision};}return base}
const DISC_STEP=500,DISC_MAX_PERCENT=25,DEPOSIT_PERCENT=20;
function grossService(){return Number($('amount').value||0)+selectedAddons().reduce((n,k)=>n+Number(($('client_'+k)||{}).value||0),0)}
function discountOptions(gross,type){const out=[];if(!(gross>0))return out;if(type==='percent'){for(let p=5;p<=DISC_MAX_PERCENT;p+=5)out.push({value:p,label:p+'% (ลด '+(Math.floor(gross*p/100/DISC_STEP)*DISC_STEP).toLocaleString('th-TH')+' บาท)',amount:Math.floor(gross*p/100/DISC_STEP)*DISC_STEP})}else if(type==='amount'){const max=Math.floor(gross*DISC_MAX_PERCENT/100/DISC_STEP)*DISC_STEP;for(let a=DISC_STEP;a<=max;a+=DISC_STEP)out.push({value:a,label:a.toLocaleString('th-TH')+' บาท',amount:a})}return out.filter(o=>o.amount>0)}
function discountState(){const type=$('discType').value;const gross=grossService();if(!type)return{type:'',gross,discount:0,net:gross,kind:'',reason:'',error:''};const opts=discountOptions(gross,type),manual=Number($('discManual').value),pick=type==='manual'
  ?(Number.isSafeInteger(manual)&&manual>=1&&manual<=Math.floor(gross*DISC_MAX_PERCENT/100)?{amount:manual}:null)
  :opts.find(o=>String(o.value)===$('discValue').value),kind=$('discKind').value,reason=$('discReason').value.trim();let error='';if(!(gross>0))error='กรอกยอดบริการก่อนเลือกส่วนลด';else if(!pick&&type==='manual')error='กรอกยอดลดเป็นบาทเต็ม ตั้งแต่ 1 บาทและไม่เกิน 25% ของยอดบริการก่อนลด';else if(!pick)error='เลือกขนาดส่วนลด';else if(!kind)error='เลือกเหตุผลส่วนลด';else if(!reason)error='กรอกรายละเอียดเหตุผลส่วนลด';else if(kind==='promotion'&&(visibility()!=='private'||!(Number($('payout').value)>0)))error='โปรโมชั่นแบ่งกับโมเดลได้เฉพาะงาน Private ที่กรอกยอดจ่ายโมเดล';const discount=pick?pick.amount:0;return{type,gross,discount,net:gross-discount,kind,reason,percent:type==='percent'&&pick?pick.value:0,error}}
function privateDepositRate(){const rate=Number($('depositRate').value);if(!Number.isInteger(rate)||rate<20||rate>40||rate%5!==0)throw Error('เลือกมัดจำ 20–40% ทีละ 5%');return rate}
let publicDepositPercent=20;
function publicDepositAmount(state){
  const total=state.net+($('travelEnabled').checked?Number($('travel').value):0),raw=$('curatedDeposit').value.trim();
  const deposit=publicDepositPercent===null?Number(raw):publicDepositPercent===0?0:Math.max(500,Math.round(total*publicDepositPercent/100));
  if(publicDepositPercent===null&&(!raw||!Number.isSafeInteger(deposit)||deposit<500))throw Error('ระบุยอดมัดจำเป็นจำนวนเต็มอย่างน้อย 500 บาท');
  if(deposit>0&&deposit>=total)throw Error('ยอดมัดจำต้องน้อยกว่ายอดรวมทั้งงาน');
  return deposit;
}
function curatedTermsFor(state){
  const deposit_amount_thb=publicDepositAmount(state),balance_due_when=$('curatedBalanceDue').value;
  if(!['before_start','after_work'].includes(balance_due_when))throw Error('เลือกเวลาชำระยอดคงเหลือ');
  return {deposit_amount_thb,balance_due_when};
}
function refreshPublicDeposit(){
  syncMinimums();
  const isPublic=visibility()==='public';
  document.querySelectorAll('[data-public-deposit]').forEach(b=>{const selected=Number(b.dataset.publicDeposit)===publicDepositPercent;b.setAttribute('aria-checked',String(selected));b.classList.toggle('tertiary',!selected)});
  let error='',amount=null;
  if(isPublic){try{amount=publicDepositAmount(discountState())}catch(e){error=e.message}}
  $('publicDepositError').textContent=error;$('curatedDeposit').setAttribute('aria-invalid',String(Boolean(error)));
  $('publicDepositPreview').textContent=amount===null?'':amount===0?'ไม่เก็บมัดจำ':'ยอดมัดจำ ฿'+amount.toLocaleString('th-TH');
  $('next5').disabled=isPublic&&Boolean(error);
}
$('curatedDeposit').addEventListener('input',()=>{publicDepositPercent=null;refreshPublicDeposit()});
document.querySelectorAll('[data-public-deposit]').forEach(b=>b.onclick=()=>{publicDepositPercent=Number(b.dataset.publicDeposit);$('curatedDeposit').value='';refreshDiscount()});
function depositFor(gross,net){
  if(visibility()==='private')return Math.min(net,Math.ceil(net*privateDepositRate()/100/500)*500);
  try{return publicDepositAmount({gross,net})}catch{return 0}
}

function depositRemark(){return visibility()==='private'?'('+privateDepositRate()+'% ของยอดบริการหลังลด ไม่รวมค่าเดินทาง ปัดขึ้นทีละ ฿500)':'('+ (publicDepositPercent===null?'ยอดที่ระบุ':publicDepositPercent+'%') +' ของราคาหลังลดรวมค่าเดินทาง · มัดจำขั้นต่ำ 500 บาท)'}
function refreshDiscount(){
  refreshPublicDeposit();
  const input=$('depositRate'), privateModel=visibility()==='private', state=discountState();
  input.parentElement.hidden=!privateModel;
  $('curatedTerms').hidden=visibility()!=='public';
  const rate=Number(input.value);
  $('privateDepositPreview').textContent=privateModel&&state.gross>0&&!state.error&&Number.isInteger(rate)&&rate>=20&&rate<=40&&rate%5===0?'มัดจำ ฿'+depositFor(state.gross,state.net).toLocaleString('th-TH'):'';
const type=$('discType').value,gross=grossService(),box=$('discFields'),prev=$('discPreview'),sel=$('discValue'),keep=sel.value;box.classList.toggle('hide',!type);
sel.parentElement.hidden=type==='manual';
$('discManualWrap').hidden=type!=='manual';
const cap=Math.max(0,Math.floor(gross*DISC_MAX_PERCENT/100));
$('discManual').max=String(cap);
$('discManualLimit').textContent='ลดได้สูงสุด ฿'+cap.toLocaleString('th-TH');
$('discReasonWrap').classList.toggle('hide',!$('discKind').value);if(!type){prev.classList.add('hide');return}const opts=discountOptions(gross,type);sel.innerHTML='<option value="">เลือก</option>'+opts.map(o=>'<option value="'+o.value+'">'+esc(o.label)+'</option>').join('');if(opts.some(o=>String(o.value)===keep))sel.value=keep;const st=discountState();if(st.discount>0&&!st.error){prev.innerHTML='ราคาก่อนลด '+st.gross.toLocaleString('th-TH')+' บาท · ส่วนลด '+st.discount.toLocaleString('th-TH')+' บาท · ราคาหลังลด '+st.net.toLocaleString('th-TH')+' บาท · มัดจำ '+depositFor(st.gross,st.net).toLocaleString('th-TH')+' บาท '+depositRemark();prev.className='notice'}else if(st.error){prev.textContent=st.error;prev.className='notice error'}else prev.classList.add('hide')}
function summaryRow(label,value){return '<div class="summary-row"><b>'+esc(label)+'</b><span>'+esc(value||'—')+'</span></div>'}
function renderReview(){try{if(!client||!model)throw Error('ยังเลือกลูกค้าหรือนายแบบไม่ครบ');if(!validateSchedule()||!validatePrice())throw Error('ยังกรอกวันเวลา/ราคาไม่ครบ');const p=readPayload(),terms=p.curated_payment_terms,isPrivate=p.job_visibility==='private',total=p.amount_thb;$('creationNext').textContent=terms?.deposit_amount_thb===0?'ระบบจะแสดงลิงก์ยืนยันให้ลูกค้าและนายแบบ ยอดเต็มครบกำหนดเมื่อจบงาน':'ระบบจะแสดงลิงก์ชำระมัดจำ และส่งลิงก์ยืนยันหลังตรวจยอด';const clientName=client.per_rename||client.canonical_name||client.client_name||client.remembered_name;const modelName=model.model_name||model.display_name;const labels={dining:'Dining',event:'Event',party:'Party',travel:'Travel',guest_care:'Guest care',social_appearance:'Social appearance',brand_guest:'Brand guest',city_companion:'City companion',other:'อื่น ๆ',pn:'PN',vip:'VIP'};const addonClient=selectedAddons().reduce((n,k)=>n+Number($('client_'+k).value||0),0),modelPayout=Number(p.pay_model_thb)||0;const details=[summaryRow('ลูกค้า',clientName+(client.client_id?'':' · ยังไม่มี Client ID · รอจับคู่')),summaryRow('นายแบบ',modelName),summaryRow('ขอบเขตงาน',isPrivate?'Private · '+(labels[$('ptype').value]||$('ptype').value)+' · '+$('folder').value+' · '+$('orientation').value:'Public · '+(labels[$('publicFormat').value]||$('publicFormat').value)+' · '+$('publicFolder').value),summaryRow('กำหนดการ',p.job_date+' · '+p.start_time+'–'+p.end_time+' ('+p.job_details.duration_minutes+' นาที)'),summaryRow('สถานที่',p.location_name+(p.job_details.meeting_point?' · จุดนัดพบ '+p.job_details.meeting_point:'')),...(selectedAddons().length?[summaryRow('บริการเสริม',selectedAddons().map(x=>x==='other'?$('otherName').value.trim():x.toUpperCase()).join(', '))]:[]),summaryRow('รูปแบบค่าตอบแทนโมเดล',p.model_work_lane==='private_model'?'Private Money · ราคาเฉพาะงาน':'Public Money · เงื่อนไขงาน Public'),summaryRow('เรทฐานบริการ',Number($('amount').value).toLocaleString('th-TH')+' บาท'),...(selectedAddons().length?[summaryRow('ยอดบริการเสริม',addonClient.toLocaleString('th-TH')+' บาท')]:[]),...(Number(p.travel_fee_thb)?[summaryRow('ค่าเดินทาง',Number(p.travel_fee_thb).toLocaleString('th-TH')+' บาท')]:[]),summaryRow('ยอดรวมลูกค้า',Number(p.amount_thb).toLocaleString('th-TH')+' บาท รวมค่าเดินทางและบริการเสริมแล้ว'),...(terms?[]:[summaryRow('ฐานคำนวณมัดจำ',Number(visibility()==='private'?p.service_amount_thb:p.original_amount_thb-p.travel_fee_thb).toLocaleString('th-TH')+(visibility()==='private'?' บาท (ยอดบริการหลังลด ไม่รวมค่าเดินทาง)':' บาท (ยอดบริการก่อนลด ไม่รวมค่าเดินทาง)'))]),summaryRow('เงินมัดจำ',depositFor(Number(p.original_amount_thb)-Number(p.travel_fee_thb),Number(p.service_amount_thb)).toLocaleString('th-TH')+' บาท '+depositRemark())];const dsr=discountState();if(dsr.discount>0&&!dsr.error){const kl={coupon:'คูปอง',discount:'ส่วนลด',promotion:'โปรโมชั่น',special_price:'ราคาพิเศษ'};details.splice(details.length-2,0,summaryRow('ราคาก่อนลด (ที่ลูกค้าจะเห็น)',dsr.gross.toLocaleString('th-TH')+' บาท'),summaryRow(kl[dsr.kind]+(dsr.type==='percent'?' (%)':' (จำนวนเงิน)'),(dsr.type==='percent'?dsr.percent+'% · ':'')+'−'+dsr.discount.toLocaleString('th-TH')+' บาท · '+dsr.reason))}if(terms)details.push(summaryRow('ยอดคงเหลือ',(total-terms.deposit_amount_thb).toLocaleString('th-TH')+' บาท · '+(terms.balance_due_when==='after_work'?'ชำระหลังเจอโมเดล':'ชำระก่อนเจอโมเดล')));if(isPrivate&&modelPayout>0&&modelAdjustment().value){const mr=modelAdjustment();details.push(summaryRow('Standard Rate โมเดล',mr.standard.toLocaleString('th-TH')+' บาท'),summaryRow('ปรับเรทโมเดล ('+(mr.type==='percent'?'%':'จำนวนเงิน')+')',(mr.value>0?'+':'')+mr.value+(mr.type==='percent'?'%':' บาท')+' · '+mr.reason));}if((isPrivate||selectedAddons().length>0)&&modelPayout>0)details.splice(details.length-3,0,summaryRow('ยอดจ่ายโมเดลรวม',modelPayout.toLocaleString('th-TH')+' บาท'));if(!isPrivate)details.splice(4,0,summaryRow('รายละเอียด Public',p.public_job.duties+' · ลูกค้า '+p.public_job.customer_count+' · ดูแล '+p.public_job.care_count));$('review').innerHTML=details.join('')+'<div class="summary-row"><b>ยอดรวมโดยประมาณ</b><span class="total">'+Number(total).toLocaleString('th-TH')+' บาท</span></div>';$('create').disabled=true;checkReadiness()}catch(e){$('review').textContent=e.message;$('create').disabled=true}}
async function searchClients(){const q=$('cq').value.trim();if(q.length<2){$('clients').innerHTML='<span class="hint">พิมพ์อย่างน้อย 2 ตัวอักษรเพื่อค้นหาลูกค้า</span>';return}clearBookingSelection();$('bookingOptions').length=1;$('bookingRef').value='';client=null;$('clientPicked').textContent='';$('next1').disabled=true;$('models').replaceChildren();resetModel();try{const d=await api('/v1/admin/clients/lineage-lookup',{method:'POST',body:JSON.stringify({query:q})});const s=d.data||d;rows($('clients'),s.records||s.results||s.items,'client');if(!$('clients').children.length)$('clients').innerHTML='<span class="hint">ไม่พบลูกค้า ลองค้นด้วยชื่อเดิม Per Rename หรือข้อมูลติดต่อ</span>'}catch(e){$('clients').textContent='ค้นหาลูกค้าไม่ได้: '+e.message}}
async function loadRequestedClient(){const ids=new URL(location.href).searchParams.getAll('client_id'),id=ids.length===1?String(ids[0]||'').trim():'';if(!id)return;if(!/^rec[A-Za-z0-9]{6,32}$/.test(id)){$('clients').innerHTML='<span class="notice error">client_id ไม่ถูกต้องหรือไม่ชัดเจน · กรุณากลับไปเลือกลูกค้าใหม่</span>';return}$('cq').value=id;$('clients').innerHTML='<span class="hint">กำลังตรวจ Canonical Client ที่เลือก…</span>';try{const d=await api('/v1/admin/clients/lineage-lookup',{method:'POST',body:JSON.stringify({query:id,canonical_only:true})}),s=d.data||d,list=(s.records||s.results||s.items||[]).filter(x=>String(x.client_id||'').trim()===id&&!x.manual_public_only);if(list.length!==1)throw Error('client_scope_unresolved');rows($('clients'),list,'client');$('clients').querySelector('.result')?.click()}catch(e){client=null;$('next1').disabled=true;$('clients').innerHTML='<span class="notice error">ไม่พบ Canonical Client ที่ตรงกัน · กรุณากลับไปเลือกลูกค้าใหม่</span>'}}
async function searchModels(){const q=$('mq').value.trim();if(q.length<2||!client){$('models').innerHTML='<span class="hint">'+(!client?'เลือกลูกค้าก่อน':'พิมพ์ชื่อโมเดลอย่างน้อย 2 ตัวอักษร')+'</span>';return}if(!validateScope())return;resetModel();try{const v=visibility(),isPrivate=v==='private',folder=isPrivate?$('folder').value:$('publicFolder').value,lane=isPrivate?$('orientation').value:$('publicLane').value,jobType=isPrivate?$('ptype').value:$('publicFormat').value;const p=new URLSearchParams({client_id:client.client_id,work_type:jobType,booking_visibility:v,q,selected_access_folder:folder});if(lane)p.set('customer_lane',lane);if(isPrivate){p.set('private_work',jobType);p.set('selected_orientation',lane)}const d=await api('/v1/admin/models/search?'+p);const s=d.data||d;rows($('models'),(s.items||s.models||s.records||[]).filter(x=>!initialModelId||x.model_id===initialModelId),'model');if(!$('models').children.length)$('models').innerHTML='<span class="hint">ไม่พบโมเดลที่ตรงกับประเภทงานและตัวกรองนี้ ลองตรวจขอบเขตงานหรือชื่ออีกครั้ง</span>'}catch(e){$('models').textContent='ค้นหาโมเดลไม่ได้: '+e.message}}
function verifiedPartner(result){
  const items=result?.items;
  if(result?.status!=='verified'||!Array.isArray(items)||items.length!==1)return null;
  const partner=items[0];
  return partner?.relationship_status==='verified'&&partner.partner_record_id&&partner.source_revision&&
    typeof partner.partner_name==='string'&&partner.partner_name.trim()?partner:null;
}
const partnerBadgeQueue=[];
let activePartnerBadges=0;
function drainPartnerBadges(){
  while(activePartnerBadges<4&&partnerBadgeQueue.length){
    const {badge,id}=partnerBadgeQueue.shift();
    if(!badge.isConnected)continue;
    activePartnerBadges++;
    api('/internal/admin/jobs/create-job/model-sources?'+new URLSearchParams({model_record_id:id})).then(result=>{
      const partner=verifiedPartner(result);
      if(partner&&badge.isConnected){badge.textContent='Partner: '+partner.partner_name;badge.hidden=false}
    }).catch(()=>{}).finally(()=>{activePartnerBadges--;drainPartnerBadges()});
  }
}
function queuePartnerBadge(card,id){
  if(!/^rec[A-Za-z0-9]{8,}$/.test(id||''))return;
  const badge=document.createElement('span');badge.className='hint';badge.hidden=true;
  card.append(badge);
  partnerBadgeQueue.push({badge,id});drainPartnerBadges();
}
let initialModelId='', initialSourceChoice='', initialPartnerId='', initialSourceRevision='', initialSearch=0, initialSelection=0;
function hasInitialModelSource(){
  return Boolean(initialModelId&&(initialSourceChoice==='direct'||
    initialSourceChoice==='partner'&&initialPartnerId&&initialSourceRevision));
}
function resetInitialSource(){
  initialModelId='';initialSourceChoice='';initialPartnerId='';initialSourceRevision='';initialSelection++;
  $('initialModelSources').replaceChildren();$('initialModelNext').disabled=true;
}
function invalidateInitialSearch(){
  initialSearch++;resetInitialSource();$('initialModelResults').replaceChildren();
}
$('initialModelQuery').oninput=invalidateInitialSearch;
function syncInitialVisibility(value){
  if($('initialVisibility').value!==value)$('initialVisibility').value=value;
  $('initialDiscovery').classList.toggle('hide',!['public','private'].includes(value));
  $('initialPrivateScope').classList.toggle('hide',value!=='private');
  invalidateInitialSearch();resetModel();
}
$('initialVisibility').onchange=()=>{
  const value=$('initialVisibility').value;
  document.querySelectorAll('input[name="visibility"]').forEach(input=>input.checked=input.value===value);
  const selected=document.querySelector('input[name="visibility"]:checked');
  if(selected)selected.onchange();
  else syncInitialVisibility('');
};
for(const id of ['initialFolder','initialLane'])$(id).onchange=invalidateInitialSearch;
$('initialModelSearch').onclick=async()=>{
  const run=++initialSearch,q=$('initialModelQuery').value.trim();
  resetInitialSource();
  const results=$('initialModelResults'),sources=$('initialModelSources'),next=$('initialModelNext');
  results.replaceChildren();sources.replaceChildren();next.disabled=true;
  if(!['public','private'].includes($('initialVisibility').value)||q.length<2)return;
  try{
    const data=await api('/v1/admin/models/search?'+new URLSearchParams({q,booking_visibility:$('initialVisibility').value,...($('initialVisibility').value==='private'?{inventory_only:'true',selected_access_folder:$('initialFolder').value,customer_lane:$('initialLane').value}:{})}));
    if(run!==initialSearch)return;
    for(const item of (data.data||data).items||[]){
      if(!item.model_id)continue;
      const button=document.createElement('button');button.type='button';button.className='result';
      button.textContent=(item.display_name||item.model_name||'โมเดล')+' · '+item.model_id;
      const photo=photoUrl(item);
      if(photo){const image=document.createElement('img');image.className='main';image.src=photo;image.alt='';button.prepend(image)}
      else{const fallback=document.createElement('span');fallback.className='photo-fallback main';fallback.textContent='ไม่มีรูป';button.prepend(fallback)}
      const strip=document.createElement('span');strip.className='thumbs';button.append(strip);
      hydratePhotos('model',item,button,strip);
      button.onclick=async()=>{
        if(run!==initialSearch)return;
        resetInitialSource();initialModelId=item.model_id;
        const selection=initialSelection;
        const isCurrentSelection=()=>run===initialSearch&&selection===initialSelection&&initialModelId===item.model_id;
        sources.textContent='กำลังตรวจต้นทาง';
        try{
          const response=await api('/internal/admin/jobs/create-job/model-sources?'+new URLSearchParams({model_record_id:item.model_id}));
          if(!isCurrentSelection())return;
          sources.replaceChildren();
          const verified=verifiedPartner(response);
          const direct= response?.status==='unknown'&&Array.isArray(response.items)&&response.items.length===0;
          if(verified||direct){
            if(direct){
              const hint=document.createElement('p');hint.className='hint';
              hint.textContent='ไม่พบ Partner ที่ยืนยันไว้ · เลือกต้นทางสำหรับงานนี้';sources.append(hint);
            }
            const choice=document.createElement('button');choice.type='button';choice.className='btn secondary';
            choice.dataset.sourceChoice=verified?'partner':'direct';choice.setAttribute('aria-pressed','false');
            choice.textContent=verified?verified.partner_name+' · '+verified.relationship_status:'รับงานตรง';
            choice.onclick=()=>{
              if(!isCurrentSelection())return;
              initialSourceChoice=verified?'partner':'direct';
              initialPartnerId=verified?.partner_record_id||'';initialSourceRevision=verified?.source_revision||'';
              next.disabled=!hasInitialModelSource();choice.setAttribute('aria-pressed','true');
            };
            sources.append(choice);
          }
          if(!sources.children.length)sources.textContent=response?.status==='review_required'
            ?'ต้นทาง Partner ยังรอตรวจสอบ กรุณาตรวจข้อมูลก่อนเลือก'
            :'ยังยืนยันต้นทางไม่ได้ กรุณาเลือกโมเดลอีกครั้ง';
        }catch{if(isCurrentSelection())sources.textContent='ตรวจต้นทางไม่ได้ กรุณาเลือกโมเดลอีกครั้ง'}
      };
      results.append(button);queuePartnerBadge(button,item.model_id);
    }
    if(!results.children.length)results.textContent='ไม่พบโมเดลในทะเบียนที่ค้นได้';
  }catch{if(run===initialSearch)results.textContent='ค้นหาโมเดลไม่ได้'}
};
$('initialModelNext').onclick=()=>{if(hasInitialModelSource())setStep(1)};
function buildPriceReview(){addonRateCards()}
document.addEventListener('input',e=>{if(e.target&&(e.target.id==='depositRate'||e.target.id==='curatedDeposit'||e.target.id==='travel'||e.target.id==='amount'||String(e.target.id||'').indexOf('client_')===0||e.target.id==='payout'||e.target.id==='discReason'||e.target.id==='discManual'))refreshDiscount()});document.addEventListener('change',e=>{const t=e.target||{};if(t.matches?.('[data-addon]'))$('otherFields').hidden=!selectedAddons().includes('other');if(t.id==='depositRate'||t.id==='curatedBalanceDue'||t.id==='discType'||t.id==='discValue'||t.id==='discKind'||t.id==='ptype'||t.matches&&t.matches('[data-addon]'))refreshDiscount()});$('cs').onclick=searchClients;$('cq').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();searchClients()}};$('ms').onclick=searchModels;$('mq').oninput=()=>resetModel();$('mq').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();searchModels()}};$('cq').oninput=()=>{clearBookingSelection();$('bookingOptions').length=1;$('bookingRef').value='';client=null;$('clientPicked').textContent='';$('next1').disabled=true;$('clients').replaceChildren();resetModel()};$('next1').onclick=()=>client&&setStep(2);document.querySelectorAll('input[name="visibility"]').forEach(input=>input.onchange=()=>{syncInitialVisibility(visibility());clearBookingSelection();const isPrivate=visibility()==='private';$('privateScope').classList.toggle('hide',!isPrivate);$('publicScope').classList.toggle('hide',isPrivate);$('publicBrief').classList.toggle('hide',isPrivate);$('addons').classList.remove('hide');document.querySelectorAll('[data-addon]').forEach(n=>{const available=isPrivate||['gg','pk'].includes(n.value);n.closest('label').style.display=available?'':'none';n.disabled=!available;if(!available)n.checked=false});$('otherFields').hidden=!selectedAddons().includes('other');buildPriceReview();refreshDiscount();resetModel()});$('ptype').onchange=$('folder').onchange=$('orientation').onchange=$('publicFormat').onchange=$('publicFolder').onchange=$('publicLane').onchange=resetModel;document.querySelectorAll('[data-addon]').forEach(input=>input.onchange=()=>{buildPriceReview();resetModel()});$('next2').onclick=async()=>{if(!validateScope())return;setStep(3);if(!initialModelId)return;$('mq').value=$('initialModelQuery').value.trim();await searchModels();const found=$('models').querySelectorAll('.result');if(found.length===1)found[0].click()};$('next3').onclick=()=>model&&setStep(4);$('next4').onclick=()=>{if(validateSchedule())setStep(5)};$('travelEnabled').onchange=()=>{$('travelField').classList.toggle('hide',!$('travelEnabled').checked);refreshDiscount()};$('next5').onclick=()=>{if(validatePrice())setStep(7);else document.querySelectorAll('.step:not(.hide) details').forEach(d=>d.open=true)};document.querySelectorAll('[data-back]').forEach(b=>b.onclick=()=>setStep(Number(b.dataset.back)));$('create').onclick=async()=>{
  if(creationState!=='idle')return;
  const b=$('create');setCreationState('checking');$('grantBox').classList.add('hide');let requestStarted=false;
  try{
    if(initialModelId&&model?.model_id!==initialModelId)throw Error('โมเดลไม่ตรงกับต้นทางที่เลือก กรุณาเลือกใหม่');
    const payload=readPayload();
    if(!(await checkReadiness(true))){setCreationState('idle');return}
    setCreationState('submitting');requestStarted=true;
    const data=await api('/v1/admin/job/create',{method:'POST',body:JSON.stringify(payload)});
    if (location.hostname === 'mmd-admin-console-3143-staging.malemodel-bkk.workers.dev' &&
        data.fixture === true && data.ok === true && data.session_id && data.payment_ref &&
        data.customer_payment_url === location.origin + '/qa/create-job/evidence') {
      setCreationState('created');
      b.textContent = 'สร้างงานจำลองแล้ว';
      show('สร้าง Payment intent จำลองแล้ว · รอบทดสอบนี้ไม่มีลิงก์ชำระสำหรับลูกค้า');
      return;
    }
    if(data.session_id&&data.confirmation_release_state==='agreed_no_deposit'){
      setCreationState('created');b.textContent='สร้างงานแล้ว';
      const notice=$('notice');
      notice.replaceChildren(document.createTextNode('สร้างงานสำเร็จ · ชำระเมื่อจบงาน · Session '+data.session_id));
      notice.className='notice ok';notice.classList.remove('hide');
      for(const [url,label,requiredPath] of [[data.customer_confirmation_url,'ลิงก์ยืนยันลูกค้า','/sigil/confirm/job-confirmation'],[data.model_confirmation_url,'ลิงก์ยืนยันนายแบบ','/sigil/confirm/job-model']]){
        try{
          const target=new URL(url);
          if(target.protocol!=='https:'||!['mmdbkk.com','www.mmdbkk.com','sigil.mmdbkk.com'].includes(target.hostname)||target.pathname!==requiredPath||!target.searchParams.has('t'))continue;
          const field=document.createElement('input');field.readOnly=true;field.value=target.href;field.setAttribute('aria-label',label);
          const caption=document.createElement('p');caption.textContent=label;
          notice.append(caption,field);
        }catch{}
      }
      return;
    }
    const customerUrl=paymentConfirmationUrl(data.customer_payment_url);
    if(!data.session_id||!customerUrl){setCreationState('review');showCreationRecovery(data,'คำขอสร้างงานตอบกลับแล้ว แต่ยังยืนยันลิงก์ชำระไม่ได้ กรุณาตรวจงานเดิมก่อน ไม่ต้องสร้างซ้ำ');return}
    setCreationState('created');b.textContent='สร้างงานแล้ว';$('notice').replaceChildren();$('notice').className='notice ok';$('notice').classList.remove('hide');
    const title=document.createElement('strong');title.textContent='สร้างงานสำเร็จ · Session '+data.session_id;$('notice').append(title);
    function addPaymentLink(url,label,buttonLabel,primary){
      const caption=document.createElement('p');caption.textContent=label;
      const field=document.createElement('textarea');field.readOnly=true;field.rows=3;field.value=url;field.className='payment-url';field.setAttribute('aria-label',label);
      const copy=document.createElement('button');copy.type='button';copy.className=primary?'btn':'btn secondary';copy.textContent=buttonLabel;
      copy.onclick=async()=>{try{await navigator.clipboard.writeText(url);copy.textContent='คัดลอก URL แล้ว'}catch{field.focus();field.select();copy.textContent='เลือก URL แล้ว กดคัดลอก'}};
      $('notice').append(caption,field,copy);
    }
    addPaymentLink(customerUrl,'ลิงก์หลัก · ชำระเงินบนเว็บ','คัดลอก URL หน้าชำระบนเว็บ',true);
    const lineUrl=paymentMiniAppUrl(data.customer_payment_url);
    if(lineUrl)addPaymentLink(lineUrl,'ลิงก์สำรอง · LINE Mini App','คัดลอก URL ชำระมัดจำผ่าน LINE',false);
    const partnerUrl=(()=>{try{const u=new URL((data.linkage||{}).partner_dashboard_url||'');return u.protocol==='https:'&&['mmdbkk.com','www.mmdbkk.com'].includes(u.hostname)&&u.pathname==='/partner/dashboard'&&!u.username&&!u.password&&!u.hash&&Array.from(u.searchParams.keys()).join()==='session_id'?u.toString():null}catch{return null}})();
    if(partnerUrl){const pCap=document.createElement('p');pCap.textContent='งาน Partner · ลิงก์ My Partner Dashboard (โมเดลติดต่อผ่าน Partner)';const pField=document.createElement('textarea');pField.readOnly=true;pField.rows=2;pField.value=partnerUrl;pField.className='payment-url';pField.setAttribute('aria-label','URL My Partner Dashboard');const pCopy=document.createElement('button');pCopy.type='button';pCopy.className='btn secondary';pCopy.textContent='คัดลอก URL My Partner';pCopy.onclick=async()=>{try{await navigator.clipboard.writeText(partnerUrl);pCopy.textContent='คัดลอก URL แล้ว'}catch{pField.focus();pField.select();pCopy.textContent='เลือก URL แล้ว กดคัดลอก'}};$('notice').append(pCap,pField,pCopy)}
    if(data.message){const message=document.createElement('p');message.textContent=data.message;$('notice').append(message)}
  }catch(error){
    const outcome=error.body&&error.body.creation_outcome;
    const uncertain=requestStarted&&(outcome!=='not_created'&&(Boolean(outcome)||!error.status||error.status>=500));
    if(uncertain){setCreationState('review');showCreationRecovery(error.body||{});return}
    setCreationState('idle');show(error.message,true);$('create').disabled=true;
    if(error.body&&error.body.jobs)showExistingJobs(error.body.jobs);
    if(String(error.message).includes('AUTHORITATIVE_MEMBER_NOT_FOUND')||error.code==='AUTHORITATIVE_MEMBER_NOT_FOUND')$('grantBox').classList.remove('hide');
  }
};$('grantConfirm').onchange=()=>{$('grant').disabled=!$('grantConfirm').checked};$('grant').onclick=async()=>{if(initialModelId&&(!['https://mmdbkk.com','https://www.mmdbkk.com'].includes(location.origin)||location.pathname.replace(/\\/$/,'')!=='/internal/admin/jobs/create-job')){show('ตัวอย่างสำหรับรีวิว ยังไม่เปิดสร้างงาน',true);return}if(!$('grantConfirm').checked||creationState!=='idle')return;const b=$('grant');b.disabled=true;try{const payload=readPayload();const approvedKey=JSON.stringify(payload);if(payload.job_visibility!=='private'||readinessKey!==approvedKey||readinessResult?.code!=='AUTHORITATIVE_MEMBER_NOT_FOUND'||approvedOwnerGrantKey===approvedKey){$('grantResult').textContent='กรุณาตรวจสิทธิ์และงานเดิมอีกครั้งก่อนอนุมัติ';return}payload.owner_grant_reason_code='AUTHORITATIVE_MEMBER_NOT_FOUND';const d=await api('/v1/admin/job/owner-grant',{method:'POST',body:JSON.stringify(payload)});if(d.grant_status==='pending'){approvedOwnerGrantKey=approvedKey;readinessSequence++;readinessKey='';readinessResult=null;show('สิทธิ์เฉพาะงานอนุมัติแล้ว ยังไม่ได้สร้างงาน · กำลังตรวจความพร้อมอีกครั้ง');$('grantBox').classList.add('hide');$('grantResult').textContent='สิทธิ์นี้ใช้ได้กับรายละเอียดงานที่อนุมัติเท่านั้น หากเปลี่ยนรายละเอียดต้องตรวจสิทธิ์ใหม่';await checkReadiness()}else{$('grantResult').textContent='ระบบยังไม่ยืนยันสิทธิ์เฉพาะงาน'}}catch(e){$('grantResult').textContent=e.message}finally{b.disabled=!$('grantConfirm').checked}};setStep(0);loadRequestedClient()
})();</script></body></html>`;

export function handleCreateJobWorkerPage(request) {
  const headers = new Headers({
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store, private",
    "x-mmd-route-owner": "admin-worker-api-create-job",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src https: data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    "x-content-type-options": "nosniff",
    "referrer-policy": "same-origin",
  });
  return new Response(request.method === "HEAD" ? null : PAGE, { status: 200, headers });
}
