// Apply only to the isolated QA module set. Never deploy the older repository snapshot over it.
import { createHash } from 'node:crypto';

export const baseline = '7559850a-e15e-41b8-b4ca-e6ef5e8b0df7';
export const release = 'd713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45';
const entry = 'entry3250.mjs';
const access = 'staging-access.mjs';
const before = {
  [entry]: 'beb75af34dcd312c154164b246802b918059cdc99e6b7a78468e16ba7e329f66',
  [access]: '5c87818f94fe24a7e451eef91cce5c9b51b396406d803d60fa290ff13ccb0a81',
};
// Verified on 85eb03d8-6131-4ca8-9d1b-964f723ceaeb.
const after = {
  [entry]: '51a66c686f366ff5fc00ae2d1347a392acfbc9de207015fd8756d68e4b217d9b',
  [access]: 'b4f105e622a7042cd804495317bd5b03eb44346fd50bd1af910072bb5d2b13ba',
};

function verify(modules, expected) {
  for (const [name, digest] of Object.entries(expected)) {
    if (typeof modules[name] !== 'string' ||
        createHash('sha256').update(modules[name]).digest('hex') !== digest)
      throw Error('QA module drift: ' + name);
  }
}

const curatedCheck = `    if (entry && account?.fixtureId === 'qa-private-line-fixture') {
      // Validate Curated and its membership alias together against the same LINE session.
      let local = await readQaDirectory(env, account, true);
      if (local.status === 503 && local.step === 'member-read') {
        await new Promise(resolve => setTimeout(resolve, 600));
        const fresh = await verifiedHomeAccount(request, env);
        if (!fresh || fresh.subject !== account.subject || fresh.accountKey !== account.accountKey ||
            fresh.fixtureId !== account.fixtureId) return {status:403,step:'account-link'};
        local = await readQaDirectory(env, fresh, true);
      }
      if (local.status !== 200) return local;
      if (!local.standard || !account.subject || local.subject !== account.subject ||
          local.accountKey !== account.accountKey) return {status:403,step:'account-link'};
      return {status:200, privateMember:false, curatedVerified:true};
    }
`;

// Text transforms are separately testable on minimal offline excerpts.
export function patchEntry(source) {
  return source
    .replace('    const access = await stageAccess(r,e);',
      '    const access = await stageAccess(r,e,false,null,null,false,{entry:true});')
    .replace('      const account = await verifiedHomeAccount(r,e);\n      let audience;', '      let audience;')
    .replace(`        // Keep the primary Home within the QA directory. A membership alias never changes its audience.
        const local = await stageAccess(r,e,true);
        audience = local.status===200 && local.standard && local.subject===account?.subject ? 'public' : null;`,
      "        audience = access.curatedVerified === true ? 'public' : null;");
}

export function patchAccess(source) {
  const fallback = '    return await readQaDirectory(env, account, membershipView, mark, startLoad, gallery);';
  return source
    .replace('startLoad = null, gallery = false) {', 'startLoad = null, gallery = false, {entry = false} = {}) {')
    .replace(fallback, curatedCheck + fallback);
}

export function composeCuratedEntry({worker, version, releaseId, modules}) {
  if (worker !== 'mmd-isolated-qa-staging' || version !== baseline || releaseId !== release)
    throw Error('Wrong QA target, version or V Final release');
  verify(modules, before);
  const delta = {[entry]: patchEntry(modules[entry]), [access]: patchAccess(modules[access])};
  verify(delta, after);
  return delta;
}
