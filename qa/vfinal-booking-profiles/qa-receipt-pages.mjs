// Staging-only Member Pages service entry. No public resolver, real entitlement or payment action.
import {QA, fail} from './shared.mjs';

const MEMBER = '/api/member/app/membership';
const DASH = '/api/member/app/dashboard';
const PROFILE = '/member/api/liff/profile';
const HISTORY = '/api/member/app/history';
const READS = new Set([PROFILE, DASH, MEMBER, HISTORY, '/api/member/app/profile']);
const enabled = env => env.VFINAL_QA_FIXTURE_SET === 'vfinal-6366-qa-only';
const QA_SOURCE = 'isolated_qa_receipt';
const tag = {qaOnly:true, source:QA_SOURCE};
const liveDay = value => typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value &&
  value >= new Date(Date.now()+7*3600000).toISOString().slice(0,10);

function valid(v) {
  return v?.qaOnly === true && v.source === QA_SOURCE && v.tier === 'Premium' && v.state === 'active' &&
    /^qa-sigil-[a-f0-9]{64}$/.test(v.memberKey) && liveDay(v.expiresAt) &&
    Number.isSafeInteger(v.amount) && v.amount > 0 && Date.parse(v.verifiedAt) <= Date.now();
}

// One lookup per subject per request. Never share decisions between requests.
export function scopeReceipt(env) {
  const authority = env.VFINAL_QA_AUTHORITY;
  const reads = new Map();
  const receipt = async subject => {
    if (!enabled(env) || !/^U[a-f0-9]{32}$/i.test(subject || '')) return null;
    if (!reads.has(subject)) reads.set(subject, (async () => {
      const row = await authority.readSigilReceipt(subject);
      return valid(row) ? row : null;
    })());
    return reads.get(subject);
  };
  return {...env,VFINAL_QA_AUTHORITY:{
    isApprovedLineSubject: id => authority.isApprovedLineSubject(id),
    allowsCuratedSubject: id => authority.allowsCuratedSubject(id),
    allowsSigilSubject: async id => Boolean(await receipt(id)),
    readSigilReceipt: receipt
  }};
}

function worlds(row) {
  return {schema:'member_worlds_v1',public:{state:'none',tier:null,expiresAt:null},
    sigil:{state:row.state,tier:row.tier,expiresAt:row.expiresAt}};
}

export async function resolveQaSigil(env, id, purpose) {
  if (!enabled(env) || !['liff_identity_resolution','liff_member_profile_read'].includes(purpose)) return fail(403);
  const row = await env.VFINAL_QA_AUTHORITY.readSigilReceipt(id);
  if (!valid(row)) return fail(403);
  const data = {member_exists:true};
  if (purpose === 'liff_member_profile_read') {
    data.member_id = row.memberKey;
    data.profile = {member_id:row.memberKey, display_name:'สมาชิกทดสอบ', tier:row.tier,
      membership_status:row.state, membership_expires_at:row.expiresAt, membership_worlds:worlds(row)};
  }
  return Response.json({ok:true,data},{headers:{'cache-control':'private, no-store'}});
}

// V Final uses access to show PRIVATE Home. This is scoped to the QA skin only.
// Never emit a canonical service grant or change the stored member profile.
function membership(row) {
  return {...tag, level:'premium', tier:row.tier, packageLabel:'Premium · QA', levelVerified:true, status:row.state, lifecycle:row.state,
    brand_audience:'sigil', brandAudience:'sigil', access:'granted', actual_access:'checking', displayOnly:true,
    identity_recovery:{state:'linked'}, expiresAt:row.expiresAt, renewalDueAt:row.expiresAt,
    membership_worlds:worlds(row), nextAction:{kind:'none',label:null,url:null}};
}

// Only the read-only fixture booking page may consume this QA display state.
// The same preview bundle also handles protected profile/media routes. Never relax those checks.
const bookingPaths = new Set(['/my-mmd/sigil/booking','/my-mmd/qa-preview/booking.js','/my-mmd/qa-preview/booking.css']);
export function isBookingPage(path) { return bookingPaths.has(path); }
export function acceptsQaBooking(payload, env, path) {
  return enabled(env) && isBookingPage(path) && payload?.qaOnly === true &&
    payload.source === QA_SOURCE && payload.brandAudience === 'sigil' && payload.level === 'premium' &&
    payload.status === 'active' && payload.displayOnly === true && payload.access === 'granted' && payload.actual_access === 'checking' &&
    payload.identity_recovery?.state === 'linked' && liveDay(payload.expiresAt);
}

