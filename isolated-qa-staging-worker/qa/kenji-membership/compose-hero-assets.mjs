// Node-only build step for an exported isolated QA module set. No deploy or runtime fetch.
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const target = 'signup-screens22.mjs';
const baseline = 'd8098ab07bbd43e31389541923e19af023a177a166da854a957b12792727cb80';
const slot = 'const heroBundle = {"files":{},"data":{}};';
const mapUrl = new URL('../../../docs/design/liff-payment-2027-hero-assets.json', import.meta.url);
const cdn = 'https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/';
const maxBytes = 5 * 1024 * 1024;

// Only CARE BACK has a shared source and action in both worlds.
// 01 and 16–19 have distinct originals. Keep them until the audience is resolved.
const audiences = {
  '02': ['public'], '03': ['private'], '04': ['public'], '07': ['private'],
  '08': ['public','private']
};

async function download(src) {
  const url = new URL(src);
  if (!url.href.startsWith(cdn) || url.search || url.hash || !/\.(webp|png)$/.test(url.pathname))
    throw Error('Unexpected hero URL');
  const format = url.pathname.split('.').pop();
  const response = await fetch(url, {redirect:'error', signal:AbortSignal.timeout(20000)});
  if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'image/'+format ||
      Number(response.headers.get('content-length')) > maxBytes) throw Error('Invalid hero response');
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > maxBytes) throw Error('Hero too large');
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  const signature = format === 'png' ? bytes.subarray(0,8).toString('hex') === '89504e470d0a1a0a'
    : bytes.toString('ascii',0,4) === 'RIFF' && bytes.toString('ascii',8,12) === 'WEBP';
  if (!signature) throw Error('Unexpected hero bytes');
  // Fully decode with ImageMagick 7. Retain the exact owner bytes.
  const dimensions = execFileSync('magick', [
    '-limit','memory','128MiB','-limit','map','128MiB','-limit','disk','0',
    '-limit','width','8192','-limit','height','8192',format+':-','-format','%wx%h\\n','info:'
  ], {input:bytes, encoding:'utf8', timeout:15000}).trim();
  if (!/^[1-9]\d*x[1-9]\d*$/.test(dimensions)) throw Error('Invalid or animated hero');
  const digest = sha(bytes);
  return {name:digest+'.'+format, bytes, dimensions, digest};
}

export async function composeHeroDelta(modules) {
  if (sha(modules[target] ?? '') !== baseline) throw Error('QA renderer drift: review the live diff first');
  return buildHeroBundle();
}

export async function buildHeroBundle() {
  const original = await readFile(new URL(target, import.meta.url),'utf8');
  if (original.split(slot).length !== 2) throw Error('Expected one QA hero slot');
  const raw = await readFile(mapUrl,'utf8');
  const map = JSON.parse(raw);
  if (map.schema !== 'mmd.liff-payment-2027.hero-asset-map.v1') throw Error('Unexpected hero schema');
  const files = {}, data = {}, audit = [], cache = new Map();
  for (const [id, worlds] of Object.entries(audiences)) {
    const rows = map.assets.filter(row => row.screen === id);
    const expected = id === '08' ? 'existing-screen' : worlds[0];
    if (rows.length !== 1 || rows[0].world !== expected) throw Error('Check audience '+id);
    const {src} = rows[0];
    if (!cache.has(src)) cache.set(src, await download(src));
    const {name,bytes,dimensions,digest} = cache.get(src);
    data['assets/hero/'+name] = bytes.toString('base64');
    for (const world of worlds) files[id+'-'+world] = name;
    audit.push({id,worlds,dimensions,sha256:digest,size:bytes.length});
  }
  const source = original.replace(slot, () => 'const heroBundle = '+JSON.stringify({files,data})+';');
  return {delta:{[target]:source}, mapSha256:sha(raw), rendererSha256:sha(source), audit,
    pending:map.assets.filter(row=>!Object.hasOwn(audiences,row.screen)).map(row=>row.screen)};
}
