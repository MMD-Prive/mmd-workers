export const cases = {
  active: { membership:{level:"private_standard",lifecycle:"active",expire_at:"2028-01-01"}, points:{status:"verified",active_points:100}, service_history:{status:"verified",dates:["2026-01-12","2025-08-12"]} },
  expired: { membership:{level:"private_standard",lifecycle:"expired",expire_at:"2026-09-01"}, points:{status:"verified",active_points:50}, service_history:{status:"verified",dates:["2025-08-12"]} },
  prospect: { customer_status:"prospect", service_history:{status:"verified",dates:[]} },
};
export const fixtures = Object.keys(cases);
export function fixture(name) {
  if (!Object.hasOwn(cases,name)) return null;
  return {ok:true, authority:"my_mmd_entitlement_resolver_v1", identity_status:"resolved", ...cases[name]};
}
