// Share the existing mutation coordinator across Public and Private signup.
// Its name and operation metadata never include a raw LINE identifier.
async function signupPaymentCoordinator(env, subject) {
  const binding = env.CUSTOMER_REQUEST_MUTATION;
  const secret = String(env.LIFF_SESSION_SECRET || "");
  if (!binding?.idFromName || !binding?.get || secret.length < 32 || !/^U[a-f0-9]{32}$/i.test(subject || "")) {
    throw Error("SIGNUP_PAYMENT_COORDINATOR_UNAVAILABLE");
  }
  const bytes = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw", bytes.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, bytes.encode("liff-signup-payment:" + subject));
  const digest = Array.from(new Uint8Array(signature), byte => byte.toString(16).padStart(2, "0")).join("");
  return binding.get(binding.idFromName("liff-signup-payment:" + digest));
}

async function coordinatorAction(coordinator, action, data = {}) {
  const response = await coordinator.fetch("https://liff-signup-payment.internal/" + action, {
    method: "POST",
    body: JSON.stringify({ action, ...data }),
  });
  const result = await response.json();
  if (!response.ok || result?.ok !== true) throw Error("SIGNUP_PAYMENT_LEASE_UNAVAILABLE");
  return result;
}

export async function signupPaymentLeaseIsClear(env, subject) {
  const coordinator = await signupPaymentCoordinator(env, subject);
  const result = await coordinatorAction(coordinator, "inspect");
  return result.lease === null;
}

export async function withSignupPaymentLease(env, subject, run) {
  const coordinator = await signupPaymentCoordinator(env, subject);
  const operation = crypto.randomUUID();
  const identity = { operation_id: operation, mutation_fingerprint: "liff-signup-payment:" + operation };
  let mayHaveStartedWrite = false;
  let committed = false;
  try {
    const begun = await coordinatorAction(coordinator, "begin", identity);
    if (begun.lease !== operation) throw Error("SIGNUP_PAYMENT_LEASE_UNAVAILABLE");
    const prepared = await coordinatorAction(coordinator, "prepare", identity);
    if (prepared.prepared !== true) throw Error("SIGNUP_PAYMENT_LEASE_UNAVAILABLE");
    return await run({
      async writeStarted() {
        // Loss of this response may leave the coordinator in write_started.
        mayHaveStartedWrite = true;
        const result = await coordinatorAction(coordinator, "write_started", identity);
        if (result.write_started !== true) throw Error("SIGNUP_PAYMENT_LEASE_UNAVAILABLE");
      },
      async commit() {
        const result = await coordinatorAction(coordinator, "finish", { ...identity, status: "committed" });
        if (result.completed !== "committed") throw Error("SIGNUP_PAYMENT_LEASE_UNAVAILABLE");
        committed = true;
      },
    });
  } finally {
    if (!committed) {
      // No expiry or automatic retry after a write may have reached Payments.
      await coordinatorAction(coordinator, "finish", {
        ...identity, status: mayHaveStartedWrite ? "uncertain" : "aborted",
      }).catch(() => {});
    }
  }
}
