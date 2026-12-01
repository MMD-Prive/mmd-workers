export const FIRST_CONTACT_LIFF_ID = "2010862595-yT4DCEMc";
export const FIRST_CONTACT_LINE_URL = `https://miniapp.line.me/${FIRST_CONTACT_LIFF_ID}/?intent=first-contact`;
export const FIRST_CONTACT_API = "/member/api/liff/first-contact";
export const FIRST_CONTACT_SCHEMA = "mmd_first_contact_v1";
export const FIRST_CONTACT_PREVIEW_ISSUER = "https://member-pages-worker.internal/__internal/first-contact/telegram-preview";
export const PREVIEW_GENDERS = ["female", "male", "nonbinary", "other", "prefer_not_to_say"];

export async function firstContactRecordId(lineUserId, stage) {
  const bytes = new TextEncoder().encode(lineUserId);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const key = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `first_contact_${stage}_${key}`;
}
