// Membership bills opened on /promotion/6-years-care-back without LINE.
// The browser picks a plan and leaves contact details. The Worker owns the price, the note and the payment
// reference. A name or email typed here is a claim for the reviewer, never a verified identity.
const SESSION = /^webmem_(signup|renewal)_(standard|premium)_[a-f0-9]{24}$/;
export const WEB_MEMBERSHIP_CLOSES_AT = "2027-01-01T00:00:00+07:00";
const STATUSES = { signup: ["new"], renewal: ["active", "expired_90"] };

export function webMembershipOrder(sessionId) {
  const match = SESSION.exec(String(sessionId ?? "").trim());
  return match ? { audience: match[1], package_code: match[2] } : null;
}

const line = (value, max) => String(value ?? "").replace(/[\u0000-\u001f\u007f;=]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

export function webMembershipContact(input) {
  const raw = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const line_name = line(raw.line_name, 80), email = line(raw.email, 160).toLowerCase(), phone = line(raw.phone, 24);
  if (!line_name) return { error: "web_membership_line_name_required" };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return { error: "web_membership_email_required" };
  if (phone && !/^\+?[0-9() -]{8,24}$/.test(phone)) return { error: "web_membership_phone_invalid" };
  return { line_name, email, phone, status: line(raw.status, 20) };
}

const noteStart = order => `source=web_care_back;intent=${order.audience};requested_stage=membership;official_verify_required=true`;
export const isWebMembershipNote = (order, notes) => String(notes ?? "").startsWith(noteStart(order) + ";");

// The email the customer typed on a bill this gate wrote. It finds a member; it never proves who paid.
export function webMembershipEmail(sessionId, notes) {
  const order = webMembershipOrder(sessionId);
  if (!order || !isWebMembershipNote(order, notes)) return "";
  const email = /;customer_email=([^;]+)/.exec(String(notes))?.[1]?.trim().toLowerCase() || "";
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email : "";
}

// "Typed by the customer" stays in the label so nobody reads it as a matched account.
export function webMembershipClaimedName(sessionId, notes) {
  const order = webMembershipOrder(sessionId);
  if (!order || !isWebMembershipNote(order, notes)) return "";
  const name = /;customer_line=([^;]+)/.exec(String(notes))?.[1] || "";
  return name && `${name} (ลูกค้ากรอกเอง)`;
}

// Replaces everything the browser sent except the plan, its session id and the contact details.
export function webMembershipIntent(body, price, now = Date.now()) {
  const order = webMembershipOrder(body?.session_id);
  if (!order) return { error: "web_membership_session_invalid" };
  if (now >= Date.parse(WEB_MEMBERSHIP_CLOSES_AT)) return { error: "web_membership_closed" };
  const amount = Number(body.amount);
  if (String(body.package_code || "") !== order.package_code || String(body.payment_stage || "") !== "membership"
    || !(price > 0) || amount !== price) return { error: "web_membership_price_changed" };
  const contact = webMembershipContact(body.customer);
  if (contact.error) return contact;
  if (!STATUSES[order.audience].includes(contact.status)) return { error: "web_membership_status_invalid" };
  const notes = [noteStart(order), `membership_status=${contact.status}`, `customer_line=${contact.line_name}`,
    `customer_email=${contact.email}`, contact.phone && `customer_phone=${contact.phone}`].filter(Boolean).join(";");
  return { body: { session_id: String(body.session_id).trim(), payment_stage: "membership", package_code: order.package_code, amount, notes } };
}