function paymentHistory(row) {
  // The locked V Final staging menu reads Payment events via Requests & History.
  // A paid receipt is not Wallet credit. Do not derive a balance from it.
  return Response.json({...tag, resolved:true, history:[{
    id:'qa-membership',kind:'payment',title:'Premium · '+row.amount.toLocaleString('th-TH')+' บาท',
    statusLabel:'ยืนยันยอดแล้ว · QA', occurredAt:row.verifiedAt, totalAmountThb:row.amount, currency:'THB',
  }]}, {headers:{'cache-control':'private, no-store','x-mmd-qa-source':QA_SOURCE}});
}

// The preview consumes a private projection, never a second rotating HTTP session.
// The original request already passed the preview's session, scope and lane checks.
export function bookingMembership(check,env,readSession) {
  if (check.url !== QA+MEMBER || check.method !== 'GET') return fail(403);
  return readQaPage(check,env,readSession, null);
}

// Diagnostic only: the decision logic below is unchanged. Emits a non-secret trace
// (route, branch, reason code, status, timing, booleans) for the LINE QA Home check.
// No LINE user id, member key, binding or receipt value is ever written here.
export async function readQaPage(request,env,readSession,next) {
  const trace={branch:'none',reason:'entry',flags:{}};
  const started=Date.now();
  const response=await readQaPageTraced(request,env,readSession,next,trace);
  if (!trace.scoped || !enabled(env)) return response;
  try {
    return withDiag(response,trace,started);
  } catch {
    return response;
  }
}

function deny(trace,reason,status) {
  trace.reason=reason;
  return fail(status);
}

function withDiag(response,trace,started) {
  const headers=new Headers(response.headers);
  headers.set('x-mmd-qa-diag',JSON.stringify({route:PROFILE,status:response.status,
    branch:trace.branch,reason:trace.reason,ms:Date.now()-started,flags:trace.flags}));
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}

