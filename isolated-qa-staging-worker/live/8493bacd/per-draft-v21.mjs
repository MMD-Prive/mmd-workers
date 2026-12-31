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
  let m = raw.trim().toLowerCase().replace(/\s+/g,' ').replace(/[?!？!~]+$/g,'').trim();
  const svip = mode === 'svip', member = mode === 'member' || svip;
  const keepSchedule = state.keepSchedule;
  delete state.keepSchedule;
  const confirming = state.confirmPast;
  const suggested = state.suggested;
  delete state.suggested;
  delete state.confirmPast;
  if (state.handoff || mode === 'owner' || /^(check points|checkpts|เช็กสิทธิ์|เช็คสิทธิ์)$/.test(m)) return '';
  if (m === 'my status') return 'QA · ไม่มีข้อมูลบัญชีจริงในห้องทดลองนี้';
  const compact = m.replace(/\s/g,'');
  // QA-only escalation. Never dispatch a notification or perform a booking.
  const requests = compact.split(/แต่|แล้วก็|[.,;!?]/);
  const ownerRequest = requests.some(part =>
    /(?:คุย|พูด|ติดต่อ|ต่อสาย)(?:กับ|หา|สาย)?(?:คุณเปอร์|เปอร์|คนจริง|คนดูแล|เจ้าหน้าที่|พนักงาน|แอดมิน|แอดมินจริง|มนุษย์)|ขอ(?:คนจริง|เจ้าหน้าที่|แอดมิน)|ให้เปอร์(?:โทร|ติดต่อ)กลับ|เรียกแอดมิน/.test(part) &&
    !/ไม่(?:ต้อง|ขอ|อยาก|ต้องการ|ได้จะ|สะดวก|ได้ขอ)(?:ให้|ขอ)?(?:คุย|พูด|ติดต่อ|ต่อสาย|เปอร์|เรียก|คนจริง|เจ้าหน้าที่|แอดมิน)|อย่า(?:ให้|เรียก)|ยังไม่(?:ขอ|อยาก|ต้องการ)?คุย/.test(part));
  const dispute = requests.some(part =>
    /ร้องเรียน|ร้องทุกข์|แจ้งปัญหา|ขอเคลม|บริการแย่|ไม่พอใจบริการ|หัก(?:เงิน)?ซ้ำ|ตัด(?:เงิน|บัตร|ยอด)ซ้ำ|โดนโกง|โอนเงินผิด|มีปัญหากับงาน/.test(part) &&
    !/ไม่(?:ได้|อยาก|ต้องการ|ขอ|ได้จะ)(?:จะ)?(?:ร้องเรียน|แจ้งปัญหา|ร้องทุกข์|ขอเคลม)/.test(part));
  const complaint = requests.some(part =>
    /ไม่โอเคกับ(?:การ)?บริการ|ไม่โอเคกับงาน|บริการ.*(?:ไม่โอเค|ผิดหวัง|แย่มาก)|ผิดหวัง(?:มาก)?กับ(?:การ)?บริการ|ไม่ประทับใจ|ไม่พอใจ(?:กับ)?(?:การ)?บริการ|เสียความรู้สึก|รู้สึกไม่ปลอดภัย|โดนคุกคาม|ถูกคุกคาม|ผิดนัด|น้องไม่มาตามนัด/.test(part) &&
    !/^(?:ถ้า|สมมติ)|ไม่ได้(?:รู้สึก)?(?:ไม่โอเค|ผิดหวัง|เสียความรู้สึก|ไม่ประทับใจ)/.test(part));
  const waited = /รอ(?:ตั้ง|ไป|นาน|เกือบ|เกิน|เป็น|มา|อยู่|อีก){0,3}(?:(?:หลาย|ครึ่ง|หนึ่ง|สอง|สาม|สี่|[1-9][0-9]*)?(?:ชั่วโมง|ชม\.?)|(?:[3-9][0-9]|[1-9][0-9]{2})นาที)/;
  const lateStory = compact.split(/(?<!ตั้ง)แต่|แล้วก็|[;,!?]/).some(part =>
    /(?:นั่ง)?รอ(?:ตั้งแต่|อยู่ตั้งแต่|จาก).{1,28}(?:น้อง|เขา|เค้า)?(?:เพิ่ง|ถึงจะ|กว่าจะ)?(?:มา|ถึง|โผล่)(?:ตอน|เกือบ|ตั้งแต่|เอา)?(?:[0-9]|หนึ่ง|สอง|สาม|สี่|ห้า|หก|ทุ่ม|เที่ยง|บ่าย)|(?:มาช้า|มาสาย|สายไป|มาช้าไป).{0,12}(?:ชั่วโมง|นาที|ชม)/.test(part) &&
    !/ถ้า|สมมติ|หาก|กลัว|กังวล|ไม่ได้รอ|ไม่ได้มาช้า|ไม่ได้มาสาย|หรือเปล่า|ไหม/.test(part));
  const experience = lateStory || requests.some(part =>
    ((/(?:ครั้งที่แล้ว|ครั้งก่อน|รอบก่อน|คราวก่อน|รอบที่แล้ว|เมื่อวาน|วันนี้|ครั้งนี้|รอบนี้|น้อง)/.test(part) && waited.test(part) &&
      !/ไม่(?:ได้|ต้อง)?รอ|รอได้|รอแค่|รอไม่ถึง|รอประมาณกี่|ต้องรอ(?:กี่|นานแค่)|รอ.*(?:ได้ไหม|ไหมครับ|หรือเปล่า)/.test(part)) ||
    /(?:ครั้งที่แล้ว|ครั้งก่อน|รอบก่อน|คราวก่อน|รอบที่แล้ว|เมื่อวาน|วันนี้|ครั้งนี้|รอบนี้).*(?:ไม่(?:ค่อย)?โอเค|ผิดหวัง|ไม่ตรงปก|มาสาย|รอนาน|ไม่มาตามนัด)|น้อง(?:มา(?:ช้า|สาย)|ไม่มาเลย|เบี้ยวนัด)/.test(part)) &&
    !/^(?:ถ้า|สมมติ|หาก)|ไม่ได้(?:รู้สึก)?(?:ไม่โอเค|ผิดหวัง|มาสาย)|กลัว|กังวล|ไม่อยากให้/.test(part));
  if (experience && !ownerRequest && !dispute && !complaint) {
    state.handoff='ต้องตรวจปัญหา';
    if (lateStory) return svip ? 'โห ขอโทษด้วยจริง ๆ ครับที่ต้องรอนานขนาดนั้น' : 'ขอโทษด้วยนะครับที่ต้องรอนาน';
    if (waited.test(compact)) return svip ? 'โห รอนานขนาดนั้นเลยเหรอครับ ขอโทษด้วยนะครับ' : 'ขอโทษที่ต้องรอนานนะครับ';
    return /มาสาย|มาช้า|รอนาน/.test(compact) ?
      'ขอโทษที่ต้องรอนะครับ ตอนนั้นรอนานแค่ไหนครับ' :
      (svip ? 'อ้าว เกิดอะไรขึ้นครับ เล่าให้เปอร์ฟังหน่อยได้ไหมครับ' : 'ขอโทษด้วยนะครับ เล่าให้เปอร์ฟังได้ไหมครับว่าเกิดอะไรขึ้น');
  }
  if (ownerRequest || dispute || complaint) {
    state.handoff = dispute || complaint ? 'ต้องตรวจปัญหา' : 'ขอคุยกับเปอร์';
    return '';
  }
  if (member && keepSchedule && state.model && /^(?:ใช่|ตามเดิม|เหมือนเดิม|ถูกต้อง)(?:ครับ|ค่ะ|คับ|เลย|จ้า)*$/.test(compact))
    return (svip ? 'ได้คร้าบบ ' : 'ได้ครับ ')+state.model+' วันเดิม'+(state.time ? 'เวลาเดิม' : '')+' ยังต้องเช็กคิวก่อนนะครับ';
  if (member && keepSchedule && /^(?:ไม่|ไม่ใช่|ไม่เอา)(?:ครับ|ค่ะ|คับ)*$/.test(compact)) {
    delete state.day;
    delete state.time;
    return 'งั้นสะดวกวันไหนแทนครับ';
  }
  if (/(?:ยกเลิก|ไม่ไปแล้ว|ไม่นัดแล้ว|ไม่จองแล้ว)/.test(compact) &&
      (/[?？]/.test(raw) || /ได้ไหม|ได้มั้ย|หรือเปล่า|ยังไง|ใช่ไหม|ยังไงดี|ดีไหม|ยังไม่|ไม่ได้จะ|ไม่อยาก|ไม่ต้อง/.test(compact)))
    return 'ตอนนี้ยังไม่ได้ยืนยันนัดครับ เปอร์เก็บแผนเดิมไว้ก่อนนะครับ';
  // A postponement withdraws the proposed date and time only.
  const deferred = /ไว้วันหลัง|เลื่อนไปก่อน|เลื่อนนัดก่อน|ขอเลื่อน(?:นัด)?(?:ก่อน|ครับ|ค่ะ|$)|ไว้ค่อยนัด|วันอื่นแทน/.test(compact);
  if (deferred && !/ยกเลิก|ไม่ต้องเลื่อน|ไม่เลื่อน|ไม่อยากเลื่อน|ไม่ต้องการเลื่อน|เปลี่ยนเป็น|เลื่อนไปวัน/.test(compact) &&
      !/[?？]|ได้ไหม|ได้มั้ย|หรือเปล่า/.test(raw) && (state.model || state.day || state.time)) {
    for (const key of ['day','time','summary','asked','planMentioned','considering']) delete state[key];
    state.deferred=true;
    state.closed=true;
    state.bookingRequested=false;
    return svip ? 'ได้คร้าบบ ไว้ค่อยนัดวันกันใหม่ครับ' : 'ได้ครับ พักเรื่องวันเวลาไว้ก่อนนะครับ';
  }
  // Discard only the mock plan. Never claim to cancel an actual reservation.
  const cancelText = compact.replace(/^(?:วันนี้|คืนนี้|พรุ่งนี้)(?=ไม่ไปแล้ว|ไม่นัดแล้ว|ไม่จองแล้ว)/,'').replace(/เปลี่ยนใจ(?:แล้ว)?(?:นะ|ครับ|ค่ะ|คับ|ผม|,){0,4}/,'เปลี่ยนใจ');
  if (/^(?:งั้น|ผม|ขอ|เปลี่ยนใจ|เอาเป็นว่า){0,4}(?:ยกเลิก(?:ทั้งหมด|ทั้งแผน|นัด|แผน|ทุกอย่าง|เลย)?|ไม่ไปแล้ว|ไม่นัดแล้ว|ไม่จองแล้ว)(?:ก่อน|เลย|แล้ว|นะ|ครับ|ค่ะ|คับ|ผม|ดีกว่า|ทั้งหมด)*$/.test(cancelText)) {
    for (const key of ['model','activity','venue','day','time','budget','cap','summary','asked','considering','fromHistory','lastAdjustment','planMentioned','deferred'])
      delete state[key];
    state.stop=true;
    state.closed=true;
    state.bookingRequested=false;
    if (svip && /เปลี่ยนใจแล้ว/.test(compact)) return 'โอเคคร้าบบ งั้นไว้โอกาสหน้านะครับ 😊';
    return svip ? 'ได้คร้าบบ 😊 งั้นพักเรื่องนัดไว้ก่อนนะครับ' : 'ได้ครับ งั้นพักแผนนี้ไว้ก่อนนะครับ';
  }
  if (state.closed && /^(?:อ๋อ|อืม|อ่า|โอเค|เค|ได้|ครับ|ค่ะ|คับ|ผม|นะ|ค้าบ+|คร้าบ+|ขอบคุณ|มาก|จ้า|ไว้ก่อน|เข้าใจแล้ว|รับทราบ|😊|🙏|👍|ๆ|จบแล้ว){1,10}$/u.test(compact)) return '';
  const dropPerson = /(?:ไม่เอา|ไม่ชอบ|ไม่สนใจ|ไม่ใช่|เปลี่ยนจาก)(?:คนนี้|คนเดิม|น้อง)/.test(compact);
  const termsQuestion = /ไม่(?:ต้อง)?สมัคร.*(?:ใช่ไหม|ได้ไหม|ได้มั้ย|ได้มั๊ย|ได้ปะ|ได้รึเปล่า|ได้หรือเปล่า)/.test(compact);
  const reviseTime = /ไม่(?:เอา|ใช้|ใช่|สะดวก)เวลาเดิม|เวลาเดิมไม่สะดวก|ขอเปลี่ยนเวลา|เปลี่ยนเวลา(?:ครับ|ค่ะ|นะ|เป็น|$)/.test(compact);
  const decline = /ขอคิด|คิดดูก่อน|ไว้ก่อน|ไว้วันหลัง|ขอผ่าน|ขอเวลาตัดสินใจ|ขอตัดสินใจ|ดูเฉย|แค่ดู|หยุดขาย|หยุดส่ง|อย่าขาย|อย่าส่ง|ไม่ต้องเสนอ|ยังไม่พร้อม|ไม่พร้อม|ไม่ต้องส่ง|ห้ามส่ง|ไม่ขอรับ|ไม่ต้องการ|ไม่(?:อยาก|ขอ|สะดวก|คิดจะ|สนใจ|พร้อมจะ|ต้อง|ได้)?(?:สมัคร|จ่าย|ซื้อ|ต่ออายุ|เป็นสมาชิก|รับลิงก์)|ยังไม่สมัคร|สมัครทีหลัง/.test(compact)
    || (!dropPerson && !reviseTime && /ไม่สนใจ|ไม่เอา|ไม่สะดวก|ไม่ตอนนี้/.test(compact));
  const resend = /ส่ง.*(?:อีกที|อีกครั้ง|ใหม่|ซ้ำ)|ขอ.*(?:อีกที|อีกครั้ง|ใหม่)|หา.*ไม่เจอ/.test(compact);
  const samples = /ลิงก์ตัวอย่าง|ตัวอย่าง|มีรูป|ขอดูรูป|ขอดูก่อน|อยากดูก่อน|ดูโปรไฟล์|ดูหนุ่ม|ดูน้อง|^ขอดู(ครับ)?$/.test(m);
  const browsing = /(?:แค่|แวะ|ขอ)(?:สอบ)?ถาม(?:เฉย|ก่อน|ไว้|ดู|ราคา)|(?:สอบ)?ถามเฉย|ขอแค่ข้อมูล|ขอดูก่อน|อยากดูก่อน|ดูก่อนนะ|ไม่(?:ได้จะ|อยาก|พร้อม|สะดวก|ขอ|ต้อง|ต้องการ)?(?:นัด|จอง|เช็กคิว|เช็คคิว)|ยังไม่เอาคิว/.test(compact);
  const closing = /(?:เดี๋ยว|ไว้|แล้ว|ขอ)(?:ผม|เรา|จะ|ผมจะ|ค่อย|ผมค่อย)?(?:ทัก|ติดต่อ|คุยกัน|คุยใหม่)(?:ไป|มา|กลับ|เอง|ใหม่|อีกที|ทีหลัง|นะ|ครับ|ค่ะ|คับ|$)/.test(compact)
    && !/ทัก.*(?:ได้ไหม|ได้มั้ย|ยังไง|ที่ไหน|เมื่อไหร่)/.test(compact);
  const noLink = /ไม่ต้องส่ง|อย่าส่ง|ห้ามส่ง|หยุดส่ง|ไม่(?:ขอ|เอา|รับ)ลิง/.test(compact);
  const services = /บริการอะไร|มีบริการ|มีเซอร์วิส/.test(m);
  const included = /690.*รวม|รวม.*(?:ค่าตัว|ค่าบริการ)|ค่าตัว.*รวม/.test(m);
  const dues = included || /ค่าสมาชิก|ค่าสมัคร|สมัคร(?:สมาชิก)?.{0,5}(?:เท่าไหร่|เท่าไร|กี่บาท)/.test(compact);
  const availability = /ว่าง(?:ไหม|มั้ย|มั๊ย|หรือเปล่า|รึเปล่า|หรือยัง)|มีคิวว่าง|คิวว่าง/.test(compact);
  const thinking = /ยังลังเล|ยังไม่แน่ใจ|ขอเทียบก่อน|ขอปรึกษา|ขอตัดสินใจก่อน/.test(compact);
  const paused = thinking || decline || browsing || closing || noLink;
  const person = state.name ? ' คุณ' + state.name : '';
  const ok = svip ? 'ได้คร้าบบบ' + person + ' 😊 ' : 'ได้เลยครับ ' + (person ? person.trim() + ' ' : '');
  const feeQuestion = /ค่าตัว|ค่าบริการ|เรท|เรต|ราคาน้อง|กี่บาท|คนนี้เท่าไหร่|น้อง.*เท่าไหร่|ราคาเท่าไหร่|ถามราคา/.test(m) && !/สมาชิก/.test(m);
  if (paused) { state.stop = true; state.bookingRequested = false; }
  if (termsQuestion && !samples && !/สลิป|โอนแล้ว|จ่ายแล้ว|ชำระแล้ว|คืนเงิน|private|ดารา|นักแสดง/.test(m))
    return 'ดูตัวอย่างได้เลยครับ ส่วนรายละเอียดเพิ่มเติมกับการส่งคำขอนัดต้องยืนยันสมาชิกก่อนนะครับ';
  if (/private|ดารา|นักแสดง|black\s*card|คนดัง|ชื่อเสียง/.test(m)) return c.private;
  if (/สลิป|โอนแล้ว|จ่ายแล้ว|ชำระแล้ว|คืนเงิน/.test(m))
    return mode === 'pending' ? c.pending : 'เปอร์ขอเช็กยอดก่อนนะครับ ยังไม่ต้องจ่ายซ้ำครับ';
  if (/รูปน้อง|รูปของ|รูปส่วนตัว|เบอร์|ไลน์ส่วนตัว|ขอ.*ไอจี/.test(m)) return 'ขอเช็กสิทธิ์ก่อนเปิดรายละเอียดรายคนนะครับ';
  // Only the current simulated customer's history is retained.
  const history = member ? state.history : null;
  // Only keep negative choices for the current synthetic fixture.
  function skip(model) {
    if (!history || !history.options.some(item => item.model === model)) return;
    (state.skippedModels ??= new Set()).add(model);
  }
  const worried = /กังวล|ไม่สบายใจ|กลัวไม่ตรงปก|ไม่ค่อยมั่นใจ|ไม่แน่ใจว่าจะปลอดภัย/.test(compact) &&
    !/ไม่(?:ได้|ต้อง)?กังวล|หายกังวล/.test(compact);
  if (worried) {
    state.stop=true;
    state.bookingRequested=false;
    return /ตรงปก/.test(m) ? 'เข้าใจครับ มีตรงไหนที่อยากให้เปอร์ช่วยเช็กก่อนบ้างครับ' :
      'เข้าใจครับ เล่าให้เปอร์ฟังได้นะครับว่ากังวลตรงไหน';
  }
  // Treat an echo question as a reference, never as an accepted booking.
  const echo = compact.match(/^(?:หมายถึง|คือ)?(น้อง[ก-๙a-z]{1,16}?|คนนี้|คนเดิม)(?:เหรอ|หรอ|เหรอฮะ|ใช่ไหม|ใช่มั้ย|จริงเหรอ|รึเปล่า|หรือเปล่า|ใช่ปะ|เหรอคับ)(?:ครับ|ค่ะ|คับ|นะ|ฮะ|ผม)*$/);
  if (echo || /^น้อง[ก-๙a-z]+[?？]$/i.test(raw.trim())) {
    const subject = echo?.[1] || compact.replace(/(?:ครับ|คับ|ค่ะ)$/,'');
    const target = (history && (suggested || (confirming && history.model))) || state.model;
    if (!target || (subject !== 'คนนี้' && subject !== 'คนเดิม' && subject.toLowerCase() !== target.toLowerCase()))
      return 'หมายถึงคนไหนครับ ขอชื่ออีกทีนะครับ';
    if (suggested) state.suggested=suggested;
    if (confirming) state.confirmPast=true;
    if (svip) return 'ใช่คร้าบบ '+target+' 😊';
    const style=history?.options.find(item => item.model===target)?.style;
    return 'ใช่ครับ '+target+(style ? ' น้อง'+style+'ครับ' : 'ครับ');
  }
  if (history && suggested && /^(?:คนนี้|น้องเขา|น้องเค้า)(?:กี่บาท|เท่าไหร่|ราคาเท่าไหร่|ว่างไหม|ว่างมั้ย)/.test(compact)) {
    state.suggested=suggested;
    return availability ? 'คิว'+suggested+' ยังต้องเช็กก่อนครับ' : 'ค่าบริการของ'+suggested+' ขึ้นอยู่กับงานครับ เปอร์ขอเช็กก่อนนะครับ';
  }
  const rejectStyle = /เปลี่ยนแนว|ไม่(?:เอา|ชอบ|อยากได้)แนวเดิม|ไม่(?:ชอบ|เอา)(?:แนว)?คุยเก่ง/.test(compact);
  const alternative = /คนใหม่|คนอื่น|เปลี่ยนคน|แนะนำอีกคน|มีใครอีก/.test(compact);
  if (rejectStyle) {
    delete state.style;
    state.skipPreference=true;
    if (!dropPerson && !alternative) return 'งั้นอยากลองแนวไหนครับ';
  }
  const preference = state.style || (!state.skipPreference && history?.style);
  const recallPast = /ครั้งก่อน|คราวก่อน|รอบที่แล้ว|ครั้งที่แล้ว|เคยเจอ|เคยนัด/.test(compact);
  const asksPreference = /ปกติผมชอบ|จำได้ไหมว่าผมชอบ|ผมชอบแนวไหน/.test(compact);
  if (!alternative && !confirming && (recallPast || asksPreference || (history && !state.model && !state.skippedPast && /คนเดิม/.test(compact))) &&
      !dropPerson && !/ไม่เอา|เปลี่ยนคน|คนอื่น|ไม่ชอบ/.test(compact)) {
    if (mode === 'pending') return c.pending;
    if (!history) return asksPreference ? 'ชอบน้องแนวไหนครับ' : 'ขอชื่อน้องหรือการ์ดสักนิดครับ จะได้ดูให้ตรงคน';
    if (asksPreference) return 'ครั้งก่อนชอบแนว' + history.style + 'ครับ';
    if (state.skippedPast) return 'ครั้งก่อนไป'+history.activity+'กับ'+history.model+'ครับ';
    if (state.model && state.model !== history.model)
      return 'หมายถึง' + history.model + 'ที่เคยเจอ หรือ' + state.model + 'ที่คุยกันอยู่ครับ';
    state.confirmPast = true;
    return (svip ? history.model+'ที่ไป' : 'หมายถึง'+history.model+'ที่ไป') +
      history.activity + 'ด้วยกันครั้งก่อนใช่ไหมครับ';
  }
  // Only the immediately preceding, unambiguous QA suggestion can be confirmed.
  const candidate = history && (confirming ? history.model : suggested);
  let selected = false;
  if (candidate && !dropPerson && !alternative) {
    if (/^ไม่ใช่(?:ครับ|ค่ะ|คับ)?$/.test(compact)) {
      if (suggested) skip(suggested);
      return 'ขอชื่อน้องที่หมายถึงหน่อยครับ';
    }
    const yes = compact.match(/^(?:ใช่เลย|ใช่|ถูกต้อง|คนนี้แหละ|ตกลงเอาคนนี้)(?:ครับ|คับ|ค่ะ|เลย|ผม)*(.*)$/);
    if (yes && !/ไม่|หรือ|น้อง|เปลี่ยนคน|[?？]|ไหมว่า/.test(yes[1].replace(/ไม่เกิน/g,'')) &&
        (!yes[1] || /^(?:ไป|ทานข้าว|กินข้าว|ดินเนอร์|เหมือนเดิม|วัน|เสาร์|อาทิตย์|คืนนี้|พรุ่งนี้|งบ|ไม่เกิน|ขอ(?:นัด|จอง)|สองทุ่ม|ดูหนัง|เดินเล่น)/.test(yes[1]))) {
      state.model=candidate;
      state.fromHistory=true;
      selected=true;
      delete state.summary;
      delete state.asked;
      if (confirming && /เหมือนเดิม/.test(yes[1]) && !/ดูหนัง|เดินเล่น|เที่ยว/.test(yes[1])) state.activity=history.activity;
      if (!yes[1] && !state.activity && !state.day)
        return state.stop ? 'ได้ครับ' : 'คราวนี้อยากชวน'+state.model+'ไปไหนครับ';
    }
  }
  if (mode === 'pending') return c.pending;
  if (mode === 'unknown') return 'ตอนนี้ยังยืนยันบัญชีไม่ได้ครับ เปอร์ขอให้ข้อมูลทั่วไปก่อนนะครับ';
  if (state.model && /^(?:ขอคิด|คิดดู|ขอตัดสินใจ|ขอเวลา|ยังลังเล|ไว้ก่อน|ขอปรึกษา)(?:ดู|อีกที|ก่อน|นิดนึง|นะ|ครับ|ค่ะ|คับ|ผม|อยู่)*$/.test(compact)) {
    if (state.considering && state.closed) return '';
    state.stop=true;
    state.considering=true;
    state.bookingRequested=false;
    state.closed=true;
    return svip ? 'ได้เลยครับ ไว้ตัดสินใจแล้วค่อยบอกเปอร์นะ 😊' :
      member ? 'ได้ครับ ไว้สะดวกค่อยบอกเปอร์นะครับ' : 'ได้เลยครับ ค่อย ๆ ตัดสินใจนะครับ';
  }
  if (state.considering && state.model && /^(?:งั้น|ผม)?(?:ตกลงตามเดิม|ตกลงเอาคนนี้|เอาคนนี้|ขอนัด|ขอจอง|พร้อมนัด|เช็กคิว|เช็คคิว)(?:แล้ว|คนนี้|เลย|ตามเดิม|ตามนั้น|ให้หน่อย|ครับ|ค่ะ|คับ|นะ)*$/.test(compact)) {
    state.considering=false;
    state.stop=false;
    state.closed=false;
    state.bookingRequested=true;
    delete state.summary;
    delete state.asked;
    m='ขอนัดคนนี้ครับ';
  }
  const doneLooking = /^(?:โอเค|ได้|ขอบคุณ|งั้น|ครับ|ค่ะ|คับ|ผม|เดี๋ยว|ขอ|ลอง|นะ|ๆ|😊)*(?:ดูก่อน|ดูเองก่อน|ดูไปก่อน|ดูก่อนนะ)(?:ครับ|ค่ะ|คับ|นะ|ผม|😊|🙏)*$/.test(compact);
  if (doneLooking && (state.samplesSent || /เดี๋ยว|โอเค|ขอบคุณ/.test(compact))) {
    state.stop=true;
    state.bookingRequested=false;
    if (state.closed) return '';
    state.closed=true;
    return svip ? 'ได้คร้าบบบ'+person+' 😊' : 'ได้เลยคร้าบบ 😊';
  }
  const adjustment = /(?:ขยับขึ้น|ขยับลง|เพิ่ม|บวก|ลด|หัก)(?:งบ)?(?:อีก|ลง|ขึ้น|ออก)?(?:พัน|ร้อย|[0-9]|หนึ่ง|สอง|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า)/.test(compact);
  const repeat = samples && state.samplesSent && !resend;
  const sampleReply = samples && !repeat && !noLink ? (state.stop ? 'ดูตัวอย่างได้เลยครับ 😊' : c.sample) + '\n' + c.profiles : '';
  const sampleOnly = sampleReply && !adjustment && !dues && !availability && !services && !feeQuestion && !/งบ|ไม่เกิน/.test(m);
  if (sampleOnly && !closing && !/เพิ่มเป็น|ลดเหลือ|ขอเป็น|เปลี่ยนเป็น|ปรับเป็น/.test(m)) { state.samplesSent=true; state.closed=false; return sampleReply; }
  if (repeat && !/จำงบ/.test(m) && !adjustment && !dues && !availability && !services && !feeQuestion && !/งบ|ไม่เกิน/.test(m))
    return paused ? ok.trim() : 'ดูจากลิงก์ด้านบนได้เลยครับ 😊';
  if (thinking && !adjustment && !dues && !availability && !services && !feeQuestion && !sampleReply && !/งบ/.test(m))
    return svip ? 'ค่อย ๆ ดูได้เลยครับ' : 'ค่อย ๆ ดูก่อนได้เลยครับ 😊';
  const farewell = compact.replace(/[😊🙏👍!.,]+/gu,'').replace(/ครับ+|คร้าบ+|ค่ะ|คับ|ค้าบ+|มาก|นะ|ๆ|ผม/g,'');
  if (/^(?:โอเค|เค|รับทราบ|พอแล้ว|พอแค่นี้ก่อน|แค่นี้ก่อน|ขอบคุณ){1,4}$/.test(farewell)) {
    if (state.closed) return '';
    state.closed=true;
    return /ขอบคุณ/.test(m) ? (svip ? 'ยินดีคร้าบบ' : 'ยินดีคร้าบบ 😊') : 'ได้ครับ 😊';
  }
  if (/^(ครับ|ค่ะ|คับ|ครับผม|โอเคครับผม|😊|👍|🙏|ค้าบ+|คร้าบ+)$/.test(m)) return '';
  const wasClosed = state.closed;
  state.closed=closing;
  const factOnly = state.stop;
  const duesReply = 'ค่าสมาชิก 690 บาทต่อ 1 ปีครับ ค่าบริการของน้องคิดแยกนะครับ';
  if (closing && !dues && !availability && !feeQuestion && !sampleReply && !/งบ|เพิ่มเป็น|ลดเหลือ|เปลี่ยนเป็น/.test(m))
    return wasClosed ? '' : svip ? 'ได้คร้าบบบ 😊' : 'ได้เลยครับ 😊';
  if (noLink && !dues && !availability && !feeQuestion) return ok.trim();
  // One simulated person per tab. Never use a chat claim as membership authority.
  if (/สมัครไม่ได้|สมัครไม่ผ่าน|สมัครไม่สำเร็จ|สมัครติด|สมัครไม่เป็น/.test(m))
    return 'ติดตรงขั้นตอนไหนครับ เดี๋ยวเปอร์ช่วยดูให้';
  const once = (key, question, follow) => {
    if (state.asked === key) return follow;
    state.asked = key;
    return question;
  };
  const name = raw.trim().match(/^(?:ผมชื่อ|ชื่อเล่น|เรียกผมว่า|ชื่อ)\s*([ก-๙a-zA-Z]{1,16}?)(?:ครับ|คับ|ค่ะ|นะครับ)?$/);
  if (name && !/อะไร|น้อง|ไหน|ใคร/.test(name[1])) state.name = name[1];
  const hello = svip ? 'ดีคร้าบบบบบ' : member ? 'สวัสดีคร้าบบ' : 'สวัสดีครับ';
  const greeting = hello + (state.name ? ' คุณ' + state.name : '') + ' 😊 ';
  if (/^(?:สวัสดี|หวัดดี|ดี|ทัก|hello|hi)(?:ค่ะ|ค่า|ค้าบ+|คร[ั้]?[บา]+|คับ|จ้า|ฮะ|งับ|ครับผม|ครับ)?[ 😊]*$/.test(m) || (name && state.name === name[1])) {
    if (state.stop || wasClosed) return greeting.trim();
    if (state.model) return greeting + 'ยังสนใจ' + state.model + 'อยู่มั้ยครับ';
    if (state.style) return greeting + 'วันนี้ยังอยากดูน้องแนว' + state.style + 'อยู่มั้ยครับ';
    return greeting + (svip ? 'สนใจน้องคนไหนครับวันนี้' : member ? 'วันนี้ให้เปอร์ช่วยดูคิวน้องคนไหนครับ' : 'วันนี้ให้เปอร์ช่วยแนะนำอะไรดีครับ');
  }
  if (/วันเดิมผ่าน|เลยวัน/.test(m)) { delete state.day; delete state.time; return c.day; }
  const sameTime = /เวลาเดิม|เวลาเดียวกัน|โมงเดิม|เหมือนเดิมทุกอย่าง|เงื่อนไขเดิม/.test(compact) && !/ไม่(?:เอา|ใช่|ใช่ที่|ใช้)เวลาเดิม/.test(compact);
  const samePlace = /ที่เดิม|ร้านเดิม|สถานที่เดิม|เหมือนเดิมทุกอย่าง|เงื่อนไขเดิม/.test(compact) && !/ไม่(?:เอา|ใช่|ใช้)(?:ที่|ร้าน|สถานที่)เดิม/.test(compact);
  const venue = m.match(/ร้านจำลอง(?:เอ|บี)|คาเฟ่จำลอง/)?.[0];
  const dayInput = m.replace(/(?:เลื่อนจาก|เปลี่ยนจาก|ไม่เอา|ไม่สะดวก|ไม่ใช่)(?:วัน)?(?:เสาร์|อาทิตย์|จันทร์|อังคาร|พุธ|พฤหัส(?:บดี)?|ศุกร์)(?:นี้)?(?=\s*(?:แล้ว|ขอ|เปลี่ยน|เลื่อน|เอา|เป็น))/g,'');
  const day = dayInput.match(/คืนนี้|วันนี้|พรุ่งนี้|มะรืน|(?:วัน)?(?:เสาร์|อาทิตย์|จันทร์|อังคาร|พุธ|พฤหัส(?:บดี)?|ศุกร์)(?:นี้)?/)?.[0];
  const time = m.match(/(?:[01]?\d|2[0-3])[:.][0-5]\d|(?:หนึ่ง|สอง|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|สิบ|\d{1,2})\s*(?:ทุ่ม|โมง)(?:ครึ่ง)?|ทุ่มครึ่ง|หัวค่ำ|เที่ยงคืน/)?.[0];
  // Strip only parsed schedule tokens, leaving ambiguous requests unmatched.
  const swapText = dayInput.replace(day || '', '').replace(time || '', '').replace(venue || '', '')
    .replace(/(?:เหมือนเดิม|ตามเดิม|เวลาเดิม|ที่เดิม)(?=(?:ครับ|ค่ะ|คับ|นะ|\s)*$)/,'').trim();
  const swap = dropPerson && member && !paused &&
    !/[?？]/.test(raw) && swapText.match(/^(?:ผม)?(?:ไม่เอา|เปลี่ยนจาก|ไม่ใช่)(?:คนนี้|คนเดิม|น้อง[ก-๙a-z]{1,14}?)(?:แล้ว)?[ ,]*(?:ขอ(?:เปลี่ยนเป็น|เอา|เป็น)?|เปลี่ยนเป็น|เอา|เป็น)\s*(น้อง(?:เอ|บี|ซี))(?:แทน|นะ|ครับ|ค่ะ|คับ|เวลาเดิม|ที่เดิม|\s)*$/);
  const change = dropPerson || alternative || /เปลี่ยนคน|คนอื่น|ไม่เอาคนเดิม|^เปลี่ยนใจ(ครับ|ค่ะ)?$/.test(m);
  if (change) {
    if (suggested && !/ไม่เอาน้อง|ไม่ชอบน้อง|เปลี่ยนจากน้อง/.test(compact)) skip(suggested);
    if ((state.model && state.model === history?.model) || /ไม่เอาคนเดิม/.test(compact)) state.skippedPast=true;
    const rejected = compact.match(/(?:ไม่เอา|ไม่ชอบ|ไม่สนใจ|ไม่ใช่|เปลี่ยนจาก)(น้อง(?:เอ|บี|ซี))/)?.[1];
    if (rejected || !suggested) skip(rejected || state.model);
    delete state.considering; delete state.fromHistory; delete state.model;
    delete state.asked; delete state.summary; state.bookingRequested=false;
    if (alternative && !paused && history && (!state.stop || /อยากได้คนใหม่|แนะนำอีกคน/.test(compact)) && !/น้อง[ก-๙a-z]|ไม่ต้องแนะนำ/.test(m)) {
      const choice = history.options.find(item => item.style === preference && !state.skippedModels?.has(item.model));
      if (choice) {
        state.suggested=choice.model;
        return (svip ? 'ลอง' : 'สนใจ') + choice.model + 'ไหมครับ ' + choice.style + 'เหมือนที่ชอบเลย';
      }
      if (preference) return 'แนว'+preference+'เนอะครับ ตอนนี้เปอร์ยังไม่มีคนใหม่ที่ตรงใจมาแนะนำครับ';
      return 'อยากลองแนวไหนครับ';
    }
    if (swap) {
      state.model=swap[1];
      if (day || time || venue) {
        if (day) delete state.deferred;
        if (day && day !== state.day && !sameTime) delete state.time;
        if (day) state.day=day;
        if (time) state.time=time;
        if (venue) state.venue=venue;
        const details=[state.model,day,time,venue].filter(Boolean).join(' ');
        if (time && !state.day) return details+' วันไหนดีครับ';
        if (day && !state.time) return details+' สะดวกกี่โมงครับ';
        return (svip ? 'ได้คร้าบบ ' : 'ได้ครับ ')+details+(svip ? 'เนอะ 😊' : 'นะครับ');
      }
      if (state.day) state.keepSchedule=true;
      const ask = state.day && state.time ? 'วันเวลาเดิมใช่ไหมครับ' : state.day ? 'วันเดิมใช่ไหมครับ' : '';
      return (svip ? 'ได้คร้าบบ ' : 'ได้ครับ ')+state.model+(svip ? 'แทนเนอะ 😊' : 'แทนนะครับ')+(ask ? ' '+ask : '');
    }
    if (dropPerson && /น้อง.+หรือ(?:ว่า)?น้อง/.test(compact)) return 'อยากให้เปอร์ดูคนไหนก่อนครับ';
    if (dropPerson) return 'ได้ครับ งั้นข้ามคนนี้ไปก่อนนะครับ';
    if (alternative && !paused && !/น้อง|งบ|คิว|วัน|ทุ่ม/.test(m)) return 'อยากลองแนวไหนครับ';
  }
  if ((m.match(/น้อง/g) || []).length > 1 || /น้อง.+(?:หรือ|กับ).+/.test(m)) {
    delete state.model;
    state.asked = 'who';
    return 'หมายถึงน้องคนไหนครับ ขอชื่อเดียวก่อนนะครับ';
  }
  const style = m.match(/คุยเก่ง|พูดเก่ง|ขี้เล่น|อบอุ่น|สายฝอ|นิ่ง ๆ|นิ่งๆ|เงียบ ๆ|เงียบๆ|หุ่นหมี|หุ่นดี|สปอร์ต|สุภาพ|ตัวสูง|สูง ๆ|สูงๆ/)?.[0];
  // Accept a replacement amount only in budget context. Never turn a time,
  // a range, a hypothetical or a negated change into a new ceiling.
  const direct = /(?:งบ(?:ประมาณ)?|ไม่เกิน)\s*(?:ไว้|เป็น|สัก)?\s*(\d{1,3}(?:,\d{3})+|\d{2,7})(?=\s*(?:บาท|฿|ครับ|คับ|ค่ะ|นะ|เปลี่ยนเป็น|เพิ่มเป็น|ลดเหลือ|$))/;
  const revision = /(?:เพิ่มเป็น|ขยับเป็น|ปรับเป็น|ขอเป็น|เปลี่ยนเป็น|ลดเหลือ|ลดเป็น|เอาเป็น)\s*(\d{1,3}(?:,\d{3})+|\d{2,7})(?=\s*(?:บาท|฿|ได้ครับ|ได้ค่ะ|ครับ|คับ|ค่ะ|นะ|$))/g;
  // Normalize only bounded Thai amounts inside budget clauses.
  const digits = {หนึ่ง:1,สอง:2,สาม:3,สี่:4,ห้า:5,หก:6,เจ็ด:7,แปด:8,เก้า:9};
  const spoken = raw.trim().replace(/(?:ละกัน|แล้วกัน|ละกาน|ก็ได้)(?:ครับ|คับ|ค่ะ)?$/, '')
    .replace(/ขยับขึ้น/g,'เพิ่ม').replace(/ขยับลง/g,'ลด').replace(/(หนึ่ง|สอง|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า)(หมื่น|พัน|ร้อย)(?:(ครึ่ง)|(หนึ่ง|สอง|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า)(พัน|ร้อย)?)?/g,
    (word, n, unit, half, rest, suffix) => {
      const scale = {หมื่น:10000,พัน:1000,ร้อย:100}[unit];
      if (suffix && suffix !== ({หมื่น:'พัน',พัน:'ร้อย'})[unit]) return word;
      return String(digits[n]*scale + (half ? 5 : digits[rest] || 0)*scale/10);
    });
  // Only a complete, affirmative adjustment can change a remembered budget.
  // Keep questions about other topics separate from the adjustment itself.
  const clauses = spoken.trim().split(/(?:\s+|แล้ว|และ|[;,\n])(?=(?:แล้ว|และ)?\s*(?:มีตัวอย่าง|ขอดู|ดูตัวอย่าง|มีบริการ|ค่าตัว|ค่าสมาชิก|690|เพิ่ม|ลด|บวก|หัก|น้อง))/)
    .map(part => part.trim().replace(/^(?:แล้ว|และ)\s*/, ''));
  const changes = clauses.filter(part => /เพิ่ม|ลด|บวก|หัก/.test(part));
  const deltaText = changes.length === 1 && !/ถ้า|สมมติ|หรือ|ไม่(?:ต้อง|อยาก|ขอ)?(?:เพิ่ม|ลด|บวก|หัก)/.test(compact)
    ? changes[0] : '';
  const delta = deltaText.replace(/(?<!\d)(พัน|ร้อย)(?:นึง|หนึ่ง)?(?=บาท|นะ|ครับ|ค่ะ|คับ|หน่อย|\s|$)/g,
    (_,unit) => unit === 'พัน' ? '1000' : '100')
    .match(/^(?:งั้น|ขอ|เอาเป็น|ช่วย|ผม|\s)*(?:งบ)?\s*(เพิ่ม|บวก|ลด|หัก)(?:งบ)?\s*(?:อีก|ลง|ขึ้น|ออก)?\s*(\d{1,3}(?:,\d{3})+|\d{1,7})\s*(?:บาท)?(?:นะ|ครับ|ค่ะ|คับ|ผม|หน่อย|\s)*$/);
  const budgetClause = clauses.filter(part => part !== deltaText || !delta).join(' ').replace(/ครับ|ค่ะ|คับ/g, word => word + '\n').split(/[;\n]|\s+แล้ว(?=มี|ขอ|ราคา|ค่า|ตัวอย่าง)|\s+(?=มีตัวอย่าง|ขอดู|ค่าสมาชิก|690.*รวม)/).filter(part =>
    /งบ|ไม่เกิน|เพิ่มเป็น|ขยับเป็น|ปรับเป็น|ขอเป็น|เปลี่ยนเป็น|ลดเหลือ|ลดเป็น|เอาเป็น/.test(part)).at(-1) || raw;
  const initial = [...budgetClause.matchAll(new RegExp(direct,'g'))].at(-1)?.[1];
  const uncertain = /ไม่ขอเป็น|ไม่ใช่|ถ้า|สมมติ|ไหม|มั้ย|หรือ|ไม่(?:ต้อง|ขอ|อยาก)?(?:เพิ่ม|เปลี่ยน|ลด|ปรับ|ขยับ)|[?？]|\d\s*(?:-|ถึง|–)\s*\d/.test(budgetClause);
  const revised = (state.budget || initial || direct.test(m)) && !uncertain && !/เวลา|ค่าสมาชิก|ค่าตัว|ค่าบริการ/.test(budgetClause)
    ? [...budgetClause.matchAll(revision)].at(-1)?.[1] : undefined;
  let amount = revised || (uncertain || (!/งบ/.test(budgetClause) && /ค่าตัว|ค่าสมาชิก|ค่าบริการ|เวลา/.test(budgetClause)) ? undefined : initial);
  let cap = !revised && /ไม่เกิน/.test(budgetClause.split('งบ').at(-1));
  let clarify = '';
  const tentative = /(?:ได้ปะ|ได้มั้ย|ได้ไหม|ดีไหม|ไหวไหม|ดีมั้ย|หรือเปล่า|ได้ป่าว|ได้รึเปล่า|[?？])/.test(deltaText);
  if (tentative && adjustment && !amount && !samples && !dues && !availability)
    return state.budget ? 'ตอนนี้งบ' + (state.cap ? 'ไม่เกิน ' : ' ') + state.budget + ' บาทครับ จะให้ปรับเลยไหมครับ' : 'งบเดิมเท่าไหร่ครับ';
  if (delta) {
    const start = amount || state.budget;
    const step = Number(delta[2].replaceAll(',',''));
    const total = Number(start?.replaceAll(',','')) + (/เพิ่ม|บวก/.test(delta[1]) ? step : -step);
    if (!start || !step || total <= 0 || total > 9999999) {
      clarify = 'อยากตั้งงบไว้ทั้งหมดเท่าไหร่ครับ';
    } else {
      if (!amount) cap = state.cap;
      amount = String(total);
    }
  } else if (adjustment && !amount) clarify = 'อยากปรับงบเป็นเท่าไหร่ดีครับ';
  const budget = amount && Number(amount.replaceAll(',','')).toLocaleString('en-US');
  const sameBudget = budget && budget === state.budget && state.cap === cap;
  const model = raw.trim().match(/น้อง\s*([A-Za-z]{2,16}|[ก-๙]{1,14}?)(?=ว่าง|ล่ะ|นะครับ|แทน|คืนนี้|วันนี้|พรุ่งนี้|วันเสาร์|ครับ|คับ|ไปทานข้าว|ไปเที่ยว|ไปดูหนัง|\s|$)/)?.[1];
  if (model && !style && !/^(นี้|นั้น|เดิม|กี่|สนใจ|ล่ะ|แทน|ที่|คน|ว่าง|ชื่อ|คิว|มี|ราคา|ไหม|มั้ย|ยัง|เท่า|ครับ|คับ|แนว|แบบ|ไป|มา|หน่อย|หนุ่ม|คุย|ผู้|รับ|เป็น|ได้|ด้วย|ให้|เขา|เค้า)/.test(model))
    { state.model='น้อง'+model; delete state.fromHistory; }
  const reference = /คนนี้|คนเดิม|คนนั้น|การ์ดนี้|น้องเขา|น้องเค้า/.test(m);
  if (reference && !state.model && !paused)
    return once('who','ขอชื่อน้องที่หมายถึงหน่อยครับ เปอร์จะได้ดูให้ตรงคน 😊','ส่งชื่อหรือการ์ดมาได้เลยครับ');
  if (state.model && state.asked === 'who') delete state.asked;
  if (day) delete state.deferred;
  if (day && day !== state.day) {state.day=day; if (!sameTime) delete state.time;}
  if (venue) state.venue=venue;
  if (/ไม่(?:เอา|ใช้|ใช่)(?:ที่|ร้าน|สถานที่)เดิม|เปลี่ยนร้าน/.test(compact) && !venue) delete state.venue;
  if (reviseTime) {
    delete state.time;
    delete state.summary;
    delete state.asked;
  }
  if (time) state.time=time;
  if (style) state.style=style;
  const priorBudget = state.budget;
  if (budget) { state.budget=budget; state.cap=cap; }
  const activity = /ทานข้าว|กินข้าว|ดินเนอร์/.test(m) ? 'ทานข้าว' :
    m.match(/เดินเล่น|ดูหนัง|เดินควง|เที่ยว|ช้อปปิ้ง/)?.[0];
  if (activity) state.activity=activity;
  const who = state.model || 'น้อง';
  if (reviseTime && !paused && !availability && !feeQuestion && !dues && !state.stop) {
    const dayText = state.day ? state.day+' ' : '';
    if (!time) return dayText+'สะดวกกี่โมงแทนครับ';
    return (svip ? 'ได้คร้าบบ ' : 'ได้ครับ ')+dayText+'เปลี่ยนเป็น'+time+'นะครับ';
  }
  if (sameTime && !state.time) return 'เวลาเดิมคือกี่โมงนะครับ';
  if (samePlace && !state.venue && !/เงื่อนไขเดิม/.test(compact)) return 'ที่เดิมคือที่ไหนนะครับ';
  const outing = [state.model, state.activity && 'ไป'+state.activity, state.venue && 'ที่'+state.venue,
    state.day, state.time].filter(Boolean).join(' ');
  const limit = state.budget && (state.cap?'งบไม่เกิน ':'งบ ')+state.budget+' บาท';
  if (/สรุปให้|สรุปที่คุย|จำได้ไหมว่านัด/.test(compact) && !dues && !feeQuestion) {
    const plan=[outing,limit].filter(Boolean).join(' ');
    if (state.deferred) return (plan ? plan+' · ' : '')+'ยังไม่ได้เลือกวันใหม่นะครับ';
    return plan ? (svip ? 'ที่คุยกันไว้คือ ' : 'สรุปไว้ตามนี้ครับ ')+plan+' ยังไม่ได้ยืนยันนัดนะครับ' : 'ยังไม่มีรายละเอียดนัดครับ';
  }
  const when = [state.day,state.time].filter(Boolean).join(' ');
  const booking = () => {
    const summary = [who,when,state.activity,state.venue,state.budget,state.cap].join('|');
    if (state.model && svip && availability && !state.day) return 'คิว'+who+' เปอร์ขอเช็กก่อนนะครับ เล็งวันไหนไว้ครับ';
    if (state.model && state.summary === summary)
      return 'คิวของ' + who + (state.time || !state.day ? '' : ' ' + state.day) + ' ยังต้องเช็กก่อนนะครับ';
    if (state.model) state.summary = summary;
    if (!state.model) return once('who',(svip ? 'ได้คร้าบบ' + person + ' 😊 ' : '') +
      'สนใจน้องคนไหนครับ เดี๋ยวเปอร์ช่วยเช็กคิว' + when + 'ให้', time ? 'ได้ครับ จดเวลาไว้แล้ว 😊' : 'ส่งชื่อน้องมาได้เลยครับ 😊');
    if (!state.day) return once('day',svip ? 'ไปกับ'+who+'วันไหนดีครับ' : 'อยากนัด' + who + 'วันไหนครับ','ได้ครับ เปลี่ยนเป็น' + who + 'นะครับ 😊');
    if (!state.time) return once('time',(svip ? 'ได้คร้าบบ 😊 ' : '') + who + (state.activity ? ' ไป' + state.activity : ' ') + state.day + ' สะดวกกี่โมงครับ', 'ได้ครับ เปลี่ยนเป็น' + who + (state.activity ? ' ไป' + state.activity : ' ') + state.day + 'นะครับ');
    delete state.asked;
    const editOnly = svip && state.planMentioned && time && !model && !activity && !venue && !day;
    state.planMentioned=true;
    if (editOnly) return time+'นะครับ 😊';
    return outing + (svip ? ' เนอะ เดี๋ยวเปอร์เช็กคิวให้ครับ' : ' นะครับ เปอร์ขอเช็กคิวก่อนครับ') + ' ยังไม่ได้ยืนยันนัดนะครับ';
  };
  // Answer the requested facts even when the customer declines a link or booking.
  const recall = /งบ.*(?:เท่าไหร่|เท่าไร|จำได้ไหม)|จำงบ/.test(m);
  const remembered = state.budget ? 'ที่บอกเปอร์ไว้' + (state.cap ? 'ไม่เกิน ' : ' ') + state.budget + ' บาทครับ' : 'ยังไม่ได้ระบุงบไว้ครับ';
  const askRate = feeQuestion && !dues;
  if ((recall && (dues || services || availability || askRate || samples)) || (budget && (services || feeQuestion || availability)) || (dues && (factOnly || availability || services || budget)) || (availability && (factOnly || askRate || services)) || sampleReply || (services && askRate)) {
    const facts = [];
    if (services) facts.push('มีน้อง ๆ ไปทานข้าว เดินควง หรือไปเที่ยวเป็นเพื่อนครับ 😊');
    if (recall && !budget) facts.push(remembered);
    if (budget && !sameBudget) facts.push('งบ' + (cap ? 'ไม่เกิน ' : ' ') + budget + ' บาทนะครับ');
    if (dues) facts.push(included ? '690 บาทเป็นค่าสมาชิก 1 ปีครับ ค่าตัวน้องคิดแยกตามงานนะครับ' : duesReply);
    if (availability) facts.push('คิวของ' + who + ' ยังต้องเช็กก่อนครับ');
    if (askRate) facts.push('ค่าบริการขึ้นอยู่กับงานครับ ตอนนี้เปอร์ยังบอกราคาแน่นอนไม่ได้ครับ');
    if (sampleReply) {
      state.samplesSent=true;
      facts.push('ดูน้อง ๆ ก่อนได้เลยคร้าบบ 😊\n' + c.profiles);
    }
    if (clarify && !paused) facts.push(clarify);
    return facts.join('\n');
  }
  if (clarify && !paused) return clarify;
  if (closing && !feeQuestion && !budget && !/จำงบ|งบ.*เท่า/.test(m)) return wasClosed ? '' : ok.trim();
  if (paused && !feeQuestion && !/จำงบ|งบ.*เท่า/.test(m) && !budget && !/ค่าสมาชิก.*เท่า|690.*รวม/.test(m) && !dropPerson && !/บริการอะไร|มีบริการ|มีเซอร์วิส/.test(m))
    return /ขอคิด|คิดดูก่อน/.test(m) ? c.stop : ok + (browsing ? (svip ? 'ดูเล่น ๆ ไปก่อนได้เลยครับ' : 'คุยกันก่อนได้ครับ') : 'ไว้สะดวกค่อยทักเปอร์นะครับ');

  if (wasClosed && !day && !time && !activity && !style && !budget && !model &&
      /^(?:อืม|อ่า|จ้า|จ้ะ|ค่า|เค|ฮะ|ค้าบ+|คร้าบ+|👍|🙏)+$/.test(compact)) { state.closed=true; return ''; }
  if (!paused && /ขอนัด|ขอจอง|อยากนัด|อยากจอง|พร้อมนัด|พร้อมจอง/.test(compact))
    state.bookingRequested = true;
  if (/สมัครแล้ว.*ใช้/.test(m)) return c.start;
  if (/สมัครแล้ว|เป็นสมาชิกแล้ว/.test(m) && !/^(?:ผม)?(?:พร้อม|จะ)สมัครแล้ว(?:ครับ|ค่ะ|คับ)?$/.test(compact)) {
    if (!member) return 'เปอร์ขอเช็กสถานะก่อนครับ ยังไม่ต้องสมัครซ้ำนะครับ';
    return !state.stop && (state.model || state.day) ? booking() : 'ได้คร้าบบ 😊 วันนี้ให้เปอร์ช่วยดูอะไรดีครับ';
  }
  if (/ทำไม.*สมัคร/.test(m)) return c.why;
  if (/กลัว|ไม่มีคนถูกใจ/.test(m)) return c.worry;
  if (/รวม.*ค่า|690.*รวม|ค่าตัว.*รวม/.test(m)) return c.fee;
  if (/แพง/.test(m)) return /สมาชิก/.test(m) ? c.cost : c.price;
  if (feeQuestion) {
    if (state.stop) return 'ค่าบริการของ' + who + ' ขึ้นอยู่กับงานครับ ตอนนี้เปอร์ยังบอกราคาแน่นอนไม่ได้ครับ';
    if (!state.model) return once('who','อยากเช็กราคาน้องคนไหนครับ ค่าบริการขึ้นอยู่กับงานนะครับ','ค่าบริการขึ้นอยู่กับงานครับ ส่งชื่อน้องมาได้เลยนะครับ');
    return 'ค่าบริการของ' + who + ' ขึ้นอยู่กับงานครับ ' + (state.activity || state.asked === 'activity' ?
      'เปอร์ขอเช็กราคาให้ก่อนนะครับ' : once('activity','อยากชวนน้องไปไหนครับ','เปอร์ขอเช็กราคาให้ก่อนนะครับ'));
  }
  if ((samePlace || sameTime || venue) && !paused && !state.stop && !budget && !feeQuestion && !dues) {
    if (svip && state.model && state.day && state.time && (sameTime || samePlace) && day && !venue && !time)
      return 'ได้คร้าบบ เปลี่ยนเป็น'+state.day+(sameTime ? ' เวลาเดิม' : '')+(samePlace && state.venue ? ' ที่เดิม' : '')+'นะครับ';
    if (state.model && state.day && state.time) return booking();
    return [state.day,state.time,state.venue && 'ที่'+state.venue].filter(Boolean).join(' ')+' นะครับ';
  }
  if (selected && !paused && !state.stop && !budget) return booking();
  if (budget) {
    if (closing) return ok.trim();
    if (sameBudget && !day && !time && !activity && !style && !model) return '';
    if (sameBudget) return ok.trim();
    if (delta) return (state.lastAdjustment ? 'ตอนนี้' : 'งั้น') + (cap ? 'ไม่เกิน ' : 'ประมาณ ') + budget +
      (svip ? ' เนอะ'+person+' 😊' : ' บาทนะครับ');
    if (svip) return (cap ? 'ไม่เกิน ' : 'ประมาณ ')+budget+' นะครับ';
    if (priorBudget) return (cap ? 'งั้นไม่เกิน ' : 'ปรับเป็น ')+budget+' บาทนะครับ';
    return (cap ? 'ไม่เกิน ' : 'งบ ')+budget+' บาท เดี๋ยวเปอร์ช่วยดูให้ครับ';
  }
  if (recall) return remembered;
  if (/690|หกร้อย|ราคา|ค่าสมาชิก/.test(m)) return /690.*ใช่/.test(m) ? c.confirm : c.fee;
  if (/เลือกไม่ถูก/.test(m)) return c.choose;
  if (/elite|red card|ตัวเลือกเพิ่ม|แพ็กเกจอื่น/.test(m)) return c.more;
  if (/ออกงาน/.test(m)) return c.event;
  const resume = /ขอ(?:ลิงก์|ลิ้งค์|ลิงค์)สมัคร|ส่งลิงก์สมัคร|อยากสมัคร|พร้อมสมัคร|สมัครเลย|สมัครยังไง|จะสมัครแล้ว/.test(compact);
  const explicit = resume || /กดตรงไหน|ขอลิงก์|ส่งลิงก์|สมัครยังไง|สมัครเลย/.test(m);
  const offer = text => {
    if (member) return state.stop ? ok.trim() : state.model || state.day ? booking() : c.who;
    if (state.stop && !resume) return 'ได้ครับ ถ้าอยากดูเพิ่มค่อยทักเปอร์ได้เลย 😊';
    if (state.offered && explicit && !resend && !/กดตรงไหน|ขอลิงก์|ส่งลิงก์|สมัครยังไง/.test(m) && !state.stop)
      return 'สมัครจากลิงก์ด้านบนได้เลยครับ 😊';
    if (state.offered && !explicit) return 'ถ้าติดขั้นตอนไหนบอกเปอร์ได้เลยครับ 😊';
    state.offered = true;
    if (resume) state.stop=false;
    return text + '\n' + c.signup;
  };
  if (explicit && state.stop && !resume) return 'อยากได้ลิงก์หน้าไหนครับ';
  if (explicit) return offer(c.cta);
  if (state.stop && /^(?:ครับ|โอเค|ขอบคุณ|พอแล้ว)/.test(m)) return 'ยินดีครับ 😊';
  if (/บริการอะไร|ทำอะไร|มีบริการ|มีเซอร์วิส/.test(m))
    return state.stop ? 'ไปทานข้าว เดินควง หรือไปเที่ยวเป็นเพื่อนได้ครับ 😊' : member || state.offered ? 'ไปทานข้าว เดินควง หรือไปเที่ยวเป็นเพื่อนได้ครับ สนใจแบบไหนครับ 😊' : offer(c.services);
  if (/สมัคร|อยากลอง|สนใจใช้บริการ/.test(m) && !activity) return offer(c.join);
  if (state.stop && !state.bookingRequested)
    return activity ? 'ไป' + activity + 'เป็นเพื่อนได้ครับ 😊' : ok.trim();
  if (change && !style && !state.model && !activity) return c.style;
  if (state.activity === 'ทานข้าว' && state.model && !member && !state.offered && !state.stop) return offer(c.dinner);

  if (state.model && availability && !state.bookingRequested)
    return 'คิว'+who+' ยังต้องเช็กก่อนครับ';
  if (day || time || reference || (state.model && (activity || (model && !style && state.model === 'น้อง'+model))) || /ว่าง|คิว|นัด|จอง|คนเดิม/.test(m)) return booking();
  if (activity && !member && !state.offered && !state.stop)
    return offer('ไป' + activity + 'ได้ครับ 😊 ' + c.join);
  if (style || activity) {
    if (state.activity) return once('day',
      (svip ? 'ได้เลยคร้าบบ 😊 ' : 'ได้เลยครับ 😊 ') + person.trim() + 'สะดวกวันไหนครับ',
      'ได้ครับ เปอร์จำไว้ให้แล้ว 😊');
    const ack = (svip ? 'ได้คร้าบบบ' : 'ได้ครับ') + person + ' แนว' + style + 'นะครับ 😊';
    return once('activity',ack + ' อยากชวนน้องไปไหนครับ',ack);
  }
  return 'เปอร์ขอถามเพิ่มนิดนึงครับ สนใจเรื่องไหนเป็นพิเศษครับ';
}

