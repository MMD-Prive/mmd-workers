// Snapshot of kenji_kb_v21_sales_conversation_playbook_th (Draft v1). No live retrieval.
const copy = {
  "services": "ทาง MMD มีหนุ่ม ๆ ที่เราคัดมาให้เลือกไปเดินควง ไปทานข้าว หรือไปเที่ยวเป็นเพื่อนครับ 😊 สมัครสมาชิก 690 บาท ดูโปรไฟล์และส่งคำขอนัดได้ตลอด 1 ปีครับ ค่าบริการของน้องคิดแยกตามงานนะครับ",
  "signup": "สมัครผ่าน LINE แล้วเลือก Public → https://liff.line.me/2010862595-yT4DCEMc/?intent=signup&view=signup22",
  "event": "เป็นงานแบบไหนครับ เดี๋ยวเปอร์ช่วยดูว่าน้องคนไหนรับงานนี้ได้บ้าง 😊",
  "sample": "ได้คร้าบบ ลองดูน้อง ๆ ก่อนได้เลยครับ ถูกใจคนไหนส่งมาให้เปอร์ดูได้เลย 😊",
  "profiles": "ดูตัวอย่างที่ /profiles → https://www.mmdbkk.com/profiles",
  "join": "เริ่มที่ Member ได้เลยครับ 😊 690 บาทเป็นค่าสมาชิก 1 ปี เลือกน้องแล้วส่งคำขอนัดได้เลยครับ ค่าบริการของน้องคิดแยกตามงาน เดี๋ยวเปอร์ช่วยเช็กให้ครับ",
  "cost": "ปีละ 690 บาท เฉลี่ยประมาณเดือนละ 58 บาทครับ ชำระค่าสมาชิกครั้งเดียวทั้งปี ส่วนค่าบริการของน้องคิดแยกครับ",
  "why": "ทาง MMD ขอเก็บรูปกับรายละเอียดบางส่วนไว้ให้สมาชิกครับ เพื่อดูแลความเป็นส่วนตัวของน้อง ๆ 😊",
  "fee": "690 บาทเป็นค่าสมาชิก 1 ปีครับ ค่าบริการของน้องแยกตามงาน เปอร์จะช่วยเช็กราคาให้ก่อนตัดสินใจจองครับ",
  "worry": "ลองดูก่อนได้เลยครับ คุณชอบน้องแนวไหนครับ เผื่อเปอร์ช่วยเลือกให้ 😊",
  "start": "พอระบบยืนยันสมาชิกเรียบร้อยก็ใช้สิทธิ์ตามแพ็กเกจได้ครับ ส่วนคิวน้องต้องเช็กอีกทีนะครับ",
  "price": "คุณหมายถึงค่าสมาชิกหรือค่าบริการของน้องครับ เปอร์จะได้ช่วยดูให้ตรงจุด",
  "stop": "ได้เลยคร้าบบ 😊 ถ้าถูกใจคนไหนค่อยทักเปอร์มาได้เลยนะครับ",
  "style": "อยากได้น้องคุยเก่ง หรือชอบแบบนิ่ง ๆ หน่อยครับ",
  "who": "มีน้องคนไหนในใจอยู่แล้วมั้ยครับ",
  "day": "มีวันในใจไว้แล้วหรือยังครับ",
  "more": "คุณอยากดูน้องกลุ่มไหนเพิ่มครับ เดี๋ยวเปอร์ช่วยเทียบให้ว่าควรเลือกแบบไหน",
  "private": "รายละเอียดกลุ่มนี้เปอร์ขอเก็บเป็นส่วนตัวนะครับ ถ้าสนใจ เปอร์ช่วยอธิบายเรื่อง Black Card ให้ได้ครับ",
  "choose": "ถ้าเลือกไม่ถูก ส่งคนที่ชอบมาให้เปอร์ช่วยดูได้คร้าบบ",
  "cta": "กดตรงนี้ได้เลยครับ พอยืนยันสมาชิกแล้วเราค่อยกลับมาดูน้องที่คุณสนใจกัน 😊",
  "time": "สะดวกช่วงไหนครับ เดี๋ยวเปอร์ช่วยเช็กคิวให้",
  "dinner": "น้องในการ์ดนี้นะครับ 😊 สมาชิก 690 บาทต่อปีส่งคำขอนัดได้ครับ ค่าบริการของน้องแยกตามงานนะครับ",
  "confirm": "ใช่ครับ 690 บาทเป็นค่าสมาชิก 1 ปีครับ",
  "resume": "เรียบร้อยคร้าบบ 😊 ที่คุยกันไว้ว่าจะชวนน้องไปทานข้าววันเสาร์ คุณสะดวกกี่โมงครับ",
  "pending": "รายการยังรอตรวจอยู่ครับ ไม่ต้องชำระซ้ำนะครับ",
  "card": "ขอการ์ดน้องที่สนใจอีกครั้งได้มั้ยครับ เปอร์จะได้เช็กให้ตรงคน"
};

