// Read-only companion gallery for the Access and LINE protected QA scenario.
export function companionPreview() {
  return new Response(`<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Black Card · MY MMD QA</title><style>
  *{box-sizing:border-box}body{background:#121211;color:#f5ecdd;font:16px/1.55 system-ui;margin:0}main{max-width:440px;margin:0 auto;padding:20px}a{color:#dfbd85}h1{font-size:24px}figure{margin:0}
  .cards{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.card{display:block;overflow:hidden;cursor:default;border-radius:10px;border:1px solid #5c4e3d;background:#171511}
.card img{display:block;width:100%;height:auto;aspect-ratio:1;object-fit:cover;object-position:50% 20%}
.card span{display:flex;align-items:center;gap:7px;padding:5px 8px;font:600 14px/1.5 ReceiptOutfit,sans-serif}
  </style><main><a href="/qa/kenji-cta/active">← MY MMD</a><h1>Black Card · Companion</h1><p>ภาพแนะนำตัว · พรีวิว QA</p><div class="cards"><figure class="card"><img src="https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6ae1a6ef53d347b4de76489c_HITO-SIGIL.webp" alt="HITO"><span>HITO</span></figure><figure class="card"><img src="https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6ae1a6d5b2a12043bb333696_Hiei-SIGIL.webp" alt="HIEI"><span>HIEI</span></figure><figure class="card"><img src="https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6ae1a7036045b0306e74867a_HIRO%20-%20SIGIL.webp" alt="HIRO"><span>HIRO</span></figure><figure class="card"><img src="https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6ae1a6e55c5c5488ad0fb71f_Hima%20-%20SIGIL.webp" alt="HIMA"><span>HIMA</span></figure></div><p>QA ยังตรวจสิทธิ์ Black Card ของบัญชีไม่ได้ จึงแสดงเฉพาะภาพแนะนำตัว</p><a href="/qa/kenji-cta/resume/member/payments">กลับ Payment Center</a></main></html>`, {headers:{
    'content-type':'text/html; charset=utf-8','cache-control':'private, no-store','referrer-policy':'no-referrer','x-robots-tag':'noindex, nofollow',
    'content-security-policy':"default-src 'none'; img-src https://cdn.prod.website-files.com; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'"
  }});
}
