import { thaiLocalities } from "./thai-localities.js";

const BANGKOK = "10";
const regionalHubs = ["50", "65", "30", "40", "41", "34", "20", "83", "84", "80", "90"];

export function resolveWorkLocation(code) {
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) return null;
  const province = thaiLocalities[code.slice(0, 2)];
  const district = province?.[1][code.slice(0, 4)];
  const subdistrict = district?.[1][code];
  if (!subdistrict) return null;
  return { code, province: province[0], district: district[0], subdistrict };
}

export function formatWorkLocation({ code, subdistrict, district, province }) {
  return code.startsWith(BANGKOK)
    ? `แขวง${subdistrict} เขต${district} ${province}`
    : `ตำบล${subdistrict} อำเภอ${district} จังหวัด${province}`;
}

export function provinceDistrictsResponse(code) {
  const province = /^\d{2}$/.test(code) && thaiLocalities[code];
  if (!province) return Response.json({ error: "province_not_found" }, { status: 404 });
  return Response.json(province[1], { headers: { "cache-control": "public, max-age=86400" } });
}

function mountCastingLocation() {
  const section = document.querySelector("[data-casting-location]");
  const province = section.querySelector("[name=work_province]");
  const district = section.querySelector("[name=work_district]");
  const subdistrict = section.querySelector("[name=work_location_code]");
  const districtLabel = section.querySelector("[data-district-label]");
  const subdistrictLabel = section.querySelector("[data-subdistrict-label]");
  const status = section.querySelector("[role=status]");
  const retry = section.querySelector("button");
  const cache = new Map([["10", JSON.parse(section.querySelector("script[type='application/json']").textContent)]]);
  function options(select, label, entries) {
    select.replaceChildren(new Option("เลือก" + label, ""));
    entries.sort((a, b) => a[1].localeCompare(b[1], "th"));
    for (const [code, name] of entries) select.add(new Option(name, code));
  }
  function changeDistrict() {
    const entries = cache.get(province.value)?.[district.value]?.[1] || {};
    options(subdistrict, subdistrictLabel.textContent, Object.entries(entries));
    subdistrict.disabled = !district.value;
  }
  async function changeProvince() {
    const code = province.value;
    districtLabel.textContent = code === "10" ? "เขต" : "อำเภอ";
    subdistrictLabel.textContent = code === "10" ? "แขวง" : "ตำบล";
    options(district, districtLabel.textContent, []);
    changeDistrict();
    retry.hidden = true;
    status.textContent = "";
    // Leave the required district selector enabled while empty so native validation blocks submission.
    if (!cache.has(code)) {
      status.textContent = "กำลังโหลดรายชื่ออำเภอ…";
      try {
        const response = await fetch("/public/api/jobs/locations/" + code, { credentials: "omit" });
        if (!response.ok) throw new Error("location_unavailable");
        cache.set(code, await response.json());
      } catch {
        if (code === province.value) {
          status.textContent = "โหลดรายชื่ออำเภอไม่สำเร็จครับ";
          retry.hidden = false;
        }
        return;
      }
    }
    if (code !== province.value) return;
    status.textContent = "";
    options(district, districtLabel.textContent,
      Object.entries(cache.get(code)).map(([id, [name]]) => [id, name]));
  }
  province.addEventListener("change", changeProvince);
  district.addEventListener("change", changeDistrict);
  retry.addEventListener("click", changeProvince);
  changeProvince();
}

export function castingLocationFields() {
  const option = code => `<option value="${code}">${thaiLocalities[code][0]}</option>`;
  const others = Object.keys(thaiLocalities).filter(code => code !== BANGKOK && !regionalHubs.includes(code));
  others.sort((a, b) => thaiLocalities[a][0].localeCompare(thaiLocalities[b][0], "th"));
  const initial = JSON.stringify(thaiLocalities[BANGKOK][1]).replace(/</g, "\\u003c");
  return `<fieldset data-casting-location><legend>พื้นที่ที่พร้อมออกงาน</legend>
    <label>จังหวัด<select name="work_province" required>${option(BANGKOK)}
      <optgroup label="หัวเมืองหลัก">${regionalHubs.map(option).join("")}</optgroup>
      <optgroup label="จังหวัดอื่น ๆ">${others.map(option).join("")}</optgroup>
    </select></label>
    <div class="jd-contact"><label><span data-district-label>เขต</span><select name="work_district" required><option value="">เลือกเขต</option></select></label>
    <label><span data-subdistrict-label>แขวง</span><select name="work_location_code" required disabled><option value="">เลือกแขวง</option></select></label></div>
    <span role="status" aria-live="polite"></span> <button type="button" hidden>ลองโหลดอีกครั้ง</button>
    <!-- Thai administrative names and codes adapted from GeoThai/data under CC BY 4.0. https://github.com/GeoThai/data -->
    <script type="application/json">${initial}</script>
  </fieldset><script>(()=>{const __name=(value)=>value;(${mountCastingLocation.toString()})();})();</script>`;
}
