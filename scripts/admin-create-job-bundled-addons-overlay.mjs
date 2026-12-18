// Create Job: add-ons without a rate (#3721). Pure: importing it never contacts production.
// Replaces only the Create Job page template in the deployed admin module.
import assert from 'node:assert/strict';
import { digest, pageTemplate, readSource } from './admin-create-job-form-overlay.mjs';

// Live page = source b352fd5 (private deposit v2 release). New page = #3721 merge commit.
export const OLD_SOURCE = 'b352fd532a701fbc6bab99cb5b7c2089feef517e';
export const NEW_SOURCE = 'd2c292fe7911d03cbf56ac52331f601b8419414c';
export const OLD_PAGE_SHA256 = '56522de7c4d750868421cb774561574c20cf18441ce26244b9861eb7c2c6553c';
export const NEW_PAGE_SHA256 = '94c4e04a44a22a5bdcce2529ae2a4860061398cca1db7149ac71cce669088144';

export function overlay(code, read = readSource) {
  const before = pageTemplate(read(OLD_SOURCE));
  const after = pageTemplate(read(NEW_SOURCE));
  assert.equal(digest(before), OLD_PAGE_SHA256, 'reviewed old page changed');
  assert.equal(digest(after), NEW_PAGE_SHA256, 'reviewed new page changed');
  const start = code.indexOf(before);
  assert.ok(start >= 0 && code.indexOf(before, start + 1) === -1, 'deployed Create Job page differs from the reviewed source');
  const candidate = code.slice(0, start) + after + code.slice(start + before.length);
  assert.equal(candidate.slice(0, start) + before + candidate.slice(start + after.length), code, 'bytes outside the page changed');
  return candidate;
}

// The render check asks for its own source revision; answer with this release's page.
export const readSourceFor = () => readSource(NEW_SOURCE);
