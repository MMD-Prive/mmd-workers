// Fix for #3752: a Partner job whose snapshot is the canonical agreement capture (no source_kind) was not
// recognised. Replaces the deployed helper with the fixed one. Pure: importing it never contacts production.
import assert from 'node:assert/strict';

export const OLD_FN_LINES = [
  'function partnerJobLinkOverlay(raw, sessionId3) {',
  '  let snap = raw;',
  '  if (typeof raw === "string") {',
  '    try {',
  '      snap = JSON.parse(raw);',
  '    } catch {',
  '      return null;',
  '    }',
  '  }',
  '  if (!snap || typeof snap !== "object" || snap.source_kind !== "partner") return null;',
  '  const name3 = typeof snap.partner_name === "string" ? snap.partner_name.trim().slice(0, 80) : "";',
  '  const id3 = String(sessionId3 ?? "").trim();',
  '  if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(id3)) return null;',
  '  return { name: name3 || "Partner", dashboard_url: `https://www.mmdbkk.com/partner/dashboard?session_id=${encodeURIComponent(id3)}` };',
  '}',
  '__name(partnerJobLinkOverlay, "partnerJobLinkOverlay");',
];

export const FN_LINES = [
  'function partnerJobLinkOverlay(raw, sessionId3) {',
  '  let snap = raw;',
  '  if (typeof raw === "string") {',
  '    try {',
  '      snap = JSON.parse(raw);',
  '    } catch {',
  '      return null;',
  '    }',
  '  }',
  '  if (!snap || typeof snap !== "object" || snap.source_kind === "direct") return null;',
  '  if (snap.source_kind !== "partner" && !/^rec[A-Za-z0-9]{14}$/.test(String(snap.partner_record_id ?? ""))) return null;',
  '  const name3 = typeof snap.partner_name === "string" ? snap.partner_name.trim().slice(0, 80) : "";',
  '  const id3 = String(sessionId3 ?? "").trim();',
  '  if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(id3)) return null;',
  '  return { name: name3 || "Partner", dashboard_url: `https://www.mmdbkk.com/partner/dashboard?session_id=${encodeURIComponent(id3)}` };',
  '}',
  '__name(partnerJobLinkOverlay, "partnerJobLinkOverlay");',
];

export function adminOverlay(code) {
  const oldBlock = OLD_FN_LINES.join('\n');
  const start = code.indexOf(oldBlock);
  assert.ok(start >= 0 && code.indexOf(oldBlock, start + 1) === -1, 'deployed partner helper differs from the reviewed one');
  return code.slice(0, start) + FN_LINES.join('\n') + code.slice(start + oldBlock.length);
}
