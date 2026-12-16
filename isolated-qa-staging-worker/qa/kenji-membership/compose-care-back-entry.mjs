// Apply to the isolated QA module export. Never substitute the older repository
// snapshot for the active Home, Wallet or membership adapters.
export function composeCareBackEntry(modules) {
  let entry = modules['entry3250.mjs'];
  let home = modules['hardlock-home.mjs'];
  if (!entry?.includes("uRecent.origin === QA_MEMBER_ORIGIN") ||
      !entry.includes("audience !== (access.privateMember ? 'sigil' : 'public')") ||
      !home?.includes("https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev") ||
      !modules['locale-home-qa.mjs']?.includes('renderCareBackAd(html,isPrivate)') ||
      !modules['entry-brand.mjs']?.includes('2026-12-31T23:59:00+07:00') ||
      !modules['hardlock-art.mjs']?.includes("location.replace('/qa/my-mmd-home/home')"))
    throw Error('Expected isolated QA Home and dated Care Back renderer');

  function once(source, before, after) {
    if (source.split(before).length !== 2) throw Error('QA entry source drift: '+before);
    return source.replace(before, () => after);
  }
  entry = once(entry, "import {skin} from './hardlock-home.mjs'",
    "import {skin,verifiedEntryAd} from './hardlock-home.mjs'");
  // Only the success path changes. Keep login, account switch and audience checks.
  entry = once(entry, "return new Response(null,{status:303,headers:{...headers,Location:'/my-mmd/home'}});",
    "return verifiedEntryAd(access.privateMember);");

  home = once(home, "if(url.pathname===root)return page(ad);",
    "if(url.pathname===root)return page(localizeAd(ad,false));");
  const routes = home.split('\n').filter(line =>
    line.includes("if(url.pathname==='/my-mmd/") && line.includes('return page(') &&
    line.includes('ad.replace('));
  if (routes.length !== 3 || !routes[2].includes('sample=undated'))
    throw Error('Unexpected QA ad routes');
  home = once(home, routes.join('\n'), `   if(url.pathname==='/my-mmd/entry' || url.pathname==='/my-mmd/')
     return verifiedEntryAd(privateMember, privateMember && url.pathname==='/my-mmd/' && url.searchParams.get('sample')==='undated');`);
  home += `
export function verifiedEntryAd(privateMember, undated=false) {
  const close = undated ? "location.replace('/my-mmd/home?sample=undated')" : "location.replace('/my-mmd/home')";
  return page(localizeAd(ad.replace("location.replace('/qa/my-mmd-home/home')", close),privateMember));
}
`;
  return {'entry3250.mjs':entry, 'hardlock-home.mjs':home};
}
