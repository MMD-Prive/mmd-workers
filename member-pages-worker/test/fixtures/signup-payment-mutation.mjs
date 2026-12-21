import { CustomerRequestMutationCoordinator } from "../../src/customer-request-mutation-live.js";

export function signupPaymentMutationFixture() {
  const coordinators = new Map();
  const leaseStates = new Map();
  const binding = {
    idFromName: key => key,
    get(key) {
      if (!coordinators.has(key)) {
        let queue = Promise.resolve();
        const coordinator = new CustomerRequestMutationCoordinator({
          storage: {
            async get() { return structuredClone(leaseStates.get(key)); },
            async put(_name, value) { leaseStates.set(key, structuredClone(value)); },
            async delete() { leaseStates.delete(key); },
          },
          blockConcurrencyWhile(run) {
            const result = queue.then(run);
            queue = result.catch(() => {});
            return result;
          },
        });
        coordinators.set(key, coordinator);
      }
      return { fetch: (url, options) => coordinators.get(key).fetch(new Request(url, options)) };
    },
  };
  return { binding, leaseStates };
}
