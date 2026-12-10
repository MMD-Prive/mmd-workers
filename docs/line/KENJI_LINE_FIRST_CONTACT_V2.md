# Kenji LINE First Contact V2 — OA greeting follow-up

## Owner and scope

LINE OA Manager sends the add-friend greeting. The signed MMD webhook handles only an active, non-redelivered customer text DM after that greeting. The reply still speaks as Per; it never introduces Kenji. `LINE_AUTO_REPLY_ENABLED=true` enables the owner-authorized deterministic Seed/knowledge lane. `LINE_FIRST_CONTACT_ENABLED=true` also takes over direct customer messages when no safe Seed reply exists, and remains the fallback if the broad lane is deliberately muted; Runtime Controls and protected-topic handoffs still win.

## Conversation

| Customer text | Reply / action |
| --- | --- |
| “แนะนำหน่อย” | Ask what work or activity the customer has in mind. |
| Explicit “ผู้หญิง”, “เพศชาย”, “ไม่ระบุ”, or “ผู้หญิง ชอบลุคสุภาพ” | Acknowledge and ask about the work or activity. Gender is recorded only when stated by the customer; “ชอบผู้ชาย” is stored separately as a preferred model gender and does not become the customer's gender. “ข้าม” clears a previous opening gender. |
| Short style such as “ชอบลุคสุภาพ” | Ask about the work or activity; keep only an allowlisted style label. |
| Work/activity after the opening | Ask for the date and offer the public profile link. |
| Date, then area/time | Ask for the next detail, then mark the brief for owner review before availability and price are discussed. |
| MMS, membership, or public service request | Use the existing safe route. |
| Payment, slip, points, membership status, Black Card, personal data, booking availability, and other protected matters | No automatic factual confirmation; preserve owner review and existing guards. |

The conversation matrix stores `first_contact_v2` with `awaiting`, optional `self_reported_gender`, `preferred_style`, and `preferred_model_gender`, and `updated_at`. This is a seven-day chat context, not a canonical Clients field or proof of identity. It is written only after LINE confirms reply delivery and only when Matrix storage is available. If storage is unavailable, explicit greeting answers still receive a safe stateless reply; later context-dependent steps fail closed.

This lane does not verify a customer's sex, model availability, final price, membership, payments, or Black Card access. It does not create an appointment. The ordinary handoff flag applies to the completed service brief. OA greeting copy remains in OA Manager and must be kept consistent with public routes and current promotions.


## Curated, Private และฟอร์มสนใจ

ข้อกำหนดสำหรับ LINE OFC ฉบับเสนออนุมัติใน PR นี้ ใช้ Per Voice ฝั่งลูกค้า และให้ Kenji ทำหน้าที่แนะนำ ตรวจข้อมูลอ้างอิง และส่งต่อรายการตามสิทธิ์

| ข้อความลูกค้า | การตอบและการดำเนินการ |
| --- | --- |
| ทักมา ถามบริการ หรือถามแพ็กเกจโดยยังไม่ส่ง 🔑 | แนะนำงาน Public ด้วยคำว่า **Curated** ถามสั้น ๆ ว่าต้องการให้ MMD ช่วยดูแลงานแบบไหน แล้วให้ข้อมูลแพ็กเกจที่ตรงกับคำตอบจากชุดข้อมูลล่าสุด |
| ส่ง 🔑 เดี่ยว ๆ หรือในข้อความ | ให้ข้อมูลสมัครสมาชิก **SĪGIL Private** ได้ทันที จากนั้นถามว่าสมัครใหม่หรือต่ออายุ ใช้ราคา ระยะเวลา และสิทธิ์จากข้อมูลแพ็กเกจที่ตรวจแล้ว |
| พิมพ์ “สนใจ” หรือ “Interested” | ส่งฟอร์มใน LINE แชทเดิมพร้อมฝั่งและแพ็กเกจจากบทสนทนา ถ้าแพ็กเกจยังไม่ชัดให้ถามต่อหนึ่งข้อ กรณี “🔑 สนใจ” เปิดข้อมูล Private และส่งฟอร์มในรอบเดียว |
| ส่งสลิป | ตอบรับทันทีด้วย Per Voice เช็กชื่อด้วย LINE User ID แล้วผูกกับฟอร์มและรายการชำระเดิม บันทึกเข้าคิวรอตรวจยอดและแจ้ง HYPE ถามเพิ่มเฉพาะข้อมูลที่จำเป็น |
| Official Verify ยืนยันยอดแล้ว | ระบบบันทึกวันสมัคร วันที่ทำรายการต่ออายุ วันเริ่มและวันหมดอายุ แพ็กเกจ และโปรหรือราคาปกติ เช่น `CARE BACK · 69 x 2` มีวันหมดอายุจริงแยกต่างหาก แจ้งผลใน LINE และแก้โพสต์สลิปสมาชิกเดิมใน HYPE Topic 20 เป็น “เงินเข้าแล้ว ✅” |
| สิทธิ์สมาชิกมีห้อง Telegram | ตรวจสถานะ VIP / Blackroom / SVIP ตามสิทธิ์จริงและบัญชี Telegram ที่ผูกไว้ ส่งลิงก์ใน LINE แชทเดิมถ้ายังไม่อยู่ห้องที่ถูกต้อง แยกสถานะ “ส่งลิงก์แล้ว” กับ “เข้ากลุ่มแล้ว” |

