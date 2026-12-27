// Called after the existing QA session, LINE subject and unique active member checks.
export function privateFlushQaTier({home,client,tiers}) {
  if(home!=='Private' || typeof client!=='string' ||
     !tiers || typeof tiers!=='object' || Array.isArray(tiers) ||
     !Object.hasOwn(tiers,client)) return undefined;
  const tier=tiers[client];
  return tier==='private_standard' || tier==='private_premium' ? tier : undefined;
}
