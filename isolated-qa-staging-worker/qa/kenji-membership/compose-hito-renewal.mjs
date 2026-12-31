import { createHash } from 'node:crypto';

// Kenji QA v460. Preserve the public flow, actions, checkout and reader.
const css = `/* Private membership renewal only. Keep the title in the negative space. */
main.private[data-mode="renew"] #art .hero.s7{
  aspect-ratio:1.91;min-height:158px;container-type:inline-size;
  background:#0b090a;align-items:center;padding:18px 5%;
}
#art .s7.hito-renewal>img{width:94%;left:auto;object-position:50% 6%}
#art .s7.hito-renewal::before{
  background:linear-gradient(90deg,#0b090a 6%,transparent 23%),linear-gradient(0deg,#0b0e1059,transparent 27%);
}
main.private[data-mode="renew"] #art .s7 .hero-title{max-width:55%}
main.private[data-mode="renew"] #art .s7 small{color:var(--accent);margin-bottom:9px}
main.private[data-mode="renew"] #art .s7 h3{
  font-size:min(7vw,36px);font-size:min(8.4cqw,36px);
  text-wrap:initial;overflow-wrap:normal;line-height:1.14
}`;
const portrait = 'https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6b360d9c8365e748ad8533e9_Hito-SIGIL-Smile.webp';

function once(source, before, after) {
  if (source.split(before).length !== 2) throw Error('Unexpected renewal source');
  return source.replace(before, () => after);
}

function updateHero(source) {
  const line = source.split('\n').find(l => l.startsWith('const CARE_CLIENT = '));
  const client = JSON.parse(line.slice('const CARE_CLIENT = '.length, -1));
  const selector = "  const selected = i===10 && MODE==='renew' ? HEROES['07-private'] : HEROES[String(i).padStart(2, '0') + '-' + world];";
  const replacement = `  const portrait = i === 7 && !pub && MODE === 'renew' && CONFIG.renewalPortrait;
  const selected = portrait || (i===10 && MODE==='renew' ? HEROES['07-private'] : HEROES[String(i).padStart(2, '0') + '-' + world]);`;
  const marker = '    const originalClass = hero.className;';
  const updated = once(once(client, selector, replacement), marker,
    marker + "\n    if (portrait) hero.classList.add('hito-renewal');");
  const config = '    scenes: SCENES, heroes: HEROES, assets: ASSETS,';
  const head = '></head><body>';
  source = once(source, line, 'const RENEWAL_LAYOUT = `' + css + '`;\nconst CARE_CLIENT = ' + JSON.stringify(updated) + ';');
  source = once(source, config, config + '\n    ...(p.intent === "renew" ? { renewalPortrait: "' + portrait + '" } : {}),');
  return once(source, head, '>${p.intent === "renew" ? "<style>"+RENEWAL_LAYOUT+"</style>" : ""}</head><body>');
}

const sha = s => createHash('sha256').update(s).digest('hex');
export function compose(modules) {
  const key = 'liff2027-rc22-qa.mjs';
  if (sha(modules[key]) !== '1f058bb79e0f198610ceb691d93338c426cae9d8c435a9031c1c7d56d0e7043e') throw Error('QA client drift');
  const patched = updateHero(modules[key]);
  if (sha(patched) !== 'ec300bb73866e72e5c0e3402d201e2d68108a531a4950ffff255fcc01637016e') throw Error('QA portrait drift');
  return { ...modules, [key]: patched };
}
