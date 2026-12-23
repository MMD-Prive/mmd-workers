import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

export const environmentName = 'mmd-production-mutation';
export const adminWorkerSoloEnvironmentName = 'mmd-admin-worker-solo-mutation';
export const soloReviewer = { login: 'mmdprive', id: 216427112 };
export const secondReviewer = { login: 'ittchie', id: 59117682 };

// Per must always be a reviewer. The only other accepted list is Per plus the
// one named team account; either of them can then approve a release.
export function validReleaseReviewers(reviewers) {
  if (!Array.isArray(reviewers) || ![1, 2].includes(reviewers.length)) return false;
  const expected = reviewers.length === 1 ? [soloReviewer] : [soloReviewer, secondReviewer];
  return expected.every(person => reviewers.some(item => item?.type === 'User' &&
    item.reviewer?.login === person.login && item.reviewer?.id === person.id));
}

// This policy applies to every approved production environment: the reviewers
// are Per, or Per and the named team account, self-review is allowed, and administrator bypass remains disabled. Never mutate environment
// settings here; missing, forbidden, or ambiguous protection stops release.
export async function verifyProductionApproval(env, request = fetch) {
  assert.equal(env.GITHUB_EVENT_NAME, 'workflow_dispatch', 'manual dispatch required');
  assert.equal(env.GITHUB_REF, 'refs/heads/main', 'production must use main');
  assert.match(env.GITHUB_SHA || '', /^[a-f0-9]{40}$/, 'full run SHA required');
  assert.equal(env.APPROVED_SHA, env.GITHUB_SHA, 'approval must match the run SHA');
  assert.ok(env.APPROVAL_REF?.trim(), 'owner approval reference required');
  assert.match(env.GITHUB_REPOSITORY || '', /^[\w.-]+\/[\w.-]+$/, 'repository required');
  assert.ok(env.GH_TOKEN, 'GitHub protection-read token required');
  const targetEnvironment = env.PRODUCTION_ENVIRONMENT_NAME || environmentName;
  assert.ok([environmentName, adminWorkerSoloEnvironmentName].includes(targetEnvironment), 'unapproved production environment');
  const response = await request(
    `https://api.github.com/repos/${env.GITHUB_REPOSITORY}/environments/${targetEnvironment}`,
    { method: 'GET', headers: {
      Authorization: `Bearer ${env.GH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    } },
  );
  assert.equal(response.status, 200, 'cannot verify production environment protection');
  const protection = await response.json();
  assert.equal(protection.name, targetEnvironment, 'wrong environment');
  assert.equal(protection.can_admins_bypass, false, 'admin protection bypass must be disabled');
  const reviewers = protection.protection_rules?.filter(rule => rule.type === 'required_reviewers');
  assert.equal(reviewers?.length, 1, 'one required-reviewer rule must exist');
  assert.equal(reviewers[0].prevent_self_review, false, 'owner-only production policy must allow self-review');
  assert.ok(validReleaseReviewers(reviewers[0].reviewers), 'reviewers must be Per, or Per and the named team account');
  return { environment: targetEnvironment, approved_sha: env.GITHUB_SHA };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await verifyProductionApproval(process.env);
    console.log(`Protection verified for ${process.env.PRODUCTION_ENVIRONMENT_NAME || environmentName}.`);
  } catch (error) {
    console.error(`Production approval blocked: ${error.message}`);
    process.exitCode = 1;
  }
}
