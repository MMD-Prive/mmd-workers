// TMIB reader comments, stored per episode in the private R2 bucket.
// member-pages-worker writes new comments; admin-worker lets the owner choose which are shown.
export const PREFIX = 'tmib/comments/';
export const MAX_SHOWN = 3;
const MAX_STORED = 1000;
export const isEpisode = value => typeof value === 'string' && /^ep(?!00)\d{2}$/.test(value);
const keyOf = episode => `${PREFIX}${episode}.json`;

export async function readRows(bucket, episode) {
  const file = await bucket.get(keyOf(episode));
  if (!file) return { rows: [], etag: null };
  const rows = JSON.parse(await file.text());
  // Fail closed: never replace a file that cannot be understood.
  if (!Array.isArray(rows)) throw new Error('TMIB_COMMENTS_INVALID');
  return { rows, etag: file.etag };
}

// change(rows) returns { rows } to save or { error } to stop. Concurrent writers retry on the etag.
async function update(bucket, episode, change) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const { rows, etag } = await readRows(bucket, episode);
    const next = change(rows);
    if (next.error) return next;
    const saved = await bucket.put(keyOf(episode), JSON.stringify(next.rows), {
      onlyIf: etag ? { etagMatches: etag } : { etagDoesNotMatch: '*' },
      httpMetadata: { contentType: 'application/json; charset=utf-8' }
    });
    if (saved) return next;
  }
  return { error: 'TRY_AGAIN' };
}

// One comment per member per episode. Changed wording goes back to the owner before it is shown.
export function saveComment(bucket, episode, by, { name, text }, now) {
  return update(bucket, episode, rows => {
    const old = rows.find(row => row.by === by);
    if (old && old.name === name && old.text === text) return { rows, row: old };
    const row = { id: old?.id || crypto.randomUUID(), by, name, text, at: new Date(now).toISOString(), show: false };
    const all = [row, ...rows.filter(item => item !== old)];
    let room = MAX_STORED - all.filter(item => item.show === true).length;
    return { row, rows: all.filter(item => item.show === true || room-- > 0) };
  });
}

// `seen` is the name and text the owner read, so an edit made meanwhile cannot be shown unread.
export function setShown(bucket, episode, id, show, seen) {
  return update(bucket, episode, rows => {
    const row = rows.find(item => item.id === id);
    if (!row) return { error: 'NOT_FOUND' };
    if (show && (row.text !== seen?.text || row.name !== seen?.name)) return { error: 'CHANGED' };
    if (show && row.show !== true && rows.filter(item => item.show === true).length >= MAX_SHOWN) return { error: 'SHOWN_LIMIT' };
    return { rows: rows.map(item => item === row ? { ...row, show } : item) };
  });
}

export async function listEpisodes(bucket) {
  const episodes = [];
  let cursor;
  do {
    const page = await bucket.list({ prefix: PREFIX, cursor });
    for (const { key } of page.objects) {
      const episode = key.slice(PREFIX.length).replace(/\.json$/, '');
      if (isEpisode(episode)) episodes.push(episode);
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return episodes.sort();
}
