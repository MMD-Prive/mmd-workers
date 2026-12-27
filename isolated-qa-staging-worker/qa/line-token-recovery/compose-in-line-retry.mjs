// Overlay only on the active isolated QA export, never on the shared production shell.
export function composeInLineRetry(source) {
  const previous = '        offerRetry("เซสชัน LINE หมดอายุ กรุณายืนยัน LINE ใหม่เพื่อกลับมายังรายการเดิม");';
  const anchor = '  function offerRetry(message, { login = false } = {}) {';
  const external = '          window.liff.openWindow({ url: destination.href, external: true });\n          offerRetry("เปิดเบราว์เซอร์ภายนอกเพื่อยืนยัน LINE ใหม่และกลับมายังรายการเดิม");';
  if (source.split(previous).length !== 3 || source.split(anchor).length !== 2 ||
      source.split(external).length !== 2 || !source.includes('id="mmd-home-mini-app"'))
    throw Error('Unexpected QA return shell');
  const helper = `
  function offerExpired(inLiff) {
    if (!inLiff || window.location.origin !== "https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev" ||
        config.liffId !== "2012247942-w3oDpgpB") {
      offerRetry("เซสชัน LINE หมดอายุ กรุณายืนยัน LINE ใหม่เพื่อกลับมายังรายการเดิม");
      return;
    }
    // Re-enter through the QA LIFF URL on a real user tap. Never forward callback parameters.
    const link = new URL("https://liff.line.me/2012247942-w3oDpgpB/");
    link.searchParams.set("intent", "status");
    if (config.vfinalParity) link.searchParams.set("vfinal_parity", "1");
    // Home return_to requests account selection. next requests fresh verification instead.
    if (config.entryPath === "/my-mmd/entry" && !config.switching) {
      link.searchParams.set("next", "/my-mmd/");
    } else {
      link.searchParams.set("return_to", config.entryPath);
    }
    offerRetry("เซสชันหมดอายุครับ แตะเพื่อยืนยันอีกครั้งใน LINE หากยังเข้าไม่ได้ ให้ปิดหน้านี้แล้วเปิดจากแชตเดิม");
    retry.hidden = true;
    miniApp.href = link.href;
    miniApp.textContent = "ยืนยันอีกครั้งใน LINE";
    miniApp.classList.add("qa-reopen");
  }

`;
  return source.replaceAll(previous, "        offerExpired(inLiff);")
    .replace(external, "          offerExpired(true);")
    .replace(anchor, helper + anchor)
    .replace("}button{display:block;width:100%", "}button,a.qa-reopen{display:block;width:100%")
    .replace("    [hidden]{display:none!important}", "    a.qa-reopen{box-sizing:border-box;text-decoration:none}\n    [hidden]{display:none!important}");
}
