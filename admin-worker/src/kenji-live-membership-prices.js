// Kenji reads membership prices, spend rules and running signup bonuses from the owner's list, so a
// change on the Pricing & Promotion page reaches the answers without editing a knowledge card.
// The stored cards are never changed; operators still see and edit the original text.
import { acceptedPrices, BUILT_IN_PRICES, BUILT_IN_SPEND, currentPrice, currentSpend, PRICE_AUDIENCES, readPromotions } from "../../shared/membership-promotions.mjs";
import { currentPrivateMembershipPromotion } from "../../shared/membership-promotion-policy.mjs";

export const LIVE_PRICE_CARD_ID = "kenji_live_membership_prices";
const SIGNUP = "https://liff.line.me/2010862595-yT4DCEMc/?intent=signup&view=signup22";
const RENEW = "https://liff.line.me/2010862595-yT4DCEMc/?intent=renew&view=renew22";
const LEVELS = [["mmd_member", "MMD Member", "1 ปี"], ["elite", "Elite", "2 ปี"], ["red_card", "Red Card", "1 ปี"], ["standard", "Standard", "1 ปี"], ["premium", "Premium", "2 ปี"]];
const baht = value => value.toLocaleString("en-US");
const TEXTS = ["title", "customer_answer", "answer", "internal_instruction"];

// One amount only ever means one thing, so an ended price can be replaced wherever a membership card states it.
export function withCurrentPrices(card, prices) {
  if (String(card?.category || "").toLowerCase() !== "membership" && !/690_guard$/.test(card?.id || card?.knowledge_id || "")) return card;
  const now = new Map(PRICE_AUDIENCES.flatMap(audience => Object.keys(BUILT_IN_PRICES[audience]).flatMap(code => {
    const price = currentPrice(prices, audience, code);
    return [...acceptedPrices(prices, audience, code)].filter(old => old !== price && !Object.values(BUILT_IN_SPEND).includes(old)).map(old => [old, price]);
  })));
  if (!now.size) return card;
  const fix = text => text.replace(/(?<![\d.,])\d{1,3}(?:,\d{3})+(?![\d,])|(?<![\d.,])\d{3,5}(?![\d,]*\d)/g, found => {
    const price = now.get(Number(found.replaceAll(",", "")));
    return price === undefined ? found : found.includes(",") || found.length < 4 ? baht(price) : String(price);
  });
  return { ...card, ...Object.fromEntries(TEXTS.filter(key => typeof card[key] === "string").map(key => [key, fix(card[key])])) };
}

function signupBonus(items, package_code, now) {
  const offer = currentPrivateMembershipPromotion({ promotions: items, package_code, paid_at: new Date(now).toISOString(), action: "signup", existing_member: false });
  const parts = [[offer?.bonus_years, "ปี"], [offer?.bonus_months, "เดือน"], [offer?.bonus_days, "วัน"]].filter(([amount]) => amount > 0).map(([amount, unit]) => `${amount} ${unit}`);
  return parts.length ? ` (สมัครใหม่ตอนนี้แถมเพิ่ม ${parts.join(" ")})` : "";
}

export function livePriceCard(doc, now = Date.now(), { publicOnly = false } = {}) {
  const price = (audience, code) => baht(currentPrice(doc.prices, audience, code)), spend = code => baht(currentSpend(doc.spend_rules, code));
  const line = ([code, label, term]) => `• ${label} — ${price("signup", code)} บาท / ${term}${["standard", "premium"].includes(code) ? signupBonus(doc.items, code, now) : ""}`;
  const answer = ["ค่าสมัครสมาชิกตอนนี้ครับ", "Public", ...LEVELS.slice(0, 3).map(line)];
  if (!publicOnly) answer.push("Private", ...LEVELS.slice(3).map(line), "",
    `ต่ออายุ Private: Standard ${price("renewal", "standard")} บาท เมื่อมียอดใช้บริการที่ตรวจแล้วครบ ${spend("standard")} บาทใน 365 วัน · Premium ${price("renewal", "premium")} บาท เมื่อครบ ${spend("premium")} บาท ถ้าไม่ครบใช้ราคาสมัครใหม่`,
    "ราคาต่ออายุของแต่ละคนดูหลังตรวจบัญชีใน LINE ครับ", `ต่ออายุ → ${RENEW}`);
  answer.push(`สมัคร → ${SIGNUP}`);
  const id = LIVE_PRICE_CARD_ID;
  return { id, knowledge_id: id, title: "ราคาสมาชิกปัจจุบัน ค่าสมัคร ต่ออายุ", category: "membership", language: "th", status: "active",
    response_mode: "auto_reply_allowed", risk_level: "medium", allowed_channels: ["LINE_OFC", "Webflow", "SIGIL Board", "Admin Console"], allowed_audience: ["Public"],
    source_path: "/pay/membership", customer_answer: answer.join("\n"), payload_json: {},
    ...(publicOnly ? {} : { internal_instruction: "Live figures from the owner's price list. They win over any price, spend threshold or signup bonus written in another card. Only the verified LINE screen decides what one customer pays; never promise a personal price, bonus or expiry. Public renewal, only when the LINE renewal screen offers it (regular / special at verified spend): "
      + LEVELS.slice(0, 3).map(([code]) => `${code} ${price("renewal", code)} / ${price("renewal_special", code)} at >=${spend(code)}`).join(", ") + "." }) };
}

// Without a readable list the stored cards are returned as they are; the payment page still decides the price.
export async function withLiveMembershipPrices(cards, env = {}, options = {}) {
  if (!env.LINE_SLIP_EVIDENCE?.get) return cards;
  let doc;
  try { ({ doc } = await readPromotions(env.LINE_SLIP_EVIDENCE)); } catch { return cards; }
  return [livePriceCard(doc, options.now, options), ...cards.map(card => withCurrentPrices(card, doc.prices))];
}
