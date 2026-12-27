import {canonicalMemberLiffRedirect} from '../member-pages-worker/src/liff-canonical-entry.js';

// Public, credential-free regression harness. No production resource bindings.
// /member/liff exercises the exact www entry request through the candidate.
// Its redirect intentionally opens the registered production LINE entry; this
// checks callback acceptance, not staging membership or payment authorization.
export default {
  async fetch(request) {
    const url=new URL(request.url);
    if (!['GET','HEAD'].includes(request.method)) return new Response('Method not allowed',{status:405});
    if (url.pathname==='/member/liff') {
      const input=new URL(url);
      input.host='www.mmdbkk.com'; input.protocol='https:';
      return canonicalMemberLiffRedirect(new Request(input,{method:request.method}));
    }
    if (url.pathname!=='/') return new Response('Not found',{status:404});
    return new Response(`<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>MY MMD · Staging callback check</title>
<style>body{font:18px system-ui;max-width:560px;margin:60px auto;padding:24px;color:#252525;background:#faf7f2}a{display:block;background:#6b1c2b;color:white;border-radius:10px;padding:18px;margin:20px 0;text-decoration:none}small{line-height:1.6;display:block}</style>
<h1>MY MMD · Staging</h1><p>ทดสอบปุ่มเช็กสิทธิ์และต่ออายุ</p>
<a href="/member/liff?intent=status&amp;world=public">เช็กสิทธิ์และต่ออายุ →</a>
<small>การทดสอบนี้ตรวจการส่งต่อไปยังหน้า LINE Login ที่ลงทะเบียนไว้ หากผ่านจะเห็นหน้าเข้าสู่ระบบแทน 400 Bad Request<br>ปลายทางเป็น MY MMD จริง การทดสอบนี้ไม่มีการส่งข้อความหรือชำระเงิน</small></html>`,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-robots-tag':'noindex, nofollow','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}});
  }
};
