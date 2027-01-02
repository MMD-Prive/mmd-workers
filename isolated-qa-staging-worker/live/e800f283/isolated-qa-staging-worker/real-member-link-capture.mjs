const maxLifetimeMs = 5 * 60_000;
const captureIdPattern = /^[a-f0-9]{32}$/;
const subjectPattern = /^U[a-f0-9]{32}$/i;
const rsa = { name: "RSA-OAEP", hash: "SHA-256" };

function isActive(capture, now) {
  return captureIdPattern.test(capture?.id ?? "") &&
    Number.isSafeInteger(capture.expiresAt) &&
    capture.expiresAt > now && capture.expiresAt <= now + maxLifetimeMs;
}

export async function captureVerifiedQaSubject(env, subject, now = Date.now()) {
  if (!env.QA_REAL_MEMBER_LINK_CAPTURE) return "inactive";
  const capture = JSON.parse(env.QA_REAL_MEMBER_LINK_CAPTURE);
  if (!isActive(capture, now)) return "inactive";
  if (!subjectPattern.test(subject) || subject !== env.QA_LINE_SUBJECT) {
    throw new Error("QA subject is unverified");
  }
  const key = await crypto.subtle.importKey("jwk", capture.publicKey, rsa, false, ["encrypt"]);
  if (key.algorithm.modulusLength < 3072) throw new Error("QA capture key is too small");
  const payload = new TextEncoder().encode(JSON.stringify({
    id: capture.id, expiresAt: capture.expiresAt, qaSubject: subject,
  }));
  const encrypted = await crypto.subtle.encrypt(rsa, key, payload);
  const ciphertext = btoa(String.fromCharCode(...new Uint8Array(encrypted)));
  const stored = await env.QA_STORAGE.put("real-member-link-capture/" + capture.id, ciphertext, {
    onlyIf: { etagDoesNotMatch: "*" },
  });
  return stored ? "stored" : "exists";
}

