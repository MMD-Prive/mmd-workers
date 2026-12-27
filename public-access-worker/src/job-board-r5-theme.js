// Source-aligned visual primitives from the locked MY MODEL r5 Fold:
// r5/worker/fold-layout.mjs, r5/worker/assets/r5-home.css, r5-worker.css.
// Only job detail + the existing short application are themed. Auth, routes,
// data and original MY MODEL presentation are not touched.
export const R5_JOB_BOARD_THEME = String.raw`
.mmd-curated-job-board.r5-job-flow{
  --paper:#f6f3ed;--card:#fcfaf5;--ink:#221e1d;--muted:#67544c;
  --line:#d6cfc3;--brown:#98162b;--soft:#f3e8df;
  font-family:"LINE Seed Sans TH","Noto Sans Thai","Noto Sans SC",system-ui,sans-serif;
  font-size:15px;line-height:1.5;
}
.mmd-curated-job-board.r5-job-flow.is-private{
  --paper:#101315;--card:#201d19;--ink:#f1ede4;--muted:#cebea4;
  --line:#443f37;--brown:#dfc08b;--soft:#2b251d;
}
.r5-job-flow .job-detail-layout,.r5-job-flow .detail.jd-short{max-width:100%}
.r5-job-flow .job-detail-layout>.detail,.r5-job-flow .detail.jd-short{
  background:var(--card);border:1px solid var(--line);border-radius:20px;
  box-shadow:0 9px 28px #2c100b0b;padding:16px;line-height:1.5;
}
.r5-job-flow .job-detail-layout>.detail h1,.r5-job-flow .detail.jd-short h1{
  font-size:clamp(23px,5.2vw,30px);line-height:1.26;letter-spacing:-.035em;margin:8px 0 10px;
}
.r5-job-flow .job-detail-layout>.detail p{font-size:14px;line-height:1.55;margin:8px 0}
.r5-job-flow .detail dl{grid-template-columns:1fr 1fr;background:var(--soft);border-radius:13px;margin:14px 0}
.r5-job-flow .detail dl div{background:transparent;padding:10px 12px}
.r5-job-flow .detail dt{font-size:12px}
.r5-job-flow .detail dd{font-size:14px;line-height:1.4}
.r5-job-flow .r5-job-path{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:10px 0 12px}
.r5-job-flow .r5-job-path span{font-size:11px;line-height:1.35;border-radius:40px;border:1px solid var(--line);background:var(--soft);color:var(--ink);padding:6px 9px}
.r5-job-flow .r5-job-path span:first-child{color:var(--brown);font-weight:700}
.r5-job-flow .r5-brief{margin:12px 0;border-radius:13px;background:var(--soft);border:1px solid var(--line);overflow:hidden}
.r5-job-flow .r5-brief summary{cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:8px;min-height:44px;color:var(--ink);font-size:14px;font-weight:600;padding:11px 13px;list-style:none}
.r5-job-flow .r5-brief summary::-webkit-details-marker{display:none}
.r5-job-flow .r5-brief summary span{font-size:20px;font-weight:400;color:var(--brown)}
.r5-job-flow .r5-brief[open] summary span{transform:rotate(45deg)}
.r5-job-flow .r5-brief .r5-panel{padding:2px 13px 14px;border-top:1px solid var(--line)}
.r5-job-flow .r5-brief .r5-panel p{font-size:14px;margin-top:10px;white-space:pre-line}
.r5-job-flow .r5-job-action{display:grid;gap:4px;margin-top:8px}
.r5-job-flow .r5-job-action .primary{margin-top:0;min-height:48px;width:100%;font-size:15px;border-radius:11px}
.r5-job-flow .r5-job-action small{font-size:12px;color:var(--muted)}
.r5-job-flow .r5-inline-interest{min-width:0}
.r5-job-flow .r5-inline-interest>summary{display:flex;align-items:center;justify-content:center;cursor:pointer;list-style:none;background:var(--brown);color:var(--card);padding:12px 16px}
.r5-job-flow .r5-inline-interest>summary::-webkit-details-marker{display:none}
.r5-job-flow .r5-inline-interest>summary:focus-visible{outline:3px solid var(--brown);outline-offset:3px}
.r5-job-flow .r5-inline-interest[open]>summary{border-radius:11px 11px 0 0}
.r5-job-flow .jd-inline-receipt{border:1px solid var(--line);border-radius:13px;padding:14px;background:var(--soft)}
.r5-job-flow .jd-inline-receipt h2{font-size:20px;color:var(--ink);line-height:1.4;margin:8px 0}
.r5-job-flow .mmd-ai-info{border-radius:20px 20px 0 0;border-color:var(--line);border-bottom:0;background:var(--card)}
.r5-job-flow .mmd-ai-info>summary{color:var(--ink)}
.r5-job-flow .mmd-ai-copy p{font-size:14px;line-height:1.55}
.r5-job-flow .mmd-ai-contact-bar{position:relative;display:grid;grid-template-columns:34px minmax(0,1fr) 20px;align-items:center;gap:10px;width:100%;min-height:56px;padding:16px;border:1px solid var(--brown);border-radius:0 0 20px 20px;background:var(--brown);color:var(--card);font:inherit;font-size:13px;line-height:1.55;text-align:left;cursor:pointer}
.r5-job-flow .mmd-ai-contact-bar::before{content:"";position:absolute;top:5px;left:16px;right:16px;height:1px;background:linear-gradient(90deg,transparent,var(--soft),transparent);opacity:.45;pointer-events:none}
.r5-job-flow .mmd-ai-contact-bar:focus-visible{outline:3px solid var(--brown);outline-offset:3px}
.r5-job-flow .mmd-ai-contact-star{box-sizing:border-box;display:grid;place-items:center;width:34px;height:34px;border:1px solid var(--soft);border-radius:50%;color:var(--soft);pointer-events:none}
.r5-job-flow .mmd-ai-contact-star svg{display:block}
.r5-job-flow .mmd-ai-contact-bar [data-direct-contact-label]{min-width:0;overflow-wrap:anywhere}
.r5-job-flow .mmd-ai-contact-bar .contact-label-lead{display:block;font-size:12px;line-height:1.5;color:var(--soft)}
.r5-job-flow .mmd-ai-contact-bar .contact-label-detail{display:block;margin-top:3px;font-weight:600}
.r5-job-flow .mmd-ai-contact-bar .contact-symbol{flex:0 0 20px;text-align:center;font-size:22px;line-height:1}
.r5-job-flow .direct-contact-dialog{box-sizing:border-box;width:min(560px,calc(100vw - 24px));max-width:100%;max-height:calc(100vh - 32px);max-height:calc(100dvh - 32px);margin:auto;padding:0;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;border:1px solid var(--line);border-radius:20px;background:var(--card);color:var(--ink);font:inherit;box-shadow:0 22px 64px #221e1d33}
.r5-job-flow .direct-contact-dialog::backdrop{background:#221e1d99}
.r5-job-flow .direct-contact-dialog .contact-dialog-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 12px 10px 18px;border-bottom:1px solid var(--line)}
.r5-job-flow .direct-contact-dialog h2{min-width:0;margin:0;color:var(--ink);font-size:19px;line-height:1.45}
.r5-job-flow .direct-contact-dialog .contact-dialog-close{flex:0 0 44px;width:44px;min-height:44px;border:1px solid var(--line);border-radius:10px;background:var(--card);color:var(--ink);font:inherit;font-size:24px;cursor:pointer}
.r5-job-flow .direct-contact-dialog .contact-panel{padding:12px 18px 18px;animation:none}
.r5-job-flow .direct-contact-dialog .contact-panel>p{font-size:14px;line-height:1.6;margin:8px 0}
.r5-job-flow .direct-contact-dialog form>label:not(.contact-upload){display:grid;gap:6px;margin:12px 0;color:var(--ink);font-size:14px;line-height:1.5}
.r5-job-flow .direct-contact-dialog :is(input:not([type=file]),textarea){box-sizing:border-box;width:100%;max-width:100%;min-width:0;min-height:44px;border:1px solid var(--line);border-radius:10px;padding:10px 11px;background:var(--card);color:var(--ink);font:inherit;font-size:16px}
.r5-job-flow .direct-contact-dialog textarea{resize:vertical}
.r5-job-flow .direct-contact-dialog .contact-send{border-color:var(--brown);background:var(--brown);color:var(--card);min-height:48px}
.r5-job-flow .detail.jd-short{width:min(100%,680px);margin-inline:auto}
.r5-job-flow .detail.jd-short .fields{gap:10px}
.r5-job-flow .detail.jd-short :is(input,select,textarea){font-family:inherit;min-height:44px}
.r5-job-flow .detail.jd-short .primary{min-height:48px}
@media(max-width:599px){
  .r5-job-flow .mmd-curated-job-board main,.r5-job-flow main{width:min(100% - 24px,430px);padding:13px 0 32px}
  .r5-job-flow .job-detail-layout{gap:10px}
  .r5-job-flow .job-detail-layout>.detail,.r5-job-flow .detail.jd-short{padding:14px}
  .r5-job-flow .r5-job-path{gap:4px}
  .r5-job-flow .r5-job-path span{padding:5px 8px;font-size:10px}
}
@media(min-width:900px){
  .r5-job-flow .job-detail-layout{grid-template-columns:minmax(0,1fr) 300px;gap:22px;max-width:none}
  .r5-job-flow .job-detail-layout>.detail{padding:22px}
}
`;
