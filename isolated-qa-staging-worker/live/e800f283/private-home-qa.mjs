// Mount on the QA Worker origin so its host-only session reaches /qa/member.
export async function readPrivateHomeFixture(request = globalThis.fetch) {
  try {
    const response = await request("/qa/member", {
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (response.status === 401) return { state: "login-required" };
    if (response.status === 403) return { state: "denied" };
    if (!response.ok || response.redirected) return { state: "unavailable" };
    const data = await response.json();
    if (data.fixture === true && typeof data.member === "string" && data.member.trim()) {
      return { state: "verified-fixture", member: data.member };
    }
  } catch {
    return { state: "unavailable" };
  }
  return { state: "unavailable" };
}
