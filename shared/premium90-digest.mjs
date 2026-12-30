const utf8 = new TextEncoder();
export async function premium90Digest(value) {
  if (typeof value !== 'string') throw new TypeError('premium90_string_required');
  const bytes = await crypto.subtle.digest('SHA-256', utf8.encode(value));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}
