// Art is chosen from the verified current job, never from an action click.
(() => {
  const tag = document.currentScript;
  if (!tag?.dataset.artRoot || !document.querySelector("#qa4049note")) return;
  const asset = tag.dataset.artRoot;
  const en = () => document.documentElement.lang === "en";
  const files = ["01-confirm","02-depart","03-enter-eta","04-eta-sent","05-arrive","06-working","07-finished"];
  // Width and vertical crop at 390 CSS px. Keep each gesture above the card.
  const crops = [[182,10],[189,21],[180,23],[180,16],[159,19],[157,24],[180,37]];
  const labels = {
    3:["กำลังเดินทาง · แจ้งเวลาถึง","On the way · Enter your ETA","กำลังเดินทาง","On the way"],
    4:["แจ้ง ETA แล้ว","ETA sent","แจ้ง ETA แล้ว","ETA sent"],
    5:["ถึงจุดนัดหมายแล้ว","At the meeting point","ถึงแล้ว","Arrived"],
    6:["กำลังทำงาน","Job in progress","กำลังทำงาน","In progress"],
    7:["จบงานแล้ว","Job finished","จบงานแล้ว","Finished"]
  };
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
    work_started:labels[6], work_finished:labels[7]
  };
  const text = (el,value) => { if (el && el.textContent !== value) el.textContent = value; };
  const root = document.getElementById("mmd-model-confirm-v15");
  const hero = root.querySelector(".mm15__intro");
  const curated = root.dataset.confirmSurface === "curated";
  const lane = curated ? "CURATED" : "SIGIL";
  let step=1, job, minutes;
  // WebKit may clear a CSS background before the replacement is decoded.
  // Retain the displayed frame and warm just the next image for this lane.
  const frames = new Map();
  function prepare(n) {
    if (!frames.has(n)) {
      const image = new Image();
      image.src = asset+lane+"/"+files[n-1]+".webp";
      const ready = image.decode().then(()=>image).catch(()=>{
        frames.delete(n);
        return null;
      });
      frames.set(n,ready);
    }
    return frames.get(n);
  }
  async function paint() {
    const n=step;
    const frame=await prepare(n);
    if (step!==n || !frame) return;
    if (n<files.length) prepare(n+1);
    for (const key of frames.keys()) if (key<n-1 || key>n+1) frames.delete(key);
    const [w,up] = crops[step-1];
    const ratio = Math.min(1.61, Math.max(.93, hero.offsetWidth / 390));
    const width = Math.round(w*ratio), edge = hero.offsetWidth-width-2;
    const photo = 'url("'+asset+lane+'/'+files[step-1]+'.webp")';
    const tone = curated ? '14,52,52' : '16,14,13';
    const shade = a => 'rgba('+tone+','+a+')';
    const wash = 'linear-gradient(90deg,'+shade(.98)+','+shade(.84)+' 31%,'+shade(1)+' '+(edge+3)+'px,'+shade(0)+' '+(edge+width*(step===5?.15:.31))+'px)';
    const dark = 'linear-gradient(0deg,rgba(9,8,7,.54),transparent 18%)';
    const bg = dark+', '+wash+', '+photo+' right top -'+Math.round(up*ratio)+'px / '+width+'px auto no-repeat, '+photo+' left top/175% auto no-repeat';
    hero.style.setProperty("background",bg,"important");
    hero.dataset.tartStep = String(step);
  }
  function sync(accepted) {
    const id = root.dataset.etaSession;
    if (!accepted || !id || id !== job) {
      job = id;
      minutes = null;
      if (step !== 1) { step=1; paint(); }
    }
    if (!accepted || !labels[step]) return false;
    const i = en()?1:0;
    text(hero.querySelector("p"),labels[step][i]+(step===4 && minutes ? " · "+minutes+(i?" min":" นาที"):""));
    text(root.querySelector("[data-m-pill]"),labels[step][i+2]);
    return true;
  }
  function display(data,ui) {
    if (!data.journey?.simulation || data.session.session_id !== root.dataset.etaSession) throw Error();
    const state=data.session.normalized_state;
    const next=data.journey.next;
    let stage;
    if (state==="confirmed") stage=2;
    if (["en_route","nearby"].includes(state)) {
      if (data.eta?.status==="missing") stage=3;
      if (["active","expired"].includes(data.eta?.status)) stage=4;
    }
    if (Object.hasOwn(messages,state)) stage=state==="work_finished"?7:state==="work_started"?6:5;
    if (!stage) throw Error();
    job=data.session.session_id;
    minutes=data.journey.minutes;
    const changed=step!==stage;
    step=stage;paint();sync(true);
    const i=en()?1:0;
    if (stage>=5) {
      text(ui.box.querySelector("strong"),i?"Job status":"สถานะงาน");
      text(ui.status,messages[state][i]);
    }
    if (next && Object.hasOwn(buttons,next))
      ui.button(buttons[next][i],()=>ui.run({action:"qa_"+next}));
    if (changed && ui.changed) window.scrollTo({top:0,behavior:"instant"});
    return stage>=5;
  }
  paint();
  new ResizeObserver(paint).observe(hero);
  window.tart4049 = {display,sync};
})();
