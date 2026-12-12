// Four local records bound by synthetic record ID. Never infer service, customer
// lane, tier or member permissions from a presentation theme or folder suffix.
export const examples = new Map([
 ['rec33333333333333',{folder:'NOVA PV',
   reviews:{average:4.8,count:12,summary:{th:'ตรงเวลา คุยสนุก ทำให้รู้สึกสบายใจ',en:'On time, easy to talk to and puts you at ease.',zh:'准时、健谈，让人感到自在。'}},
   nickname:'โนว่า',customer_lane:'straight',work_capabilities:['pn','vip'],
   height_cm:182,weight_kg:73,body_type:'athletic',skin_tone:'warm',nationality:'thai',province:'bangkok'}],
 ['rec44444444444444',{folder:'LEO PN',nickname:'เลโอ',customer_lane:'gay',work_capabilities:['pn'],
   height_cm:178,weight_kg:69,body_type:'slim',skin_tone:'tan',nationality:'thai',province:'chiangmai'}],
 ['rec55555555555555',{folder:'KIN PV',nickname:'คิน',customer_lane:'straight',work_capabilities:['pn','vip'],
   height_cm:178,weight_kg:69,body_type:'slim',skin_tone:'warm',nationality:'thai',province:'bangkok'}],
 ['rec66666666666666',{folder:'RAY PN',
   reviews:{average:4.6,count:8,summary:{th:'สุภาพ ใส่ใจรายละเอียด และรักษาความเป็นส่วนตัว',en:'Polite, attentive and respectful of privacy.',zh:'有礼貌、细心，尊重隐私。'}},
   nickname:'เรย์',customer_lane:'gay',work_capabilities:['pn'],
   height_cm:180,weight_kg:73,body_type:'athletic',skin_tone:'tan',nationality:'thai',province:'chiangmai'}]
]);
