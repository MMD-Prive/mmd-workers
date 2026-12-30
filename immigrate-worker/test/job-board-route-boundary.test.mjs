import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";

const sourceUrl = new URL("../src/index.ts", import.meta.url);
const routesUrl = new URL("../src/internal-routes.ts", import.meta.url);
const pagesUrl = new URL("../src/internal-pages.ts", import.meta.url);
const wranglerUrl = new URL("../wrangler.toml", import.meta.url);

test("outer immigrate router bridges both canonical and compatibility Job Board routes", async () => {
  const source = await readFile(sourceUrl, "utf8");
  assert.match(source, /jobBoard:\s*"\/internal\/admin\/jobs\/job-board"/);
  assert.match(source, /jobBoardAlias:\s*"\/internal\/admin\/job-board"/);
  assert.match(source, /pathname === JOBS\.jobBoard/);
  assert.match(source, /pathname === JOBS\.jobBoardAlias/);
});

test("Job Board route is authenticated and separate from Create Job", async () => {
  const routes = await readFile(routesUrl, "utf8");
  assert.match(routes, /pathname === "\/internal\/admin\/job-board"/);
  assert.match(routes, /return renderJobBoardPage\(\)/);
  assert.match(routes, /pathname === "\/internal\/admin\/jobs\/job-board"/);
  assert.match(routes, /redirect\(withQuery\("\/internal\/admin\/jobs\/job-board"/);
});

test("canonical Create Job is Webflow-owned while Job Board remains worker-owned", async () => {
  const routes = await readFile(routesUrl, "utf8");
  const pages = await readFile(pagesUrl, "utf8");
  const wrangler = await readFile(wranglerUrl, "utf8");

  assert.doesNotMatch(routes, /if \(pathname === "\/internal\/admin\/jobs\/create-job"\)/);
  assert.doesNotMatch(wrangler, /pattern = "mmdbkk\.com\/internal\/admin\/jobs\/create-job\*"/);
  assert.doesNotMatch(wrangler, /pattern = "www\.mmdbkk\.com\/internal\/admin\/jobs\/create-job\*"/);

  const createStart = pages.indexOf("export function renderCreateJobPage");
  const boardScriptStart = pages.indexOf("const jobBoardScript");
  const boardRenderStart = pages.indexOf("export function renderJobBoardPage");
  assert.ok(createStart > boardRenderStart);
  assert.ok(boardRenderStart > boardScriptStart);

  const boardSource = pages.slice(boardScriptStart, createStart);
  assert.match(boardSource, /data-job-board-owner="separate-v1"/);
  assert.match(boardSource, /id="job-board-form"/);
  assert.match(boardSource, /fetch\("\/v1\/admin\/job-board\/publish"/);
  assert.doesNotMatch(boardSource, /\/v1\/admin\/clients\/lineage-lookup/);
  assert.doesNotMatch(boardSource, /\/v1\/admin\/models\/search/);
});

test("Job Board client accepts the short /j/ broadcast link and the legacy login link", async () => {
  const pages = await readFile(pagesUrl, "utf8");
  const start = pages.indexOf("const jobBoardScript");
  const end = pages.indexOf("export function renderJobBoardPage");
  const script = new Function(`return \`${pages.slice(start, end).replace(/^const jobBoardScript = `/, "").replace(/`;\s*$/, "")}\`;`)();
  const match = script.match(/const linkOk = (\/.*\/i)\.test/);
  assert.ok(match, "linkOk regex present in rendered client script");
  const re = new Function(`return ${match[1]}`)();
  assert.ok(re.test("https://mmdbkk.com/j/ABCDEF123456"));
  assert.ok(re.test("https://www.mmdbkk.com/j/ABCDEF123456"));
  assert.ok(re.test("https://www.mmdbkk.com/sigil/model/login?job=1"));
  assert.ok(!re.test("https://evil.example/j/ABCDEF123456"));
  assert.ok(!re.test("https://mmdbkk.com/j/ABCDEF1234567"));
});


test("canonical Job Board renders the existing authenticated candidate review without route or gate changes", async () => {
  const pages = await readFile(pagesUrl, "utf8");
  const board = pages.slice(pages.indexOf("export function renderJobBoardPage"), pages.indexOf("export function renderCreateJobPage"));
  assert.match(board, /\$\{jobBoardCandidateReview\(\)\.replace\(/);
  assert.match(pages, /import \{ jobBoardCandidateReview \} from '\.\.\/\.\.\/admin-worker\/src\/job-board-candidate-review\.js'/);
  const routes = await readFile(routesUrl, "utf8");
  assert.match(routes, /pathname === "\/internal\/admin\/jobs\/job-board"[\s\S]*?requireAdminGate\(request, env\)[\s\S]*?return renderJobBoardPage\(\)/);
});

test("existing owner composer submits the district and optional venue through separate fields", async () => {
  const pages = await readFile(pagesUrl, "utf8");
  const start = pages.indexOf("const jobBoardScript");
  const renderStart = pages.indexOf("export function renderJobBoardPage");
  const board = pages.slice(renderStart, pages.indexOf("export function renderCreateJobPage"));
  assert.match(board, /<span>เขต<\/span><input[^>]+name="area"/);
  assert.match(board, /<span>ชื่อสถานที่<\/span><input[^>]+name="venue_name"[^>]+placeholder="แจ้งภายหลัง"/);
  assert.match(board, /<span>ค่าตอบแทน \(ถึงตัว\)<\/span>/);
  assert.match(board, /<span>จำนวนรูปที่แนะนำ<\/span><input[^>]+name="media_count"[^>]+min="1" max="8" value="8"/);
  const venueInput = board.match(/<input[^>]+name="venue_name"[^>]*>/)?.[0];
  assert.ok(venueInput);
  assert.doesNotMatch(venueInput, /\brequired\b|\bvalue=/);
  const script = new Function(`return \`${pages.slice(start, renderStart).replace(/^const jobBoardScript = `/, "").replace(/`;\s*$/, "")}\`;`)();
  const values = new Map([["board_text", "Fixture job"], ["world", "public"], ["area", " สาทร "], ["venue_name", " Fixture Venue "], ["media_count", "12"]]);
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, { events: {}, dataset: {}, addEventListener(type, handler) { this.events[type] = handler; }, removeAttribute(name) { delete this[name]; } });
    return elements.get(id);
  };
  const requests = [], storage = new Map();
  const fetch = async (url, options) => {
    assert.equal(url, "/v1/admin/job-board/publish");
    assert.equal(options.credentials, "include");
    assert.equal(element("job-board-link").href, undefined, "A new publish must clear the previous link before requesting");
    requests.push(JSON.parse(options.body));
    return Response.json({ ok: true, broadcast_url: "https://mmdbkk.com/j/ABCDEF123456" });
  };
  class FormDataFixture { get(name) { return values.get(name) || null; } }
  new Function("document", "FormData", "fetch", "crypto", "sessionStorage", script)(
    { getElementById: element }, FormDataFixture, fetch, webcrypto,
    { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
  );
  await element("job-board-form").events.submit({ preventDefault() {} });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].area, "สาทร");
  assert.equal(requests[0].venue_name, "Fixture Venue");
  assert.equal(requests[0].media_count, 8);
  assert.equal(requests[0].application_entry_mode, "my_model");
  values.set("venue_name", "");
  values.set("media_count", "1");
  await element("job-board-form").events.submit({ preventDefault() {} });
  assert.equal(requests.length, 2);
  assert.equal(requests[1].area, "สาทร");
  assert.equal(Object.hasOwn(requests[1], "venue_name"), false);
  assert.equal(requests[1].media_count, 1);
  values.delete("media_count");
  await element("job-board-form").events.submit({ preventDefault() {} });
  assert.equal(requests.length, 3);
  assert.equal(requests[2].media_count, 8);
  element("job-board-entry-mode").value = "direct";
  element("job-board-entry-mode").events.change();
  await element("job-board-form").events.submit({ preventDefault() {} });
  assert.equal(requests[3].application_entry_mode, "direct");
  values.set("world", "private");
  element("job-board-world").value = "private";
  element("job-board-world").events.change();
  assert.equal(element("job-board-entry-mode").disabled, true);
  await element("job-board-form").events.submit({ preventDefault() {} });
  assert.equal(requests[4].application_entry_mode, "my_model");
});

test("actual Job Board keeps creation folded, shows existing review and Curated entry, and scopes the 2027 logo", async () => {
  const { renderJobBoardPage, renderCreateJobPage } = await import("../src/internal-pages.ts");
  const html = await renderJobBoardPage().text();
  const disclosure = html.match(/<details[^>]+id="job-board-compose"[^>]*>/)?.[0];
  assert.ok(disclosure);
  assert.doesNotMatch(disclosure, /\bopen\b/);
  assert.match(html, /id="job-board-compose"><summary>สร้างประกาศใหม่<\/summary>\s*<form[^>]+id="job-board-form"/);
  assert.equal((html.match(/id="job-board-form"/g) || []).length, 1);
  assert.match(html, /id="jb-review"/);
  assert.doesNotMatch(html, /href="\/internal\/admin\/my-mmd\/your-request"/);
  assert.match(html, /href="#jb-review">ดูผู้สนใจ \/ Presentation<\/a>/);
  assert.match(html, /id="jb-curated-list"/);
  assert.match(html, /mmd-i18n@7878bbf8cc03232ab5321e96c558328243821fe8\/assets\/brand\/mmd-2027-champagne-gold\.svg/);
  assert.doesNotMatch(html, /68f881dc4d79c18ac98c4140_MMD/);
  const create = await renderCreateJobPage().text();
  assert.match(create, /68f881dc4d79c18ac98c4140_MMD/);
  assert.doesNotMatch(create, /id="job-board-compose"|id="job-board-readable-v1"/);
});
