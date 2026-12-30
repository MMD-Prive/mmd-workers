// CEO-specific v537 template. Admin continues to use its own Money Control page.
// Only the existing review contract may authorize a receipt or membership.
import { PAYMENT_JOB_SUGGESTIONS_SCRIPT } from "../../admin-worker/src/payment-job-suggestions.mjs";
import { heldDocumentNavigation, renderHeldDocumentPage } from "../../admin-worker/src/held-document-review-ui.js";

const PAGE = `<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <meta name="robots" content="noindex,nofollow">
  <title>Money Control · MMD</title>
  <style>
@font-face{font-family:"LINE Seed Sans TH";font-style:normal;font-weight:400;font-display:swap;src:url("https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6a619dd598baf067153fd1cc_LINESeedSansTH_W_Rg.woff2") format("woff2")}
@font-face{font-family:"LINE Seed Sans TH";font-style:normal;font-weight:700;font-display:swap;src:url("https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6a619dd4dc8d84b48cc84959_LINESeedSansTH_W_Bd.woff2") format("woff2")}
    button,input,select,textarea{font:inherit}h1,h2,h3{font-weight:700}body{font-synthesis:none}
    @font-face{font-family:"LINE Seed Sans TH";src:url("https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6a619dd598baf067153fd1cc_LINESeedSansTH_W_Rg.woff2") format("woff2");font-style:normal;font-weight:400;font-display:swap}
    @font-face{font-family:"LINE Seed Sans TH";src:url("https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6a619dd4dc8d84b48cc84959_LINESeedSansTH_W_Bd.woff2") format("woff2");font-style:normal;font-weight:700;font-display:swap}
    @font-face{font-family:"LINE Seed Sans TH";src:url("https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6a619dd5cdf166a1e9e45b98_LINESeedSansTH_W_XBd.woff2") format("woff2");font-style:normal;font-weight:800;font-display:swap}
    :root{color-scheme:light;--ink:#26332c;--muted:#68756b;--line:#dce4da;--paper:#f7f9f5;--white:#fff;--green:#31563c;--gold:#b89550;--warn:#805c1f;--bad:#8c3e37}
    *{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.5 "LINE Seed Sans TH","Noto Sans Thai",system-ui,sans-serif}
    button,input,select,textarea{font:inherit}body{font-synthesis:none;-webkit-font-smoothing:antialiased}
    main{width:min(1120px,calc(100% - 32px));margin:0 auto;padding:18px 0 56px}.brand{display:flex;justify-content:space-between;align-items:center;gap:16px;border-bottom:1px solid var(--line);padding:6px 0 13px;color:var(--muted);font-size:13px}.brand strong{color:var(--green);letter-spacing:.08em}
    h1{margin:20px 0 4px;font-size:clamp(27px,4vw,38px);line-height:1.15;letter-spacing:-.03em}.lead{max-width:780px;margin:0;color:var(--muted);font-size:14px}
    .notice{margin-top:14px;padding:12px 14px;border:1px solid #e7d4a4;border-radius:12px;background:#fffaf0;color:#594619;font-size:14px}.notice strong{display:block;margin-bottom:2px}
    .steps{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:14px 0}.step{padding:12px 14px;border:1px solid var(--line);border-radius:12px;background:var(--white)}.step b{display:inline-grid;place-items:center;width:24px;height:24px;margin-right:7px;border-radius:50%;background:#edf3e9;color:var(--green);font-size:13px}.step strong{font-size:14px}.step p{margin:5px 0 0;color:var(--muted);font-size:12px}
    .queue{margin-top:16px;border:1px solid var(--line);border-radius:16px;background:var(--white);overflow:hidden}.q-head{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:14px 16px;border-bottom:1px solid var(--line)}.q-head h2{margin:0;font-size:18px}.q-head p{margin:3px 0 0;color:var(--muted);font-size:12px}.controls{display:flex;gap:8px;flex-wrap:wrap;padding:12px 14px;border-bottom:1px solid var(--line)}.controls input,.controls select{min-height:42px;border:1px solid #cbd7ca;border-radius:9px;background:#fff;padding:0 11px;color:var(--ink);font:inherit}.controls input{min-width:220px;flex:1}.controls select{max-width:190px}.q-status{padding:13px 16px;color:var(--muted);font-size:14px}.q-status[data-kind=error]{color:var(--bad)}.q-list{display:grid}.q-row{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(140px,.7fr) minmax(180px,.9fr) auto;align-items:center;gap:10px;padding:12px 16px;border:0;border-bottom:1px solid #edf0eb;background:#fff;color:inherit;text-align:left;text-decoration:none}.q-row:hover,.q-row:focus-visible{background:#f6f8f3;outline:2px solid #8ca28b;outline-offset:-2px}.q-person{min-width:0}.q-person strong,.q-person small{display:block;overflow-wrap:anywhere}.q-person small,.q-meta{color:var(--muted);font-size:12px}.q-amount{font-weight:750;font-variant-numeric:tabular-nums}.badge{display:inline-flex;max-width:170px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:3px 8px;border:1px solid var(--line);border-radius:99px;color:var(--muted);font-size:11px}.badge.review{color:var(--warn);border-color:#e7d4a4}.badge.duplicate{color:var(--bad);border-color:#e7b5af}.open{color:var(--green);font-size:13px;font-weight:750;white-space:nowrap}.foot{padding:12px 16px;color:var(--muted);font-size:12px}
    #upload-form{display:grid;gap:12px}#upload-form label{display:grid;gap:6px}#upload-form input,#upload-form select{max-width:100%;min-height:44px}#upload-status a{display:block;color:#78350f;text-decoration:underline}#upload-job{overflow-wrap:anywhere}
    [hidden]{display:none!important}.detail{margin-top:14px;padding:16px;border:1px solid var(--line);border-radius:14px;background:#fff}.detail-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}.detail-head h2{margin:0;font-size:20px;overflow-wrap:anywhere}.detail-head p{margin:4px 0 0;color:var(--muted);font-size:12px}.detail-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:12px}.detail-cell{min-width:0;padding:10px;border:1px solid #e7ebe4;border-radius:9px}.detail-cell dt{color:var(--muted);font-size:11px}.detail-cell dd{margin:3px 0 0;overflow-wrap:anywhere;font-weight:650}.evidence{display:grid;place-items:center;min-height:180px;margin-top:12px;padding:12px;border:1px solid var(--line);border-radius:10px;background:#f7f9f5;color:var(--muted);text-align:center}.evidence img{max-width:100%;max-height:58vh;object-fit:contain}.detail-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}.detail-actions a,.detail-actions button,.q-head button{display:inline-flex;align-items:center;justify-content:center;min-height:42px;padding:0 13px;border:1px solid var(--green);border-radius:9px;background:var(--green);color:#fff;text-decoration:none;font:inherit;font-size:13px;font-weight:700;cursor:pointer}.detail-actions .secondary{background:#fff;color:var(--green)}
    @media(max-width:700px){main{width:calc(100% - 20px);padding-top:10px}.brand{align-items:flex-start;flex-direction:column;gap:2px}.steps{grid-template-columns:1fr;gap:6px}.step{padding:9px 11px}.step p{margin-left:32px}.q-head{align-items:flex-start;flex-direction:column}.controls{display:grid;grid-template-columns:1fr 1fr}.controls input{min-width:0;grid-column:1/-1}.controls select{max-width:none;width:100%}.q-row{grid-template-columns:minmax(0,1fr) auto;gap:4px 8px;padding:11px}.q-person{grid-column:1}.q-amount{grid-column:2;grid-row:1;text-align:right}.q-meta{grid-column:1}.open{grid-column:2;grid-row:2}.badge{max-width:130px}.foot{padding:10px 11px}}

    :root{--ink:#24272c;--muted:#59616c;--line:#d6dbe1;--paper:#fff;--green:#87421e}
    a{color:#87421e}button:focus-visible,a:focus-visible{outline:3px solid #b45309;outline-offset:3px}
    .brand strong{color:#87421e}.notice{padding:9px 12px;margin-top:10px}.steps{margin:10px 0}.step p{display:none}
    body.proof-focused .steps,body.proof-focused .notice{display:none}
    body.proof-focused h1{font-size:26px;margin-top:14px}
    .detail-actions button,.q-head button{background:#ffdfc5;color:#572b13;border-color:#d4a27c;min-height:44px}
    .review-layout{display:grid;gap:16px;margin-top:12px;align-items:start}
    .evidence{margin:0;padding:10px;background:#eef0f3;min-width:0;min-height:0}
    .evidence img{display:block;width:auto;max-width:100%;max-height:min(52vh,480px);max-height:min(52svh,480px);height:auto;object-fit:contain}
    .evidence a{display:block;padding:10px;font-weight:700}
    .detail-grid{margin:0}.detail-cell dt{font-size:13px}.detail-cell dd{font-size:17px}
    .suggestion-list{display:grid;gap:8px}.suggestion{display:grid;gap:4px;padding:12px;border:1px solid var(--line);border-radius:10px;background:#fff9f2;text-align:left;color:var(--ink);cursor:pointer}.suggestion small{color:var(--muted)}.suggestion:disabled{opacity:.6;cursor:wait}
    #decision-status{white-space:pre-line}#extract-status{flex-basis:100%;margin:0}
    @media(min-width:900px){.review-layout{grid-template-columns:minmax(0,1.15fr) minmax(300px,1fr)}.detail-grid{grid-template-columns:1fr 1fr}}
    @media(max-width:700px){.brand span{display:none}.lead{font-size:13px}.detail{padding:12px}.detail-head{flex-wrap:wrap}.detail-actions button{flex:1}.detail-actions label{flex-basis:100%!important}.detail-grid{gap:6px}}
  </style>
</head>
<body><!-- Payment authority: payments-worker --><main>
  <header class="brand"><strong>MMD PRIVÉ · MONEY CONTROL</strong><span>งานตรวจหลักฐานการชำระเงิน</span></header>
  <h1>รับเงิน / ตรวจสลิป</h1>
  <p class="lead">เริ่มจากหลักฐานที่รอตรวจ แล้วทำตามข้อมูลจริงในสลิปและรายการงาน การรับสลิปเข้าคิวเป็นเพียงการรับหลักฐาน ไม่ได้ยืนยันว่าเงินเข้า</p>
  <aside class="notice"><strong>ขอบเขตการตัดสิน</strong>ยืนยันรับเงินได้เฉพาะเมื่อผู้มีสิทธิ์ตรวจหลักฐาน ยอด ลูกค้า และงานครบ แล้วส่งคำตัดสินผ่านระบบเดิมเท่านั้น</aside>
  <section class="steps" aria-label="ลำดับงานตรวจรับเงิน">
    <article class="step"><b>1</b><strong>เปิดหลักฐาน</strong><p>เลือกสลิปที่ต้องตรวจ หรือใช้ลิงก์ตรงเมื่อมี Proof ID</p></article>
    <article class="step"><b>2</b><strong>เทียบยอดและลูกค้า/งาน</strong><p>เทียบภาพสลิปกับยอดที่คาดและรายการงานที่ตรงกัน หากไม่ชัดให้บันทึกปัญหาแทน</p></article>
    <article class="step"><b>3</b><strong>บันทึกผลตรวจ</strong><p>ยืนยันเฉพาะเมื่อหลักฐานครบ หรือบันทึกปัญหา/ปฏิเสธพร้อมเหตุผล</p></article>
  </section>
  <section id="proof-missing" class="notice" hidden role="alert"><strong>ไม่พบสลิปที่ระบุ</strong>ลิงก์ไม่ชัดเจนหรือรายการไม่อยู่ในคิว กรุณาเลือกสลิปจากคิวด้วยตัวเอง <a href="/internal/ceo/payment-slip-inbox">เปิดคิวทั้งหมด</a></section>
    <style id="ceo-owner-style">
    #owner-panel,#owner-dialog{color:#283039;background:white;border:1px solid #d6dbe1;border-radius:14px;padding:16px;overflow-wrap:anywhere;font-size:15px}
    #owner-panel{margin:16px 0;scroll-margin-top:18px}
    #owner-dialog{width:min(396px,calc(100% - 32px));max-height:90dvh;overflow:auto;padding:20px}
    #owner-dialog::backdrop{background:rgba(17,26,39,.58)}
    :is(#owner-panel,#owner-dialog) [hidden], #owner-panel[hidden],#owner-dialog:not([open]){display:none!important}
    .owner-label{font-weight:700;letter-spacing:.12em;color:#87421e;font-size:11px}
    .owner-title{margin:5px 0;font-size:21px;line-height:1.4}
    .owner-total{font-size:27px;font-weight:750;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
    .owner-table{margin:12px 0;display:grid;gap:0}
    .owner-table div{padding:7px 0;border-top:1px solid #e3e6ea;display:flex;justify-content:space-between;gap:12px}
    .owner-table dt{font-size:13px;color:#59616c}
    .owner-table dd{margin:0;max-width:65%;text-align:right;font-weight:600}
    .owner-note{margin:8px 0;line-height:1.55;font-size:14px}
    .owner-alert{border-radius:9px;background:#fff6e7;color:#713c15;padding:10px 12px}
    .owner-ready{border-radius:9px;background:#edf6f0;color:#215e43;padding:10px 12px}
    :is(#owner-panel,#owner-dialog) button{width:100%;min-height:46px;border-radius:10px;padding:10px 12px;font-weight:700;cursor:pointer;margin-top:9px;border:1px solid #bf7843;background:#ffdfc5;color:#542709}
    #owner-dialog #owner-back{background:#fff!important;color:#3b434c!important;border-color:#c8cfd6!important}
    #owner-panel button:disabled,#owner-dialog button:disabled{opacity:.65;cursor:wait}
    #owner-dialog:focus-visible{outline:none}
    #proof-missing{margin:14px 0}
    #proof-detail[data-closed] #owner-panel~:not(dialog),#proof-detail[data-closed] #detail-grid{display:none!important}
    #proof-detail[data-closed] #owner-panel{margin-bottom:0}
    #owner-note .owner-ready,#owner-note .owner-alert{font-weight:600;line-height:1.6}
    #owner-dialog #owner-confirm,#owner-panel #owner-approve{font-weight:700!important}
    #owner-panel,#owner-dialog{min-width:0}
    #proof-detail .detail-cell dd,.q-row .q-meta{overflow-wrap:anywhere}
    #owner-note .owner-ready{white-space:pre-line}
    </style>
  <section id="proof-detail" class="detail" aria-label="รายละเอียดหลักฐาน" hidden>
    <header class="detail-head"><div><h2 id="detail-title">รายละเอียดหลักฐาน</h2><p id="detail-note">ข้อมูลอ่านจากระบบหลังบ้าน · ไม่ใช่การยืนยันเงิน</p></div><a class="secondary" id="back-queue" href="/internal/ceo/payment-slip-inbox">กลับคิวทั้งหมด</a></header>
    <div class="review-layout"><div id="evidence-view" class="evidence" role="status" aria-live="polite">กำลังเปิดหลักฐาน\u2026 0%</div><dl id="detail-grid" class="detail-grid"></dl></div>
    <section id="owner-panel" hidden tabindex="-1" aria-label="ตรวจรับเงิน">
      <div class="owner-label">OFFICIAL VERIFY</div>
      <div id="owner-summary"></div>
      <div id="owner-note" class="owner-note" role="status" aria-live="polite"></div>
      <button type="button" id="owner-approve" hidden disabled>ตรวจสอบก่อนรับเงิน</button>
    </section>
    <dialog id="owner-dialog" aria-labelledby="owner-title">
      <div class="owner-label">OFFICIAL VERIFY</div>
      <h2 id="owner-title" class="owner-title">ยืนยันการรับเงิน</h2>
      <div id="owner-check"></div>
      <p class="owner-note owner-alert">ยืนยันเมื่อเห็นยอดเข้าบัญชีจริงแล้วเท่านั้น</p>
      <button type="button" id="owner-confirm" disabled>ยืนยันรับเงิน</button>
      <button type="button" id="owner-back" class="secondary" autofocus>กลับไปตรวจสลิป</button>
    </dialog>
    <section class="detail-actions" aria-label="อ่านข้อมูลสลิป"><button id="extract-slip" type="button">อ่านยอดและเวลาจากสลิปอีกครั้ง</button><p id="extract-status" role="status" aria-live="polite"></p></section>
    <section class="detail-actions" aria-label="บันทึกผลตรวจ"><label class="detail-cell" style="flex:1"><span>เหตุผลที่บันทึก</span><textarea id="decision-reason" rows="2" style="display:block;width:100%;margin-top:6px;padding:8px;border:1px solid #cbd7ca;border-radius:8px;font:inherit" placeholder="ระบุเหตุผลก่อนบันทึกปัญหาหรือปฏิเสธ"></textarea></label><button id="log-issue" type="button" class="secondary">บันทึกปัญหาข้อมูล</button><button id="reject-proof" type="button" class="secondary">ปฏิเสธหลักฐาน</button></section>
    <section id="decision-confirm" class="detail-cell" hidden><p id="decision-prompt"></p><div class="detail-actions"><button id="confirm-decision" type="button">ยืนยันบันทึก</button><button id="cancel-decision" type="button" class="secondary">กลับไปตรวจ</button></div></section>
    <p id="decision-status" class="q-status" role="status" aria-live="polite"></p>
    <section aria-label="งานที่อาจตรงกับสลิป"><h3>งานที่อาจตรงกับยอดนี้</h3><p id="suggestion-status" role="status">อ่านยอดจากสลิปเพื่อค้นหางานที่ยังขาดหลักฐาน</p><div id="suggestion-list" class="suggestion-list"></div><button id="suggestion-refresh" type="button">ค้นหางานจากยอดอีกครั้ง</button><p>ค้นจาก 100 งานล่าสุด · ยอดตรงก่อน แล้วใกล้เคียงไม่เกิน 10% (อย่างน้อย 500 สูงสุด 2,000 บาท) · เป็นเพียงตัวช่วยเลือก กรุณาตรวจลูกค้าและงานก่อนบันทึก</p></section>
    <section aria-label="ผูกสลิปกับงาน"><h3>เลือกลูกค้าและงานของสลิป</h3><button id="binding-jobs" type="button">โหลดงานล่าสุด</button><p>แสดงสูงสุด 100 งานล่าสุด เลือกจากชื่อลูกค้าและน้อง</p><select id="binding-job" aria-label="ลูกค้าและงาน"><option value="">เลือกงาน</option></select><select id="binding-stage" aria-label="ประเภทเงินที่ผูก"><option value="final">ยอดคงเหลือ</option><option value="deposit">มัดจำ</option><option value="full">เต็มจำนวน</option></select><button id="binding-preview" type="button">ตรวจการจับคู่</button><p id="binding-status" role="status"></p><label><input id="binding-checked" type="checkbox">ตรวจภาพสลิปแล้ว ตรงกับลูกค้าและงานที่เลือก</label><label>เหตุผลการจับคู่<input id="binding-reason" minlength="10" maxlength="600"></label><button id="binding-save" type="button" disabled>บันทึกการผูกงาน</button><p>การผูกงานยังไม่ยืนยันเงินเข้า</p></section>
    <nav class="detail-actions"><a id="continue-review" href="/internal/admin/payments?mmd_worker_view=existing">เปิด flow เดิมเพื่ออนุมัติรับเงิน / ตรวจงานเพิ่มเติม</a></nav>
  </section>
  <section class="queue" aria-label="คิวหลักฐานการชำระเงิน">
    <header class="q-head"><div><h2>หลักฐานที่รอตรวจ</h2><p id="queue-scope">รายการล่าสุดสูงสุด 100 รายการ · เมื่อเปิดจากงานจะค้นเฉพาะงานนั้นโดยตรง</p></div><button id="refresh" type="button">โหลดคิวล่าสุด</button></header>
    <div class="controls"><input id="search" type="search" placeholder="ค้นชื่อ, Proof ID, งาน หรือ Payment Reference" aria-label="ค้นในรายการที่โหลด"><select id="status-filter" aria-label="กรองสถานะ"><option value="">ทุกสถานะ</option></select><select id="stage-filter" aria-label="กรองประเภทเงิน"><option value="">ทุกประเภทเงิน</option></select><select id="channel-filter" aria-label="กรองช่องทาง"><option value="">ทุกช่องทาง</option></select></div>
    <p id="q-status" class="q-status" role="status" aria-live="polite">กำลังโหลดคิว\u2026</p><div id="q-list" class="q-list"></div>
    <section id="upload-panel" class="detail" hidden><details><summary>อัปโหลดสลิปให้งานนี้</summary><p id="upload-job"></p><form id="upload-form"><label>รูปสลิป <input id="upload-file" type="file" accept="image/jpeg,image/png,image/webp" required></label><label>ที่มาของสลิป <select id="upload-source"><option value="line_ofc">ลูกค้าส่งทาง LINE</option><option value="cdm_paper">สลิปกระดาษ</option></select></label><label>ประเภทเงิน <select id="upload-stage"><option value="deposit">มัดจำ</option><option value="final">ยอดคงเหลือ</option><option value="full">เต็มจำนวน</option><option value="tips">ทิป</option></select></label><div class="detail-actions"><button id="upload-submit" type="submit">อัปโหลดเข้าคิวตรวจ</button></div></form><p id="upload-status" role="status" aria-live="polite"></p></details></section>
    <p class="foot">การรับสลิปเข้าคิวไม่ใช่การยืนยันเงิน · การเปิดรายการจะใช้หน้าตรวจเดิมและกติกาเดิม · อัปโหลดเองอยู่ในเครื่องมือเดิมเมื่อหลักฐานยังไม่เข้าคิว</p>
  </section>
</main>
<script>
(()=>{
  ${PAYMENT_JOB_SUGGESTIONS_SCRIPT}
  const params=new URL(location.href).searchParams,sessionFocus=params.get('session_id')||'';
  const proofIds=params.getAll('proof_id');
  const proofFocus=proofIds.length===1 && /^[A-Za-z0-9_-]{1,120}$/.test(proofIds[0]) ? proofIds[0] : '';
  const el=id=>document.getElementById(id);
  const proofKey=r=>pick(r,['proof_id','id']);
  if(proofFocus)document.body?.classList?.add('proof-focused');
  const status=document.getElementById('q-status'),list=document.getElementById('q-list'),search=document.getElementById('search');
  const detail=document.getElementById('proof-detail'),detailGrid=document.getElementById('detail-grid'),evidence=document.getElementById('evidence-view');
  const filters=[['status-filter',['status','proof_status'],'ทุกสถานะ'],['stage-filter',['payment_stage','stage'],'ทุกประเภทเงิน'],['channel-filter',['source_channel','channel','source'],'ทุกช่องทาง']];
  let records=[],loadState='loading',loadVersion=0;
  const uploadPanel=document.getElementById('upload-panel');
  const text=(v)=>typeof v==='string'?v:(typeof v==='number'&&Number.isFinite(v)?String(v):'');
  const pick=(r,keys)=>{for(const k of keys){const v=r[k];if(typeof v==='string'||typeof v==='number')if(String(v).trim())return text(v)}return ''};
  const flattened=(r)=>{const out={...r};for(const v of Object.values(r)){if(v&&typeof v==='object'&&!Array.isArray(v))for(const [k,x] of Object.entries(v))if(!(k in out))out[k]=x}return out};
  const money=(v)=>{const n=Number(v);return v===null||v===undefined||v===''||!Number.isFinite(n)||n<=0?'ยังอ่านยอดไม่ได้':n.toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2})+' บาท'};
  const node=(tag,cls,value)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(value!==undefined)e.textContent=value;return e};
  function href(r){const p=pick(r,['proof_id','id']);if(!/^[A-Za-z0-9_-]{1,120}$/.test(p))return null;const u=new URL('/internal/ceo/payment-slip-inbox',location.origin);u.searchParams.set('proof_id',p);const sid=pick(r,['session_id','job_ref','session_ref','job_id'])||sessionFocus;if(sid)u.searchParams.set('session_id',sid);return u.pathname+u.search}
  function filtered(){let rows=records.slice();if(sessionFocus)rows=rows.filter(r=>pick(r,['session_id','job_ref','session_ref','job_id'])===sessionFocus);const q=search.value.trim().toLocaleLowerCase();if(q)rows=rows.filter(r=>Object.values(r).some(v=>typeof v==='string'||typeof v==='number'?String(v).toLocaleLowerCase().includes(q):false));for(const [id,keys] of filters){const v=document.getElementById(id).value;if(v)rows=rows.filter(r=>pick(r,keys)===v)}return rows}
  function customerDisplay(r){
    if(r.customer_display_state==='conflict')return 'ข้อมูลลูกค้าขัดกัน';
    if(r.customer_display_state==='unavailable')return 'อ่านข้อมูลลูกค้าไม่ได้';
    if(r.customer_display_state==='missing')return 'ยังไม่ผูกลูกค้า';
    if(r.customer_display_state==='matched')return r.verified_customer_display||'ผูกลูกค้าแล้ว · ยังไม่มีชื่อ';
    return pick(r,['client_display','per_rename','remembered_name','client_name','customer_name'])||'ยังไม่ผูกลูกค้า';
  }
  function row(r){const a=href(r);if(!a)return null;const e=node('a','q-row');e.href=a;const who=node('span','q-person');who.append(node('strong','',customerDisplay(r)));const secondary=[r.verified_membership_status,pick(r,['proof_id','id']),pick(r,['payment_ref'])].filter(Boolean).join(' · ');who.append(node('small','',secondary||'ไม่มีเลขอ้างอิง'));const amount=node('span','q-amount','สลิป: '+money(pick(r,['evidence_amount_thb','proof_amount_thb','amount_thb','amount'])));const expected=pick(r,['expected_amount_thb','expected_amount']);const meta=node('span','q-meta',['คาดไว้: '+money(expected),pick(r,['payment_stage','stage']),pick(r,['session_id','job_ref','session_ref','job_id']),pick(r,['received_at','created_at'])].filter(Boolean).join(' · '));const act=node('span','open','เปิดตรวจ \u2192');const statusText=pick(r,['status','proof_status']);if(r.session_binding?.duplicate_of_proof_id)act.append(node('span','badge duplicate',' หลักฐานซ้ำ'));if(statusText)act.append(node('span','badge review',' '+statusText));e.append(who,amount,meta,act);return e}
  const detailFields=[['สถานะ',['status','proof_status']],['ประเภทเงิน',['payment_stage','stage']],['ยอดในหลักฐาน',['evidence_amount_thb','proof_amount_thb','amount_thb','amount']],['ยอดที่คาด',['expected_amount_thb','expected_amount']],['ลูกค้า',[]],['สถานะสมาชิก',['verified_membership_status']],['งาน / Session',['session_id','job_ref','session_ref','job_id']],['Payment Reference',['payment_ref']],['ช่องทางรับ',['source_channel','channel','source']],['โอนเมื่อ',['paid_at','transfer_at']],['รับเมื่อ',['received_at','created_at']],['การอ่านหลักฐาน',['extraction_status','ocr_status']],['ประเด็นตรวจ',['extraction_issues','issues']]];
  let evidenceUrl='',evidenceRequest=0,pendingDecision=null,decisionRequest=null,decisionBusy=false;
  function renderDetail(r){detail.hidden=false;detailGrid.replaceChildren();const pid=pick(r,['proof_id','id']);document.getElementById('detail-title').textContent=customerDisplay(r);document.getElementById('detail-note').textContent='Proof ID: '+pid+' · สถานะรับเงิน: '+(pick(r,['status','proof_status'])||'ไม่ทราบ')+' · ข้อมูลนี้ไม่ใช่การยืนยันเงิน';const continueUrl=new URL('/internal/admin/payments',location.origin);continueUrl.searchParams.set('proof_id',pid);const sid=pick(r,['session_id','job_ref','session_ref','job_id']);if(sid)continueUrl.searchParams.set('session_id',sid);continueUrl.searchParams.set('mmd_worker_view','existing');document.getElementById('continue-review').href=continueUrl.pathname+continueUrl.search;for(const [label,keys] of detailFields){let value=label==='ลูกค้า'?customerDisplay(r):pick(r,keys);
    if(label==='สถานะสมาชิก'&&!r.customer_display_state)continue;
    if(label==='สถานะสมาชิก'&&!value)value='ยังยืนยันสถานะไม่ได้';
    if(keys.includes('evidence_amount_thb')||keys.includes('expected_amount_thb'))value=money(value);if(!value)continue;const cell=node('div','detail-cell'),dt=node('dt','',label),dd=node('dd','',value);cell.dataset.field=keys[0];cell.append(dt,dd);detailGrid.append(cell)}const duplicate=r.session_binding?.duplicate_of_proof_id;if(duplicate){const cell=node('div','detail-cell'),dt=node('dt','','ความสัมพันธ์หลักฐาน'),dd=node('dd','','รายการซ้ำของ '+duplicate);cell.append(dt,dd);detailGrid.append(cell)}evidence.replaceChildren();evidence.textContent='กำลังเปิดหลักฐานส่วนตัว\u2026';void loadEvidence(pid);const knownAmount=Number(pick(r,['evidence_amount_thb','proof_amount_thb','amount_thb','amount']));if(knownAmount>0&&!sid&&!r.session_binding&&!isMembership(r.payment_stage))void loadSuggestions(knownAmount,pick(r,['paid_at','transfer_at']))}
  function chooseDecision(decision){if(decisionBusy||ownerLocked||ownerDialog.open)return;if(decisionRequest&&decisionRequest.decision!==decision)return;pendingDecision=decision;document.getElementById('decision-confirm').hidden=false;document.getElementById('decision-prompt').textContent=decision==='issue'?'ยืนยันบันทึกปัญหานี้เป็น audit note โดยไม่เปลี่ยนสถานะเงิน?':'ยืนยันบันทึกการปฏิเสธหลักฐานเป็น audit note โดยไม่เปลี่ยนสถานะเงิน?'}
  async function submitDecision(){if(decisionBusy||!pendingDecision||ownerLocked||ownerDialog.open)return;const reason=document.getElementById('decision-reason'),statusLine=document.getElementById('decision-status'),proofId=proofFocus;if(!proofId)return;if(!decisionRequest){const detailText=reason.value.trim();if(detailText.replace(/s/g,'').length===0){statusLine.textContent='กรุณาระบุเหตุผลก่อน';return}decisionRequest={proof_id:proofId,decision:pendingDecision,admin_reason:'เหตุผลผู้ดูแล: '+detailText,idempotency_key:crypto.randomUUID()}}decisionBusy=true;document.getElementById('confirm-decision').disabled=true;statusLine.textContent='กำลังบันทึกผล\u2026';try{const res=await fetch('/v1/admin/payments/review',{method:'POST',credentials:'include',cache:'no-store',headers:{'content-type':'application/json',accept:'application/json','Idempotency-Key':decisionRequest.idempotency_key},body:JSON.stringify(decisionRequest)});const body=await res.json().catch(()=>null);if(!res.ok||body?.ok!==true)throw new Error('decision_unconfirmed');statusLine.textContent=(body.decision==='issue'?'บันทึกปัญหาแล้ว':'บันทึกการปฏิเสธแล้ว')+' · สถานะเงินไม่เปลี่ยน\\nเหตุผล: '+reason.value.trim()+'\\nเลขบันทึก: '+(body.audit_event_id||decisionRequest.idempotency_key);document.getElementById('decision-confirm').hidden=true;document.getElementById('log-issue').disabled=true;document.getElementById('reject-proof').disabled=true;decisionRequest=null;pendingDecision=null;clearOwner();reason.disabled=true}catch{statusLine.textContent='ยังยืนยันผลไม่ได้ · กดส่งคำขอเดิมอีกครั้งเพื่อให้ระบบตรวจ idempotency';document.getElementById('confirm-decision').textContent='ส่งคำขอเดิมอีกครั้ง'}finally{decisionBusy=false;document.getElementById('confirm-decision').disabled=false}}
  async function loadEvidence(pid){const request=++evidenceRequest;if(evidenceUrl){URL.revokeObjectURL(evidenceUrl);evidenceUrl=''}try{const res=await fetch('/v1/admin/payments/evidence?proof_id='+encodeURIComponent(pid),{credentials:'include',cache:'no-store',headers:{accept:'image/*,application/pdf'}});if(!res.ok)throw new Error('evidence_unavailable');const type=(res.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();if(!type.startsWith('image/')&&type!=='application/pdf')throw new Error('evidence_type_unavailable');const blob=await res.blob();if(!blob.size)throw new Error('evidence_empty');if(request!==evidenceRequest)return;evidenceUrl=URL.createObjectURL(blob);evidence.replaceChildren();if(type.startsWith('image/')){const img=node('img');img.alt='หลักฐานการชำระเงินส่วนตัว';img.src=evidenceUrl;evidence.append(img);const full=node('a','','เปิดภาพเต็ม / ซูมในแท็บใหม่');full.href=evidenceUrl;full.target='_blank';full.rel='noopener noreferrer';evidence.append(full);
      await img.decode();
      if(request!==evidenceRequest||pid!==proofFocus)return;
      ownerImage=true;
      if(!bindingBusy)void prepareOwner(bindingPreview?{session_id:bindingPreview.session_id,payment_stage:bindingPreview.payment_stage}:null);
      }else{const a=node('a','','เปิด PDF หลักฐานในแท็บใหม่');a.href=evidenceUrl;a.target='_blank';a.rel='noopener noreferrer';evidence.append(a)}}catch{if(request!==evidenceRequest)return;ownerImage=false;clearOwner();evidence.replaceChildren();evidence.textContent='เปิดหลักฐานไม่ได้จากหน้าตัวอย่างนี้ · ใช้ปุ่มทำรายการต่อเพื่อเปิดผ่าน review flow เดิม'}}
  function draw(){if(loadState!=='ready')return;list.replaceChildren();const rows=filtered();for(const r of rows){const e=row(r);if(e)list.append(e)}if(!rows.length){status.dataset.kind='';status.textContent=records.length?'ไม่พบรายการที่ตรงกับคำค้นหาหรือตัวกรอง':(sessionFocus?'ยังไม่มีสลิปที่รอตรวจของงานนี้ · อาจยังไม่ได้อัปโหลดหรือถูกตรวจแล้ว':'ยังไม่มีสลิปที่รอตรวจในคิวล่าสุด')}else{status.dataset.kind='';status.textContent='แสดง '+rows.length+' จาก '+records.length+' รายการที่โหลด'+(sessionFocus?' · เฉพาะงาน '+sessionFocus:'')+(proofFocus&&rows.some(r=>pick(r,['proof_id','id'])===proofFocus)?' · พบ Proof ID ที่ส่งมา':'')}}
  function facets(){for(const [id,keys,label] of filters){const select=document.getElementById(id);select.replaceChildren(new Option(label,''));const vals=[...new Set(records.map(r=>pick(r,keys)).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'th'));for(const v of vals)select.append(new Option(v,v))}}
  async function load(){
    if(ownerLocked)return;
    clearOwner(); ownerImage=false; ++evidenceRequest; ++suggestionVersion;
    if(evidenceUrl){URL.revokeObjectURL(evidenceUrl);evidenceUrl=''}
    bindingPreview=null;bindEl('save').disabled=true;
    detail.hidden=true; el('proof-missing').hidden=true;
    const version=++loadVersion;loadState='loading';records=[];uploadPanel.hidden=true;status.dataset.kind='';status.textContent='กำลังค้นหาสลิป\u2026 0%';list.replaceChildren();try{const queueUrl=new URL('/v1/admin/payments/review-queue',location.origin);queueUrl.searchParams.set('limit','100');queueUrl.searchParams.set('include_context','1');if(proofFocus)queueUrl.searchParams.set('proof_id',proofFocus);if(sessionFocus)queueUrl.searchParams.set('session_id',sessionFocus);const res=await fetch(queueUrl.pathname+queueUrl.search,{credentials:'include',cache:'no-store',headers:{accept:'application/json'}});const body=await res.json().catch(()=>null);if(version!==loadVersion)return;if(!res.ok||body?.ok!==true)throw new Error(res.status===401||res.status===403?'auth':body?.error||'queue_unavailable');const data=body?.data&&typeof body.data==='object'?body.data:body;if(!Array.isArray(data?.items)||(sessionFocus&&(data.scope!=='session'||data.session_id!==sessionFocus)))throw new Error('queue_incomplete');const rows=data.items;records=rows.map(flattened);const stamp=Date.now();records.sort((a,b)=>{const av=Date.parse(pick(a,['received_at','created_at'])),bv=Date.parse(pick(b,['received_at','created_at']));return(Number.isNaN(bv)?-stamp:bv)-(Number.isNaN(av)?-stamp:av)});loadState='ready';facets();draw();status.textContent+=' · โหลดครบ 100%';if(sessionFocus){document.getElementById('queue-scope').textContent='ค้นสลิปที่รอตรวจของงานนี้โดยตรง';document.getElementById('upload-job').textContent='งาน: '+sessionFocus;uploadPanel.hidden=false;}
    const matches=proofFocus?records.filter(r=>proofKey(r)===proofFocus):[];
    if(matches.length===1)renderDetail(matches[0]);
    else if(proofIds.length)el('proof-missing').hidden=false;
    }catch(error){if(version!==loadVersion)return;loadState='error';records=[];list.replaceChildren();status.dataset.kind='error';status.textContent=error.message==='auth'?'เซสชันผู้ดูแลหมดอายุหรือไม่มีสิทธิ์ · เข้าสู่ระบบแล้วลองใหม่':error.message==='payment_session_missing'?'ไม่พบงานนี้ · กลับไปตรวจลิงก์จากรายการงาน':'โหลดสลิปไม่สำเร็จ · กดโหลดคิวล่าสุดเพื่อลองใหม่'}}
  document.getElementById('upload-form').addEventListener('submit',async event=>{event.preventDefault();const button=document.getElementById('upload-submit'),message=document.getElementById('upload-status'),file=document.getElementById('upload-file').files[0];if(button.disabled||!sessionFocus||loadState!=='ready')return;if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>10*1024*1024){message.textContent='เลือกรูป JPG, PNG หรือ WebP ขนาดไม่เกิน 10 MB';return}button.disabled=true;message.textContent='กำลังอัปโหลด\u2026 0%';try{const form=new FormData();form.set('file',file);form.set('session_id',sessionFocus);form.set('source_channel',document.getElementById('upload-source').value);form.set('payment_stage',document.getElementById('upload-stage').value);const res=await fetch('/studio/api/payments/slip-intake',{method:'POST',credentials:'include',body:form});const body=await res.json().catch(()=>null);if(!res.ok||body?.ok!==true||!/^[-A-Za-z0-9_]{1,120}$/.test(body.proof_id||''))throw new Error('upload_failed');message.textContent=body.duplicate?'พบสลิปนี้ในระบบแล้ว · ไม่ได้สร้างซ้ำ':'อัปโหลดครบ 100% · รอตรวจ ยังไม่ยืนยันรับเงิน';const link=node('a','','เปิดตรวจสลิป');link.href=(typeof body.review_path==='string'&&/^\\/internal\\/admin\\/payments(?:\\/historical-backfill)?\\?proof_id=[A-Za-z0-9_-]+$/.test(body.review_path))?body.review_path:'/internal/admin/payments?proof_id='+encodeURIComponent(body.proof_id);message.append(link);await load()}catch{message.textContent='ยังยืนยันการอัปโหลดไม่ได้ หรือข้อมูลไม่ตรงงาน · ลองใหม่ด้วยภาพเดิม ระบบตรวจสลิปซ้ำให้'}finally{button.disabled=false}});
  document.getElementById('extract-slip').addEventListener('click',async()=>{const button=document.getElementById('extract-slip'),message=document.getElementById('extract-status');if(button.disabled||!proofFocus||ownerLocked)return;clearOwner();button.disabled=true;suggestionVersion++;suggestionList.replaceChildren();suggestionAmount=0;bindingReset();suggestionStatus.textContent='รอผลอ่านสลิป';message.textContent='กำลังอ่านสลิป\u2026 20%';try{const response=await fetch('/v1/admin/payments/review',{method:'POST',credentials:'include',cache:'no-store',headers:{'content-type':'application/json'},body:JSON.stringify({action:'extract_evidence',proof_id:proofFocus})});const data=await response.json();if(!response.ok||data?.ok!==true)throw Error(data?.error||'extraction_unavailable');const result=data.result||{};if(!(Number(result.amount_thb)>0))throw Error(data.extraction_error||'amount_not_found');for(const [key,label,value] of [['evidence_amount_thb','ยอดที่อ่านจากสลิป',money(result.amount_thb)],['paid_at','โอนเมื่อ',result.paid_at||'ยังอ่านเวลาไม่ได้']]){let cell=detailGrid.querySelector?.('[data-field="'+key+'"]');if(!cell){cell=node('div','detail-cell');cell.dataset.field=key;detailGrid.append(cell)}cell.replaceChildren(node('dt','',label),node('dd','',value))}message.textContent='อ่านครบ 100% · ยอด '+money(result.amount_thb)+(result.paid_at?' · เวลา '+result.paid_at:'')+' · ข้อมูลรอตรวจ ยังไม่ได้บันทึกหรือยืนยันเงินเข้า';void loadSuggestions(Number(result.amount_thb),result.paid_at||'');}catch(error){message.textContent='อ่านสลิปไม่สำเร็จ · '+error.message+' · ตรวจยอดจากภาพและเปิดหน้าตรวจรับเงินต่อ';}finally{button.disabled=false}});
  let bindingPreview=null,bindingRequest=null,bindingBusy=false;
  const bindEl=id=>document.getElementById('binding-'+id);
  async function bindingApi(url,body){const response=await fetch(url,{credentials:'include',cache:'no-store',...(body?{method:'POST',headers:{'content-type':'application/json',...(body.idempotency_key?{'Idempotency-Key':body.idempotency_key}:{})},body:JSON.stringify(body)}:{})});const data=await response.json();if(!response.ok||data.ok!==true)throw Error(data.error||'binding_unavailable');return data;}
  let suggestionAmount=0,suggestionPaidAt='',suggestionVersion=0;
  const suggestionStatus=document.getElementById('suggestion-status'),suggestionList=document.getElementById('suggestion-list');
  const stageLabel=stage=>({deposit:'มัดจำ',final:'ยอดคงเหลือ',full:'เต็มจำนวน'}[stage]||stage);
  async function loadSuggestions(amount,paidAt){
    suggestionAmount=Number(amount)||0;suggestionPaidAt=paidAt||'';
    const version=++suggestionVersion;suggestionList.replaceChildren();bindingReset();
    if(!(suggestionAmount>0)){suggestionStatus.textContent='อ่านยอดจากสลิปก่อนค้นหางาน';return;}
    suggestionStatus.textContent='กำลังหางานยอดตรงและใกล้เคียง\u2026 20%';
    try{const data=await bindingApi('/v1/admin/payments/review-queue?view=recent_jobs&limit=100');if(version!==suggestionVersion)return;
      if(!Array.isArray(data.jobs))throw Error('jobs_unavailable');
      const candidates=suggestPaymentJobs(data.jobs,suggestionAmount,suggestionPaidAt);
      suggestionStatus.textContent='ค้นครบ 100% · '+(candidates.length?'พบ '+candidates.length+' รายการที่อาจตรง':'ไม่พบงานที่ยังขาดหลักฐานและยอดใกล้เคียงใน 100 งานล่าสุด · เลือกงานเองด้านล่างได้');
      for(const candidate of candidates){
        const button=node('button','suggestion');button.type='button';
        button.append(node('strong','',(candidate.exact?'ยอดตรง':'ยอดใกล้เคียง')+' · '+money(candidate.expected_amount_thb)+' · '+stageLabel(candidate.payment_stage)));
        button.append(node('span','',[candidate.customer_name||'ไม่พบชื่อลูกค้า',candidate.model_name||'ไม่พบชื่อน้อง',candidate.job_date||'ไม่พบวันงาน',candidate.start_time||''].filter(Boolean).join(' · ')));
        button.append(node('small','',(candidate.exact?'ส่วนต่าง 0 บาท':'สลิป'+(candidate.difference_thb>0?'มากกว่า':'น้อยกว่า')+'ยอดงาน '+money(Math.abs(candidate.difference_thb)))+' · ยังไม่พบหลักฐานของรายการนี้ · '+candidate.session_id));
        button.append(node('span','','เลือกงานนี้และตรวจการจับคู่ \u2192'));
        button.addEventListener('click',()=>{if(bindingBusy||bindingRequest||version!==suggestionVersion)return;bindingReset();
          const option=node('option','',[candidate.customer_name||'ลูกค้า',candidate.model_name,candidate.job_date,candidate.session_id].filter(Boolean).join(' · '));option.value=candidate.session_id;
          bindEl('job').replaceChildren(option);bindEl('job').value=candidate.session_id;bindEl('stage').value=candidate.payment_stage;
          bindEl('status').textContent='เลือกงานแล้ว · กำลังตรวจการจับคู่';bindEl('preview').click();
        });suggestionList.append(button);
      }
    }catch(error){if(version===suggestionVersion)suggestionStatus.textContent='ค้นหางานไม่สำเร็จ · กดค้นหาอีกครั้งหรือเลือกงานด้านล่าง';}
  }
  document.getElementById('suggestion-refresh').addEventListener('click',()=>{void loadSuggestions(suggestionAmount,suggestionPaidAt)});
  function bindingReset(){if(bindingBusy||bindingRequest)return;if(bindingPreview||ownerPlan?.selection)clearOwner();bindingPreview=null;bindEl('save').disabled=true;bindEl('checked').checked=false;}
  bindEl('job').addEventListener('change',bindingReset);bindEl('stage').addEventListener('change',bindingReset);
  bindEl('jobs').addEventListener('click',async()=>{if(bindingBusy||bindingRequest)return;bindingBusy=true;bindEl('jobs').disabled=true;bindEl('status').textContent='กำลังโหลดงาน\u2026 20%';try{const data=await bindingApi('/v1/admin/payments/review-queue?view=recent_jobs&limit=100');if(!Array.isArray(data.jobs))throw Error('jobs_unavailable');bindEl('job').replaceChildren(new Option('เลือกงาน',''));for(const j of data.jobs){if(j.session_id)bindEl('job').append(new Option([j.client_name||j.customer_name||'ลูกค้า',j.model_name||'',j.job_date||'',j.session_id].join(' · '),j.session_id));}bindingPreview=null;bindEl('save').disabled=true;bindEl('status').textContent='โหลดครบ 100% · '+data.jobs.length+' งาน';}catch(e){bindEl('status').textContent='โหลดงานไม่สำเร็จ · '+e.message;}finally{bindingBusy=false;bindEl('jobs').disabled=false;}});
  bindEl('preview').addEventListener('click',async()=>{if(bindingBusy||bindingRequest||!proofFocus||ownerLocked)return;clearOwner();const currentLoad=loadVersion;bindingPreview=null;bindEl('save').disabled=true;bindEl('checked').checked=false;bindingBusy=true;bindEl('status').textContent='กำลังตรวจการจับคู่\u2026 20%';const sid=bindEl('job').value,stage=bindEl('stage').value;try{if(!sid)throw Error('กรุณาเลือกงาน');const data=await bindingApi('/v1/admin/payments/review-queue?'+new URLSearchParams({view:'bind_session',proof_id:proofFocus,session_id:sid,payment_stage:stage}));if(currentLoad!==loadVersion||bindEl('job').value!==sid||bindEl('stage').value!==stage)return;bindingPreview=data;void prepareOwner({session_id:sid,payment_stage:stage});bindEl('status').textContent=[data.client_name,data.model_name,data.job_date,'คงเหลือ '+money(data.remaining_amount_thb),'ตรวจครบ 100%'].join(' · ');bindEl('save').disabled=false;}catch(e){bindEl('status').textContent='ยังจับคู่ไม่ได้ · '+e.message;}finally{bindingBusy=false;}});
  bindEl('save').addEventListener('click',async()=>{if(bindingBusy||!bindingPreview||ownerLocked)return;if(!bindingRequest){const reason=bindEl('reason').value.trim();if(!bindEl('checked').checked||reason.length<10){bindEl('status').textContent='ตรวจสลิปและระบุเหตุผลอย่างน้อย 10 ตัวอักษร';return;}clearOwner();bindingRequest={action:'bind_session',proof_id:proofFocus,session_id:bindingPreview.session_id,payment_stage:bindingPreview.payment_stage,expected_snapshot:bindingPreview.snapshot,evidence_checked:true,admin_reason:reason,idempotency_key:crypto.randomUUID()};}bindingBusy=true;bindEl('save').disabled=true;for(const id of ['job','stage','reason','checked','preview','jobs'])bindEl(id).disabled=true;try{await bindingApi('/v1/admin/payments/review',bindingRequest);bindEl('status').textContent='ผูกงานแล้ว · ยังไม่ยืนยันเงินเข้า';bindingPreview=null;await load();}catch(e){bindEl('status').textContent='ยังยืนยันผลบันทึกไม่ได้ · '+e.message+' · กดบันทึกซ้ำเพื่อตรวจคำขอเดิม';bindEl('save').disabled=false;}finally{bindingBusy=false;}});
  // CEO only. The server owns the preview snapshot, idempotency and settlement.
  const ownerDialog=el('owner-dialog'),ownerButton=el('owner-approve'),ownerPanel=el('owner-panel');
  const ownerNote=el('owner-note'),ownerConfirm=el('owner-confirm'),ownerSummary=el('owner-summary');
  const isMembership=stage=>['membership','signup','renewal','member_renewal'].includes(stage);
  let ownerPlan=null,ownerVersion=0,ownerLocked=false,ownerImage=false,checking=null;
  function clearOwner(){
    ++ownerVersion;ownerPlan=null;checking=null;
    if(ownerDialog.open)ownerDialog.close();
    ownerConfirm.disabled=true;ownerButton.disabled=true;ownerButton.hidden=true;
    ownerPanel.hidden=true;ownerNote.textContent='';ownerSummary.replaceChildren();
  }
  function fillSummary(target,plan,receipt){
    const s=plan.summary;
    const rows=[['ลูกค้า',s.customer],['ประเภท',isMembership(s.stage)?'สมาชิก':stageLabel(s.stage)],
      ['แพ็กเกจ',s.package_code?.toUpperCase()],['งาน',s.session_id],['ผู้ให้บริการ',s.model],['วันที่นัด',s.job_date],
      ['Payment ref',receipt?.payment_ref||s.payment_ref],['Proof ID',proofFocus],['เลขบันทึก',receipt?.audit_event_id]];
    const dl=node('dl','owner-table');
    for(const [label,value] of rows){
      if(!value)continue;
      const row=node('div');row.append(node('dt','',label),node('dd','',value));dl.append(row);
    }
    target.replaceChildren(node('div','owner-total',money(s.amount)),dl);
    if(!receipt&&s.remaining!=null)target.append(node('p','owner-note','คงเหลือหลังรับ '+(s.remaining===s.amount?'0 บาท':money(s.remaining-s.amount))));
    if(!receipt&&s.limited_check)target.append(node('p','owner-note owner-alert','ตรวจสลิปซ้ำได้ไม่ครบ กรุณาตรวจรายการซ้ำเอง'));
  }
  function validSelection(selection){
    return !selection||Boolean(bindingPreview&&bindEl('job').value===selection.session_id&&bindEl('stage').value===selection.payment_stage);
  }
  async function prepareOwner(selection=null){
    if(!ownerImage||!proofFocus||ownerLocked||el('decision-reason').disabled||detail.hidden||!validSelection(selection))return;
    clearOwner();const version=ownerVersion;
    ownerPanel.hidden=false;ownerNote.textContent='กำลังตรวจลูกค้าและยอดเงิน…';
    try{
      const {summary:s}=await bindingApi('/v1/admin/payments/review',{action:'owner_preview',proof_id:proofFocus,selection});
      if(version!==ownerVersion||ownerLocked||!validSelection(selection)||el('decision-reason').disabled)return;
      const row=records.find(r=>proofKey(r)===proofFocus);
      if(!row||!s||!s.customer||!s.stage||!Number.isFinite(s.amount)||s.amount<=0||
        !/^[a-f0-9]{64}$/.test(s.snapshot)||Number(row.evidence_amount_thb)!==s.amount||
        (s.proof_id&&s.proof_id!==proofFocus)||(sessionFocus&&s.session_id!==sessionFocus)||
        (selection&&(s.session_id!==selection.session_id||s.stage!==selection.payment_stage))||
        (!selection&&((row.payment_ref&&s.payment_ref!==row.payment_ref)||(row.session_id&&row.session_id!==s.session_id)))){
        ownerNote.textContent='ข้อมูลไม่ตรงกับสลิป กรุณาโหลดรายการใหม่';return;
      }
      ownerPlan={summary:s,selection,version};
      fillSummary(ownerSummary,ownerPlan);
      ownerNote.textContent='ตรวจยอดเงินเข้าบัญชีก่อนยืนยัน';
      ownerButton.textContent=selection?'ตรวจสอบก่อนผูกงานและรับเงิน':'ตรวจสอบก่อนรับเงิน';
      ownerButton.hidden=false;ownerButton.disabled=false;
    }catch(e){
      if(version!==ownerVersion)return;
      if(e.message==='owner_required'){ownerPanel.hidden=true;return}
      ownerNote.textContent=e.message==='owner_receipt_reconcile'?'มีคำขอรับเงินแล้ว ตรวจประวัติก่อน ห้ามลงยอดซ้ำ':
        e.message==='owner_duplicate_review'?'ยังยืนยันไม่ได้ กรุณาตรวจสลิปซ้ำ':'ยังยืนยันไม่ได้ กรุณาตรวจข้อมูลลูกค้า ยอดเงิน และงาน';
    }
  }
  function canReceive(p){
    return p&&p===ownerPlan&&p.version===ownerVersion&&ownerImage&&!detail.hidden&&!ownerLocked&&
      !bindingBusy&&!bindingRequest&&!decisionBusy&&!pendingDecision&&!decisionRequest&&
      !el('decision-reason').disabled&&validSelection(p.selection);
  }
  ownerButton.addEventListener('click',()=>{
    if(!canReceive(ownerPlan)||ownerDialog.open)return;
    checking=ownerPlan;fillSummary(el('owner-check'),checking);
    ownerConfirm.textContent=checking.selection?'ยืนยันผูกงานและรับเงิน':'ยืนยันรับเงิน';
    ownerConfirm.disabled=false;ownerDialog.showModal();
  });
  function cancelOwner(){checking=null;ownerConfirm.disabled=true;if(ownerDialog.open)ownerDialog.close()}
  el('owner-back').addEventListener('click',cancelOwner);
  ownerDialog.addEventListener('cancel',cancelOwner);
  function showReceipt(r,p){
    ownerSummary.replaceChildren(node('h2','owner-title',r.idempotent||r.duplicate||r.money_truth_already_changed?'รับเงินไว้แล้ว':'รับเงินแล้ว'));
    const body=node('div');fillSummary(body,p,r);ownerSummary.append(body);
    ownerNote.textContent='';
    const write=r.membership_write_through;
    if(isMembership(p.summary.stage)||isMembership(r.payment_stage)||r.manual_membership_review_required||write){
      const granted=write?.status==='materialized'||(r.entitlement_materialized===true&&!write?.status);
      const manual=r.manual_membership_review_required||write?.manual_reconciliation_required;
      if(granted&&!manual){
        const code=write?.package_code||'';
        const date=write?.expire_at||r.membership_expire_at;
        const until=date&&Number.isFinite(Date.parse(date))?new Intl.DateTimeFormat('th-TH',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Bangkok'}).format(new Date(date)):'';
        const action=write?.action==='renewal'?'ต่ออายุสมาชิกแล้ว':'ยืนยันสิทธิ์สมาชิกแล้ว';
        ownerNote.append(node('p','owner-note owner-ready',[action,code.toUpperCase(),until?'ถึง'+String.fromCharCode(160)+until.replaceAll(' ',String.fromCharCode(160)):''].filter(Boolean).join(' · ')));
      }else{
        ownerNote.append(node('p','owner-note owner-alert','ระบบยังไม่ยืนยันสิทธิ์สมาชิก กรุณาตรวจสิทธิ์ก่อนแจ้งลูกค้า'));
      }
    }
    if(r.audit_write_failed||r.manual_audit_required)ownerNote.append(node('p','owner-note owner-alert','ต้องตรวจบันทึกประวัติ ห้ามรับเงินซ้ำ'));
  }
  ownerConfirm.addEventListener('click',async()=>{
    const p=checking;
    if(!ownerDialog.open||!canReceive(p))return;
    ownerLocked=true;++ownerVersion;cancelOwner();ownerPlan=null;
    ownerButton.hidden=true;ownerButton.disabled=true;
    ++suggestionVersion;
    for(const control of detail.querySelectorAll('button,input,select,textarea'))control.disabled=true;
    el('refresh').disabled=true;el('continue-review').hidden=true;
    ownerNote.textContent='กำลังตรวจยอดและบันทึก…';
    try{
      const r=await bindingApi('/v1/admin/payments/review',{action:'owner_receive',proof_id:proofFocus,selection:p.selection,snapshot:p.summary.snapshot});
      if(r.proof_id!==proofFocus||r.decision!=='approve'||r.authority!=='payments-worker'||
        (p.summary.payment_ref&&r.payment_ref&&r.payment_ref!==p.summary.payment_ref)||
        !(r.money_truth_changed===true||r.money_truth_already_changed===true))throw Error('unconfirmed');
      showReceipt(r,p);
      detail.dataset.closed='true';
      el('detail-note').textContent='บันทึกการรับเงินแล้ว · '+proofFocus;
      for(const link of list.querySelectorAll('a.q-row'))if(new URL(link.href,location.href).searchParams.get('proof_id')===proofFocus)link.remove();
      if(!list.querySelector('a.q-row'))status.textContent='รายการนี้ออกจากคิวแล้ว';
      records=records.filter(row=>proofKey(row)!==proofFocus);
    }catch(e){
      ownerNote.className='owner-note owner-alert';
      ownerNote.textContent=e.message==='owner_snapshot_changed'?'ข้อมูลเปลี่ยน กรุณาโหลดสถานะล่าสุด':
        'ยังยืนยันผลไม่ได้ กรุณาตรวจประวัติรายการเดิม ห้ามลงยอดซ้ำ';
      const reload=node('button','','โหลดสถานะล่าสุด');reload.type='button';
      reload.addEventListener('click',()=>location.reload(),{once:true});ownerNote.append(reload);
    }
    ownerPanel.focus();ownerPanel.scrollIntoView({block:'center'});
  });
  search.addEventListener('input',draw);for(const [id] of filters)document.getElementById(id).addEventListener('change',draw);document.getElementById('refresh').addEventListener('click',load);document.getElementById('log-issue').addEventListener('click',()=>chooseDecision('issue'));document.getElementById('reject-proof').addEventListener('click',()=>chooseDecision('reject'));document.getElementById('confirm-decision').addEventListener('click',submitDecision);document.getElementById('cancel-decision').addEventListener('click',()=>{if(!decisionRequest){pendingDecision=null;document.getElementById('decision-confirm').hidden=true}});void load();
  globalThis.addEventListener?.('pagehide',()=>{if(evidenceUrl)URL.revokeObjectURL(evidenceUrl)});
})();
<\/script></body></html>`;
export function handleMoneyControlWorkerHome(request) {
  const headers = new Headers({
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store, private",
    "x-mmd-route-owner": "admin-worker-money-control-home",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data: blob:; font-src https://cdn.prod.website-files.com; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    "x-content-type-options": "nosniff",
    "referrer-policy": "same-origin",
    "x-robots-tag": "noindex, nofollow"
  });
  const held = new URL(request.url).searchParams.get("view") === "held-images";
  const page = held ? renderHeldDocumentPage(PAGE) : PAGE.replace("<main>", `<main>${heldDocumentNavigation(false)}`);
  return new Response(request.method === "HEAD" ? null : page, { status: 200, headers: headers });
}