function chat(c, respond) {
  const $ = id => document.getElementById(id);
  let state = {}, busy = false, generation = 0;
  const slot = 'kenji.qa.v34.mock';
  const ttl = 86400000;
  let pending = [], showTimer;
  function hideReview() {
    $('review').hidden=true;
    $('transcript').replaceChildren();
    if (showTimer) clearTimeout(showTimer);
  }
  function notice(message) { $('archiveStatus').textContent=message; }
  const pack = data => btoa(Array.from(data,b=>String.fromCharCode(b)).join(''));
  const bytes = text => Uint8Array.from(atob(text),c=>c.charCodeAt(0));
  async function archive(keyText, id, action, batch=[]) {
    if (id !== generation) return;
    try {
      const store=window.localStorage;
      if (action==='clear') {
        store.removeItem(slot);
        pending=[];
        hideReview();
        notice('ลบประวัติแล้ว · แชตที่เปิดอยู่ยังคุยต่อได้');
        return;
      }
      const raw=store.getItem(slot);
      if (!raw && action==='view') { notice('ยังไม่มีประวัติในเครื่องนี้'); return; }
      if (!keyText) throw Error();
      const key=await crypto.subtle.importKey('raw',bytes(keyText),'AES-GCM',false,['encrypt','decrypt']);
      let rows=[];
      const now=Date.now();
      if (raw && raw.length<=1000000) {
        try {
          const [iv,cipher]=JSON.parse(raw);
          const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(iv)},key,bytes(cipher));
          const parsed=JSON.parse(new TextDecoder().decode(data));
          rows=parsed.filter(r=>Array.isArray(r) && r.length===3 && Number.isSafeInteger(r[0]) &&
            r[0]<=now && now-r[0]<ttl && ['note','per','user'].includes(r[1]) &&
            typeof r[2]==='string' && r[2].length<=1200).slice(-100);
        } catch { rows=[]; }
      }
      if (id!==generation) return;
      if (action==='view') {
        if (document.hidden) return;
        if (!rows.length) { notice('ไม่พบประวัติที่เปิดอ่านได้ใน 24 ชั่วโมงนี้'); return; }
        hideReview();
        for (const [at,type,text] of rows) {
          const line=document.createElement('p');
          line.className=type;
          line.textContent=new Date(at).toLocaleTimeString('th-TH')+' · '+({user:'ลูกค้าจำลอง',per:'เปอร์',note:'QA'})[type]+' · '+text;
          $('transcript').append(line);
        }
        $('review').hidden=false;
        $('transcript').scrollTop=$('transcript').scrollHeight;
        showTimer=setTimeout(hideReview,Math.min(120000,Math.max(1,rows[0][0]+ttl-Date.now())));
        notice('ประวัติจำลอง · ปิดอัตโนมัติภายใน 2 นาที');
        return;
      }
      const iv=crypto.getRandomValues(new Uint8Array(12));
      const plain=new TextEncoder().encode(JSON.stringify(rows.concat(batch).slice(-100)));
      const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,plain);
      if (id!==generation) return;
      if (store.getItem(slot)!==raw) { notice('ประวัติเปลี่ยนในอีกหน้าต่าง รอบนี้ยังไม่ได้บันทึก'); return; }
      store.setItem(slot,JSON.stringify([pack(iv),pack(new Uint8Array(cipher))]));
      notice('ย้อนหลัง 24 ชม. · 100 รายการล่าสุดในเครื่องนี้');
    } catch {
      if (id===generation) notice('ใช้ประวัติไม่ได้ในขณะนี้ · แชตจำลองยังใช้ได้');
    }
  }
  async function manage(action) {
    if (busy || $('controls').disabled) return;
    const id=generation;
    busy=true;
    $('controls').disabled=true;
    hideReview();
    try {
      const key=await verifyRoom();
      if (id!==generation) return;
      await archive(key,id,action);
      if (id===generation) $('controls').disabled=false;
    } catch { if (id===generation) lock(); }
    finally { if (id===generation) busy=false; }
  }
  $('viewArchive').onclick=()=>manage('view');
  $('eraseArchive').onclick=()=>manage('clear');
  $('closeReview').onclick=hideReview;
  window.addEventListener('blur',hideReview);
  document.addEventListener?.('visibilitychange',()=>{ if (document.hidden) hideReview(); });
  async function verifyRoom() {
    const r = await fetch(location.pathname,{method:'HEAD',cache:'no-store',redirect:'error'});
    if (r.status !== 200 || r.headers.get('X-Kenji-Draft') !== '3.4') throw Error();
    return r.headers.get('X-QA-Archive');
  }
  function lock() {
    reset();
    $('controls').disabled = true;
    $('status').textContent = 'ตรวจสิทธิ์หรือรุ่นไม่ได้ กรุณาปิดหน้านี้แล้วเปิด QR ล่าสุดอีกครั้ง';
  }
  window.addEventListener('pageshow',async () => {
    const id = ++generation;
    $('controls').disabled = true;
    try {
      await verifyRoom();
      if (id !== generation) return;
      $('status').textContent = 'ยืนยัน V3.4 แล้ว · จำลองตามกฎ · ไม่ใช้โมเดล · ไม่ส่ง LINE';
      $('controls').disabled = false;
    } catch { if (id === generation) lock(); }
  });
  function bubble(s, type) {
    const el = document.createElement('p');
    el.className = type;
    el.textContent = s;
    pending.push([Date.now(),type,s]);
    pending=pending.slice(-100);
    $('log').append(el);
    $('log').scrollTop = $('log').scrollHeight;
  }
  function reset() {
    pending=[];
    hideReview();
    state = {};
    $('log').replaceChildren();
    $('text').value = '';
  }
  $('reset').onclick = () => { reset();pending.push([Date.now(),'note','เริ่มรอบใหม่']); };
  $('history').onclick = () => {
    if (busy || $('controls').disabled || state.handoff) return;
    if (!['member','svip'].includes($('mode').value)) {
      bubble('เลือกสมาชิกหรือ SVIP ก่อนใช้ประวัติจำลอง','note');
      return;
    }
    state.history={model:'น้องเอ',activity:'ทานข้าว',style:'คุยเก่ง',
      options:[{model:'น้องบี',style:'คุยเก่ง'},{model:'น้องซี',style:'อบอุ่น'}]};
    bubble('เพิ่มประวัติจำลองแล้ว · ลองถามว่า “จำคนที่เคยเจอได้ไหม”','note');
  };
  function clearHistory() {
    if (state.fromHistory) {
      delete state.model;
      delete state.fromHistory;
      delete state.considering;
      delete state.summary;
    }
    delete state.history;
    delete state.skippedPast;
    delete state.skippedModels;
    delete state.planMentioned;
    delete state.suggested;
    delete state.skipPreference;
    delete state.confirmPast;
  }
  $('mode').onchange = () => {
    clearHistory();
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
    clearHistory();
    $('mode').value = 'member';
    bubble('จำลองยืนยันสมาชิกแล้ว · คนเดิม', 'note');
  };
  $('form').onsubmit = async event => {
    event.preventDefault();
    const m = $('text').value.trim();
    if (!m || busy || $('controls').disabled) return;
    const id = generation;
    busy = true;
    $('controls').disabled = true;
    try {
      hideReview();
      const archiveKey=await verifyRoom();
      if (id !== generation) return;
      const mode = $('mode').value;
      let reply = respond(c,state,m,mode);
      state.lastAdjustment = /เพิ่ม|ลด|บวก|หัก/.test(m) && !!state.budget && reply.includes(state.budget);
      // Keep cadence local to this conversation. Never track message text.
      if (reply) {
        if (state.handoff || /กังวล|ไม่สบายใจ|เสียใจ|ผิดหวัง|ไม่โอเค|ไม่พอใจ|เครียด|ไม่สะดวก|ขอเลื่อน/.test(m))
          reply=reply.replaceAll('😊','').replace(/คร้าบ+/g,'ครับ').trim();
        const name = state.name && ' คุณ'+state.name;
        if (state.voiceMode !== mode) { state.nameGap=0; state.smileGap=0; }
        state.voiceMode=mode;
        if (name && state.nameGap && !/^(?:ผมชื่อ|ชื่อ|เรียกผมว่า)/.test(m))
          reply=reply.replaceAll(name,'');
        if (state.smileGap) reply=reply.replaceAll(' 😊','').replaceAll('😊','').trim();
        else if (reply.includes('😊')) {
          const first=reply.indexOf('😊')+2;
          reply=reply.slice(0,first)+reply.slice(first).replaceAll(' 😊','');
        }
        state.nameGap = name && reply.includes(name) ? 2 : Math.max(0,(state.nameGap||0)-1);
        state.smileGap = reply.includes('😊') ? 2 : Math.max(0,(state.smileGap||0)-1);
      }
      bubble(m,'user');
      if (reply) bubble(reply,'per');
      if (state.handoff) bubble('จำลองให้เปอร์รับช่วง · '+state.handoff+' · งดตอบจนกดเริ่มใหม่','note');
      else if (!reply) bubble('งดตอบตามกฎ','note');
      $('text').value = '';
      await archive(archiveKey,id,'save',pending.splice(0));
      if (id!==generation) return;
      $('controls').disabled = false;
      $('text').focus();
    } catch {
      if (id === generation) lock();
    } finally {
      if (id === generation) busy = false;
    }
  };
  window.addEventListener('pagehide',() => {
    generation++;
    busy = false;
    reset();
    $('controls').disabled = true;
    $('status').textContent = 'กำลังตรวจสิทธิ์และรุ่น…';
  });
}

