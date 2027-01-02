import {intakeEnabled,requestStatus,intakeStorage,offerTrial} from './developing-request.mjs';
import {developingBindings} from './developing-bindings.mjs';
import {readAdminWelcomeContext} from './admin-welcome-lane.mjs';

const profilePath = '/v1/model/profile';
const privateJobsPath = '/sigil/model/console/private-jobs';
const adminRoot = '/qa/admin/verify-fold';
const referenceShape = /^[0-9a-f]{32}$/;
const accountReferenceShape = /^[0-9a-f]{64}$/;
const recordShape = /^rec[A-Za-z0-9]{14}$/;

function validAssignments(env) {
  const refs = env.VERIFY_FOLD_QA_ASSIGNED_REFS;
  return Array.isArray(refs) && refs.length > 0 &&
    refs.every(ref => typeof ref === 'string' && accountReferenceShape.test(ref));
}

function queueServicesReady(env) {
  return typeof env.VERIFY_FOLD_DEVELOPING_QUEUE?.getByName === 'function' &&
    typeof env.VERIFY_FOLD_QA_IDENTITY?.resolve === 'function' &&
    typeof env.VERIFY_FOLD_QA_ADMIN?.authorize === 'function';
}

function isAssigned(env, accountRef) {
  const assigned = env.VERIFY_FOLD_QA_ASSIGNED_REFS;
  return typeof accountRef === 'string' && accountReferenceShape.test(accountRef) &&
    Array.isArray(assigned) && assigned.includes(accountRef);
}

