// Isolated Kenji QA Reader v49. Transform the pinned module in memory.
import {createHash} from 'node:crypto';

export function compose(source) {
  if (createHash('sha256').update(source).digest('hex') !==
      'dfe0f0c1def0772f8bb60a73c20c4744ba1a9a25fb05939442722dd160efbd34')
    throw Error('Expected the pinned QA Reader v49');
  function change(before, after) {
    if (source.split(before).length !== 2) throw Error('Unexpected QA reader content');
    source = source.replace(before, () => after);
  }
  // Use one budget across the member lookup and every linked term batch.
  // Never retry the LINE login, session check, renewal inquiry or any write.
  change(' scoped.AIRTABLE_HTTP={async fetch(request){',
    ` const statusBudget=mode==='premium-display' ? {until:Date.now()+14000, retries:2} : null;
 scoped.AIRTABLE_HTTP={async fetch(request){`);
  change('4500,request.signal)', '4500,request.signal,statusBudget)');
  change('async function qaRead(get, timeout, parent) {\n  for (let attempt = 0; attempt < 2; attempt++) {',
    `async function qaRead(get, timeout, parent, budget) {
  for (let attempt = 0; attempt < (budget ? 3 : 2); attempt++) {
    const remaining = budget ? budget.until - Date.now() : timeout;
    if (remaining <= 0) throw Error('read deadline');
    // A second fixed 4.5s cutoff discards healthy responses on a slow link.
    const limit = budget && attempt === 1 ? 7000 : timeout;`);
  change('const timer = setTimeout(stop, timeout);',
    'const timer = setTimeout(stop, Math.min(limit, remaining));');
  change("if (parent?.aborted || ctl.signal.aborted) throw Error('read deadline');",
    "if (parent?.aborted || ctl.signal.aborted || (budget && Date.now() >= budget.until)) throw Error('read deadline');");
  change('if (attempt || ![500,502,503,504].includes(res.status)) return res;',
    `if (![500,502,503,504].includes(res.status) ||
          (budget ? !budget.retries : attempt > 0)) return res;`);
  change('if (attempt || parent?.aborted || !(ctl.signal.aborted || err instanceof TypeError)) throw err;',
    `if ((budget ? !budget.retries : attempt > 0) || parent?.aborted ||
          !(ctl.signal.aborted || err instanceof TypeError)) throw err;`);
  change('await new Promise(resolve=>setTimeout(resolve, 400));',
    `const pause = attempt ? 800 : 400;
    if (budget) {
      if (budget.until - Date.now() < pause + 1000 || parent?.aborted) throw Error('read deadline');
      budget.retries--;
    }
    await new Promise(resolve=>setTimeout(resolve, pause));`);
  return source;
}