export function answer(c, state, raw, mode) {
  const m = raw.trim().toLowerCase().replace(/\s+/g,' ').replace(/[?!？!~]+$/g,'').trim();
  const svip = mode === 'svip', member = mode === 'member' || svip;
  if (mode === 'owner' || /^(check points|checkpts|เช็กสิทธิ์|เช็คสิทธิ์)$/.test(m)) return '';
  if (m === 'my status') return 'QA · ไม่มีข้อมูลบัญชีจริงในห้องทดลองนี้';
  if (/คิดดูก่อน|ขอคิด|ยังไม่พร้อม|ไว้ก่อน|ไม่สนใจ/.test(m)) {
    state.stop = true;
    return c.stop;
  }
  if (/private|ดารา|นักแสดง|black\s*card|คนดัง|ชื่อเสียง/.test(m)) return c.private;
  if (/สลิป|โอนแล้ว|จ่ายแล้ว|ชำระแล้ว|คืนเงิน/.test(m))
    return mode === 'pending' ? c.pending : 'เปอร์ขอเช็กยอดก่อนนะครับ ยังไม่ต้องจ่ายซ้ำครับ';
  if (/รูปน้อง|รูปของ|รูปส่วนตัว|เบอร์|ไลน์ส่วนตัว|ขอ.*ไอจี/.test(m)) return 'ขอเช็กสิทธิ์ก่อนเปิดรายละเอียดรายคนนะครับ';
  if (/ตัวอย่าง|มีรูป|ขอดูรูป|ขอดูก่อน|ดูก่อน|ดูโปรไฟล์|ดูหนุ่ม|ดูน้อง|^ขอดู(ครับ)?$/.test(m)) return c.sample + '\n' + c.profiles;
  if (mode === 'pending') return c.pending;
  if (mode === 'unknown') return 'ตอนนี้ยังยืนยันบัญชีไม่ได้ครับ เปอร์ขอให้ข้อมูลทั่วไปก่อนนะครับ';

  // One simulated person per tab. Never use a chat claim as membership authority.
  const name = raw.trim().match(/^(?:ผมชื่อ|ชื่อเล่น|เรียกผมว่า|ชื่อ)\s*([ก-๙a-zA-Z]{1,16}?)(?:ครับ|คับ|ค่ะ|นะครับ)?$/);
  if (name && !/อะไร|น้อง|ไหน|ใคร/.test(name[1])) state.name = name[1];
  const person = state.name ? ' คุณ' + state.name : '';
  const hello = svip ? 'ดีคร้าบบบบบ' : member ? 'สวัสดีคร้าบบ' : 'สวัสดีครับ';
  const greeting = hello + person + ' 😊 ';
  if (/^(?:สวัสดี|หวัดดี|ดี|ทัก|hello|hi)(?:ค่ะ|ค่า|ค้าบ+|คร[ั้]?[บา]+|คับ|จ้า|ฮะ|งับ|ครับผม|ครับ)?[ 😊]*$/.test(m) || (name && state.name === name[1])) {
    if (state.model) return greeting + 'ยังสนใจ' + state.model + 'อยู่มั้ยครับ';
    if (state.style) return greeting + 'วันนี้ยังอยากดูน้องแนว' + state.style + 'อยู่มั้ยครับ';
    return greeting + (svip ? 'สนใจน้องคนไหนครับวันนี้' : member ? 'วันนี้ให้เปอร์ช่วยดูคิวน้องคนไหนครับ' : 'วันนี้ให้เปอร์ช่วยแนะนำอะไรดีครับ');
  }
  if (/วันเดิมผ่าน|เลยวัน/.test(m)) { delete state.day; delete state.time; return c.day; }
  const change = /เปลี่ยนใจ|เปลี่ยนคน|คนอื่น|ไม่เอาคนเดิม/.test(m);
  if (change) { delete state.model; delete state.style; delete state.activity; }
  const day = m.match(/คืนนี้|วันนี้|พรุ่งนี้|มะรืน|(?:วัน)?(?:เสาร์|อาทิตย์|จันทร์|อังคาร|พุธ|พฤหัส(?:บดี)?|ศุกร์)(?:นี้)?/)?.[0];
  const time = m.match(/(?:[01]?\d|2[0-3])[:.][0-5]\d|(?:หนึ่ง|สอง|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|สิบ|\d{1,2})\s*(?:ทุ่ม|โมง)(?:ครึ่ง)?|ทุ่มครึ่ง|หัวค่ำ|เที่ยงคืน/)?.[0];
  const style = m.match(/คุยเก่ง|พูดเก่ง|ขี้เล่น|อบอุ่น|สายฝอ|นิ่ง ๆ|นิ่งๆ|เงียบ ๆ|เงียบๆ|หุ่นหมี|หุ่นดี|สปอร์ต|สุภาพ|ตัวสูง|สูง ๆ|สูงๆ/)?.[0];
  const budget = m.match(/(?:งบ|ไม่เกิน|ประมาณ)\s*(?:ไว้)?\s*([\d,]{2,8})/)?.[1];
  const model = raw.trim().match(/น้อง\s*([A-Za-z]{2,16}|[ก-๙]{1,14}?)(?=ว่าง|คืนนี้|วันนี้|พรุ่งนี้|วันเสาร์|ครับ|คับ|ไปทานข้าว|ไปเที่ยว|ไปดูหนัง|\s|$)/)?.[1];
  if (model && !/ค่าตัว|ค่าบริการ|ราคาน้อง/.test(m) && !style && !/^(คน|ที่|ว่าง|ชื่อ|คิว|มี|ราคา|ไหม|มั้ย|ยัง|เท่า|ครับ|คับ|แนว|แบบ|ไป|มา|หน่อย|หนุ่ม|คุย|ผู้|รับ|เป็น|ได้|ด้วย|ให้|เขา|เค้า)/.test(model)) state.model='น้อง'+model;
  if (/คนนี้|การ์ดนี้/.test(m)) state.model='น้องในการ์ดนี้';
  if (day && day !== state.day) {state.day=day; delete state.time;}
  if (time) state.time=time;
  if (style) state.style=style;
  if (budget) state.budget=budget;
  const activity = /ทานข้าว|กินข้าว|ดินเนอร์/.test(m) ? 'ทานข้าว' :
    m.match(/เดินเล่น|ดูหนัง|เดินควง|เที่ยว|ช้อปปิ้ง/)?.[0];
  if (activity) state.activity=activity;
  const who = state.model || 'น้อง';
  const when = [state.day,state.time].filter(Boolean).join(' ');
  const booking = () => {
    if (!state.model) return (svip ? 'ได้คร้าบบ' + person + ' 😊 ' : '') +
      'สนใจน้องคนไหนครับ เดี๋ยวเปอร์ช่วยเช็กคิว' + when + 'ให้';
    if (!state.day) return 'อยากนัด' + who + 'วันไหนครับ';
    if (!state.time) return (svip ? 'ได้คร้าบบ 😊 ' : '') + who + (state.activity ? ' ไป' + state.activity : ' ') + state.day + ' สะดวกกี่โมงครับ';
    return who + ' ' + when + ' นะครับ 😊 เปอร์ขอเช็กคิวก่อน ยังไม่ได้ยืนยันนัดนะครับ';
  };
  if (/สมัครแล้ว.*ใช้/.test(m)) return c.start;
  if (/สมัครแล้ว|เป็นสมาชิกแล้ว/.test(m)) {
    if (!member) return 'เปอร์ขอเช็กสถานะก่อนครับ ยังไม่ต้องสมัครซ้ำนะครับ';
    return state.model || state.day ? booking() : 'ได้คร้าบบ 😊 วันนี้ให้เปอร์ช่วยดูอะไรดีครับ';
  }
  if (/ทำไม.*สมัคร/.test(m)) return c.why;
  if (/กลัว|ไม่มีคนถูกใจ/.test(m)) return c.worry;
  if (/รวม.*ค่า|690.*รวม|ค่าตัว.*รวม/.test(m)) return c.fee;
  if (/แพง/.test(m)) return /สมาชิก/.test(m) ? c.cost : c.price;
  if (/ค่าตัว|ค่าบริการ|เรท|เรต|ราคาน้อง|น้อง.*เท่าไหร่|ราคาเท่าไหร่/.test(m) && !/สมาชิก/.test(m)) {
    if (!state.model) return 'อยากเช็กราคาน้องคนไหนครับ ค่าบริการขึ้นอยู่กับงานนะครับ';
    return 'ค่าบริการของ' + who + ' ขึ้นอยู่กับงานครับ ' + (state.activity ? booking() : 'อยากชวนน้องไปไหนครับ');
  }
  if (/690|หกร้อย|ราคา|ค่าสมาชิก/.test(m)) return /690.*ใช่/.test(m) ? c.confirm : c.fee;
  if (/เลือกไม่ถูก/.test(m)) return c.choose;
  if (/elite|red card|ตัวเลือกเพิ่ม|แพ็กเกจอื่น/.test(m)) return c.more;
  if (/ออกงาน/.test(m)) return c.event;
  const explicit = /กดตรงไหน|ขอลิงก์|ส่งลิงก์|สมัครยังไง|สมัครเลย/.test(m);
  const offer = text => {
    if (member) return state.model || state.day ? booking() : c.who;
    if (state.stop && !explicit) return 'ได้ครับ ถ้าอยากดูเพิ่มค่อยทักเปอร์ได้เลย 😊';
    const add = explicit || !state.offered;
    state.offered = true;
    if (explicit) state.stop=false;
    return text + (add ? '\n' + c.signup : '');
  };
  if (explicit) return offer(c.cta);
  if (/บริการอะไร|ทำอะไร|มีบริการ|มีเซอร์วิส/.test(m))
    return member ? 'ไปทานข้าว เดินควง หรือไปเที่ยวเป็นเพื่อนได้ครับ สนใจแบบไหนครับ 😊' : offer(c.services);
  if (/สมัคร|อยากลอง|สนใจใช้บริการ/.test(m) && !activity) return offer(c.join);
  if (change && !style && !state.model && !activity) return c.style;
  if (state.activity === 'ทานข้าว' && state.model && !member && !state.offered) return offer(c.dinner);
  if (/^(ขอบคุณ|โอเค|เคครับ|รับทราบ)/.test(m)) return 'ยินดีคร้าบบ 😊';
  if (day || time || state.model || /ว่าง|คิว|นัด|จอง|คนเดิม/.test(m)) return booking();
  if (activity && !member && !state.offered && !state.stop)
    return offer('ไป' + activity + 'ได้ครับ 😊 ' + c.join);
  if (style || budget || activity) {
    const ack = (svip ? 'ได้คร้าบบบ' : member ? 'ได้คร้าบบ' : 'ได้ครับ') + person +
      (state.style ? ' น้องแนว' + state.style : '') + (state.budget ? ' งบ ' + state.budget + ' บาท' : '') + ' 😊 ';
    return ack + (state.activity ? 'อยากไป' + state.activity + 'วันไหนครับ' : 'อยากชวนน้องไปไหนครับ');
  }
  return 'เปอร์ขอถามเพิ่มนิดนึงครับ สนใจเรื่องไหนเป็นพิเศษครับ';
}

