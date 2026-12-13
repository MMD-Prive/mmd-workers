// This function is embedded in the existing nonce-protected LINE verification page.
// It never sends evidence, creates an entitlement or chooses a membership tier.
export async function checkHome(start, ui) {
  const { lineState, memberState, heading, status, retry, account, openHome, readProfile } = ui;
  const originalLink = account.href;
  const originalText = account.textContent;
  if (!/^[0-9a-f]{64}$/.test(start?.home_check ?? "") ||
      !((start.member_resolved === true && start.pending_identity === false) ||
        (start.member_resolved === false && start.pending_identity === true))) {
    throw new Error("Incomplete LINE verification");
  }
  let busy = false;
  async function read() {
    if (busy) return;
    busy = true;
    retry.hidden = account.hidden = true;
    lineState.textContent = "ยืนยันแล้ว";
    heading.textContent = "ตรวจสอบสมาชิก MY MMD";
    memberState.textContent = "กำลังตรวจสอบ";
    status.textContent = "กำลังตรวจสอบบัญชีสมาชิกที่เชื่อมกับ LINE นี้";
    try {
      const { code, payload } = await readProfile(start.home_check);
      const data = payload?.data;
      if (code === 200 && payload?.ok === true && data?.home_checked === true &&
          /^[0-9a-f]{64}$/.test(data.member_binding ?? "") &&
          data.pending_identity !== true && data.member_resolved !== false && data.review_required !== true) {
        openHome();
        return;
      }
      if (code === 401) {
        heading.textContent = "กรุณาเปิด MY MMD ใหม่จาก LINE";
        status.textContent = "เซสชันหมดอายุหรือมีการเปลี่ยนบัญชี";
        lineState.textContent = "ต้องยืนยันใหม่";
        account.href = originalLink;
        account.textContent = originalText;
        memberState.textContent = "ยังไม่ยืนยัน";
        account.hidden = false;
        return;
      }
      if (code !== 404 || payload?.ok !== false || payload.error?.code !== "MEMBER_PROFILE_NOT_FOUND") {
        throw new Error("Profile unavailable");
      }
      const review = start.review_required === true || payload.error.review_required === true;
      memberState.textContent = review ? "รอตรวจสอบ" : "ยังไม่พบการเชื่อมบัญชี";
      status.textContent = review
        ? "บัญชีนี้อยู่ระหว่างตรวจสอบ คุณกลับมาตรวจอีกครั้งได้โดยไม่ต้องส่งข้อมูลซ้ำ"
        : "ยังไม่พบบัญชีสมาชิกที่เชื่อมกับ LINE นี้ กรุณาตรวจสอบบัญชีสมาชิก";
      if (!review) {
        account.href = "/member/liff?intent=status&view=account";
        account.textContent = "ตรวจสอบบัญชีสมาชิก";
        account.hidden = false;
      }
    } catch {
      memberState.textContent = "อ่านข้อมูลไม่ได้";
      status.textContent = "ยังอ่านข้อมูลสมาชิกไม่ได้ กรุณาลองตรวจสอบอีกครั้ง";
    } finally {
      busy = false;
    }
    retry.textContent = "ตรวจสอบสมาชิกอีกครั้ง";
    retry.onclick = read;
    retry.hidden = false;
  }
  await read();
}
