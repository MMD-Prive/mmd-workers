import { repeatedLabeledAmount, readTransferAmount, readTransferTime, readBankReference } from "./slip-text-fields.mjs";
import { createHash, timingSafeEqual } from "node:crypto";
import { copyFile, mkdtemp } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { tmpdir } from "node:os";

import jsQR from "jsqr";
import sharp from "sharp";
import { createWorker } from "tesseract.js";

const require = createRequire(import.meta.url);
const MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const DEFAULT_MAX_BYTES = 4 * 1024 * 1024;
const EMPTY_RESULT = Object.freeze({
  payment_ref: "",
  amount_thb: null,
  paid_at: "",
  payer_name: "",
  sender_bank: "",
  receiver_bank: "",
  provider: "",
  account_number: "",
  account_name: "",
  account_bank: "",
  confidence_score: 0,
});

const clean = (value) => String(value ?? "").trim();
const clamp = (value) => Math.max(0, Math.min(1, Number(value) || 0));

export function emptyResult() {
  return { ...EMPTY_RESULT };
}

export function safeBearerMatch(header, expected) {
  const supplied = clean(header).replace(/^Bearer\s+/i, "");
  const wanted = clean(expected);
  if (!supplied || !wanted) return false;
  const left = Buffer.from(createHash("sha256").update(supplied).digest());
  const right = Buffer.from(createHash("sha256").update(wanted).digest());
  return timingSafeEqual(left, right);
}

export async function readImageRequest(request, maxBytes = DEFAULT_MAX_BYTES) {
  const mimeType = clean(request.headers.get("content-type")).split(";", 1)[0].toLowerCase();
  if (!MIME_TYPES.has(mimeType)) throw Object.assign(new Error("unsupported_mime"), { status: 415 });
  const limit = Math.min(Math.max(Number(maxBytes) || DEFAULT_MAX_BYTES, 1), DEFAULT_MAX_BYTES);
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) throw Object.assign(new Error("image_too_large"), { status: 413 });
  const bytes = Buffer.from(await request.arrayBuffer());
  if (!bytes.length) throw Object.assign(new Error("image_empty"), { status: 400 });
  if (bytes.length > limit) throw Object.assign(new Error("image_too_large"), { status: 413 });
  return { bytes, mimeType };
}

function parseTlv(payload) {
  const fields = [];
  for (let offset = 0; offset + 4 <= payload.length;) {
    const tag = payload.slice(offset, offset + 2);
    const size = Number(payload.slice(offset + 2, offset + 4));
    if (!/^\d{2}$/.test(tag) || !Number.isInteger(size) || size < 0 || offset + 4 + size > payload.length) break;
    fields.push({ tag, value: payload.slice(offset + 4, offset + 4 + size) });
    offset += 4 + size;
  }
  return fields;
}

export function parsePromptPayPayload(payload) {
  const raw = clean(payload);
  const result = emptyResult();
  if (!/^000201/.test(raw)) return result;
  const top = parseTlv(raw);
  const get = (tag) => top.find((item) => item.tag === tag)?.value || "";
  const merchant = top.find((item) => Number(item.tag) >= 26 && Number(item.tag) <= 51);
  const merchantFields = merchant ? parseTlv(merchant.value) : [];
  const aid = merchantFields.find((item) => item.tag === "00")?.value || "";
  const amount = Number(get("54"));
  result.amount_thb = Number.isFinite(amount) && amount > 0 ? amount : null;
  result.provider = aid.includes("A000000677010111") ? "promptpay" : "emv_qr";
  result.confidence_score = result.amount_thb != null ? 0.55 : 0;
  return result;
}

export async function extractQr(bytes) {
  const decoded = await sharp(bytes, { failOn: "error", limitInputPixels: 25_000_000 })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const code = jsQR(new Uint8ClampedArray(decoded.data), decoded.info.width, decoded.info.height, { inversionAttempts: "attemptBoth" });
  if (!code?.data) return emptyResult();
  const parsed = parsePromptPayPayload(code.data);
  if (!parsed.payment_ref && parsed.amount_thb == null) {
    parsed.provider = "qr";
    parsed.confidence_score = 0;
  }
  return parsed;
}

function firstMatch(text, expressions) {
  for (const expression of expressions) {
    const match = text.match(expression);
    if (match?.[1]) return clean(match[1]);
  }
  return "";
}

