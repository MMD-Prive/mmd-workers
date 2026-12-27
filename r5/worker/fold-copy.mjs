const copy = {
  th: {
    locale: 'th-TH', title: ['งานของฉัน','Model Console','ถาม TarT'],
    open: 'เข้า Console', back: 'กลับ Dashboard', backConsole: 'กลับ Console',
    details: 'รายละเอียดงาน', more: 'งานอื่น', myJob: 'งานของฉัน',
    next: 'ขั้นถัดไป', job: 'งานของฉัน', empty: 'ยังไม่มีงานที่ได้รับมอบหมาย',
    mixedLanes: 'พบงานจากสองฝั่งในบัญชีนี้ กรุณาติดต่อทีมงานเพื่อตรวจสอบ',
    failed: 'โหลดงานไม่สำเร็จ', missing: 'ไม่พบงานที่ยืนยันได้',
    verify: 'กลับไปยืนยัน LINE', updating: 'กำลังอัปเดตสถานะ',
    facts: ['วันและเวลา','สถานที่','ลูกค้า','ยอดเงินถึงตัว'], timeSuffix: ' น.', currency: ' บาท',
    actions: ['รับงาน','ปฏิเสธงาน','เริ่มเดินทาง','ใกล้ถึงแล้ว','แจ้งเวลาถึง','ถึงจุดนัดหมาย','พบลูกค้าแล้ว','เริ่มงาน','จบงาน','ยืนยันแยกย้าย'],
    states: ['มีงานเสนอ','ได้รับงาน','กำลังเดินทาง','ใกล้ถึงจุดนัดหมาย','ถึงจุดนัดหมาย','พบลูกค้าแล้ว','รอยืนยันยอดชำระ','ยืนยันยอดชำระแล้ว','กำลังทำงาน','จบงานแล้ว','แยกย้ายแล้ว','อยู่ระหว่างตรวจสอบ','ปิดงานแล้ว','ปฏิเสธงานแล้ว'],
  },
  en: {
    locale: 'en-GB', title: ['My jobs','Model Console','Ask TarT'],
    open: 'Open Console', back: 'Back to Dashboard', backConsole: 'Back to Console',
    details: 'Job details', more: 'Other jobs', myJob: 'My job',
    next: 'Next step', job: 'My job', empty: 'No jobs assigned yet',
    mixedLanes: 'This account has jobs from both lanes. Please contact support to check your assignments.',
    failed: 'Could not load jobs', missing: 'Job could not be verified',
    verify: 'Back to LINE verification', updating: 'Updating status',
    facts: ['Date and time','Location','Client','Your payout'], timeSuffix: '', currency: ' THB',
    actions: ['Accept job','Decline job','Start travelling','Almost there','Send ETA','Arrived','Met client','Start job','Finish job','Confirm departure'],
    states: ['Job offered','Job assigned','On the way','Near meeting point','Arrived at meeting point','Met client','Awaiting payment confirmation','Payment confirmed','In progress','Job complete','Departed','Under review','Closed','Job declined'],
  },
  zh: {
    locale: 'zh-CN', title: ['我的工作','工作控制台','问 TarT'],
    open: '打开控制台', back: '返回工作首页', backConsole: '返回控制台',
    details: '工作详情', more: '其他工作', myJob: '我的工作',
    next: '下一步', job: '我的工作', empty: '暂无已分配的工作',
    mixedLanes: '此帐户中有两个类别的工作。请联系支持团队核查。',
    failed: '无法加载工作', missing: '无法确认这项工作',
    verify: '返回 LINE 验证', updating: '状态更新中',
    facts: ['日期和时间','地点','客户','您的报酬'], timeSuffix: '', currency: ' 泰铢',
    actions: ['接受工作','拒绝工作','开始出发','即将到达','发送预计到达时间','已到达','已见到客户','开始工作','结束工作','确认离开'],
    states: ['有新工作邀请','已分配工作','在路上','接近会面地点','已到达会面地点','已见到客户','等待确认付款','付款已确认','工作进行中','工作已完成','已离开','审核中','已关闭','已拒绝工作'],
  },
};

const actionKeys = ['accept_job','decline_job','start_travel','mark_nearby','send_eta','mark_arrived','mark_met_customer','start_work','mark_work_finished','confirm_separated'];
const stateKeys = ['offered','confirmed','en_route','nearby','arrived','met_customer','final_payment_pending','final_payment_confirmed','work_started','work_finished','separated','under_review','closed','offer_declined'];

for (const text of Object.values(copy)) {
  text.actions = new Map(actionKeys.map((key, index) => [key, text.actions[index]]));
  text.states = new Map(stateKeys.map((key, index) => [key, text.states[index]]));
  text.states.set('payout_pending',({'th-TH':'รอตรวจยอดถึงตัว','en-GB':'Payout pending','zh-CN':'待核对报酬'})[text.locale]);
}

export const languages = [['th','TH','ไทย'],['en','EN','English'],['zh','中文','简体中文']];

export function foldCopy(value) {
  const lang = languages.some(([key]) => key === value) ? value : 'th';
  return {lang, htmlLang: lang === 'zh' ? 'zh-Hans' : lang, text: copy[lang]};
}
