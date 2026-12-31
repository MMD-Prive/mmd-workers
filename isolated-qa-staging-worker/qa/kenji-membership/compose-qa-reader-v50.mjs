// Kenji QA Reader v50. Transform only the pinned read-only module in memory.
import {createHash} from 'node:crypto';

// Only for verified, scoped member and linked-term GETs. No identity,
// session, grant, payment or spend result is cached or synthesized.
function readRegistry(get, parent, budget) {
  return new Promise((resolve, reject) => {
    const pending = new Set();
    let done = false, next, deadline;
    const expired = () => parent?.aborted || Date.now() >= budget.until;
    const stop = () => finish(null, Error('registry deadline'));
    function finish(value, error) {
      if (done) return;
      done = true;
      clearTimeout(next);
      clearTimeout(deadline);
      parent?.removeEventListener('abort', stop);
      for (const ctl of pending.keys()) ctl.abort();
      pending.clear();
      if (error) reject(error);
      else resolve(value);
    }
    function schedule(delay) {
      clearTimeout(next);
      if (done || !budget.retries || budget.until - Date.now() <= delay + 500) {
        if (!pending.size && !done) finish(null, Error('registry unavailable'));
        return;
      }
      next = setTimeout(() => {
        if (done || expired()) return stop();
        // Preserve the original slow read. Replace only a stalled backup.
        if (pending.size === 2) {
          const backup = [...pending.keys()][1];
          pending.delete(backup);
          backup.abort();
        }
        budget.retries--;
        launch();
      }, delay);
    }
    async function launch() {
      if (done || expired()) return stop();
      const ctl = new AbortController();
      pending.add(ctl);
      const live = () => !done && pending.has(ctl);
      schedule(pending.size === 1 ? 1750 : 5000);
      try {
        const res = await get(ctl.signal);
        if (!live()) return;
        if (expired()) return stop();
        if (res.ok) {
          const bytes = await res.arrayBuffer();
          if (!live()) return;
          if (expired()) return stop();
          // Keep full schema, owner, identity, link and date checks downstream.
          if (res.status !== 200) return finish(null, Error('unexpected registry response'));
          return finish(new Response(bytes, {headers:{'content-type':'application/json'}}));
        }
        res.body?.cancel().catch(()=>{});
        if (![500,502,503,504].includes(res.status))
          return finish(new Response(null, {status:res.status}));
      } catch (err) {
        if (!live()) return;
        if (!(err instanceof TypeError)) return finish(null, err);
      }
      if (!live()) return;
      pending.delete(ctl);
      if (expired()) return stop();
      schedule(budget.retries === 2 ? 400 : 800);
    }
    if (expired()) return stop();
    parent?.addEventListener('abort', stop, {once:true});
    deadline = setTimeout(stop, budget.until - Date.now());
    launch();
  });
}

export function compose(source) {
  if (createHash('sha256').update(source).digest('hex') !==
      '7b83eb480a0424c3fe7c2702033d44345f672212c75d349c11d82ba9f039332b')
    throw Error('Expected the pinned Kenji QA Reader v50');
  function edit(a,b) {
    if (source.split(a).length !== 2) throw Error('Unexpected module');
    source = source.replace(a,()=>b);
  }
  edit("const statusBudget=mode==='premium-display' ?", "const statusBudget=display ?");
  edit('   const response=display\n     ? await qaRead(signal=>send(new Request(read,{signal})),4500,request.signal,statusBudget)',
    `   const registry=display && [scoped.AIRTABLE_TABLE_MEMBERS_ID,scoped.AIRTABLE_TABLE_ENTITLEMENTS_ID]
     .some(table=>url.pathname==='/v0/'+scoped.AIRTABLE_BASE_ID+'/'+table);
   const run=signal=>send(new Request(read,{signal}));
   const response=registry
     ? await readRegistry(run,request.signal,statusBudget)
     : display ? await qaRead(run,4500,request.signal,null)`);
  return source+'\n'+readRegistry.toString()+'\n';
}
