// Source-tree shim only; not part of artifact.json, never deployed. The deployed Worker keeps
// these modules at isolated-qa-staging-worker/<name>, so gateway.mjs and entry3250.mjs import that
// path. This lets the same bytes resolve when local tests import gateway.mjs from the source tree.
export * from '../real-member-link-capture.mjs';
