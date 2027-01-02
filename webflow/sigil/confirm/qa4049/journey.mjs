// Only used by /qa-4049 in the isolated Staging worker. Reuse its QA18/19
// state machine, including the simulated balance and timestamp checks.
export function advanceTarT(state, fx, result, op) {
  const {lane, id} = state, {session, eta} = result;
  const sid = "sess_qa_" + lane + "_4049_" + id;
  if (!result.ok || !cases[lane] || session?.session_id !== sid ||
      fx.job.session_id !== sid || fx.job.model_name !== "Per — TEST ONLY" ||
      fx.job.client_name !== "TEST Smoke Client" || !fx.job.already_confirmed ||
      !fx.job.model_acknowledged_at || fx.fields.model_session_state !== session.normalized_state)
    return null;
  const now = Date.now();
  const s = state.tart || {
    exercise: true, finishTest: true, revision: 0, id: sid, phase: session.normalized_state,
    ack: Date.parse(fx.job.model_acknowledged_at), sample: "deposit", sampleCredit: cases[lane].deposit
  };
  if (s.id !== sid || s.phase !== session.normalized_state || !(s.ack <= now)) return null;
  function next() {
    const allowed = actionsFor(lane, s.phase, s);
    if (["en_route","nearby"].includes(s.phase) && ["active","expired"].includes(eta?.status) &&
        allowed.includes("mark_arrived")) return "mark_arrived";
    if (allowed.includes("mark_met_customer")) return "mark_met_customer";
    if (sampleChoices(s).includes("pending")) return "pending";
    if (sampleChoices(s).includes("match")) return "match";
    if (allowed.includes("start_work") && s.sample === "matched" && s.matchId === sid &&
        sampleStatus(lane,s).remaining === 0 && s.sampleCredit === cases[lane].deposit) return "start_work";
    if (allowed.includes("mark_work_finished")) return "mark_work_finished";
    return null;
  }
  const action = next();
  if (op !== "current") {
    if (!action || op !== "qa_" + action) return null;
    const change = {pending:"mark_final_payment_pending", match:"confirm_final_payment"}[action] || action;
    const step = resolveModelSessionTransition(change, s.phase);
    if (!step.ok || step.from !== s.phase) return null;
    if (action === "pending") s.sample = "pending";
    if (action === "match") { s.sample = "matched"; s.matchId = sid; }
    if (action === "start_work") s.started = new Date(now).toISOString();
    if (action === "mark_work_finished") s.finished = new Date(now).toISOString();
    s.phase = step.to;
    s.changed = now;
    s.revision++;
    if (s.started && !validHistory(s,now)) return null;
    fx.fields.model_session_state = s.phase;
    fx.fields.model_session_state_updated_at = new Date(now).toISOString();
    state.tart = s;
    session.normalized_state = s.phase;
    session.allowed_actions = [];
  }
  if (s.revision) result.eta = null;
  result.journey = {simulation:true, next:next(), started:s.started, finished:s.finished};
  return result;
}
