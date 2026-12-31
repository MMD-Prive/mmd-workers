export async function readPointsSummary(read,privateActivity=false) {
  try {
    if (privateActivity) {
      const response=await read();
      const data=response?.ok ? await response.json() : null;
      if(data?.resolution!=='resolved') return 'Points รอตรวจสอบ';
      const {confirmedBalance,pendingBalance,expiredBalance}=data.summary;
      return `ใช้ได้ ${confirmedBalance} · รอยืนยัน ${pendingBalance} · หมดอายุ ${expiredBalance} คะแนน`;
    }
    const response = await read('/qa/kenji-cta/active/api/api/member/app/dashboard');
    if (response.ok) {
      const {points} = await response.json();
      if (['empty', 'recorded'].includes(points?.state) && typeof points.summary === 'string')
        return points.summary;
    }
  } catch {}
  return 'อ่านคะแนนไม่ได้';
}
