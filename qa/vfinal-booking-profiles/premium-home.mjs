// Offline only. These two staging bundles use readQaStatus instead of the Git
// snapshot reader. Keep its ownership checks, QA exclusions and RPC names intact.
import {createHash} from 'node:crypto';

function replacePinned(source, hash, edits) {
  if (typeof source !== 'string' || createHash('sha256').update(source).digest('hex') !== hash) {
    throw Error('Unexpected staging Premium reader version');
  }
  for (const [before, after] of edits) {
    if (source.split(before).length !== 2) throw Error('Unexpected staging Premium reader source');
    source = source.replace(before, () => after);
  }
  return source;
}

export function preparePremiumHome(modules) {
  const reader = 'qa-approved-3513.mjs', profile = 'qa-profile-3511.mjs';
  return {
    [reader]: replacePinned(modules[reader], 'f1617e67bed13d3abbdd2426bef43c61cba4a5b014da6ce6ec2f6a3464ab8a5b', [
      [`return member?.tier==='Premium'&&member.state==='grace'?'premium-grace':null;`,
       `if (member?.tier !== 'Premium') return null;
    if (member.state === 'active') return 'premium-active';
    return member.state === 'grace' ? 'premium-grace' : null;`],
    ]),
    [profile]: replacePinned(modules[profile], '66361980b7d2c5d63c1bfdd059322b82fd5ea6f16291dd82bd8ea82e73f1ac86', [
      ['var QaLineProfile = class', `function qaPremiumStatus(state) {
  if (state === 'premium-active') return 'active';
  if (state === 'premium-grace') return 'grace';
  return null;
}
var QaLineProfile = class`],
      ['return state === "premium-grace" ? "sigil"', 'return qaPremiumStatus(state) ? "sigil"'],
      ['return state === "premium-grace" ? { tier: "Premium", membership_status: "grace",',
       'const status = qaPremiumStatus(state);\n    return status ? { tier: "Premium", membership_status: status,'],
    ]),
  };
}