ฟอร์มเก็บชื่อที่อยากให้เรียก เพศ เบอร์โทร อีเมล สเปกหนุ่มในฝัน รูปแบบงานที่อยากให้ดูแล และรู้จัก MMD จากช่องทางไหน สำหรับลูกค้าต่างชาติให้ใช้ภาษาที่ลูกค้าคุยและเพิ่มประเทศที่มา พร้อมถามว่ามาไทยชั่วคราวหรือพักอาศัยอยู่ในไทย กรอกเฉพาะข้อมูลที่ยังขาดและเปิดให้ยืนยันหรือแก้ข้อมูลเดิม

Per Rename ในหลังบ้านใช้ชื่อเล่นภาษาไทยสำหรับทุกคน รวมถึงลูกค้าต่างชาติ เก็บชื่อสะกดเดิมในช่องชื่อ LINE แยกกัน และใช้ชื่อที่ลูกค้าต้องการเวลาตอบ ถ้าไม่ทราบชื่อเล่นหรือการออกเสียง ให้ถามในฟอร์มและตอบรับสลิปได้ทันทีโดยไม่รอชื่อ

**ตัวอย่างข้อความเปิด**

> ผมช่วยดูตัวเลือก Curated ให้ได้ครับ คุณอยากให้ MMD ช่วยดูแลงานแบบไหนเป็นพิเศษครับ? ถ้าอยากดูเรื่องสมาชิก SĪGIL Private ส่ง 🔑 มาได้เลยครับ

**หลังสรุปแพ็กเกจ**

> ถ้าแพ็กเกจนี้ตรงกับที่มองหา พิมพ์ “สนใจ” ได้เลยครับ ผมจะส่งฟอร์มสั้น ๆ ให้ในแชทนี้ครับ

**เมื่อได้รับสลิป**

> เปอร์ได้รับสลิปแล้วครับ เดี๋ยวเช็กยอดกับรายการให้ ระหว่างนี้ไม่ต้องโอนซ้ำนะครับ

สำหรับทีมรีวิว ให้เทียบกับ Knowledge Board การ์ดเดิม `kenji_sep2026_membership_sales_04_new_customer` และทดสอบกับข้อความทั่วไป, 🔑, Interested, 🔑 สนใจ, การส่งข้อความซ้ำ, ลูกค้ากรอกข้อมูลบางส่วน, สลิปรอตรวจ และต่ออายุที่เข้าห้องอยู่แล้ว การ์ดเดิมมีสถานะเผยแพร่ การเปลี่ยนคำตอบของ Bot ใช้กระบวนการตรวจและเผยแพร่ Knowledge เดิม

## Verification

Run `node --test member-dashboard-chat-worker/test/kenji-line-first-contact.test.mjs`. Exercise an active signed LINE webhook with “แนะนำหน่อย”, “ผู้หญิง”, “ชอบลุคสุภาพ”, a short service brief, then a date and area/time. Verify follow, standby, redelivery, slips, and protected intents remain silent. Confirm the Matrix state appears only after a successful reply and is not promoted to the Clients table.

## Interest intake implementation and release checks

The existing signed LINE intake now recognizes 🔑, สนใจ and Interested. It asks the seven profile questions in chat, then country and residence when applicable. Thai customers can answer ไทย to the country question and finish without a residence question. Answers remain self-reported and optional. Contact format checks allow retry or skip. The selected Private/Curated lane and package survive follow-up messages in the existing conversation matrix only after a successful LINE reply. The signed Console Inbox retains the original inbound messages.

Both ordinary and approved-category modes use the same intake resolver. The category path preserves delivered form state and honors current runtime controls, owner takeover, redelivery and event-age checks. Completion creates a profile/package review handoff. It does not claim that a canonical Client, Thai Per Rename, payment, entitlement or Telegram delivery was created.

Release checklist for the full customer lifecycle

- [x] Signed webhook receives interest, maintains per-account form state and enters review.
- [x] Replay, transport failure, takeover, expiry and group boundaries have regression coverage.
- [ ] Review and commit the Thai nickname and contact details through the existing canonical identity workflow. Preserve confirmed Per Rename and original LINE spelling. An arbitrary foreign name needs confirmed pronunciation or reviewed transliteration.
- [ ] Reconcile the form's LINE identity with a canonical Client and the exact payment intent before checkout. The current form closes at owner review.
- [ ] Publish the corresponding Knowledge Board card and verify current catalogue answers in the deployed LINE reply mode.
- [ ] Observe a verified payment and membership write-through followed by a successful customer-facing LINE receipt.
- [ ] Observe the customer's verified Telegram binding and exact room eligibility. The existing protected-room engine currently delivers invitations by Telegram DM; delivery back in LINE requires an authenticated receipt and retry integration.
- [ ] Verify successful joining separately from invitation delivery and expose unresolved steps for operational review.

Validation on the implementation branch passed 112 focused existing and new tests. Signed intake tests passed all new cases. The pre-existing checkpts shortcut expectation fails on both baseline and this branch because the baseline returns retired_command. No real customer or financial record was mutated by these tests.
