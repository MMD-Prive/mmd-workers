import assert from "node:assert/strict";
import test from "node:test";
import { changePrice, changeSpend, emptyPromotions } from "../shared/membership-promotions.mjs";
import { LIVE_PRICE_CARD_ID, livePriceCard, withCurrentPrices, withLiveMembershipPrices } from "./src/kenji-live-membership-prices.js";
import { handleKenjiKnowledgeRequest } from "./src/kenji-knowledge-runtime.js";
import { handleKenjiPublicKnowledgeRequest } from "./src/kenji-public-knowledge-runtime.js";

const set = (doc, audience, package_code, amount_thb) => changePrice(doc, { audience, package_code, amount_thb }, { actor: "per" });
let doc = set(emptyPromotions(), "signup", "mmd_member", 790);
doc = set(set(doc, "signup", "premium", 3290), "signup", "premium", 3490);
doc = changeSpend(doc, { package_code: "premium", min_spend_thb: 15000 }, { actor: "per" });
const stored = text => ({ LINE_SLIP_EVIDENCE: { get: async () => ({ etag: "1", text: async () => text }) } });
const env = { ADMIN_BEARER: "b", ...stored(JSON.stringify(doc)) };

test("the live card states the owner's prices, spend rule and only the signup bonus that runs now", () => {
  const text = at => livePriceCard(doc, Date.parse(at)).customer_answer;
  const xmas = text("2026-12-25T00:00:00Z"), later = text("2027-01-02T00:00:00Z");
  for (const part of ["MMD Member — 790 บาท", "Elite — 4,990 บาท", "Red Card — 11,499 บาท", "Premium — 3,490 บาท / 2 ปี (สมัครใหม่ตอนนี้แถมเพิ่ม 180 วัน)", "ครบ 15,000 บาท"]) assert.ok(xmas.includes(part), part);
  assert.doesNotMatch(later, /แถม/);
  assert.doesNotMatch(livePriceCard(doc, 0, { publicOnly: true }).customer_answer, /Standard|Premium|Private/);
  assert.ok(xmas.length < 1600 && !/ทีมงาน|ระบบ|เคนจิ|kenji/i.test(xmas), "LINE only sends text that passes its own wording check");
});

test("an ended price in a membership card is replaced; other cards and spend figures are left alone", () => {
  const card = (category, customer_answer) => ({ id: "x", category, customer_answer });
  assert.equal(withCurrentPrices(card("membership", "Member 690 บาท Premium 2,999 (2999 THB) หรือ 3,290 ครบ 20,000 Elite 4,990 โทร 0812999000 https://x.test/?v=signup22"), doc.prices).customer_answer,
    "Member 790 บาท Premium 3,490 (3490 THB) หรือ 3,490 ครบ 20,000 Elite 4,990 โทร 0812999000 https://x.test/?v=signup22");
  const service = card("service", "ค่าเดินทาง 690 บาท");
  assert.equal(withCurrentPrices(service, doc.prices), service);
  const same = card("membership", "690");
  assert.equal(withCurrentPrices(same, []), same);
});

test("published, retrieval and public feeds carry the live card; the editing list keeps the stored text", async () => {
  const call = (path, init = {}) => handleKenjiKnowledgeRequest(new Request("https://mmdbkk.com" + path, { ...init, headers: { origin: "https://mmdbkk.com", authorization: "Bearer b", "content-type": "application/json" } }), env).then(r => r.json());
  const published = await call("/v1/internal/kenji/knowledge/published");
  assert.equal(published.cards[0].id, LIVE_PRICE_CARD_ID);
  assert.equal(published.count, published.cards.length);
  assert.match(published.cards.find(card => card.id === "kenji_20_007_drop_690_guard").customer_answer, /ราคา 790 บาท/);
  const found = await call("/v1/admin/kenji/knowledge/retrieve", { method: "POST", body: JSON.stringify({ query: "ราคาสมาชิก ค่าสมัคร" }) });
  assert.ok(found.matches.some(card => card.knowledge_id === LIVE_PRICE_CARD_ID));
  const list = await call("/v1/admin/kenji/knowledge/list");
  assert.ok(!JSON.stringify(list).includes(LIVE_PRICE_CARD_ID) && JSON.stringify(list).includes("690 บาท"));
  const open = await (await handleKenjiPublicKnowledgeRequest(new Request("https://mmdbkk.com/v1/public/kenji/knowledge/published", { headers: { origin: "https://mmdbkk.com" } }), env)).json();
  assert.equal(open.cards[0].id, LIVE_PRICE_CARD_ID);
  assert.ok(!/internal|per"/.test(JSON.stringify(open.cards[0])));
  assert.match(open.cards.find(card => card.id === "kenji_20_008_membership_intake_catalog").customer_answer, /MMD Member — 790 บาท/);
});

test("an unreadable list changes nothing", async () => {
  const cards = [{ id: "x", category: "membership", customer_answer: "690" }];
  assert.equal(await withLiveMembershipPrices(cards, stored("{")), cards);
  assert.equal(await withLiveMembershipPrices(cards, {}), cards);
});
