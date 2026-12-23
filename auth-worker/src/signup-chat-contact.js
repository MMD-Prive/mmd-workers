// Our LINE OA contact imports wrote rows for everyone who had ever sent a message. Such a row
// records a chat, not a membership, so it must not stop that person from signing up.
// Anything these checks do not recognise keeps the account in review.
import { fastTrustHasCanonicalClient } from "../../shared/my-mmd-fast-trust-source.mjs";

// scripts/line-ofc-all-contact-backfill.js: the source it writes and the time its three runs took.
// It also filled an empty source on older clients, so the creation time is what tells them apart.
const IMPORT_SOURCE = "line_ofc_all_contact_backfill_v1";
const IMPORT_FROM = Date.parse("2026-09-14T07:10:00Z");
const IMPORT_UNTIL = Date.parse("2026-09-14T07:26:00Z");
const ROW_STATUSES = { line_ofc_identity_: ["staged", "matched"], line_ofc_contact_v1_: ["matched"] };
// Links that only say where the contact came from.
const CONTACT_LINKS = new Set(["MMD — Console Inbox 2", "MMD — LINE OFC Client Import Staging", "LINE OA Historical Contact Evidence"]);
const CLIENT_MARKS = ["Status", "Verification Status", "Sensitive Information", "memberstack_id"];

const present = (value) => Array.isArray(value) ? value.length > 0 : Boolean(String(value ?? "").trim());
const isLink = (value) => Array.isArray(value) && value.some((item) => /^rec[A-Za-z0-9]{8,}$/.test(String(item?.id || item)));

function rowBlocker(record, lineId, source) {
  const fields = record?.fields || {};
  const key = String(fields["Import ID"] || "").trim().toLowerCase();
  const prefix = Object.keys(ROW_STATUSES).find((value) => key === value + lineId.toLowerCase());
  if (!prefix) return "import_kind";
  if (!ROW_STATUSES[prefix].includes(fields["Import Status"])) return "import_status";
  return (fields["Import Status"] === "matched") === fastTrustHasCanonicalClient(record, source) ? "" : "import_client_link";
}

function clientBlocker(record) {
  const fields = record?.fields || {};
  const created = Date.parse(record?.createdTime);
  if (fields.source !== IMPORT_SOURCE || !(created >= IMPORT_FROM && created < IMPORT_UNTIL)) return "client_not_from_import";
  const field = Object.keys(fields).find((name) => CLIENT_MARKS.includes(name) ? present(fields[name]) : isLink(fields[name]) && !CONTACT_LINKS.has(name));
  return field ? `client_field:${field}` : "";
}

// Returns why the account still needs review, or "" when chat contacts are all there is.
// The reason names a field or a check, never a value.
export function chatContactBlocker({ rows, clients, lineId, source }) {
  for (const record of rows) { const why = rowBlocker(record, lineId, source); if (why) return why; }
  for (const record of clients) { const why = clientBlocker(record); if (why) return why; }
  return "";
}
