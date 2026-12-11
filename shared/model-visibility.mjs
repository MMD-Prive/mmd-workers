export const CUSTOMER_TIERS = ["public_member", "elite", "red_card", "standard", "premium", "vip_black_card", "svip"];
export const CONTACT_KINDS = ["email", "phone"];

export function normalizeVisibilityContact(kind, value) {
  if (typeof value !== "string" || value.length > 254) return "";
  const contact = value.trim().toLowerCase();
  if (kind === "email") return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) ? contact : "";
  if (kind !== "phone" || !/^\+?[\d ()-]+$/.test(contact)) return "";
  const digits = contact.replace(/\D/g, "");
  if (/^0[1-9]\d{7,8}$/.test(digits)) return "+66" + digits.slice(1);
  if (contact.startsWith("+") && /^[1-9]\d{7,14}$/.test(digits)) return "+" + digits;
  if (/^00[1-9]\d{7,14}$/.test(digits)) return "+" + digits.slice(2);
  return "";
}

export async function visibilityRef(namespace, value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(namespace + ":" + value));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

export const visibilityContactRef = (kind, contact) => visibilityRef("mmd-discovery-contact-v1:" + kind, contact);
export const visibilityMemberRef = memberId => visibilityRef("mmd-discovery-member-v1", memberId);
