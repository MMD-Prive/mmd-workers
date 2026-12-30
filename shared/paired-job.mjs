// A job with two models is two Session rows. The first row is the customer's
// job and holds all of the money. The second row exists only for the second
// model: own payout, own link, own work state, and never a customer amount.
export const PAIR_MARKER = '[MMD PAIR v1]';
const NOTE_FIELDS = ['fldEcDkF7CH9VixWM', 'note', 'fldwl9Gs5tYlXG5ls', 'notes'];
const SUFFIX = '_m2';
const CANCELLED = new Set(['cancelled', 'canceled', 'void', 'voided', 'rejected']);
const MODEL_ACK = ['fldFgkHXivIAThfDz', 'model_ack_at'];
const text = value => String(value?.name ?? value ?? '').trim();

export const secondSessionId = id => `${id}${SUFFIX}`;
export const isSecondSessionId = id => /^sess_[A-Za-z0-9_-]+_m2$/.test(String(id ?? ''));
const sessionIdOf = fields => text(fields?.fldLTq2kZbyRv22IA ?? fields?.session_id);

function readPair(fields = {}) {
  for (const name of NOTE_FIELDS) {
    const line = String(fields?.[name] ?? '').split('\n').map(v => v.trim()).findLast(v => v.startsWith(PAIR_MARKER));
    if (!line) continue;
    try { return JSON.parse(line.slice(PAIR_MARKER.length).trim()); } catch { return null; }
  }
  return null;
}

// The id of the customer's job, when this row belongs to the second model.
export function pairedFirstId(fields) {
  const id = sessionIdOf(fields), first = readPair(fields)?.first?.session_id;
  return typeof first === 'string' && first && id === secondSessionId(first) ? first : '';
}

// The second model of this job, or null for an ordinary job.
export function pairedSecond(fields) {
  const id = sessionIdOf(fields), second = readPair(fields)?.second;
  return id && second?.session_id === secondSessionId(id) ? second : null;
}

export function withPairMarker(source, pair) {
  const rest = String(source ?? '').split('\n').filter(line => !line.trimStart().startsWith(PAIR_MARKER)).join('\n');
  return pair ? `${PAIR_MARKER} ${JSON.stringify(pair)}${rest ? '\n' + rest : ''}` : rest;
}

export function bothModelNames(fields, name) {
  const second = text(pairedSecond(fields)?.model_name);
  return second && name ? `${name} + ${second}` : name;
}

const failed = () => Object.assign(new Error('paired_job_changed'), { status: 409 });

// Money questions about the second model are answered by the customer's job.
// Only the model's acknowledgement stays the second model's own.
export function pairedMoneyRecord(first, second, env = {}) {
  const f = first?.fields;
  const id = pairedFirstId(second?.fields);
  if (!first?.id || !id || sessionIdOf(f) !== id || pairedSecond(f)?.session_id !== sessionIdOf(second.fields) ||
      CANCELLED.has(text(f.fldmwuvOaiCFdzzRa ?? f['Session Status']).toLowerCase())) throw failed();
  const fields = { ...f };
  for (const name of [...MODEL_ACK, env.AT_SESSIONS__MODEL_ACK_AT].filter(Boolean)) {
    delete fields[name];
    if (second.fields[name] !== undefined) fields[name] = second.fields[name];
  }
  return { ...first, fields };
}

// `read(sessionId)` returns the first row. Ordinary jobs need no extra read.
export async function moneyRecordFor(record, read, env) {
  const id = pairedFirstId(record?.fields);
  return id ? pairedMoneyRecord(await read(id), record, env) : record;
}
