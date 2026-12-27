// Presentation only, scoped to the existing authenticated Job Board.
export const JOB_BOARD_READABLE_CSS = `
html body #mmd-job-board-workspace#mmd-job-board-workspace{--jb-ink:#26201c;--jb-muted:#655a50;--jb-accent:#8f2636;--text:#26201c;--muted:#655a50;--gold:#8f2636;--gold2:#8f2636;--line:#ded4c4;--line2:#cfc3b3;background:#faf6ed;color:var(--jb-ink)!important;padding:12px;min-height:100vh}
html body #mmd-job-board-workspace#mmd-job-board-workspace .mmdop__topbar{background:#faf6ed!important;border-color:#ded4c4!important;box-shadow:none!important;border-radius:12px;padding:10px 12px;gap:12px}
html body #mmd-job-board-workspace#mmd-job-board-workspace .mmdop__logo{border-color:#ded4c4;background:#fffdf7}
html body #mmd-job-board-workspace#mmd-job-board-workspace .mmdop__brand small{color:#655a50}
html body #mmd-job-board-workspace#mmd-job-board-workspace .mmdop__ghost{width:auto!important;flex:0 0 auto;min-height:42px!important;padding:8px 12px!important;font-size:13px!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace .mmdop__shell{max-width:960px}
html body #mmd-job-board-workspace#mmd-job-board-workspace :is(.hero,.card,#jb-review){background:#fffdf7!important;color:var(--jb-ink)!important;border:1px solid #ded4c4!important;border-radius:16px!important;box-shadow:none!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace .hero{padding:18px 20px!important;border-top:3px solid var(--jb-accent)!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace .hero h1{font-size:clamp(28px,4vw,36px)!important;line-height:1.2!important;letter-spacing:-.025em!important;margin:5px 0!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace :is(.kicker,.label,.field span,.step){color:#655a50!important;-webkit-text-fill-color:#655a50!important;font-size:13px!important;font-weight:600!important;letter-spacing:0!important;line-height:1.5!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace :is(p,.hint){color:var(--jb-muted)!important;-webkit-text-fill-color:var(--jb-muted)!important;font-size:14px!important;line-height:1.6!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace .steps{grid-template-columns:repeat(4,minmax(0,1fr))!important;gap:6px!important;margin-top:16px!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace .step{background:#f5eee3!important;border:1px solid #ded4c4!important;padding:8px 4px!important;border-radius:8px!important;text-transform:none!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace :is(.card,#jb-review){padding:20px!important;margin-top:12px!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace :is(.card h2,#jb-review h2){font-size:22px!important;line-height:1.4!important;margin:4px 0 16px!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace .form{grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:14px 12px!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace :where(.input,.textarea,select,#jb-review input){background:#fffdf7!important;color:var(--jb-ink)!important;-webkit-text-fill-color:var(--jb-ink)!important;border:1px solid #cfc3b3!important;border-radius:10px!important;font-size:16px!important;line-height:1.6!important;min-height:46px!important;padding:9px 11px!important;width:100%!important;min-width:0!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace textarea[name="board_text"]{min-height:132px!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace :is(input,textarea)::placeholder{color:#7a6d60!important;-webkit-text-fill-color:#7a6d60!important;opacity:1!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace :where(.btn,.mmdop__ghost,#jb-review button,#jb-review figure a){display:inline-flex!important;align-items:center!important;justify-content:center!important;min-height:46px!important;padding:10px 16px!important;border:1px solid #cfc3b3!important;border-radius:10px!important;background:#f5eee3!important;color:#4c3b32!important;-webkit-text-fill-color:#4c3b32!important;font-size:15px!important;font-weight:600!important;line-height:1.5!important;letter-spacing:0!important;cursor:pointer;text-align:center!important;white-space:normal!important;text-decoration:none!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace :is(#job-board-publish,#jb-search button){background:#8f2636!important;color:#fff!important;-webkit-text-fill-color:#fff!important;border-color:#8f2636!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace :is(.btn,#jb-review button,#jb-review figure a):hover{filter:brightness(.94)}
html body #mmd-job-board-workspace#mmd-job-board-workspace :is(button,a,input,textarea,select):focus-visible{outline:3px solid #8f2636!important;outline-offset:3px!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace :is(button,.btn):disabled{background:#eee8df!important;color:#756c62!important;-webkit-text-fill-color:#756c62!important;border-color:#d8cebf!important;cursor:not-allowed;filter:none}
html body #mmd-job-board-workspace#mmd-job-board-workspace input[type="checkbox"]{accent-color:#8f2636;width:20px!important;height:20px;flex-shrink:0}
html body #mmd-job-board-workspace#mmd-job-board-workspace .status{background:#f5eee3!important;color:#655a50!important;-webkit-text-fill-color:#655a50!important;border-color:#ded4c4!important;font-size:15px!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace .status.good{background:#eaf5ef!important;color:#235d40!important;-webkit-text-fill-color:#235d40!important;border-color:#96bba5!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace .status.bad{background:#fff0ed!important;color:#983327!important;-webkit-text-fill-color:#983327!important;border-color:#d3a29a!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review article{border:1px solid #ded4c4!important;border-radius:12px;padding:18px!important;margin-top:16px;background:#faf6ed!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review h3{font-size:21px;line-height:1.5;overflow-wrap:anywhere}
html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review .jb-media{grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:16px}
html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review figure{background:#fffdf7;border:1px solid #ded4c4;border-radius:12px;padding:10px;overflow:hidden}
html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review :is(img,video){border-radius:6px;background:#eee7db!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review figcaption{padding:8px 0;color:#4c3b32!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review figure a{width:100%;font-size:14px!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace .jb-navigation{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:12px}
html body #mmd-job-board-workspace#mmd-job-board-workspace .jb-compose{margin-top:12px;border:1px solid #ded4c4;border-radius:16px;background:#fffdf7;overflow:hidden}
html body #mmd-job-board-workspace#mmd-job-board-workspace .jb-compose>summary{padding:16px 20px;min-height:58px;cursor:pointer;color:var(--jb-accent);font-size:17px;font-weight:600}
html body #mmd-job-board-workspace#mmd-job-board-workspace .jb-compose[open]>summary{border-bottom:1px solid #ded4c4}
html body #mmd-job-board-workspace#mmd-job-board-workspace .jb-compose>#job-board-form{border:0!important;margin:0!important;border-radius:0!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace .jb-navigation .btn{width:auto!important;flex:0 1 auto}
html body #mmd-job-board-workspace#mmd-job-board-workspace .jb-navigation .btn.soft{color:var(--jb-accent)!important;-webkit-text-fill-color:var(--jb-accent)!important;border-color:#c89da3!important;background:#fff5f3!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace .jb-text-link{font-size:13px;color:var(--jb-muted);min-height:44px;display:inline-flex;align-items:center;padding:4px 8px}
html body #mmd-job-board-workspace#mmd-job-board-workspace .jb-section-heading .label{color:var(--jb-accent)!important;-webkit-text-fill-color:var(--jb-accent)!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace .jb-publish-options{display:grid;gap:12px;margin-top:16px;font-size:13px;line-height:1.5;color:var(--jb-muted)}
html body #mmd-job-board-workspace#mmd-job-board-workspace .field{min-width:0}
html body #mmd-job-board-workspace#mmd-job-board-workspace .textarea{min-height:90px!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace :is(.jb-title,.jb-compensation){grid-column:1/-1}
html body #mmd-job-board-workspace#mmd-job-board-workspace [hidden]{display:none!important}
@media(max-width:600px){html body #mmd-job-board-workspace#mmd-job-board-workspace :is(.hero,.card,#jb-review){padding:16px!important}html body #mmd-job-board-workspace#mmd-job-board-workspace .steps{grid-template-columns:repeat(2,minmax(0,1fr))!important}html body #mmd-job-board-workspace#mmd-job-board-workspace .hero .btn{width:auto!important;flex:1}html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review{margin-bottom:16px!important}html body #mmd-job-board-workspace#mmd-job-board-workspace #jb-review article{padding:12px!important}}
html body #mmd-job-board-workspace#mmd-job-board-workspace .jb-extra{border:1px solid #ded4c4;border-radius:10px;padding:12px;background:#faf6ed}
html body #mmd-job-board-workspace#mmd-job-board-workspace .jb-extra summary{cursor:pointer;color:#4c3b32!important;font-size:15px;min-height:24px;line-height:1.6}
html body #mmd-job-board-workspace#mmd-job-board-workspace .jb-extra[open]>summary{margin-bottom:12px}
html body #mmd-job-board-workspace#mmd-job-board-workspace .jb-id-search{margin-top:12px}
@media(max-width:760px){
html body #mmd-job-board-workspace#mmd-job-board-workspace .hero .steps{display:none!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace .hero{padding:14px 16px!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace .hero h1{font-size:28px!important;margin:0 0 4px!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace .hero p{margin:4px 0 8px!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace #job-board-form>.label{display:none!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace .form{grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:12px 10px!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace .field{min-width:0}
html body #mmd-job-board-workspace#mmd-job-board-workspace .field span{font-size:13px!important;letter-spacing:0!important}
html body #mmd-job-board-workspace#mmd-job-board-workspace :is(.jb-title,.jb-compensation){grid-column:1/-1}
}
`;
