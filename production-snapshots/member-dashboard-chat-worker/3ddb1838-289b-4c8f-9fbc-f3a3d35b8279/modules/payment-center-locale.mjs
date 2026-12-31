// The Payment Center has its own three-language React dictionary and controls.
function syncPaymentLocale() {
  const labels = new Map([['ไทย','th'],['EN','en'],['中文','zh']]);
  const saved = document.cookie.match(/(?:^|;\s*)mmd_ui_locale=(th|en|zh)(?:;|$)/)?.[1];
  const receiptLink = document.querySelector('[data-mmd-receipt-link]');
  const receiptLabels = {th:'ใบรับสมาชิกย้อนหลัง', en:'Membership receipts', zh:'会员付款收据'};
  function setDocument(code) {
    document.documentElement.lang = code==='zh'?'zh-Hans':code;
    if (receiptLink) receiptLink.textContent = receiptLabels[code];
  }
  let pending;
  let scheduled=false;
  function applySaved(){
    scheduled=false;
    const chip=[...document.querySelectorAll('header [data-mmd-lang-chip]')].find(el=>labels.get(el.textContent.trim())===saved);
    if(!chip || !pending)return;
    if(chip.getAttribute('aria-pressed')==='true' || chip.classList.contains('text-gold')){
      pending.disconnect();pending=null;setDocument(saved);return;
    }
    chip.click();
  }
  document.addEventListener('click',event=>{
    const chip=event.target.closest?.('header [data-mmd-lang-chip]');
    const lang=chip && labels.get(chip.textContent.trim());
    if(!lang || !event.isTrusted)return;
    pending?.disconnect();pending=null;
    setDocument(lang);
    const shared=location.hostname==='mmdbkk.com'||location.hostname.endsWith('.mmdbkk.com');
    document.cookie='mmd_ui_locale='+lang+'; Path=/; Max-Age=31536000; SameSite=Lax'+(shared?'; Domain=mmdbkk.com':'')+(location.protocol==='https:'?'; Secure':'');
  });
  if(saved){
    // The first header can be server-rendered. Resume on hydration/route changes
    // until the native picker acknowledges the saved language or the user chooses.
    pending=new MutationObserver(()=>{
      if(!scheduled){scheduled=true;requestAnimationFrame(applySaved);}
    });
    pending.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class','aria-pressed']});
    if(document.readyState==='complete')applySaved();
    else window.addEventListener('load',applySaved,{once:true});
  }
}
export async function withPaymentCenterLocale(result){
  if(result.status!==200 || result.headers.get('x-mmd-ui-source')!=='lovable-full-app-proxy' ||
     !result.headers.get('content-type')?.includes('text/html') || result.headers.has('content-security-policy'))return result;
  const html=await result.clone().text();
  if(!html.includes('data-mmd-lang-chip') || !html.includes('</body>'))return result;
  const withReceiptLink = html.includes('/my-mmd/payments/receipts') ? html :
    html.replace(/<body\b[^>]*>/i, open => open +
      '<nav aria-label="MY MMD" style="padding:14px 20px;background:#171b1d">' +
      '<a data-mmd-receipt-link href="/my-mmd/payments/receipts" style="color:#f3f0e8">ใบรับสมาชิกย้อนหลัง</a></nav>');
  const body=withReceiptLink.replace('</body>',()=>'<script>('+syncPaymentLocale.toString()+')();</script></body>');
  const headers=new Headers(result.headers);
  for(const key of ['etag','content-length','content-encoding','last-modified','content-md5'])headers.delete(key);
  return new Response(body,{status:result.status,statusText:result.statusText,headers});
}