function json(status, body = {}) {
  return Response.json(body, {status, headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
}

function queueStub(env, reference) {
  return env.VERIFY_FOLD_DEVELOPING_QUEUE.getByName(reference);
}

async function queueCall(stub, operation, data) {
  return stub.fetch('https://verify-fold-queue.internal/' + operation, {method:'POST',body:JSON.stringify(data)});
}

export function withDevelopingWorker(base, {readSession, renderAdmin}) {
  return {
    async fetch(request, env, ctx) {
      const url = new URL(request.url);
      const adminPath = url.pathname === adminRoot || url.pathname.startsWith(adminRoot + '/');
      const isProfile = request.method === 'GET' && url.pathname === profilePath;
      const isPrivateJobs = url.pathname === privateJobsPath;
      const enabled = env.VERIFY_FOLD_DEVELOPING_ENABLED === 'true';
      if (adminPath && !enabled) return json(404);
      if (!enabled || (!adminPath && !isProfile && !isPrivateJobs)) {
        return base.fetch(request, env, ctx);
      }

      try {
        env = developingBindings(env);
        if (adminPath) {
          const actor = await env.VERIFY_FOLD_QA_ADMIN.authorize(new Request(request.url, {headers:request.headers}));
          if (actor?.role !== 'owner' || actor?.environment !== 'developing') return json(403);
          if (intakeEnabled(env) && !validAssignments(env)) {
            if (url.pathname === adminRoot && request.method === 'GET') return renderAdmin();
            if (url.pathname === adminRoot+'/offer-trial' && request.method === 'POST' &&
                request.headers.get('Origin') === url.origin && request.headers.get('Content-Type')==='application/json')
              return await offerTrial(env,await request.json().catch(()=>null));
            if (url.pathname === adminRoot+'/pending' && request.method === 'POST' &&
                request.headers.get('Origin') === url.origin) return await requestStatus(env);
          }
          if (!validAssignments(env) || !queueServicesReady(env)) return json(503,{error:'verify_fold_queue_unavailable'});
          if (url.pathname === adminRoot && request.method === 'GET') return renderAdmin();
          if (request.method !== 'POST') return json(405);
          if (request.headers.get('Origin') !== url.origin) return json(403);
          if (url.pathname === adminRoot+'/pending') {
            const page = await request.json().catch(() => null);
            const offset = page?.offset;
            const refs = [...new Set(env.VERIFY_FOLD_QA_ASSIGNED_REFS)];
            if (!Number.isSafeInteger(offset) || offset < 0 || offset >= refs.length) return json(400);
            const items = [];
            const batch = refs.slice(offset,offset+10);
            for (const accountRef of batch) {
              const reference = accountRef.slice(0,32);
              const match = await queueCall(queueStub(env,reference),'find',{});
              if (match.status === 404) continue;
              if (!match.ok) return json(match.status);
              const row = await match.json();
              if (row.accountRef !== accountRef) return json(409);
              if (row.state === 'pending') items.push(reference);
            }
            const end = offset + batch.length;
            return json(200,{items,next:end < refs.length ? end : null});
          }
          if (![adminRoot+'/lookup',adminRoot+'/approve'].includes(url.pathname)) return json(404);
          const data = await request.json().catch(() => null);
          if (typeof data?.reference !== 'string' || !referenceShape.test(data.reference)) return json(400);
          const isLookup = url.pathname.endsWith('/lookup');
          if (!isLookup && typeof data.reviewId !== 'string') return json(409);
          const stub = queueStub(env,data.reference);
          const match = await queueCall(stub,'find',{});
          if (!match.ok) return json(match.status);
          const row = await match.json();
          if (!isAssigned(env,row.accountRef)) return json(404);
          const model = await env.VERIFY_FOLD_QA_IDENTITY.resolve(row.accountRef);
          if (!recordShape.test(model?.modelRecordId ?? '') || model?.accountRef !== row.accountRef ||
              model?.environment !== 'developing' || typeof model.modelLabel !== 'string' ||
              !model.modelLabel.trim() || model.modelLabel.length > 120) return json(409);
          const reviewed = {accountRef:row.accountRef,modelRecordId:model.modelRecordId};
          if (!isLookup) return queueCall(stub,'approve',{...reviewed,reviewId:data.reviewId});
          const snapshot = await queueCall(stub,'review',reviewed);
          if (!snapshot.ok) return json(snapshot.status);
          const result = await snapshot.json();
          return json(200,{...result,modelLabel:model.modelLabel});
        }

        const session = await readSession(request, env);
        // Without a valid assignment list we cannot distinguish a queue-bound
        // account from another account. Never fall through to the base profile.
        if (accountReferenceShape.test(session?.accountRef ?? '') && !validAssignments(env)) {
          return json(503,{error:'verify_fold_queue_unavailable'});
        }
        if (!isAssigned(env,session?.accountRef)) {
          // An assigned model requires its complete verified LINE account reference.
          if (accountReferenceShape.test(session?.accountRef ?? '') &&
              env.VERIFY_FOLD_QA_ASSIGNED_REFS.some(ref => ref.slice(0,32) === session.accountRef.slice(0,32))) {
            return json(403,{error:'model_link_pending',queued:false});
          }
          return base.fetch(request, env, ctx);
        }
        if (!queueServicesReady(env)) return json(503,{error:'verify_fold_queue_unavailable'});
        const reference = session.accountRef.slice(0,32);
        const stub = queueStub(env,reference);
        const created = await queueCall(stub,'ensure',{accountRef:session.accountRef});
        if (!created.ok) return json(created.status);
        const row = await created.json();
        if (row.state === 'approved') {
          const model = await env.VERIFY_FOLD_QA_IDENTITY.resolve(session.accountRef);
          if (model?.environment === 'developing' && model.accountRef === session.accountRef &&
              model.modelRecordId === row.modelRecordId && model.modelId === session.modelId &&
              typeof session.modelId === 'string') {
            const response = await base.fetch(request, env, ctx);
            if (!response.ok) return response;
            if (!isProfile) return response;
            const welcome_context = await readAdminWelcomeContext(env.ADMIN_WELCOME_LANE_QA, session);
            if (!welcome_context) return response;
            const profile = await response.json();
            const headers = new Headers(response.headers);
            headers.delete('Content-Length');
            headers.set('Cache-Control','no-store');
            return Response.json({...profile,welcome_context},{status:response.status,headers});
          }
        }
        return json(403,{error:'model_link_pending',reference,queued:row.state === 'pending' && row.accountRef === session.accountRef});
      } catch {
        return json(503,{error:'verify_fold_queue_unavailable'});
      }
    }
  };
}

// One Developing-only Durable Object per displayed reference. Transactions
// keep duplicate capture and approval consistent across Worker isolates.
export class VerifyFoldDevelopingQueue {
  constructor(ctx) { this.storage = ctx.storage; }

  async alarm() {
    await this.storage.transaction(async storage => {
      await intakeStorage(storage,'/unmatched');
    });
  }

  async fetch(request) {
    const operation = new URL(request.url).pathname;
    const data = await request.json();
    const {accountRef,modelRecordId,reviewId} = data;
    return this.storage.transaction(async storage => {
      const intake = await intakeStorage(storage,operation,accountRef,data);
      if (intake) return intake;
      const rows = await storage.get('claims') ?? [];
      if (operation === '/ensure') {
        if (!accountReferenceShape.test(accountRef ?? '')) return json(400);
        if (rows.some(row => row.accountRef !== accountRef)) {
          if (rows.length === 1) await storage.put('claims',[...rows,{accountRef,state:'pending'}]);
          return json(409);
        }
        if (rows.length === 1) return json(200,rows[0]);
        const row = {accountRef,state:'pending'};
        await storage.put('claims',[row]);
        return json(200,row);
      }
      if (rows.length !== 1) return json(rows.length === 0 ? 404 : 409);
      const [row] = rows;
      if (operation === '/find') return json(200,row);
      if (operation !== '/review' && operation !== '/approve') return json(404);
      if (row.accountRef !== accountRef || !recordShape.test(modelRecordId ?? '') ||
          (row.state === 'approved' && row.modelRecordId !== modelRecordId)) return json(409);
      const review = await storage.get('review');
      if (operation === '/review') {
        if (row.state === 'approved') return json(200,{state:row.state});
        const snapshot = {id:crypto.randomUUID(),modelRecordId};
        await storage.put('review',snapshot);
        return json(200,{state:row.state,reviewId:snapshot.id});
      }
      if (!review || review.id !== reviewId) return json(409);
      if (review.modelRecordId !== modelRecordId) {
        await storage.delete('review');
        return json(409);
      }
      await storage.delete('review');
      await storage.put('claims',[{accountRef,state:'approved',modelRecordId}]);
      return json(200,{state:'approved'});
    });
  }
}
