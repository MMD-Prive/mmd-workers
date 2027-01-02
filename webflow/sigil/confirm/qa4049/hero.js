// QA controls are loaded only by the isolated exercise.
(()=>{
  if (!document.getElementById("qa4049note")) return;
  const buttons = {
    mark_arrived:["ถึงจุดนัดหมายแล้ว","I've arrived"],
    mark_met_customer:["พบลูกค้าแล้ว","I've met the client"],
    pending:["จำลองส่งยอดตรวจ","Simulate payment review"],
    match:["จำลองตรวจยอดครบ","Simulate verified payment"],
    start_work:["เริ่มงาน","Start work"],
    mark_work_finished:["จบงาน","Finish work"]
  };
  const messages = {
    arrived:["ถึงจุดนัดหมายแล้ว","At the meeting point"],
    met_customer:["รอชำระส่วนที่เหลือ · จำลอง","Balance due · Simulation"],
    final_payment_pending:["รอตรวจยอด · จำลอง","Awaiting verification · Simulation"],
    final_payment_confirmed:["ตรวจยอดครบแล้ว · จำลอง","Payment verified · Simulation"],
  };
  window.tartExercise = (data,ui,i) => {
    if (!data.journey?.simulation) return;
    const {next}=data.journey;
    const message=messages[data.session.normalized_state];
    if (message) ui.status.textContent=message[i];
    if (next && Object.hasOwn(buttons,next))
      ui.button(buttons[next][i],()=>ui.run({action:"qa_"+next}));
  };
})();