async function readQaPageTraced(request,env,readSession,next,trace) {
  const url = new URL(request.url);
  if (url.origin !== QA) return deny(trace,'origin_mismatch',404);
  const path = url.pathname;
  if (!READS.has(path)) { if (next) return next(); return deny(trace,'path_not_read',403); }
  if (request.method !== 'GET') return deny(trace,'method_not_get',405);
  if (url.search || request.headers.get('sec-fetch-site') === 'cross-site' ||
      (request.headers.has('origin') && request.headers.get('origin') !== QA)) return deny(trace,'scope_check',403);
  trace.scoped = path === PROFILE;
  trace.flags.homeCheckHeader = request.headers.has('x-mmd-home-check');
  try {
    const cookies = (request.headers.get('cookie') || '').split(';').filter(v=>v.trim().startsWith('__Host-mmd_liff_session='));
    if (cookies.length !== 1) return deny(trace,'session_cookie_count',401);
    const session = await readSession(request, {LIFF_IDENTITY_KV:env.VFINAL_QA_SESSIONS,
      LIFF_SESSION_SECRET:env.VFINAL_QA_LINE_SESSION_SECRET}, {throwOnUnavailable:true});
    if (!session?.lineUserId) return deny(trace,'session_missing_line',401);
    const id = session.lineUserId, authority = env.VFINAL_QA_AUTHORITY;
    trace.flags.qaFixtureEnabled = enabled(env);
    if (await authority.isApprovedLineSubject(id) !== true) return deny(trace,'line_not_approved',403);
    if (await authority.allowsCuratedSubject(id) === true) {
      trace.branch='curated';
      if (!next) return deny(trace,'curated_no_next',403);
      if (session.memberId?.startsWith('qa-sigil-')) return deny(trace,'curated_sigil_member',403);
      if (path === HISTORY) return deny(trace,'curated_history',403);
      const passed = next();
      trace.reason='curated_passthrough';
      return passed;
    }
    trace.branch='sigil';
    const row = await authority.readSigilReceipt(id);
    const profile = session.memberProfile;
    if (!enabled(env)) return deny(trace,'fixture_disabled',403);
    trace.flags.receiptValid = valid(row);
    trace.flags.readGraceOnly = session.readGraceOnly === true;
    trace.flags.memberExists = session.memberExists === true;
    trace.flags.memberIdMatches = Boolean(row) && session.memberId === row.memberKey;
    trace.flags.profileStatusMatches = profile?.membership_status === row?.state;
    trace.flags.identityLinked = !session.identityRecoveryState || session.identityRecoveryState === 'linked';
    if (!trace.flags.receiptValid) return deny(trace,'receipt_invalid',403);
    if (session.readGraceOnly) return deny(trace,'read_grace_only',403);
    if (!session.memberExists) return deny(trace,'member_not_exists',403);
    if (session.memberId !== row.memberKey) return deny(trace,'member_id_mismatch',403);
    if (profile?.membership_status !== row.state) return deny(trace,'profile_status_mismatch',403);
    if (profile.membership_worlds?.sigil?.tier !== row.tier ||
        profile.membership_worlds.sigil.expiresAt !== row.expiresAt ||
        profile.membership_worlds.sigil.state !== row.state) return deny(trace,'profile_worlds_mismatch',403);
    if (session.identityRecoveryState && session.identityRecoveryState !== 'linked') return deny(trace,'identity_not_linked',403);
    if (path === HISTORY) { trace.reason='history_receipt'; return paymentHistory(row); }
    if (!next) {
      if (path === MEMBER) { trace.reason='membership_fixture'; return Response.json(membership(row)); }
      return deny(trace,'no_next_non_member',403);
    }

    // Keep native home challenge, session rotation, denial and pending-review behavior intact.
    const response = await next();
    trace.flags.nextStatus = response.status;
    if (response.status !== 200 || path === '/api/member/app/profile') { trace.reason='native_passthrough'; return response; }
    const body = await response.json();
    const data = body?.data ?? body;
    const state = data?.membership ?? data;
    if (!data || body.ok === false) return deny(trace,'native_body_not_ok',403);
    if (state.identity_recovery?.state && state.identity_recovery.state !== 'linked') return deny(trace,'native_identity_not_linked',403);
    if ([state.status,state.membership_status,state.access].some(s=>s && !['active','checking','granted','unknown','none'].includes(s)))
      return deny(trace,'native_status_unexpected',403);
    const headers = new Headers(response.headers);
    for (const h of ['content-length','content-encoding','etag']) headers.delete(h);
    headers.set('cache-control','private, no-store');
    headers.set('x-mmd-qa-source',QA_SOURCE);
    let result;
    if (path === PROFILE) {
      trace.flags.hasMemberBinding = Boolean(body.data?.member_binding);
      trace.flags.bindingValid = typeof body.data?.member_binding === 'string' &&
        /^[0-9a-f]{64}$/.test(body.data.member_binding);
      trace.flags.nativeHomeChecked = data.home_checked === true;
      if (body.ok !== true || !body.data?.member_binding) return deny(trace,'profile_no_binding',403);
      if (request.headers.has('x-mmd-home-check') && !data.home_checked) return deny(trace,'profile_home_check_missing',403);
      // This is the existing V Final brand signal, independent of service access.
      headers.set('x-mmd-brand-authority','canonical_member_account_v1');
      result = {...tag,member_binding:data.member_binding, ...(data.home_checked ? {home_checked:true} : {}),
        brand_audience:'sigil',membership_worlds:worlds(row),membership_status:row.state,
        tier:row.tier,membership_expires_at:row.expiresAt,actual_access:'checking'};
      trace.reason = !trace.flags.bindingValid ? 'binding_format_invalid' :
        !trace.flags.nativeHomeChecked ? 'home_unconfirmed' : 'profile_ok';
    } else {
      const member = membership(row);
      result = path === MEMBER ? member : {...tag,membership:member,lifecycle:row.state,
        nextAction:member.nextAction,homeFeed:{authority:'member_app_dashboard_v1',state:'resolved',
          items:[{id:'qa-premium',category:'SĪGIL QA',title:'Premium · รายการทดสอบ',detail:'ดูประวัติชำระเงิน',
            occurredAt:row.verifiedAt,view:'history',source:QA_SOURCE,priority:20}]}};
      trace.reason='dashboard_or_member_ok';
    }
    return Response.json(body.data ? {ok:true,data:result} : result,{headers});
  } catch {
    trace.reason='exception';
    return fail(503);
  }
}
