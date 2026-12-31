import {createHash} from 'node:crypto';

const expected = Object.freeze({
  'liff-home-return-shell.mjs':'497c2ca7439d1818d4e39df74fb528825fee182ad96fb2cdfbb73d41de02e492',
  'home-grants.mjs':'91aeaec4a0765a65feb437fd745d2373e9313ef7b935debece462f83d6cf6125',
});
function once(source, before, after) {
  if (source.split(before).length !== 2) throw Error('QA label source anchor mismatch');
  return source.replace(before, after);
}
export function composeLabels(modules) {
  for (const [name, hash] of Object.entries(expected)) {
    if (typeof modules?.[name] !== 'string' || createHash('sha256').update(modules[name]).digest('hex') !== hash)
      throw Error('QA label baseline mismatch: ' + name);
  }
  let shell=modules['liff-home-return-shell.mjs'];
  shell=once(shell,"memberState.textContent = tier+' · '+new Intl.DateTimeFormat","memberState.textContent = (tier==='Curated'?'Standard QA · ถึง ':tier+' · ')+new Intl.DateTimeFormat");
  shell=once(shell,'status.textContent = "บัญชีนี้เป็น " + tier + " หากไม่ตรงกับที่ต้องการทดสอบ กรุณาเปลี่ยนบัญชี LINE";','status.textContent = tier === "Curated" ? "บัญชีนี้เป็น Curated · วันที่มาจากหลักฐาน Standard QA หากไม่ตรงกับที่ต้องการทดสอบ กรุณาเปลี่ยนบัญชี LINE" : "บัญชีนี้เป็น " + tier + " หากไม่ตรงกับที่ต้องการทดสอบ กรุณาเปลี่ยนบัญชี LINE";');
  let home=modules['home-grants.mjs'];
  home=once(home,"R.rt.qaHome.map(r=>r.label+' · '+r.date","R.rt.qaHome.map(r=>r.label+(R.rt.brand==='curated'&&!r.qaSummary?' · ถึง ':' · ')+r.date");
  home=once(home,"if(small&&p.balance!=null)small.textContent+=' · '+R.num(p.balance)+' pts';","if(small&&R.rt.brand==='curated'&&R.rt.qaHome.some(r=>!r.qaSummary))small.textContent='MY STATUS · QA';\n      if(small&&p.balance!=null)small.textContent+=' · '+R.num(p.balance)+' pts';");
  home=once(home,'class="quiet-meta"><span>ใช้ได้ถึง</span><strong>','class="quiet-meta"><span>\'+(sig()?\'ใช้ได้ถึง\':\'ใช้ได้ถึง · MY STATUS QA\')+\'</span><strong>');
  return {...modules,'liff-home-return-shell.mjs':shell,'home-grants.mjs':home};
}
