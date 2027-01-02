// Builds the self-contained script for the job confirmation page from the LINE job page's own design.
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { coverJobModel } from '../webflow/sigil/confirm/job-model-cover.mjs';
import { JOB_CSS, JOB_FONTS, PER_LINE, WALL_CSS } from '../shared/model-line-page.mjs';
import { SIGIL_LOGO } from '../shared/model-line-art.mjs';

const css = JOB_CSS.replace(/:root/g, '.job').replace(/html\{[^}]*\}/, '').replace(/(^|[}\n])body(?=[{.])/g, '$1.job').replace('@media(min-width:620px){body{', '@media(min-width:620px){.job{') + WALL_CSS
  + `#scope{white-space:pre-line}#time:not(.word){font-size:84px}#sub,#place,#pay{margin-top:8px}#wall{gap:8px;padding-top:16px;padding-bottom:46px}#way{margin-top:14px}#dock{padding-top:14px;gap:9px}#buttons button.go,.call.go{min-height:66px}#langs{display:flex;justify-content:center;gap:2px}#langs button{width:auto;min-height:40px;padding:0 9px;border:0;font-size:14px;font-weight:500;color:var(--soft)}#langs [aria-pressed=true]{color:var(--mark);font-weight:700}
#more{display:flex;justify-content:center;gap:10px;margin:-4px 0 -8px}#more a,#more button{width:auto;min-height:44px;padding:0 10px;border:0;font:500 16px/44px "Job Thai","Noto Sans Thai",sans-serif;color:var(--soft);text-decoration:underline;text-underline-offset:5px}
.call.go{min-height:66px;font-size:24px;background:var(--go);border-color:var(--go);color:var(--go-ink)}.first #per{order:1}.first #buttons{order:2}.first #more{order:3}.first #langs{order:4}`;
export const buildJobModelCover = () => `(${coverJobModel})(${JSON.stringify({ css, fonts: JOB_FONTS, logo: SIGIL_LOGO, perLine: PER_LINE })});\n`;
if (process.argv[1] === fileURLToPath(import.meta.url)) fs.writeFileSync(process.argv[2] || 'job-model-cover.js', buildJobModelCover());