function chat(c, respond) {
  const $ = id => document.getElementById(id);
  let state = {}, busy = false;
  function bubble(s, type) {
    const el = document.createElement('p');
    el.className = type;
    el.textContent = s;
    $('log').append(el);
    $('log').scrollTop = $('log').scrollHeight;
  }
  function reset() {
    state = {};
    $('log').replaceChildren();
    $('text').value = '';
  }
  $('reset').onclick = reset;
  $('mode').onchange = () => {
    const labels = {new:'ลูกค้าใหม่',member:'สมาชิก',svip:'SVIP',owner:'เปอร์รับช่วง',pending:'รอตรวจ',unknown:'ยืนยันไม่ได้'};
    bubble('คนเดิม · ' + labels[$('mode').value], 'note');
  };
  $('days').onclick = () => {
    if (['วันนี้','คืนนี้'].includes(state.day)) { delete state.day; delete state.time; }
    else if (state.day === 'พรุ่งนี้') state.day='วันนี้';
    else if (state.day === 'มะรืน') state.day='พรุ่งนี้';
    bubble('วันถัดไป · บัญชีจำลองเดิม', 'note');
  };
  $('advance').onclick = () => {
    $('mode').value = 'member';
    bubble('จำลองยืนยันสมาชิกแล้ว · คนเดิม', 'note');
  };
  $('form').onsubmit = async event => {
    event.preventDefault();
    const m = $('text').value.trim();
    if (!m || busy) return;
    busy = true;
    $('controls').disabled = true;
    try {
      const r = await fetch(location.pathname,{method:'HEAD',cache:'no-store',redirect:'error'});
      if (!r.ok || r.headers.get('X-Kenji-Draft') !== '2.2') throw Error();
      const reply = respond(c,state,m,$('mode').value);
      bubble(m,'user');
      bubble(reply || 'งดตอบตามกฎ',reply ? 'per' : 'note');
      $('text').value = '';
    } catch {
      reset();
      bubble('ตรวจสิทธิ์ไม่ได้ กรุณาเปิด Kenji QA แล้วโหลดใหม่','note');
    } finally {
      busy = false;
      $('controls').disabled = false;
      $('text').focus();
    }
  };
  window.addEventListener('pagehide',reset);
}

