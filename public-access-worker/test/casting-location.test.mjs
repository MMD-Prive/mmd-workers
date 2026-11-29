import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import worker from "../src/index.js";
import { shortFormMarkup, shortProfile } from "../src/job-interest-short-form.js";
import { resolveWorkLocation } from "../src/casting-location.js";
import { thaiLocalities } from "../src/thai-localities.js";

const id = "JOB-20261128-DB176888EFA5";
const origin = "https://sigil.mmdbkk.com";
const tick = () => new Promise(resolve => setImmediate(resolve));

function render(fetchLocations) {
  const markup = shortFormMarkup(id, "Casting", s => s, { casting: true });
  const dom = new JSDOM(markup, { url: origin, runScripts: "outside-only" });
  const { window } = dom;
  window.fetch = fetchLocations;
  const section = window.document.querySelector("[data-casting-location]");
  window.eval(section.nextElementSibling.textContent);
  const find = selector => section.querySelector(selector);
  const choose = (el, value) => {
    el.value = value;
    el.dispatchEvent(new window.Event("change", { bubbles: true }));
  };
  return { dom, choose, province: find("[name=work_province]"), district: find("[name=work_district]"),
    subdistrict: find("[name=work_location_code]"), status: find("[role=status]"), retry: find("button") };
}

const fetchLocal = path => worker.fetch(new Request(new URL(path, origin)), {});

test("TarT location picker starts in Bangkok and clears dependent selections on change", async t => {
  const { dom, province, district, subdistrict, choose } = render(fetchLocal);
  t.after(() => dom.window.close());
  assert.equal(province.value, "10");
  assert.equal(province.options.length, 77);
  assert.equal(new Set([...province.options].map(o => o.value)).size, 77);
  assert.equal(province.querySelector("optgroup").label, "หัวเมืองหลัก");
  assert.equal(district.options.length, 51);
  assert.equal(district.labels[0].querySelector("span").textContent, "เขต");
  assert.equal(subdistrict.labels[0].querySelector("span").textContent, "แขวง");
  choose(district, "1007");
  choose(subdistrict, "100704");
  assert.equal(subdistrict.selectedOptions[0].textContent, "ลุมพินี");
  choose(province, "50");
  assert.equal(subdistrict.value, "");
  assert.equal(district.validity.valueMissing, true);
  await tick();
  assert.equal(district.labels[0].querySelector("span").textContent, "อำเภอ");
  assert.equal(subdistrict.labels[0].querySelector("span").textContent, "ตำบล");
  choose(district, "5001");
  choose(subdistrict, "500108");
  assert.equal(subdistrict.selectedOptions[0].textContent, "สุเทพ");
  choose(district, "5002");
  assert.equal(subdistrict.value, "");
  assert.equal(subdistrict.validity.valueMissing, true);
});

test("an older province response cannot overwrite Bangkok and a failed province can be retried", async t => {
  let finish, offline = true;
  const delayed = new Promise(resolve => { finish = resolve; });
  const { dom, province, district, choose, retry, status } = render(async path => {
    if (path.endsWith("/50")) return delayed;
    if (offline) throw Error("offline");
    return fetchLocal(path);
  });
  t.after(() => dom.window.close());
  choose(province, "50");
  choose(province, "10");
  finish(await fetchLocal("/public/api/jobs/locations/50"));
  await tick();
  assert.equal(district.options.length, 51);
  choose(province, "90");
  await tick();
  assert.equal(district.validity.valueMissing, true);
  assert.equal(retry.hidden, false);
  offline = false;
  retry.click();
  await tick();
  assert.ok([...district.options].some(o => o.textContent === "หาดใหญ่"));
  assert.equal(status.textContent, "");
});

test("served geography resolves every subdistrict to its own province and district", async () => {
  let districtCount = 0, subdistrictCount = 0;
  for (const [code, [province]] of Object.entries(thaiLocalities)) {
    const res = await fetchLocal("/public/api/jobs/locations/" + code);
    assert.equal(res.status, 200);
    const districts = await res.json();
    for (const [districtCode, [district, subdistricts]] of Object.entries(districts)) {
      assert.ok(districtCode.startsWith(code));
      districtCount++;
      for (const [subCode, subdistrict] of Object.entries(subdistricts)) {
        assert.ok(subCode.startsWith(districtCode));
        assert.deepEqual(resolveWorkLocation(subCode), {code: subCode, province, district, subdistrict});
        subdistrictCount++;
      }
    }
  }
  assert.equal(districtCount, 928);
  assert.equal(subdistrictCount, 7436);
  const legacy = { nickname: "QA", line_id: "qa", area: "สาทร" };
  assert.equal(shortProfile(legacy).profile.area, "สาทร");
  assert.equal(shortProfile({...legacy, work_location_code:"999999"}).error, "work_location_invalid");
  assert.equal(shortProfile({...legacy, work_location_code:"100704"}).profile.area, "แขวงลุมพินี เขตปทุมวัน กรุงเทพมหานคร");
});
