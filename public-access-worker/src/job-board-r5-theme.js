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
.r5-job-flow .mmd-ai-info{border-radius:20px;border-color:var(--line);background:var(--card)}
.r5-job-flow .mmd-ai-info>summary{color:var(--ink)}
.r5-job-flow .mmd-ai-copy p{font-size:14px;line-height:1.55}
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