const legacy = '/member/kenji/draft-v21';
const previousRoom = '/member/kenji/draft-v25';
const room = '/member/kenji/draft-v34';
const isRoom = path => path === room || path === '/member/kenji/draft-v26' || path === '/member/kenji/draft-v27' || path === '/member/kenji/draft-v28' || path === '/member/kenji/draft-v29' || path === '/member/kenji/draft-v30' || path === '/member/kenji/draft-v31' || path === '/member/kenji/draft-v32' || path === '/member/kenji/draft-v33' || path === previousRoom || path === legacy;
const loginPath = 'https://liff.line.me/2012247942-w3oDpgpB/?intent=status&return_to=' + encodeURIComponent(room);

export function draftLogin(request, env, render) {
  const u = new URL(request.url);
  const p = u.searchParams;
  if (u.origin !== 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev' ||
      !['/member/liff','/member/liff/'].includes(u.pathname)) return null;
  // Primary LIFF redirect wraps the query. Do not rewrite the SDK's URL before init.
  const states = [...p.getAll('liff.state'), ...p.getAll('liff_state')];
  const nested = states.map(value => new URLSearchParams(value.slice(value.indexOf('?') + 1)));
  if (![p, ...nested].some(q => q.getAll('return_to').some(isRoom))) return null;
  const valid = q => q.getAll('intent').length === 1 && q.get('intent') === 'status' &&
    q.getAll('return_to').length === 1 && isRoom(q.get('return_to'));
  const direct = p.has('return_to') || p.has('intent');
  const conflict = states.length > 1 || (states.length === 1 && (
    !/^\/?\?/.test(states[0]) || !valid(nested[0]) ||
    (direct && p.get('return_to') !== nested[0].get('return_to')) ||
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
      !isRoom(url.pathname) || url.search || env.QA_ENABLED !== 'true' ||
      env.QA_LIFF_ID !== '2012247942-w3oDpgpB') return deny(404);
  if (!['GET','HEAD'].includes(request.method)) return deny(405);
  if ((request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-mmd-qa=/g)||[]).length !== 1) return deny(401);
  let verifiedSubject;
  try {
    const account = await verify(request,env);
    if (!account?.subject) return deny(401);
    const who = owner(env,account.subject);
    if (who?.id !== 'QA-C' || who.account !== 'primary' ||
        who.fixture !== 'qa-private-line-fixture' || account.fixtureId !== who.fixture) return deny(403);
    verifiedSubject=account.subject;
  } catch { return deny(503); }
  if (url.pathname !== room) return new Response(null,{status:302,headers:{...headers,Location:room}});
  // Device-local archive. This random seed grants no access and is never a login credential.
  const seeds=request.headers.get('cookie').split(';').map(v=>v.trim()).filter(v=>v.startsWith('__Host-kenji-v34='));
  const seed=seeds.length===1 && seeds[0].split('=')[1];
  if (!seed || !/^[a-f0-9]{64}$/.test(seed)) {
    if (request.method==='GET') {
      const fresh=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
      headers['Set-Cookie']='__Host-kenji-v34='+fresh+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=86400';
    }
  } else if (request.method==='HEAD') {
    const material=Uint8Array.from(seed.match(/../g),pair=>parseInt(pair,16));
    const key=await crypto.subtle.importKey('raw',material,{name:'HMAC',hash:'SHA-256'},false,['sign']);
    const bytes=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode('v34:qa-c:mock:'+verifiedSubject));
    headers['X-QA-Archive']=btoa(String.fromCharCode(...new Uint8Array(bytes)));
  }
  const nonce = crypto.randomUUID().replaceAll('-','');
  headers['X-Kenji-Draft']='3.4';
  headers['Content-Type']='text/html;charset=utf-8';
  headers['Content-Security-Policy']="default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'";
  return new Response(request.method==='HEAD' ? null : `<!doctype html><html lang="th"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Kenji QA · Draft V3.4</title>
<style nonce="${nonce}">
*{box-sizing:border-box}body{background:#121211;color:#faf5e7;font:16px/1.55 system-ui;margin:auto;max-width:620px;padding:16px;height:100dvh;display:flex;flex-direction:column}
b{color:#eed393;font-size:19px}small,.note{color:#c7bda9;font-size:13px}fieldset{padding:0;border:none;margin:0;min-width:0}
#log{flex:1;overflow:auto;padding:8px 0}p{width:fit-content;max-width:95%;padding:10px 14px;white-space:pre-wrap;overflow-wrap:anywhere;border-radius:16px;background:#302f2b;margin:9px 0}
.user,button[type=submit]{margin-left:auto;background:#f2d692;color:#211a0d}.note{background:none;margin:auto}
form,nav{display:flex;gap:6px;margin-top:8px;flex-wrap:wrap}input,button,select{border:1px solid #554e40;border-radius:12px;background:#252421;color:inherit;padding:9px;font:inherit}input{flex:1;min-width:0}nav button,select{font-size:14px}
#review{position:fixed;inset:6% 4%;max-width:580px;margin:auto;background:#181815;padding:14px;border:1px solid #756243;border-radius:18px;z-index:2}
#transcript{overflow:auto;height:calc(100% - 64px)}#log{min-height:0}#archiveStatus{display:block}
</style><b>Kenji QA · Draft V3.4</b><small><span id="status" role="status">กำลังตรวจสิทธิ์และรุ่น…</span><br>ใช้ข้อมูลจำลองเท่านั้น · เก็บแบบเข้ารหัสในเบราว์เซอร์นี้</small>
<div id="log" role="log"></div><fieldset id="controls" disabled><nav><select id="mode" aria-label="สถานการณ์">
<option value="new">ลูกค้าใหม่</option><option value="member">สมาชิก</option><option value="svip">SVIP</option><option value="pending">รอตรวจ</option><option value="unknown">ยืนยันไม่ได้</option><option value="owner">เปอร์รับช่วง</option></select>
<button id="reset">เริ่มใหม่</button></nav><nav><button id="history">ประวัติจำลอง</button><button id="days">วันถัดไป</button><button id="advance">ยืนยันสมาชิกจำลอง</button></nav>
<nav><button id="viewArchive">ดูย้อนหลัง</button><button id="eraseArchive">ลบประวัติ</button></nav>
<small id="archiveStatus" role="status">ย้อนหลัง 24 ชม. · 100 รายการล่าสุดในเครื่องนี้</small>
<section id="review" hidden aria-label="ประวัติแชตจำลอง"><button id="closeReview">กลับห้องแชต</button><div id="transcript"></div></section>
<form id="form"><input id="text" placeholder="พิมพ์เป็นลูกค้าจำลอง" autocomplete="off" maxlength="300" aria-label="ข้อความ"><button type="submit">ส่ง</button></form></fieldset>
<script nonce="${nonce}">(${chat})(${JSON.stringify(copy)},${answer})</script></html>`,{headers});
}
