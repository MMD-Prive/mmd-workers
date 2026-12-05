# AGENTS.md — rules every coding agent (Codex, ChatGPT, Claude) reads first

## MY MMD: Next LV only — the old Digital Home is retired as a design target

Owner decision (Per, 3 Dec 2026), recorded in
`MMD-Prive/mmd-i18n` → `docs/i18n/MY-MMD-2027-LOCK.md` ("Owner amendment — 3 December 2026").

1. The only MY MMD UI to design, patch, preview or screenshot is **Next LV + the 2027 logos**:
   source `MMD-Prive/my-mmd-member-profile` → `public/my-mmd-next-lv/`,
   runtime proof on `mmd-isolated-qa-staging` (`/my-mmd/entry` → AD → `/my-mmd/home`).
2. The old LIFF Digital Home in `member-pages-worker/src/liff-member-shell.js`
   (the `/member/liff` home, signup and package views) is **legacy that still serves Production
   until the Next LV release**. Do not build new screens, previews or "fixes for the owner to look at"
   on it. Touch it only for: security fixes, keeping Production working, or the agreed hand-off
   from LINE verify to Next LV.
3. Two things stay exactly as they are and are the only legacy screens allowed in a preview:
   the **first LINE Verify page** and the **existing AD**.
4. When the owner asks for a preview, show Next LV (390px mobile screenshot). If the request can only
   be shown on the old shell, say so and ask; do not silently fall back to the old version.
5. Before reporting a preview, check the page root has `data-mmd-app="2027"`.
   No such attribute → it is the old version → do not send it as the preview.

## CTA จากแชต → MY MMD V Final + LIFF QA เท่านั้น (Owner, 5 Dec 2026 15:40)

ไม่ว่า CTA จะมาจากแชตไหน (Kenji / LINE OA / Rich Menu / แชตทดสอบของ ChatGPT, Codex, Claude)
ต้องพากลับมาที่ **MY MMD V Final** เท่านั้น ผ่าน **LIFF QA ID `2012247942-w3oDpgpB`** เท่านั้น

- V Final = Next LV + โลโก้ 2027 + SĪGIL Home hero เป็น Kenji + โลโก้ SĪGIL แสดงครบ
  (`my-mmd-member-profile` main `ead5574`, `mmd-workers` main `58ed3e4ac`, runtime บน `mmd-isolated-qa-staging`)
- ห้ามให้ CTA จากแชตไปที่ Digital Home เดิม (`liff-member-shell.js`) หรือ LIFF ID อื่น
- หน้ายืนยัน LINE แรกและ AD เดิมยังคงอยู่ในเส้นทางนี้ตามล็อก
- การเปลี่ยนลิงก์ลูกค้าบน Production (`2010862595-yT4DCEMc`) มาใช้กติกานี้ เป็นส่วนหนึ่งของ Production release
  และยังต้องได้รับอนุมัติจาก Per แยก เพราะ LIFF QA อยู่หลัง Cloudflare Access และรับเฉพาะบัญชี LINE QA ที่อนุญาต
  ลูกค้าทั่วไปจะเข้าไม่ได้จนกว่าจะ release

## LIFF IDs — never mix them

| App | LIFF ID | Use |
|---|---|---|
| MY MMD (Production, legacy until release) | `2010862595-yT4DCEMc` | existing customer links until the approved Production release |
| MY MMD QA (V Final) | `2012247942-w3oDpgpB` | **the only LIFF for CTAs from chats** → MY MMD V Final |
| MY MODEL Published / Review / Developing | `2010864854-N34SgCqq` / `2010864853-7SqCQVxy` / `2010864852-MuzunIKU` | model app, not MY MMD |

## Working rules

- Branch + Draft PR for every change; no merge, deploy, Production or Webflow publish without Per's explicit approval.
- Never sync GitHub → Lovable. Never put tokens, cookies or channel secrets in chat or PRs.
- SĪGIL pages: no "MMD", "ทีมงาน" or "เปอร์" in copy; Kenji speaks as "ผม".
- Owner previews are always 390px mobile screenshots; no horizontal carousels.
- Code that only exists on a local machine is not evidence; push it to a branch before claiming it works.
