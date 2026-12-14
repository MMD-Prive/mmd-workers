// Static copy only. Never interpolate errors, references, session or account data.
const messages = {
  session_required: ['กรุณายืนยันตัวตนผ่าน LINE เพื่อดูงาน', 'Verify with LINE to view jobs.', '请通过 LINE 验证身份后查看工作。'],
  binding_unverified: ['ยังยืนยันการผูกบัญชีไม่ได้ กรุณาให้ทีมงานตรวจสอบ', 'Account link not verified. Please contact the team.', '暂时无法确认账号关联，请联系工作人员。'],
  queue_unavailable: ['ขณะนี้ตรวจสอบการอนุมัติบัญชีไม่ได้ กรุณาลองใหม่ภายหลัง', 'Approval check unavailable. Try again later.', '暂时无法查询审核结果，请稍后重试。'],
  public_unavailable: ['ยังตรวจงาน Public ไม่ได้ จึงพักการแสดงงานไว้ก่อน กรุณาลองใหม่อีกครั้ง', 'Public jobs could not be checked. Jobs are hidden until verification succeeds.', '暂时无法核实公开工作。核实前将隐藏工作，请稍后重试。'],
  jobs_unavailable: ['ขณะนี้โหลดงานไม่ได้ กรุณาลองใหม่ภายหลัง', 'Jobs could not be loaded. Try again later.', '暂时无法加载工作，请稍后重试。'],
  private_unavailable: ['ขณะนี้โหลดงาน Private ไม่ได้ กรุณาลองใหม่ภายหลัง', 'Private jobs could not be loaded. Try again later.', '暂时无法加载私人工作，请稍后重试。'],
  private_incomplete: ['ยังตรวจงาน Private ได้ไม่ครบ กรุณาให้ทีมงานตรวจสอบ', 'Private job checks are incomplete. Please contact the team.', '私人工作尚未核查完毕，请联系工作人员。'],
  evidence_unavailable: ['ขณะนี้ตรวจข้อมูลการจองไม่ได้ กรุณาลองใหม่ภายหลัง', 'Booking verification is unavailable. Try again later.', '暂时无法核实预订信息，请稍后重试。'],
  lane_unknown: ['ซ่อนงานที่ยังยืนยันประเภทไม่ได้ กรุณาให้ทีมงานตรวจสอบ', 'Jobs with unverified categories are hidden. Please contact the team.', '已隐藏类别未确认的工作，请联系工作人员。'],
  invalid_session: ['ซ่อนงานที่ตรวจสอบรหัสงานไม่ได้ กรุณาให้ทีมงานตรวจสอบ', 'Jobs with missing or invalid IDs are hidden. Please contact the team.', '已隐藏编号缺失或无效的工作，请联系工作人员。'],
  unsupported_status: ['ซ่อนงานที่ยังตรวจสอบสถานะไม่ได้', 'Jobs with unverified status are hidden.', '已隐藏状态未确认的工作。'],
  duplicate_session: ['พบรหัสงานซ้ำ กรุณาให้ทีมงานตรวจสอบ', 'Duplicate job ID. Please contact the team.', '工作编号重复，请联系工作人员。']
};
export function notices(lang, text) {
  const index = {th:0,en:1,zh:2}[lang];
  const reason = (key,visible=0,affected=null) => {
    const label = key==='no_jobs' ? text.empty : key==='mixed_lanes' ? text.mixedLanes : messages[key][index];
    return '<p role="status" data-job-status="'+key+'" data-visible-count="'+visible+'"'+
      (affected===null?'':' data-affected-count="'+affected+'"')+'>'+label+'</p>';
  };
  const warnings = (issues, visible) =>
    ['binding_unverified','public_unavailable','private_unavailable','private_incomplete','evidence_unavailable','invalid_session','duplicate_session','lane_unknown','unsupported_status']
      .filter(key=>Number.isSafeInteger(issues[key]) && issues[key]>0)
      .map(key=>reason(key,visible,['binding_unverified','public_unavailable','private_unavailable','private_incomplete'].includes(key)?null:issues[key]))
      .join('');
  return {reason,warnings};
}