const room = '/member/kenji/draft-v21';
const loginPath = 'https://liff.line.me/2012247942-w3oDpgpB/?intent=status&return_to=' + encodeURIComponent(room);

export function draftLogin(request, env, render) {
  const u = new URL(request.url);
  const p = u.searchParams;
  if (u.origin !== 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev' ||
      !['/member/liff','/member/liff/'].includes(u.pathname)) return null;
  // Primary LIFF redirect wraps the query. Do not rewrite the SDK's URL before init.
  const states = [...p.getAll('liff.state'), ...p.getAll('liff_state')];
  const nested = states.map(value => new URLSearchParams(value.slice(value.indexOf('?') + 1)));
  if (![p, ...nested].some(q => q.getAll('return_to').includes(room))) return null;
  const valid = q => q.getAll('intent').length === 1 && q.get('intent') === 'status' &&
    q.getAll('return_to').length === 1 && q.get('return_to') === room;
  const direct = p.has('return_to') || p.has('intent');
  const conflict = states.length > 1 || (states.length === 1 && (
    !/^\/?\?/.test(states[0]) || !valid(nested[0]) ||
    [...nested[0].keys()].some(k => !['intent','return_to'].includes(k))));
  if (request.method !== 'GET' || env.QA_ENABLED !== 'true' ||
      env.QA_LIFF_ID !== '2012247942-w3oDpgpB' || conflict || (direct && !valid(p)) ||
      p.has('vfinal_parity') || p.has('switch_account') || p.has('next'))
    return new Response(null,{status:400,headers:{'Cache-Control':'private, no-store'}});
  // Keep the existing SDK callback and LINE token verification. Never echo a supplied destination.
  return render(request, {LINE_LIFF_ID:env.QA_LIFF_ID}, room);
}

