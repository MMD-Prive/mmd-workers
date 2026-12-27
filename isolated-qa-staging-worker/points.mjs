export async function readPointsSummary(read) {
  try {
    const response = await read('/qa/kenji-cta/active/api/api/member/app/dashboard');
    if (response.ok) {
      const {points} = await response.json();
      if (['empty', 'recorded'].includes(points?.state) && typeof points.summary === 'string')
        return points.summary;
    }
  } catch {}
  return 'อ่านคะแนนไม่ได้';
}