export function normalizeOcrText(text, confidence = 0) {
  const raw = clean(text).replace(/\r/g, "");
  const result = emptyResult();
  result.amount_thb = readTransferAmount(raw);
  result.payment_ref = readBankReference(raw);
  result.payer_name = firstMatch(raw, [/(?:จาก|ผู้โอน|ชื่อผู้โอน|sender|from)\s*[:：]?\s*([^\n]{2,80})/i]);
  result.sender_bank = firstMatch(raw, [/(?:ธนาคารผู้โอน|sender\s*bank|from\s*bank)\s*[:：]?\s*([^\n]{2,60})/i]);
  result.receiver_bank = firstMatch(raw, [/(?:ธนาคารผู้รับ|receiver\s*bank|to\s*bank)\s*[:：]?\s*([^\n]{2,60})/i]);
  result.account_number = firstMatch(raw, [
    /(?:เลข(?:ที่)?บัญชี|account\s*(?:no\.?|number)|a\/c)\s*[:：#]?\s*([0-9][0-9\s-]{7,24}[0-9])/i,
    /(?:บัญชี)\s*[:：#]?\s*([0-9][0-9\s-]{7,24}[0-9])/i,
  ]).replace(/\s+/g, "");
  result.account_name = firstMatch(raw, [
    /(?:ชื่อบัญชี|account\s*name|ชื่อผู้รับ)\s*[:：]?\s*([^\n]{2,80})/i,
  ]);
  result.account_bank = firstMatch(raw, [
    /(?:ธนาคาร|bank)\s*[:：]?\s*([^\n]{2,60})/i,
  ]);
  result.paid_at = readTransferTime(raw);
  result.provider = /พร้อมเพย์|promptpay/i.test(raw) ? "promptpay" : "bank_transfer";
  const useful = [result.payment_ref, result.amount_thb, result.paid_at, result.payer_name, result.account_number, result.account_name].filter(Boolean).length;
  result.confidence_score = useful ? clamp((Number(confidence) / 100) * Math.min(1, 0.55 + useful * 0.12)) : 0;
  return result;
}

function languageFile(language) {
  return require.resolve(`@tesseract.js-data/${language}/4.0.0/${language}.traineddata.gz`);
}

let languagePath;
async function localLanguagePath() {
  // Never overwrite a language file while another OCR worker is reading it.
  // Each process owns one fully initialized directory of bundled language data.
  languagePath ??= (async () => {
    const target = await mkdtemp(join(tmpdir(), "mmd-slip-extractor-tessdata-"));
    await Promise.all(["tha", "eng"].map((language) => copyFile(languageFile(language), join(target, `${language}.traineddata.gz`))));
    return target;
  })().catch(error => { languagePath = null; throw error; });
  return languagePath;
}

async function newOcrWorker(workerFactory = createWorker) {
  const langPath = await localLanguagePath();
  return workerFactory(["tha", "eng"], 1, { langPath, cacheMethod: "none", logger: () => {} });
}

export async function extractOcr(bytes, workerFactory = createWorker) {
  const worker = await newOcrWorker(workerFactory);
  try {
    return await readSlip(worker, bytes);
  } finally {
    await worker.terminate();
  }
}

// The long-running container keeps one initialized OCR engine. Loading the
// Thai and English models dominates a cold read on a small instance, so the
// engine is prepared at startup and reused; reads run one at a time so two
// slips never compete for the same CPU share. Only the engine is kept: no
// image, text or extracted field outlives its own request.
const DEFAULT_PAGE_MODE = "6";
let warmWorker = null;
let warmQueue = Promise.resolve();

async function discardWarmWorker() {
  const pending = warmWorker;
  warmWorker = null;
  if (!pending) return;
  try { await (await pending).terminate(); } catch { /* already gone */ }
}

export function warmOcr(workerFactory = createWorker) {
  warmWorker ??= newOcrWorker(workerFactory).catch((error) => { warmWorker = null; throw error; });
  return warmWorker;
}

export function extractOcrWarm(bytes, workerFactory = createWorker) {
  const run = warmQueue.then(async () => {
    const worker = await warmOcr(workerFactory);
    try {
      // A previous slip may have left a retry page mode behind.
      if (typeof worker.setParameters === "function") await worker.setParameters({ tessedit_pageseg_mode: DEFAULT_PAGE_MODE });
      return await readSlip(worker, bytes);
    } catch (error) {
      await discardWarmWorker();
      throw error;
    }
  });
  warmQueue = run.catch(() => {});
  return run;
}

export async function stopWarmOcr() {
  await warmQueue;
  await discardWarmWorker();
}

function conflicts(a, b) {
  return ["amount_thb", "payment_ref", "paid_at"].some(key => a[key] && b[key] && a[key] !== b[key]);
}

// Keep the transfer header and amount together. Sparse mode separates the
// bank logo, date, larger amount and account details on decorated receipts.
async function readUpperReceipt(worker, bytes, primary, alternate, repeated = null) {
  const image = sharp(bytes, { failOn: "error", limitInputPixels: 25_000_000 });
  const { width, height } = await image.metadata();
  if (!width || !height || height <= width) return primary;
  const crop = image.extract({ left: 0, top: 0, width, height: Math.ceil(height * 0.78) });
  const upper = await crop.clone()
    .resize({ width: Math.min(1500, width * 3), height: 2400, fit: "inside" })
    .grayscale().normalize().sharpen().png().toBuffer();
  await worker.setParameters({ tessedit_pageseg_mode: "11" });
  const { data = {} } = await worker.recognize(upper);
  let retry = normalizeOcrText(data.text, data.confidence);
  if (conflicts(primary, retry) || conflicts(alternate, retry)) return primary;
  if (repeated && retry.amount_thb && retry.amount_thb !== repeated) return primary;
  if (repeated && retry.paid_at === primary.paid_at) {
    if (!retry.amount_thb) return { ...primary, amount_thb: repeated,
      confidence_score: Math.min(primary.confidence_score, alternate.confidence_score, retry.confidence_score) };
  }
  // Sharpening can merge small Thai month marks with the background.
  // Only retry missing dates, with a previously established amount.
  if (!retry.paid_at && primary.amount_thb && width >= 600) {
    const soft = await crop.resize({ width: 1250, height: 2400, fit: "inside" })
      .grayscale().normalize().png().toBuffer();
    const { data: second = {} } = await worker.recognize(soft);
    // A period in the thousands position must still agree with the original.
    const text = String(second.text || "").replace(/^(\d{1,3})\.(\d{3}\.\d{2})[ \t]+บ[ \t]*า[ \t]*ท[ \t]*$/gm, "$1,$2 บาท");
    const candidate = normalizeOcrText(text, second.confidence);
    if (conflicts(primary, candidate) || conflicts(alternate, candidate) || conflicts(retry, candidate)) return primary;
    retry = candidate;
  }
  if (!retry.amount_thb || !retry.paid_at) return primary;
  // A newly recovered amount must have an explicit amount label or currency.
  // An isolated number in a crop could be a fee, a balance or a clock.
  if (!primary.amount_thb && readTransferAmount(data.text, { requireLabel: true }) !== retry.amount_thb) return primary;
  return { ...primary, amount_thb: retry.amount_thb, paid_at: retry.paid_at,
    confidence_score: primary.confidence_score ? Math.min(primary.confidence_score, retry.confidence_score) : retry.confidence_score };
}

async function readSlip(worker, bytes) {
  const { data = {} } = await worker.recognize(bytes);
  let primary = normalizeOcrText(data.text, data.confidence);
  if (typeof worker.setParameters !== "function" || (primary.amount_thb && primary.paid_at)) return primary;
  let alternate;
  try {
    if (!primary.amount_thb) {
      await worker.setParameters({ tessedit_pageseg_mode: "3" });
      const { data: retry = {} } = await worker.recognize(bytes);
      alternate = normalizeOcrText(retry.text, retry.confidence);
      if (conflicts(primary, alternate)) return primary;
      if (!alternate.amount_thb) {
        const repeated = primary.paid_at && primary.paid_at === alternate.paid_at
          ? repeatedLabeledAmount(data.text, retry.text) : null;
        return await readUpperReceipt(worker, bytes, primary, alternate, repeated);
      } else {
        primary = { ...primary, amount_thb: alternate.amount_thb,
          paid_at: primary.paid_at || alternate.paid_at,
          payment_ref: primary.payment_ref || alternate.payment_ref,
          confidence_score: Math.min(primary.confidence_score, alternate.confidence_score) };
        if (primary.paid_at) return primary;
      }
    } else {
      const image = sharp(bytes, { failOn: "error", limitInputPixels: 25_000_000 });
      const { width, height } = await image.metadata();
      if (!width || !height) return primary;
      const top = Math.floor(height * 2 / 3);
      const footer = await image.extract({ left: 0, top, width, height: height - top })
        .resize({ width: Math.min(1600, width * 3) }).grayscale().normalize().png().toBuffer();
      await worker.setParameters({ tessedit_pageseg_mode: "6" });
      const { data: retry = {} } = await worker.recognize(footer);
      alternate = normalizeOcrText(retry.text, retry.confidence);
      if (conflicts(primary, alternate)) return primary;
      if (alternate.amount_thb === primary.amount_thb && alternate.paid_at) {
        return { ...primary, paid_at: alternate.paid_at,
          confidence_score: Math.min(primary.confidence_score, alternate.confidence_score) };
      }
    }
    return await readUpperReceipt(worker, bytes, primary, alternate);
  } catch {
    return primary;
  }
}

export function normalizedResponse(result) {
  return { result: { ...EMPTY_RESULT, ...(result || {}), confidence_score: clamp(result?.confidence_score) } };
}