export async function draft(request, env, verify, owner) {
  const url = new URL(request.url);
  const headers = {'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer',
    'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY'};
  const deny = status => {
    if (status === 401 && request.method === 'GET') {
      return new Response('<meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><p>ยืนยัน LINE ด้วยบัญชีหลัก แล้วระบบจะพากลับห้องทดลอง Kenji QA อัตโนมัติ</p><a href="' + loginPath.replace('&','&amp;') + '" target="_self">ยืนยันบัญชี QA</a>',{status,headers:{...headers,'Content-Type':'text/html;charset=utf-8'}});
    }
    return new Response(null,{status,headers});
  };
  if (url.origin !== 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev' ||
      url.pathname !== '/member/kenji/draft-v21' || url.search || env.QA_ENABLED !== 'true' ||
      env.QA_LIFF_ID !== '2012247942-w3oDpgpB') return deny(404);
  if (!['GET','HEAD'].includes(request.method)) return deny(405);
  if ((request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-mmd-qa=/g)||[]).length !== 1) return deny(401);
  try {
    const account = await verify(request,env);
    if (!account?.subject) return deny(401);
    const who = owner(env,account.subject);
    if (who?.id !== 'QA-C' || who.account !== 'primary' ||
        who.fixture !== 'qa-private-line-fixture' || account.fixtureId !== who.fixture) return deny(403);
  } catch { return deny(503); }
  const nonce = crypto.randomUUID().replaceAll('-','');
  headers['X-Kenji-Draft']='2.2';
  headers['Content-Type']='text/html;charset=utf-8';
  headers['Content-Security-Policy']="default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'";
  return new Response(request.method==='HEAD' ? null : `<!doctype html><html lang="th"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Kenji QA · Draft V2.2</title>
<style nonce="${nonce}">
*{box-sizing:border-box}body{background:#121211;color:#faf5e7;font:16px/1.55 system-ui;margin:auto;max-width:620px;padding:16px;height:100dvh;display:flex;flex-direction:column}
b{color:#eed393;font-size:19px}small,.note{color:#c7bda9;font-size:13px}fieldset{padding:0;border:none;margin:0;min-width:0}
#log{flex:1;overflow:auto;padding:8px 0}p{width:fit-content;max-width:95%;padding:10px 14px;white-space:pre-wrap;overflow-wrap:anywhere;border-radius:16px;background:#302f2b;margin:9px 0}
.user,button[type=submit]{margin-left:auto;background:#f2d692;color:#211a0d}.note{background:none;margin:auto}
form,nav{display:flex;gap:6px;margin-top:8px;flex-wrap:wrap}input,button,select{border:1px solid #554e40;border-radius:12px;background:#252421;color:inherit;padding:9px;font:inherit}input{flex:1;min-width:0}nav button,select{font-size:14px}
</style><b>Kenji QA · Draft V2.2</b><small>จำลองตามกฎ · ไม่ใช้โมเดล · ไม่ส่ง LINE<br>เปลี่ยนสถานะแล้วคุยต่อได้ · เริ่มใหม่เมื่อลองคนอื่น</small>
<div id="log" role="log"></div><fieldset id="controls"><nav><select id="mode" aria-label="สถานการณ์">
<option value="new">ลูกค้าใหม่</option><option value="member">สมาชิก</option><option value="svip">SVIP</option><option value="pending">รอตรวจ</option><option value="unknown">ยืนยันไม่ได้</option><option value="owner">เปอร์รับช่วง</option></select>
<button id="reset">เริ่มใหม่</button></nav><nav><button id="days">วันถัดไป</button><button id="advance">ยืนยันสมาชิกจำลอง</button></nav>
<form id="form"><input id="text" placeholder="พิมพ์เป็นลูกค้าจำลอง" autocomplete="off" maxlength="300" aria-label="ข้อความ"><button type="submit">ส่ง</button></form></fieldset>
<script nonce="${nonce}">(${chat})(${JSON.stringify(copy)},${answer})</script></html>`,{headers});
}
