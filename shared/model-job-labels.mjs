// Unknown venues must keep their original spelling.
const types = [
  ["อีเวนต์","Event"],["ร่วมรับประทานอาหาร","Private dinner"],["รับประทานอาหาร","Dining"],
  ["ส่วนตัว","Private"],["สาธารณะ","Public"],["มาตรฐาน","Standard"],["พรีเมียม","Premium"],
  ["เอ็กซ์คลูซีฟ","Exclusive"],["ไลฟ์","Live"]
];
const places = [["สาทร กรุงเทพฯ","Sathon, Bangkok"],["กรุงเทพฯ","Bangkok"],["สาทร","Sathon"]];
function translate(value, pairs, index) {
  const key = value.trim().toLowerCase();
  return pairs.find(pair => pair.some(label => label.toLowerCase() === key))?.[index] || value.trim();
}
export function modelJobLabels(job) {
  const result = {};
  for (const [i,lang] of ["th","en"].entries()) {
    for (const field of ["job_type","location_name"]) {
      const key = field+"_"+lang;
      const label = job[key];
      if (typeof label === "string" && label.trim()) {
        result[key] = label.trim().slice(0,field==="job_type"?240:360);
        continue;
      }
      const raw = job[field];
      if (typeof raw !== "string") continue;
      result[key] = field==="job_type"
        ? raw.split(/[:+,|]/).map(part => translate(part,types,i)).filter(Boolean).join(":")
        : translate(raw,places,i);
    }
  }
  return result;
}
