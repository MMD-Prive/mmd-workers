import {createHash} from 'node:crypto';

// Offline composer for the exact reviewed staging bundle; never deploys it.
export const stagingVersion = 'fdc7528d-dbe2-4c4e-8db9-16714829f439';
export const baseline = '588e28f201a29413e5e613e75bd09d3192c5f33178a6736b92b66685284f2f94';
const digest = value => createHash('sha256').update(value).digest('hex');
export const bundleHash = files => digest(Object.entries(files).map(([key,value]) => key+' '+digest(value)).sort().join('\n'));
export function compose(version, modules) {
  if (version !== stagingVersion || Object.keys(modules).length !== 158 || bundleHash(modules) !== baseline)
    throw Error('Staging version or modules do not match the reviewed baseline');
  const key = 'hardlock-home.mjs';
  const before = 'content:url("./curated-now.webp");';
  const after = 'content:url("./_curated-new-year-2027.png");';
  const source = modules[key].toString();
  if (source.split(before).length !== 2) throw Error('Curated Hero CSS anchor changed');
  return {...modules, [key]: Buffer.from(source.replace(before, after))};
}
