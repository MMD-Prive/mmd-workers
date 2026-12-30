import { lockedEntry } from './vfinal-entry-lock.mjs';
import { isMyMmdHomeLiffRequest } from '../../scripts/member-flush-profile-link/baseline/my-mmd-home-return.mjs';
import { renderLiffHomeReturnShell } from '../../scripts/member-flush-profile-link/baseline/liff-home-return-shell.mjs';

export function withVFinalEntry(app) {
  return {
    ...app,
    async fetch(request, env, ctx) {
      const entry = await lockedEntry(request, env, isMyMmdHomeLiffRequest, renderLiffHomeReturnShell);
      return entry ?? app.fetch(request, env, ctx);
    },
  };
}
