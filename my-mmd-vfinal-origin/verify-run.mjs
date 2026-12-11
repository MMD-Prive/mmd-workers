import assert from 'node:assert/strict';

const [id, workflow, commit] = process.argv.slice(2);
assert.match(id, /^\d+$/);
assert.match(workflow, /^my-mmd-vfinal-origin-(build|staging)\.yml$/);
assert.match(commit, /^[a-f0-9]{40}$/);
const res = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/actions/runs/${id}`, {
  headers: {Authorization: `Bearer ${process.env.GH_TOKEN}`, Accept: 'application/vnd.github+json'},
});
assert.equal(res.status, 200);
const run = await res.json();
assert.equal(run.repository.full_name, process.env.GITHUB_REPOSITORY);
assert.equal(run.path.split('@')[0], '.github/workflows/' + workflow);
assert.equal(run.head_branch, 'main');
assert.equal(run.head_sha, commit);
assert.equal(run.event, 'workflow_dispatch');
assert.equal(run.status, 'completed');
assert.equal(run.conclusion, 'success');
