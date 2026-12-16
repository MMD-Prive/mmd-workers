// Standalone participant-scoped presentation on the existing selection route.
// No member session, account selector or third-party script is loaded here.
export const CURATED_BANGKOK_EVENING_IMAGE = "https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6abe018f9cd0657b75e96242_Bangkok%2027.webp";
// Owner-approved artwork for the authenticated participant role.
export const CURATED_PRESENT_HERO = "https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6b2106757e7c500f1a6d0ff1_MMD%20Present.webp";
export const CURATED_SELECTION_HERO = "https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6b2106758cf83d2413bf5c7d_MMD%20Your%20selection.webp";
// keepNames builds add this helper inside mount.toString(). Keep its browser
// definition as literal source so bundling cannot hoist it into Worker scope.
const BROWSER_HELPERS = 'const __name=(fn,name)=>Object.defineProperty(fn,"name",{value:name,configurable:true});';
export function curatedPresentationPage(nonce, logo) {
  const attribute = value => String(value).replace(/[&"<>]/g, c => ({'&':'&amp;','"':'&quot;','<':'&lt;','>':'&gt;'}[c]));
  const scriptLogo = JSON.stringify(String(logo)).replace(/</g, '\\u003c');
  const scriptBangkok = JSON.stringify(CURATED_BANGKOK_EVENING_IMAGE).replace(/</g, '\\u003c');
  const scriptHeroes = JSON.stringify({primary: CURATED_PRESENT_HERO, participant: CURATED_SELECTION_HERO}).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="th" data-mmd-presentation="standalone">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow,noarchive">
<meta name="referrer" content="no-referrer">
<meta name="theme-color" content="#30251f">
<title>Curated Selection · MMD Privé</title>
<style nonce="${attribute(nonce)}">
@font-face{font-family:Anuphan;src:url("https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6ab03af83c714e7ca09d4d5f_Anuphan-Regular.ttf") format("truetype");font-weight:400;font-style:normal;font-display:swap}
@font-face{font-family:Anuphan;src:url("https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6ab03af8bae381fe8af7b3fd_Anuphan-SemiBold.ttf") format("truetype");font-weight:600;font-style:normal;font-display:swap}
:root{color-scheme:light;--ink:#382a21;--muted:#746459;--paper:#f4efe6;--card:#fffdf8;--line:#d7ccbd;--gold:#f5e2b5;--brown:#704b30;--soft:#ece3d5;--green:#365c46;font-family:Anuphan,Tahoma,"Noto Sans Thai",sans-serif;font-synthesis:none}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font-size:16px;line-height:1.65}button,input,textarea{font:inherit}button,a,input,textarea,summary{-webkit-tap-highlight-color:transparent}button{min-height:46px;cursor:pointer;border:1px solid var(--line);border-radius:10px;padding:10px 14px;background:var(--card);color:var(--ink)}button:disabled{cursor:default;opacity:.55}button:focus-visible,a:focus-visible,input:focus-visible,textarea:focus-visible,summary:focus-visible{outline:3px solid #9a6f28;outline-offset:3px}[hidden]{display:none!important}p{margin:8px 0}h1,h2,h3{line-height:1.4;font-weight:600;overflow-wrap:anywhere}h1{font-size:clamp(26px,5vw,38px);margin:6px 0 10px}h2{font-size:21px;margin:0}h3{font-size:19px;margin:0}a{color:var(--brown)}.wrap{width:min(100% - 32px,960px);margin:auto}.top{background:#30251f;padding-top:env(safe-area-inset-top);color:var(--gold)}.top-row{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:68px}.top img{width:118px;height:44px;object-fit:contain}.top span{font-size:10px;letter-spacing:.13em;max-width:100px;text-align:right;line-height:1.5}main{padding:22px 0 calc(120px + env(safe-area-inset-bottom))}.kicker{font-size:11px;letter-spacing:.12em;color:var(--brown);font-weight:600}.muted{color:var(--muted);font-size:14px}.person{display:inline-block;padding:5px 11px;border-radius:8px;background:var(--soft);font-size:15px;overflow-wrap:anywhere;max-width:100%}.brief{margin:18px 0 22px;border:1px solid var(--line);border-radius:14px;background:var(--card);padding:2px 16px 12px}.brief summary{min-height:48px;cursor:pointer;font-size:16px;font-weight:600;padding:10px 0}.brief-copy{white-space:pre-wrap;overflow-wrap:anywhere;font-size:16px}.personal{border-top:1px solid var(--line);margin-top:14px;padding-top:12px}.personal strong{font-size:14px}.personal p{margin:4px 0 0}.section-heading{display:flex;gap:14px;justify-content:space-between;align-items:center;margin:20px 0 12px}.section-heading .muted{margin:0;flex-shrink:0}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.card{min-width:0;border:1px solid var(--line);border-radius:14px;overflow:hidden;background:var(--card)}.card.selected{border-color:var(--brown);box-shadow:0 0 0 1px var(--brown)}.photo-open{display:block;position:relative;width:100%;padding:0;border:0;border-radius:0;aspect-ratio:3/4;overflow:hidden;background:#e4d9ca}.photo-open:focus-visible{outline-offset:-4px}.photo-open img,.gallery img{display:block;width:100%;height:100%;object-fit:contain}.photo-placeholder{position:absolute;inset:0;display:grid;place-content:center;padding:12px;text-align:center;color:#614a34;font-size:13px}.photo-count{position:absolute;bottom:9px;right:9px;padding:2px 7px;font-size:11px;background:var(--card);border-radius:5px;pointer-events:none}.card-body{padding:12px}.metrics{min-height:22px;font-size:13px;line-height:1.6;color:var(--muted);margin:5px 0 10px}.choose{width:100%;font-size:14px;font-weight:600;padding:8px 7px;background:var(--soft);border-color:transparent}.card.selected .choose,.primary{background:var(--ink);color:var(--gold);border-color:var(--ink)}.primary{font-weight:600}.section-note{font-size:13px;color:var(--muted);margin:12px 0 0}.answers{margin-top:26px;padding-top:23px;border-top:1px solid var(--line);scroll-margin-top:16px}.answer-title{display:flex;align-items:center;justify-content:space-between;gap:12px}.answer-title button{padding:7px 12px;font-size:14px}.ranked{list-style:none;margin:12px 0;padding:0}.ranked li{display:grid;grid-template-columns:26px minmax(0,1fr) auto;align-items:center;gap:8px;padding:10px 0;border-bottom:1px solid var(--line)}.rank{font-size:17px;font-weight:600;color:var(--brown)}.rank-name{overflow-wrap:anywhere;font-weight:600}.rank-actions{display:flex;gap:2px}.rank-actions button{width:44px;min-width:44px;min-height:44px;padding:6px;font-size:20px;background:transparent;border-color:transparent}.empty-choice{font-size:15px;color:var(--muted);padding:10px 0}.no-match{display:flex;gap:11px;align-items:flex-start;padding:13px 0;font-size:16px;cursor:pointer}.no-match input{width:21px;height:21px;flex-shrink:0;margin:3px 0 0;accent-color:var(--brown)}.field-label{display:block;font-size:15px;font-weight:600;margin:11px 0 6px}textarea{display:block;width:100%;min-height:108px;resize:vertical;border:1px solid #cbbdad;border-radius:11px;padding:12px;background:var(--card);color:var(--ink);font-size:16px;line-height:1.6}textarea:disabled{opacity:1;color:var(--ink)}.form-actions{display:flex;gap:10px;margin-top:14px}.form-actions button{flex:1;font-size:15px}.status{margin:13px 0 0;padding:11px 13px;border-radius:10px;background:var(--soft);color:#614a34;font-size:14px;overflow-wrap:anywhere}.status[data-kind=success]{background:#e8eee8;color:#2c5038}.status[data-kind=error]{background:#f4e5dd;color:#822f22}.status:empty{display:none}.conflict{margin:14px 0;padding:15px;border:1px solid #cbbdad;border-radius:12px;background:var(--card)}.conflict h3{font-size:17px}.conflict p{font-size:14px}.conflict pre{font:14px/1.7 Anuphan,Tahoma,sans-serif;white-space:pre-wrap;overflow-wrap:anywhere;margin:10px 0;padding:12px;background:var(--soft);border-radius:9px}.conflict-actions{display:flex;flex-wrap:wrap;gap:8px}.conflict-actions button{font-size:14px}.sticky{position:fixed;inset:auto 0 0;z-index:5;border-top:1px solid var(--line);background:var(--card);padding:11px 0 calc(11px + env(safe-area-inset-bottom))}.sticky-inner{display:flex;align-items:center;gap:16px;max-width:700px}.sticky-meta{min-width:0;flex:1}.sticky-meta strong{display:block;font-size:15px}.sticky-meta small{display:block;color:var(--muted);font-size:12px}.sticky button{font-size:14px;flex-shrink:0}.gate{max-width:520px;margin:25px auto;padding:24px 20px;border:1px solid var(--line);border-radius:16px;background:var(--card)}.gate h1{font-size:25px}.gate p{font-size:15px}.gate button{margin-top:12px}.footer{border-top:1px solid var(--line);margin-top:24px;padding-top:14px;font-size:13px;color:var(--muted)}dialog{border:0;border-radius:18px;padding:0;background:var(--card);color:var(--ink);width:calc(100% - 28px);max-width:640px;max-height:90dvh}dialog::backdrop{background:#231a15b8}.dialog-head{display:flex;align-items:center;justify-content:space-between;gap:14px;position:sticky;top:0;z-index:1;padding:12px 16px;background:var(--card);border-bottom:1px solid var(--line)}.dialog-head h2{font-size:20px}.dialog-head button{width:44px;padding:4px;font-size:23px;border-color:transparent}.gallery{display:grid;gap:12px;padding:14px}.gallery-photo{position:relative;aspect-ratio:3/4;background:#e4d9ca;border-radius:9px;overflow:hidden}.gallery-caption{margin:0;padding:0 16px 16px;font-size:13px;color:var(--muted)}
@media(min-width:700px){.wrap{width:min(100% - 48px,960px)}.grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:18px}.card-body{padding:16px}.card h3{font-size:21px}.answers{max-width:700px;margin-left:auto;margin-right:auto}.brief{padding-left:20px;padding-right:20px}.metrics{font-size:14px}}
@media(max-width:350px){.grid{gap:9px}.card-body{padding:10px}.card h3{font-size:17px}.choose{font-size:13px}.top span{font-size:9px}.form-actions{gap:8px}.form-actions button{padding:10px}.ranked li{gap:5px}.rank-actions{gap:0}}
.payment-panel{max-width:700px;margin:24px auto 0;padding:20px;border:1px solid var(--line);border-radius:15px;background:var(--card)}.payment-panel h2{margin:2px 0 10px}.payment-panel .payment-copy{font-size:15px;color:var(--muted)}.payment-values{margin:15px 0;border-top:1px solid var(--line)}.payment-values>div{display:flex;align-items:baseline;justify-content:space-between;gap:16px;padding:11px 0;border-bottom:1px solid var(--line)}.payment-values dt{font-size:14px;color:var(--muted)}.payment-values dd{margin:0;font-size:17px;font-weight:600;text-align:right;overflow-wrap:anywhere}.payment-values .payment-total dd{font-size:24px}.payment-values .payment-current dd{color:var(--brown)}.payment-actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:15px}.payment-actions button{flex:1;font-size:14px}.payment-recovery{display:inline-flex;align-items:center;min-height:44px;margin-top:10px;text-underline-offset:4px;font-size:15px}.selection-locked{margin:14px 0;padding:14px;border:1px solid var(--line);border-radius:12px;background:var(--card)}.selection-locked p{font-size:14px}.selection-locked button{font-size:14px;margin-top:8px}.selection-locked a{display:inline-flex;align-items:center;min-height:44px;font-size:14px}.payment-panel [data-kind=error]{color:#822f22}@media(max-width:350px){.payment-panel{padding:16px}.payment-values>div{gap:12px}.payment-values dd{font-size:16px}.payment-actions{flex-direction:column}}
.final-actions{margin-top:16px;padding-top:15px;border-top:1px solid var(--line)}.final-actions>button{width:100%;font-size:15px}.final-actions p{font-size:14px}.final-confirm-body{padding:16px}.final-confirm-body p{font-size:15px;white-space:pre-wrap;overflow-wrap:anywhere}.final-confirm-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:18px}.final-confirm-actions button{flex:1;min-width:140px;font-size:14px}
:root{--accent:#8f2636;--brown:#8f2636;--line:#dfcfc4}.top{background:linear-gradient(110deg,#30251f 28%,#762936)}body{background-image:radial-gradient(ellipse at 100% 12%,#8f263608,transparent 52%)}main{padding-top:18px}h1{font-size:28px;margin:4px 0 10px}.person{background:transparent;padding:0;font-size:12px;color:var(--muted)}.role-note{font-size:12px;color:var(--muted);margin:3px 0 14px}.timing{position:relative;margin:12px 0 0;padding:13px 14px;border:1px solid var(--line);border-radius:12px;background:var(--card)}.timing:before{content:"";position:absolute;left:14px;top:-1px;width:40px;border-top:2px solid var(--accent)}.timing>div+div{border-top:1px solid var(--line);margin-top:10px;padding-top:9px}.timing dt{font-size:11px;color:var(--muted)}.timing dd{margin:2px 0 0;font-size:14px;font-weight:600;overflow-wrap:anywhere}.timing .deadline-value{font-size:12px;font-weight:400}.brief{margin:12px 0 16px;padding:0 14px}.brief summary{font-size:13px;font-weight:400;min-height:44px;display:flex;justify-content:space-between;align-items:center;list-style:none}.brief summary:after{content:"+";font-size:18px;color:var(--accent)}.brief[open] summary:after{content:"−"}.brief summary::-webkit-details-marker{display:none}.brief-copy{font-size:14px}.brief[open]{padding-bottom:10px}.brief .muted{font-size:12px}.section-heading{margin:15px 0 3px}.section-heading h2{font-size:19px}.section-heading .muted{font-size:12px}#instructions{font-size:12px;margin:0 0 10px}.grid{gap:10px}.model-media{position:relative}.photo-open{aspect-ratio:4/5}.photo-open img{object-fit:cover}.interest-star{position:absolute;top:7px;right:7px;display:grid;place-items:center;min-width:44px;min-height:44px;padding:0;border-radius:50%;background:#fffdf8eb;border-color:#fffdf8;color:var(--accent);font-size:26px;line-height:1;box-shadow:0 2px 7px #382a2114}.interest-star[aria-pressed=true]{background:var(--accent);border-color:var(--accent);color:#fff7e8}.card-body{padding:10px}.card h3{font-size:17px}.metrics{font-size:11px;min-height:18px;margin:3px 0 8px}.choose{min-height:44px;font-size:12px}.card.selected{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent)}.card.selected .choose,.primary{background:var(--accent);border-color:var(--accent);color:#fff7e8}.section-note{font-size:11px;margin:10px 0 0}.answers{margin-top:20px;padding-top:18px}.answers h2{font-size:20px}.answers .muted{font-size:12px}.answer-note{margin:10px 0}.answer-note summary{font-size:13px;min-height:44px;cursor:pointer;color:var(--muted)}.answer-note textarea{min-height:86px}.no-match{font-size:14px;padding:8px 0}.ranked{margin:8px 0}.ranked li{font-size:14px;padding:6px 0}.workflow{margin:16px 0 0;border:1px solid var(--line);border-radius:12px;background:var(--card);padding:0 14px}.workflow>summary{display:flex;justify-content:space-between;align-items:center;gap:10px;min-height:46px;font-size:13px;cursor:pointer;list-style:none}.workflow>summary::-webkit-details-marker{display:none}.workflow>summary:after{content:"+";font-size:18px;color:var(--accent)}.workflow[open]>summary:after{content:"−"}.workflow-body{padding-bottom:14px}.workflow p{font-size:12px;color:var(--muted);overflow-wrap:anywhere}.workflow-buttons{display:grid;gap:8px;margin-top:10px}.workflow-buttons button{font-size:13px}.workflow-count{font-size:11px;color:var(--muted);white-space:nowrap;margin-left:auto}.workflow-status{font-size:12px;color:var(--accent);margin:10px 0;overflow-wrap:anywhere}.review-needed,.deadline-closed{margin:12px 0;padding:10px 12px;border-left:2px solid var(--accent);background:#8f263608;color:var(--accent);font-size:13px}.request-form{padding:18px}.request-form h2{font-size:20px}.request-form p{font-size:13px;color:var(--muted)}.request-form label{font-size:13px;display:block;margin:12px 0 6px}.request-form textarea{min-height:96px}.request-form .form-actions button{font-size:13px}.request-form .status{min-height:0}.share-note{margin-top:12px}.share-note p{font-size:12px}.share-note summary{font-size:13px;min-height:44px;cursor:pointer}.footer{font-size:11px;line-height:1.7;margin-top:20px}.sticky{padding-top:9px;padding-bottom:calc(9px + env(safe-area-inset-bottom))}.sticky-meta strong{font-size:14px}.sticky-meta small{font-size:11px}.sticky-inner{gap:10px}.final-actions{margin-top:14px}.final-actions p{font-size:12px}.final-actions>button{font-size:14px}.payment-panel{padding:16px}.payment-panel h2{font-size:20px}.payment-panel .payment-copy{font-size:13px}
@media(max-width:350px){.wrap{width:calc(100% - 24px)}h1{font-size:25px}.top img{width:106px}.card-body{padding:9px}.card h3{font-size:16px}.metrics{font-size:10px}.choose{font-size:11px}.timing{padding:12px}.timing dd{font-size:13px}.timing .deadline-value{font-size:11px}.workflow-count{font-size:10px}.sticky button{font-size:12px;padding:10px 12px}}
@media(prefers-reduced-motion:no-preference){button{transition:background-color .16s ease,border-color .16s ease}.card{transition:border-color .16s ease,box-shadow .16s ease}}
.curated-intro{margin:3px 0 6px;color:var(--accent);font-size:17px;font-weight:600;line-height:1.55}.brand-signoff{max-width:700px;margin:20px auto 0;padding-top:18px;border-top:1px solid var(--line);text-align:center}.brand-signoff p{margin:0;color:var(--accent);font-size:13px;letter-spacing:.015em}.brand-signoff a{display:inline-flex;align-items:center;min-height:44px;font-size:12px;letter-spacing:.06em;text-decoration:none;text-underline-offset:4px}.brand-signoff a:hover{text-decoration:underline}
.respondent{margin:14px 0}.respondent label{font-size:13px}.respondent input[type=text]{display:block;width:100%;min-height:46px;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--card);color:var(--ink);font-size:16px}.respondent .muted{font-size:11px}.contact-note{margin:8px 0 0}.contact-note>summary{font-size:12px;min-height:44px;cursor:pointer;color:var(--muted)}.contact-permission{display:flex;gap:9px;align-items:flex-start;margin:10px 0;font-size:12px!important;line-height:1.6}.contact-permission input{width:18px;height:18px;margin:2px 0 0;flex-shrink:0;accent-color:var(--accent)}.contact-state{font-size:12px;color:var(--green)}.contact-remove{min-height:44px;font-size:12px;padding:7px 10px;background:transparent}.share-note{border-top:1px solid var(--line);padding-top:4px}.share-slots{display:grid;gap:8px;margin:10px 0}.share-slot{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:10px;padding:10px;border:1px solid var(--line);border-radius:10px;background:var(--card)}.share-slot strong{display:block;font-size:13px;overflow-wrap:anywhere}.share-slot small{font-size:11px;color:var(--muted);display:block}.share-slot button{font-size:12px;padding:8px 10px;max-width:145px}.share-ready{padding:12px;border-left:2px solid var(--accent);background:#8f263608}.share-ready p{overflow-wrap:anywhere}.share-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}.share-actions button{flex:1;font-size:12px;min-width:115px}.share-manual textarea{min-height:92px;font-size:12px;overflow-wrap:anywhere}.share-note .status{font-size:12px}.share-refresh,.share-retry{min-height:44px;font-size:12px;margin-top:8px}.share-deadline{color:var(--muted)}

#share-add input{display:block;width:100%;min-height:44px;padding:8px 10px;margin:6px 0 9px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--ink);font-size:16px}#share-add-submit{width:100%;font-size:13px}body{position:relative;isolation:isolate}.city-backdrop{position:absolute;z-index:-1;inset:68px 0 auto;height:680px;overflow:hidden;pointer-events:none}.city-backdrop img{width:100%;height:100%;object-fit:cover;object-position:center 44%;opacity:.2}.city-backdrop:after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,#f4efe62e,#f4efe6 92%),linear-gradient(90deg,#f4efe630,#f4efe6dc 28%,#f4efe6f0 72%,#f4efe630)}.city-backdrop:before{content:"";position:absolute;z-index:1;inset:28px 34px 70px;border:1px solid #8f26361c;border-radius:30px}.journey-progress{max-width:700px;margin:0 auto 17px}.journey-progress ol{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));list-style:none;padding:0;margin:0;gap:7px}.journey-progress li{min-width:0;padding:8px 2px;border-bottom:1px solid var(--line);color:var(--muted);font-size:11px;text-align:center;line-height:1.5}.journey-progress li[aria-current=step]{border-bottom:2px solid var(--accent);color:var(--accent);font-weight:600}.journey-step{max-width:760px;margin:auto;scroll-margin-top:16px}.journey-step h1:focus,.journey-step h2:focus{outline:0}.journey-step h1:focus-visible,.journey-step h2:focus-visible{outline:2px solid var(--accent);outline-offset:5px}.journey-step .answers{margin-top:0;padding-top:0;border-top:0}.intro-card{overflow:hidden;border:1px solid #d7bda5;border-radius:20px;background:var(--card)}.intro-art{aspect-ratio:1672/941;background:#30251f;overflow:hidden}.intro-art img{display:block;width:100%;height:100%;object-fit:contain}.intro-copy{padding:20px 22px 22px}.intro-copy h1{font-size:clamp(24px,5vw,32px);line-height:1.25;margin:0 0 8px;color:var(--ink);letter-spacing:.015em}.intro-card[data-role=participant] .intro-copy h1{color:var(--accent)}.intro-copy>p:not(.kicker){font-size:13px;color:var(--muted);max-width:430px;margin:7px 0}.intro-job{margin-top:17px;padding-top:13px;border-top:1px solid #8f26362b}.intro-job strong{display:block;font-size:15px;font-weight:600;overflow-wrap:anywhere}.intro-job p{font-size:12px;color:var(--muted);margin:4px 0 0}.selection-rules{margin:15px 0 0;padding:13px 15px;border-left:2px solid var(--accent);background:#fffdf8c9}.selection-rules h2{font-size:14px}.selection-rules ul{font-size:12px;color:var(--muted);line-height:1.7;margin:7px 0 0;padding-left:18px}.selection-rules li+li{margin-top:5px}#status,#workflow-retry{max-width:700px;margin-left:auto;margin-right:auto}#status:not(:empty){margin-top:0;margin-bottom:13px}#workflow-retry{margin-bottom:13px;font-size:13px}.sticky-inner #step-back{font-size:12px;min-height:44px;padding:8px 11px}.sticky-inner #review{min-height:44px;font-size:13px}.journey-step .section-heading{margin-top:0}.journey-step .share-note{margin:0 0 12px}.journey-step .payment-panel{margin-top:18px}.journey-step .brand-signoff{margin-top:16px}
@media(min-width:700px){.intro-copy{padding:26px 32px 30px}.city-backdrop img{opacity:.32}}
@media(max-width:350px){.journey-progress ol{gap:4px}.journey-progress li{font-size:10px} .intro-copy{padding:16px 18px 20px}.intro-copy h1{font-size:23px}.intro-copy>p:not(.kicker){font-size:12px}.intro-job strong{font-size:14px}.intro-job p{font-size:11px}.sticky-inner{gap:7px}.sticky-inner #review{font-size:12px;padding:9px 11px}.sticky-meta strong{font-size:12px}.sticky-meta small{font-size:10px}.city-backdrop:before{inset:25px 11px 80px;border-radius:18px}}
@media(prefers-reduced-motion:no-preference){.journey-step:not([hidden]){animation:journey-in .16s ease-out}@keyframes journey-in{from{opacity:.7;transform:translateY(3px)}to{opacity:1;transform:translateY(0)}}}
.model-message{margin:10px 0 12px;padding-top:9px;border-top:1px solid var(--line);font-size:14px;line-height:1.65}.model-message summary{cursor:pointer;font-weight:600}.model-message p{margin:9px 0 0}
#curated-offer{margin-top:24px;padding-top:20px;border-top:1px solid var(--line)}#curated-offer h2{margin:0}#curated-offer a{display:block;margin-top:18px;padding:14px 10px;border-radius:12px;text-align:center;font-weight:700;text-decoration:none}
.volume-filter:not([hidden]){display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin:10px 0 14px}.volume-filter button{font-size:12px;min-height:44px;padding:6px 3px;white-space:normal}.volume-filter button[aria-pressed="true"]{background:var(--accent);color:#fff;border-color:var(--accent)}#models [hidden]{display:none!important}
</style>
</head>
<body>
<header class="top"><div class="wrap top-row"><img id="brand-logo" width="118" height="44" alt="MMD Privé"><span>CURATED<br>SELECTION</span></div></header>
<div class="city-backdrop" aria-hidden="true"><img data-bangkok-art alt="" referrerpolicy="no-referrer" decoding="async"></div>
<main class="wrap">
  <section id="gate" class="gate"><p class="kicker">CURATED SELECTION</p><h1 id="gate-title">กำลังเปิด Presentation</h1><p id="gate-copy" role="status" aria-live="polite">กำลังตรวจลิงก์สำหรับคุณ…</p><button id="retry" type="button" hidden>ลองเปิดอีกครั้ง</button><div id="curated-offer" hidden><h2>MMD Curated</h2><p>โอกาสพิเศษครั้งหน้า ให้ MMD ช่วยคัดคนที่เข้ากับคุณ ทั้งมื้ออาหาร ทริป และงานสังสรรค์</p><strong>ค่าบริการเริ่มต้นปีละ 690 บาท</strong><a class="primary" rel="noreferrer" referrerpolicy="no-referrer" href="https://miniapp.line.me/2010862595-yT4DCEMc/?intent=status&amp;return_to=%2Fpay%2Fmembership%3Fpackage%3Dmmd_member">สนใจสมัครผ่าน LINE</a></div><noscript><p>เปิด JavaScript เพื่อดูโปรไฟล์และส่งคำตอบ</p></noscript></section>
  <div id="workspace" hidden>
    <nav class="journey-progress" aria-label="ขั้นตอนการเลือก"><ol><li data-journey-marker="0" aria-current="step">เริ่มต้น</li><li data-journey-marker="1">1 · รายละเอียด</li><li data-journey-marker="2">2 · เลือก</li><li data-journey-marker="3">3 · ส่งคำตอบ</li></ol></nav>
    <p id="status" class="status" role="status" aria-live="polite"></p><button id="workflow-retry" type="button" hidden>ตรวจและส่งคำขอเดิมอีกครั้ง</button>
    <p id="deadline-closed" class="deadline-closed" role="status" hidden></p><p id="review-needed" class="review-needed" hidden></p>
    <section id="journey-intro" class="journey-step" data-journey-step="0" aria-labelledby="intro-heading"><div class="intro-card"><div class="intro-art" aria-hidden="true"><img id="presentation-hero" alt="" width="1672" height="941" referrerpolicy="no-referrer" decoding="async" fetchpriority="high"></div><div class="intro-copy"><h1 id="intro-heading" tabindex="-1"></h1><p>ดูรายละเอียด แล้วค่อยเลือกคนที่สนใจในแบบของคุณ</p><div class="intro-job"><strong id="intro-job-title"></strong><p id="intro-job-time"></p></div></div></div></section>
    <section id="journey-details" class="journey-step" data-journey-step="1" aria-labelledby="heading" hidden>
    <p class="kicker">1 · รายละเอียดและกำหนดเวลา</p><h1 id="heading" tabindex="-1"></h1>
    <p class="person" id="participant-label"></p><p id="role-note" class="role-note"></p>
    <dl class="timing"><div><dt>วัน–เวลางาน</dt><dd id="job-schedule">รอยืนยันวันและเวลา</dd></div><div><dt>เพื่อนส่งตัวเลือกภายใน</dt><dd id="friend-deadline" class="deadline-value"></dd></div><div><dt>ลูกค้าส่งข้อสรุปกลับ MMD ภายใน</dt><dd id="customer-deadline" class="deadline-value"></dd></div></dl>
    <details class="brief"><summary>โจทย์และรายละเอียดงาน</summary><p id="brief-copy" class="brief-copy"></p><div id="personal-brief" class="personal" hidden><strong>สิ่งที่อยากได้สำหรับคุณ</strong><p id="personal-copy" class="brief-copy"></p></div><p class="muted" id="expires"></p></details>
    <section class="selection-rules" aria-labelledby="rules-heading"><h2 id="rules-heading">กติกาสั้น ๆ</h2><ul><li id="rules-selection"></li><li id="rules-role"></li><li>ความสนใจยังไม่ใช่การยืนยันคิว ราคา หรือการจอง</li></ul></section>
    </section>
    <section id="journey-choices" class="journey-step" data-journey-step="2" aria-labelledby="models-heading" hidden>
    <details id="share-guide" class="share-note" hidden><summary>สร้างลิงก์ / แชร์ให้เพื่อน</summary><p>เพิ่มเพื่อนใหม่หรือเลือกลิงก์เดิม แล้วแชร์หรือคัดลอกให้เพื่อนแต่ละคน</p><p id="share-deadline" class="share-deadline"></p><div id="share-slots" class="share-slots"></div><details id="share-add" class="contact-note" hidden><summary>+ เพิ่มเพื่อน</summary><label class="field-label" for="share-add-label">ชื่อเล่นเพื่อน (ไม่บังคับ)</label><input id="share-add-label" type="text" maxlength="60" autocomplete="off" placeholder="ไม่ระบุชื่อก็ได้"><button id="share-add-submit" class="primary" type="button">สร้างลิงก์ให้เพื่อน</button></details><p id="share-capacity" class="muted"></p><div id="share-ready" class="share-ready" hidden><p id="share-recipient"></p><div class="share-actions"><button id="share-native" class="primary" type="button">แชร์ให้เพื่อน</button><button id="share-copy" type="button">คัดลอกลิงก์</button></div><div id="share-manual" class="share-manual" hidden><label class="field-label" for="share-url">ลิงก์เฉพาะของเพื่อนคนนี้</label><textarea id="share-url" rows="3" readonly autocomplete="off" aria-describedby="share-manual-help"></textarea><p id="share-manual-help">แตะค้างที่ลิงก์แล้วเลือกคัดลอก เพื่อนใช้ลิงก์นี้ส่งคำตอบของตัวเอง</p></div></div><p id="share-status" class="status" role="status" aria-live="polite"></p><button id="share-refresh" class="share-refresh" type="button">ตรวจลิงก์เพื่อนอีกครั้ง</button><button id="share-retry" class="share-retry" type="button" hidden>ตรวจคำขอสร้างลิงก์เดิมอีกครั้ง</button></details>
    <div class="section-heading"><h2 id="models-heading" tabindex="-1">ตัวเลือกสำหรับคุณ</h2><p id="model-count" class="muted"></p></div>
    <p id="instructions" class="muted"></p><nav id="volume-filter" class="volume-filter" aria-label="เลือกชุด Presentation" hidden><button type="button" data-volume="all" aria-pressed="true">ทั้งหมด</button><button type="button" data-volume="2" aria-pressed="false">Vol. 2 · เพิ่มใหม่</button><button type="button" data-volume="1" aria-pressed="false">Vol. 1 · ชุดเดิม</button></nav><div id="models" class="grid"></div>
    <p class="section-note">แตะรูปเพื่อเปิดดูทั้งหมด · โปรไฟล์ผ่านการคัดเบื้องต้น ความพร้อมและรายละเอียดงานต้องยืนยันอีกครั้ง</p>
    </section>
    <section id="journey-review" class="journey-step" data-journey-step="3" aria-labelledby="answers-heading" hidden>
    <section id="answers" class="answers" aria-labelledby="answers-heading">
      <div class="answer-title"><h2 id="answers-heading" tabindex="-1">คำตอบของคุณ</h2><button id="edit" type="button" hidden>แก้ไขคำตอบ</button></div>
      <p id="answer-state" class="muted"></p><ol id="ranked" class="ranked" aria-label="อันดับที่สนใจ"></ol>
      <p id="empty-choice" class="empty-choice">ยังไม่ได้เลือกคนที่สนใจ</p>
      <label class="no-match"><input id="no-match" type="checkbox"><span>ยังไม่มีคนที่ตรงโจทย์</span></label>
      <details id="note-details" class="answer-note"><summary>ฝากความเห็นเพิ่มเติม</summary><label id="note-label" class="field-label" for="note">สิ่งที่อยากให้เราเช็กเพิ่มเติม (ถ้ามี)</label><textarea id="note" maxlength="1000" aria-describedby="note-help"></textarea><p id="note-help" class="muted">แจ้งความชอบหรือเงื่อนไขเพิ่มเติมได้ไม่เกิน 1,000 ตัวอักษร</p></details>
      <div id="respondent" class="respondent" hidden><label class="field-label" for="respondent-nickname">ชื่อเล่นของคุณ</label><input id="respondent-nickname" type="text" maxlength="60" autocomplete="nickname" aria-describedby="nickname-help"><p id="nickname-help" class="muted">ใส่ตอนส่งคำตอบ เพื่อให้รู้ว่าตัวเลือกนี้เป็นของใคร</p><details id="contact-details" class="contact-note"><summary>ฝากช่องทางติดต่อกับ MMD (ไม่บังคับ)</summary><label class="field-label" for="respondent-contact">LINE หรือเบอร์โทร</label><input id="respondent-contact" type="text" maxlength="160" autocomplete="off" aria-describedby="contact-help"><p id="contact-help" class="muted">ช่องทางติดต่อส่งให้ MMD เพื่อประสานงานนี้เท่านั้น ไม่ใช้เพื่อการตลาดหรือสมัครสมาชิก และไม่แสดงให้ผู้แชร์ลิงก์หรือเพื่อนคนอื่น</p><label class="contact-permission"><input id="contact-permission" type="checkbox"><span>ให้ MMD ใช้ช่องทางนี้ติดต่อเรื่องงานนี้ได้</span></label><p id="contact-state" class="contact-state" role="status" hidden></p><button id="contact-remove" class="contact-remove" type="button" hidden>ลบช่องทางที่ฝากไว้เมื่อบันทึกคำตอบ</button></details></div>
      <div id="conflict" class="conflict" hidden><h3>มีคำตอบใหม่จากลิงก์นี้</h3><p>ตัวเลือกที่คุณกำลังแก้ไขยังอยู่ ตรวจคำตอบล่าสุดก่อนส่งอีกครั้ง</p><button id="compare" type="button">เปรียบเทียบคำตอบล่าสุด</button><div id="comparison" hidden><pre id="latest-answer"></pre><div class="conflict-actions"><button id="use-latest" type="button">ใช้คำตอบล่าสุด</button><button id="keep-local" type="button">ใช้ที่เลือกในหน้านี้</button></div></div></div>
      <div id="selection-locked" class="selection-locked" hidden><p>งานนี้มีรายการชำระเงินหรือรับหลักฐานแล้ว ตัวเลือกที่แก้ไขยังไม่ได้บันทึก หากต้องการเปลี่ยนตัวเลือก ให้แจ้งผ่านหน้าติดตามงาน</p><a id="locked-recovery" rel="noreferrer" hidden>ติดตามงาน / แจ้งปัญหา</a><div><button id="locked-payment-retry" type="button">ตรวจลิงก์ติดตามงาน</button><button id="reload-locked-answer" type="button">ดูคำตอบที่ยืนยันไว้</button></div></div>
      <div id="save-actions" class="form-actions"><button id="draft" type="button">บันทึกร่าง</button><button id="submit" type="button" class="primary">ส่งคำตอบของฉัน</button></div>
      <p id="draft-note" class="muted" hidden>หากบันทึกเป็นร่าง คำตอบเดิมจะพักไว้จนกว่าคุณจะส่งคำตอบอีกครั้ง</p>
      <div id="final-actions" class="final-actions" hidden><p id="final-state" role="status"></p><button id="finalize-open" type="button" class="primary">ยืนยันตัวเลือกสุดท้าย</button><p id="final-help" class="muted">ยืนยันแล้วแก้ไขไม่ได้ และจะปล่อยคิวคนที่ไม่ได้เลือก</p></div>
      <details id="primary-workflow" class="workflow" hidden><summary>ปรับตัวเลือก / ขอเช็กคิว <span id="revision-count" class="workflow-count"></span></summary><div class="workflow-body"><p id="revision-state"></p><div class="workflow-buttons"><button id="revision-open" type="button">ขอปรับหรือเพิ่มตัวเลือก</button><button id="tbc-open" type="button">ขอเช็กคิวคนที่เลือก · TBC</button><button id="tbc-cancel" type="button" hidden>ยกเลิกคำขอ TBC</button></div><p id="tbc-state"></p><p>คำขอ TBC เป็นความสนใจระหว่างตรวจคิว ยังไม่ใช่การยืนยันคิวหรือการจอง</p><p id="workflow-status" class="workflow-status" role="status" aria-live="polite"></p></div></details>
    </section>
    <section id="payment-next-step" class="payment-panel" data-curated-payment aria-labelledby="payment-heading" hidden>
      <p class="kicker">YOUR BOOKING</p><h2 id="payment-heading">ขั้นต่อไปของงานคุณ</h2><p id="payment-summary" class="payment-copy" role="status" aria-live="polite"></p>
      <dl id="payment-amounts" class="payment-values" hidden><div class="payment-total"><dt>ยอดงานที่ยืนยัน</dt><dd id="payment-total"></dd></div><div><dt>มัดจำ 20%</dt><dd id="payment-deposit"></dd></div><div><dt>ส่วนที่เหลือ 80%</dt><dd id="payment-balance"></dd></div><div><dt>ยอดชำระที่ตรวจยืนยันแล้ว</dt><dd id="payment-paid"></dd></div><div class="payment-current"><dt>ยอดคงเหลือปัจจุบัน</dt><dd id="payment-remaining"></dd></div></dl>
      <p id="payment-due" class="muted" hidden></p><p id="payment-current-note" class="muted" hidden>ยอดคงเหลือปัจจุบันคิดจากยอดที่ตรวจยืนยันและเครดิตที่ใช้แล้ว ไม่รวมหลักฐานที่รอตรวจ</p><p id="payment-lock-note" class="muted" hidden>หากต้องการเปลี่ยนตัวเลือกหลังมีรายการชำระเงินหรือส่งหลักฐาน ให้แจ้งผ่านหน้าติดตามงาน</p>
      <div class="payment-actions"><button id="payment-continue" class="primary" type="button" hidden>ไปชำระเงิน</button><button id="payment-refresh" type="button">ตรวจสถานะอีกครั้ง</button></div><a id="payment-recovery" class="payment-recovery" rel="noreferrer" hidden>ติดตามงาน / แจ้งปัญหา</a>
    </section>
    <p id="selection-footer" class="footer">คำตอบนี้เป็นของคุณคนเดียว แก้ไขได้จนกว่าลิงก์จะหมดอายุ การเลือกยังไม่ใช่การยืนยันงาน ราคา หรือการชำระเงิน โปรดเก็บลิงก์ รูป และข้อมูลไว้เพื่อการพิจารณางานนี้</p>
    <footer class="brand-signoff" aria-label="MMD Privé"><p>Discreet by desire, Elegant by choice.</p><a href="https://mmdbkk.com/" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">mmdbkk.com</a></footer>
    </section>
  </div>
</main>
<aside id="sticky" class="sticky" hidden><div class="wrap sticky-inner"><button id="step-back" type="button" hidden>ย้อนกลับ</button><div class="sticky-meta"><strong id="selection-count"></strong><small id="selection-hint"></small></div><button id="review" class="primary" type="button">ตรวจคำตอบ</button></div></aside>
<dialog id="photos" aria-labelledby="photos-heading"><div class="dialog-head"><h2 id="photos-heading"></h2><button id="close-photos" type="button" aria-label="ปิดรูปทั้งหมด">×</button></div><div id="gallery" class="gallery"></div><p class="gallery-caption">รูปสำหรับพิจารณางานนี้เท่านั้น</p></dialog>
<dialog id="final-confirm" aria-labelledby="final-confirm-heading" aria-describedby="final-confirm-copy"><div class="final-confirm-body"><h2 id="final-confirm-heading">ยืนยันตัวเลือกสุดท้าย</h2><p id="final-confirm-choices"></p><p id="final-confirm-copy">เมื่อยืนยันแล้วจะแก้ไขไม่ได้ และคนที่ไม่ได้เลือกจะได้รับแจ้งปล่อยคิว</p><div class="final-confirm-actions"><button id="final-cancel" type="button">กลับไปตรวจ</button><button id="final-confirm-submit" type="button" class="primary">ยืนยันตัวเลือกสุดท้าย</button></div></div></dialog>
<dialog id="revision-dialog" aria-labelledby="revision-heading"><div class="request-form"><h2 id="revision-heading">ขอปรับหรือเพิ่มตัวเลือก</h2><p id="revision-help"></p><label for="revision-note">อยากปรับหรือเพิ่มแบบไหน</label><textarea id="revision-note" maxlength="2000" placeholder="เช่น อยากได้บุคลิกขี้เล่นขึ้น หรือขอดูคนเพิ่มเติม"></textarea><p id="revision-error" class="status" role="status"></p><div class="form-actions"><button id="revision-cancel" type="button">กลับไปเลือก</button><button id="revision-submit" type="button" class="primary">ส่งคำขอปรับ</button></div></div></dialog>
<dialog id="tbc-dialog" aria-labelledby="tbc-heading"><div class="request-form"><h2 id="tbc-heading">ขอเช็กคิว · TBC</h2><p id="tbc-choices"></p><p>ส่งความสนใจให้ MMD ตรวจคิวก่อน ยังไม่มีการยืนยันคิวหรือการจองจากคำขอนี้</p><p id="tbc-dialog-status" class="status" role="status"></p><div class="form-actions"><button id="tbc-back" type="button">กลับไปเลือก</button><button id="tbc-submit" type="button" class="primary">ส่งคำขอ TBC</button></div></div></dialog>
<dialog id="share-replace-dialog" aria-labelledby="share-replace-heading"><div class="request-form"><h2 id="share-replace-heading">ออกลิงก์ใหม่แทนลิงก์เดิม</h2><p id="share-replace-copy"></p><p>เมื่อยืนยัน ลิงก์เก่าของเพื่อนคนนี้จะเปิดไม่ได้ คำตอบเดิมยังอยู่ แล้วคุณเลือกแชร์ลิงก์ใหม่ให้เพื่อนได้</p><div class="form-actions"><button id="share-replace-cancel" type="button">กลับก่อน</button><button id="share-replace-confirm" class="primary" type="button">ยืนยันออกลิงก์ใหม่</button></div></div></dialog>
<script nonce="${attribute(nonce)}">(()=>{${BROWSER_HELPERS}(${mount.toString()})(${scriptLogo},${scriptBangkok},${scriptHeroes});})();</script>
</body></html>`;
}

function mount(logo, bangkok, heroes) {
  'use strict';
  const q = id => document.getElementById(id);
  const node = (tag, text) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; return e; };
  const idPattern = /^[a-f0-9]{32}$/, tokenPattern = /^[A-Za-z0-9_-]{43}$/;
  const address = new URL(location.href), fragment = new URLSearchParams(address.hash.slice(1));
  const presentationId = fragment.get('p') || address.searchParams.get('p') || '';
  const participantId = fragment.get('u') || address.searchParams.get('u') || '';
  const validIds = idPattern.test(presentationId) && idPattern.test(participantId);
  const storageKey = 'mmd-curated-selection:' + presentationId + ':' + participantId;
  let token = '', accessValid = false;
  // Consume the fragment before assigning any external asset URL. Invalid
  // incoming tokens never fall back to another token saved in the same tab.
  try {
    if (fragment.has('t')) {
      token = fragment.get('t') || '';
      try { if (validIds && tokenPattern.test(token)) sessionStorage.setItem(storageKey, token); else sessionStorage.removeItem(storageKey); } catch {}
    } else { try { token = sessionStorage.getItem(storageKey) || ''; } catch {} }
    accessValid = address.searchParams.get('curated') === 'selection' && validIds && tokenPattern.test(token);
  } finally {
    address.hash = '';
    for (const key of ['t', 'g', 'token']) address.searchParams.delete(key);
    if (validIds) { address.searchParams.set('p', presentationId); address.searchParams.set('u', participantId); }
    else { address.searchParams.delete('p'); address.searchParams.delete('u'); }
    try { history.replaceState(null, '', address.pathname + address.search); } catch { accessValid = false; }
    q('brand-logo').src = logo;
    for (const artwork of document.querySelectorAll('[data-bangkok-art]')) artwork.src = bangkok;
  }
  const journeyStorageKey = storageKey + ':step';
  let journeyStep = 0;
  try {
    if (accessValid && fragment.has('t')) sessionStorage.setItem(journeyStorageKey, '0');
    else if (accessValid) { const saved = sessionStorage.getItem(journeyStorageKey); if (/^[0-3]$/.test(saved || '')) journeyStep = Number(saved); }
  } catch {}
  const endpoint = '/v1/partner/model-selections/curated/' + presentationId + '/';
  let view = null, selected = [], dirty = false, editing = true, busy = false, loading = false, ended = false;
  let pendingOperation = null, comparison = null, conflicted = false, generation = 0, expiryTimer = null, suspended = false;
  let pendingFinalOperation = null;
  let contactEdited = false, contactRemoval = false;
  const shareStorageKey = storageKey + ':pending-share';
  let shareRoster = null, shareLoading = false, shareActive = null, pendingShare = null, replacementTarget = null, shareHandoff = false;
  try {
    const saved = JSON.parse(sessionStorage.getItem(shareStorageKey) || 'null');
    if (saved && saved.create === true && /^[a-f0-9-]{36}$/i.test(saved.operation_id || '') && Number.isInteger(saved.revision) && saved.revision >= 0 &&
        Number.isInteger(saved.selection_version) && saved.selection_version > 0 && typeof saved.label === 'string' && saved.label.length <= 60) {
      pendingShare = {operation_id: saved.operation_id, revision: saved.revision, selection_version: saved.selection_version, create: true, label: saved.label};
    } else if (saved && /^[a-f0-9-]{36}$/i.test(saved.operation_id || '') && Number.isInteger(saved.revision) && saved.revision >= 0 &&
        Number.isInteger(saved.selection_version) && saved.selection_version > 0 && idPattern.test(saved.participant_id || '') &&
        saved.participant_id !== participantId && Number.isInteger(saved.invitation_version) && saved.invitation_version > 0 &&
        (saved.replace === undefined || saved.replace === true)) {
      pendingShare = {operation_id: saved.operation_id, revision: saved.revision, selection_version: saved.selection_version,
        participant_id: saved.participant_id, invitation_version: saved.invitation_version, ...(saved.replace ? {replace: true} : {})};
    }
  } catch {}
  const workflowStorageKey = storageKey + ':pending-action';
  let pendingWorkflow = null;
  try {
    const saved = JSON.parse(sessionStorage.getItem(workflowStorageKey) || 'null');
    if (saved && ['stars', 'tbc', 'revision-request'].includes(saved.action) && saved.payload &&
        /^[a-f0-9-]{36}$/i.test(saved.payload.operation_id || '') && Number.isInteger(saved.payload.revision) &&
        Number.isInteger(saved.payload.selection_version) && saved.payload.selection_version > 0) pendingWorkflow = saved;
  } catch {}
  let payment = null, paymentBusy = false, paymentError = '', paymentVersion = 0, paymentLockReported = false;
  const objects = new Map(), imageRequests = new Map(), controllers = new Set();
  const observedImages = new Map();
  const imageObserver = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) {
      const load = observedImages.get(entry.target); observedImages.delete(entry.target); imageObserver.unobserve(entry.target);
      if (load) load();
    }
  }, { rootMargin: '200px 0px' }) : null;
  let imageQueue = [], activeImages = 0;
  const status = (text, kind = '') => { q('status').textContent = text; q('status').dataset.kind = kind; };
  const dateLabel = value => Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', dateStyle: 'medium', timeStyle: 'short' }) : 'รอยืนยันกำหนดเวลา';
  const deadline = () => view?.participant.role === 'primary' ? view?.deadlines.customerReturnAt : view?.deadlines.friendSelectionAt;
  const deadlinePassed = () => !!view && Date.parse(deadline()) <= Date.now();
  const canMutate = () => current() && !view.finalization && !deadlinePassed();
  function closeDialogs() {
    for (const id of ['photos', 'final-confirm', 'revision-dialog', 'tbc-dialog', 'share-replace-dialog']) if (q(id).open) q(id).close();
  }

  function gate(title, copy, retry) {
    q('gate-title').textContent = title; q('gate-copy').textContent = copy; q('retry').hidden = !retry;
    q('gate').hidden = false; q('workspace').hidden = true; q('sticky').hidden = true;
    closeDialogs();
  }
  function releaseImages() {
    generation++;
    if (imageObserver) imageObserver.disconnect(); observedImages.clear();
    for (const controller of controllers) controller.abort();
    for (const object of objects.values()) URL.revokeObjectURL(object);
    for (const job of imageQueue) job.reject(Object.assign(Error('aborted'), { name: 'AbortError' }));
    objects.clear(); imageRequests.clear(); imageQueue = [];
    q('models').replaceChildren(); q('gallery').replaceChildren();
  }
  let sessionTimer;
  function watchSession() {
    clearTimeout(sessionTimer);
    if (ended || suspended || q('workspace').hidden) return;
    sessionTimer = setTimeout(async () => {
      if (!current()) return;
      if (!document.hidden) {
        try { await api('view'); } // Recheck access without overwriting unsaved edits.
        catch (error) { if (!suspended && !ended && handleAccessError(error)) return; }
      }
      watchSession();
    }, 60000);
  }
  function closeLink(message, terminal = true, expired = false) {
    clearTimeout(sessionTimer);
    if (terminal) { ended = true; try { sessionStorage.removeItem(storageKey); } catch {} }
    clearShareLink(); q('respondent-contact').value = ''; q('contact-permission').checked = false;
    clearTimeout(expiryTimer); releaseImages();
    q('curated-offer').hidden = !expired;
    if (expired) {
      document.title = 'Expired Session · MMD Curated';
      q('presentation-hero').removeAttribute('src');
      q('note').value = ''; selected = []; shareRoster = null;
    }
    gate(expired ? 'Expired Session' : 'ยังเปิด Presentation นี้ไม่ได้', message, !terminal);
  }
  function handleAccessError(error) {
    if (error.status === 410 && error.message === 'session_expired') {
      closeLink('งานนี้เสร็จสิ้นแล้ว ลิงก์หมดอายุและปิดการดูรูปกับตัวเลือกทั้งหมดแล้ว', true, true); return true;
    }
    if (error.status === 401 || error.status === 410 || error.status === 404) {
      closeLink('ลิงก์นี้หมดอายุ ถูกปิด หรือเปลี่ยนแล้ว กรุณาขอลิงก์ใหม่สำหรับคุณ'); return true;
    }
    if (error.message === 'source_review_required') {
      closeLink('โปรไฟล์ชุดนี้อยู่ระหว่างตรวจสอบข้อมูล กรุณาลองเปิดใหม่ภายหลัง', false); return true;
    }
    return false;
  }
  function current() {
    if (ended || !view || suspended) return false;
    if (Date.parse(view.expiresAt) <= Date.now()) { closeLink('ลิงก์นี้หมดอายุแล้ว จึงเปิดดูรูปและตัวเลือกไม่ได้', true, true); return false; }
    return true;
  }
  async function api(action, payload, photoId) {
    const epoch = generation, controller = new AbortController(); controllers.add(controller);
    const timer = setTimeout(() => controller.abort(), action === 'finalize' ? 45000 : action === 'payment' ? 30000 : 20000);
    try {
      const response = await fetch(endpoint + action + (photoId ? '/' + encodeURIComponent(photoId) : ''), {
        method: payload ? 'POST' : 'GET', credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', signal: controller.signal,
        headers: { authorization: 'Bearer ' + token, ...(payload ? { 'content-type': 'application/json' } : {}) },
        ...(payload ? { body: JSON.stringify(payload) } : {})
      });
      if (epoch !== generation) throw Object.assign(Error('aborted'), { name: 'AbortError' });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw Object.assign(Error(typeof body?.error === 'string' ? body.error : 'request_failed'), { status: response.status });
      }
      if (photoId) {
        if ((response.headers.get('content-type') || '').split(';')[0] !== 'image/webp') throw Error('invalid_media');
        return await response.blob();
      }
      const body = await response.json(); if (body?.ok !== true) throw Error('request_failed'); return body;
    } finally { clearTimeout(timer); controllers.delete(controller); }
  }
  function validateView(data) {
    if (data?.id !== presentationId || data.participant?.id !== participantId ||
        !Number.isInteger(data.participant.revision) || data.participant.revision < 0 ||
        !['pending', 'draft', 'submitted'].includes(data.participant.status) ||
        !['primary', 'participant'].includes(data.participant.role) ||
        typeof data.participant.label !== 'string' || typeof data.brief?.title !== 'string' ||
        typeof data.brief.details !== 'string' || !Number.isInteger(data.brief.selection_limit) ||
        data.brief.selection_limit < 1 || data.brief.selection_limit > 5 || !Number.isFinite(Date.parse(data.expiresAt)) ||
        !Array.isArray(data.models) || !data.models.length || data.models.length > 24 ||
        data.models.some(m => !idPattern.test(m.id) || typeof m.name !== 'string' ||
          m.customer_message != null && (typeof m.customer_message !== 'string' || m.customer_message.length > 500) ||
          !Array.isArray(m.photos) || !m.photos.length || m.photos.some(p => !idPattern.test(p.id))) ||
        new Set(data.models.map(m => m.id)).size !== data.models.length) throw Error('invalid_presentation');
    if (data.finalization != null && (!idPattern.test(data.finalization.id) || !Number.isFinite(Date.parse(data.finalization.finalizedAt)) ||
        !['pending', 'delivering', 'delivered', 'error'].includes(data.finalization.deliveryStatus))) throw Error('invalid_presentation');
    const selectionVersion = data.selectionVersion ?? 1;
    const deadlines = data.deadlines || {friendSelectionAt: data.expiresAt, customerReturnAt: data.expiresAt};
    const revisionRounds = data.revisionRounds || {used: 0, limit: 2, pending: null};
    const stars = data.participant.starredModelIds || [];
    if (!Number.isInteger(selectionVersion) || selectionVersion < 1 || !Number.isFinite(Date.parse(deadlines.friendSelectionAt)) ||
        !Number.isFinite(Date.parse(deadlines.customerReturnAt)) || !Number.isInteger(revisionRounds.used) || revisionRounds.used < 0 ||
        revisionRounds.used > 2 || revisionRounds.limit !== 2 || !Array.isArray(stars) || stars.length > 24 ||
        stars.some(id => !data.models.some(model => model.id === id))) throw Error('invalid_presentation');
    const queue = data.participant.queueRequest;
    if (queue && (queue.state !== 'TBC' || queue.confirmed !== false || queue.calendarChanged !== false ||
        !Array.isArray(queue.modelIds) || queue.modelIds.some(id => !data.models.some(model => model.id === id)) ||
        !Number.isFinite(Date.parse(queue.expiresAt)))) throw Error('invalid_presentation');
    const profile = data.participant.profile ?? null;
    if (profile && (typeof profile.nickname !== 'string' || profile.nickname.length > 60 || typeof profile.contactProvided !== 'boolean' ||
        typeof profile.contactPermission !== 'boolean' || Object.prototype.hasOwnProperty.call(profile, 'contact'))) throw Error('invalid_presentation');
    return {...data, selectionVersion, deadlines, revisionRounds, participant: {...data.participant, starredModelIds: stars, profile}};
  }
  function canReadPayment() {
    return !ended && !suspended && view?.participant.role === 'primary' && view.participant.status === 'submitted' &&
      view.participant.needsReview !== true && !view.revisionRounds.pending &&
      view.participant.response?.noMatch !== true && view.participant.response?.modelIds?.length > 0;
  }
  function canPresentPayment() { return canReadPayment() && !editing && !dirty && !conflicted; }
  function paymentLocks(value) {
    return value?.proof_received === true || value?.verified_paid_thb > 0 || value?.status === 'paid' ||
      (Number.isFinite(value?.remaining_thb) && Number.isFinite(value?.total_thb) && value.remaining_thb < value.total_thb);
  }
  function safePaymentUrl(raw, path) {
    if (typeof raw !== 'string') throw Error('invalid_payment_link');
    const link = new URL(raw), keys = [...link.searchParams.keys()], t = link.searchParams.get('t');
    if (link.origin !== 'https://mmdbkk.com' || link.pathname !== path || link.hash || link.username || link.password ||
        keys.length !== 1 || keys[0] !== 't' || !t || t.length > 8192 || /[\u0000-\u0020]/.test(t)) throw Error('invalid_payment_link');
    return link.href;
  }
  function validatePayment(value) {
    const preliminary = ['awaiting_quote', 'awaiting_selection', 'selection_review_required'];
    if (preliminary.includes(value?.status)) return { status: value.status, can_pay: false };
    if (!value || value.currency !== 'THB' || typeof value.session_id !== 'string' || !value.session_id ||
        !['awaiting_deposit', 'awaiting_balance', 'pending_review', 'balance_pending', 'paid', 'review_required'].includes(value.status) ||
        !['deposit', 'balance', 'paid', 'review'].includes(value.stage) ||
        !['total_thb', 'deposit_thb', 'balance_thb', 'remaining_thb', 'verified_paid_thb'].every(key => Number.isFinite(value[key]) && value[key] >= 0) ||
        value.total_thb <= 0 || ![null, 'before_start', 'after_work'].includes(value.balance_due_when)) throw Error('invalid_payment');
    const recovery = safePaymentUrl(value.recovery_url, '/sigil/recovery');
    const checkout = value.checkout_url == null ? null : safePaymentUrl(value.checkout_url, '/sigil/pay');
    const ready = value.can_pay === true && checkout &&
      ((value.stage === 'deposit' && value.status === 'awaiting_deposit') || (value.stage === 'balance' && value.status === 'awaiting_balance'));
    return { ...value, recovery_url: recovery, checkout_url: checkout, can_pay: Boolean(ready) };
  }
  function invalidatePayment() {
    paymentVersion++; payment = null; paymentBusy = false; paymentError = '';
  }
  function money(value) {
    return value.toLocaleString('th-TH', { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 }) + ' บาท';
  }
  function renderPayment() {
    const show = canPresentPayment(), section = q('payment-next-step');
    section.hidden = !show;
    for (const id of ['payment-recovery', 'locked-recovery']) { q(id).hidden = true; q(id).removeAttribute('href'); }
    q('payment-continue').hidden = true; q('payment-amounts').hidden = true;
    q('payment-due').hidden = true; q('payment-current-note').hidden = true; q('payment-lock-note').hidden = true;
    q('payment-refresh').disabled = busy || paymentBusy; q('locked-payment-retry').disabled = busy || paymentBusy;
    q('reload-locked-answer').disabled = busy || loading;
    if (canReadPayment() && payment?.recovery_url && !q('selection-locked').hidden) {
      q('locked-recovery').href = payment.recovery_url; q('locked-recovery').hidden = false;
    }
    if (!show) return;
    const summary = q('payment-summary'); summary.dataset.kind = paymentError ? 'error' : '';
    if (paymentBusy) { summary.textContent = 'กำลังตรวจยอดและสถานะล่าสุด…'; return; }
    if (paymentError) { summary.textContent = paymentError; return; }
    if (!payment) { summary.textContent = 'รับคำตอบแล้ว กดตรวจสถานะเพื่อดูขั้นต่อไป'; return; }
    const messages = {
      awaiting_quote: 'รับตัวเลือกแล้ว รอยืนยันรายละเอียดและยอดงานก่อนชำระ',
      awaiting_selection: 'รอคำตอบที่ส่งแล้วก่อนตรวจยอดงาน',
      selection_review_required: 'ตัวเลือกเปลี่ยนจากยอดเดิม รอตรวจยอดให้ตรงกับคนที่เลือก',
      awaiting_deposit: 'ยอดมัดจำ 20% พร้อมชำระ ตรวจรายละเอียดก่อนดำเนินการต่อ',
      awaiting_balance: 'มัดจำผ่านการตรวจแล้ว ยอดคงเหลือพร้อมชำระ',
      pending_review: 'รับหลักฐานแล้ว อยู่ระหว่างตรวจสอบยอด กรุณารอผลก่อนชำระซ้ำ',
      balance_pending: payment.balance_due_when === 'after_work' ? 'ส่วนที่เหลือชำระหลังจบงาน รอเปิดยอดตามเงื่อนไขงาน' : 'รอเปิดยอดคงเหลือตามเงื่อนไขงาน',
      paid: 'ยอดงานครบแล้ว ติดตามงานหรือแจ้งปัญหาได้จากลิงก์ด้านล่าง',
      review_required: 'ยอดงานต้องตรวจสอบเพิ่มเติม ติดตามสถานะหรือแจ้งปัญหาได้จากลิงก์ด้านล่าง'
    };
    summary.textContent = messages[payment.status];
    if (!payment.session_id) return;
    q('payment-amounts').hidden = false;
    for (const [id, field] of [['payment-total', 'total_thb'], ['payment-deposit', 'deposit_thb'], ['payment-balance', 'balance_thb'], ['payment-paid', 'verified_paid_thb'], ['payment-remaining', 'remaining_thb']]) q(id).textContent = money(payment[field]);
    q('payment-due').textContent = payment.balance_due_when === 'before_start' ? 'ส่วนที่เหลือชำระก่อนเริ่มงาน' : payment.balance_due_when === 'after_work' ? 'ส่วนที่เหลือชำระหลังจบงาน' : 'กำหนดชำระส่วนที่เหลือรอยืนยันตามรายละเอียดงาน';
    q('payment-due').hidden = false; q('payment-current-note').hidden = false;
    q('payment-lock-note').hidden = !(paymentLockReported || paymentLocks(payment));
    q('payment-recovery').href = payment.recovery_url; q('payment-recovery').hidden = false;
    if (payment.can_pay) {
      q('payment-continue').hidden = false; q('payment-continue').disabled = busy || paymentBusy;
      q('payment-continue').textContent = payment.stage === 'deposit' ? 'ชำระมัดจำ 20% · ' + money(payment.deposit_thb) : 'ชำระยอดคงเหลือ · ' + money(payment.remaining_thb);
    }
  }
  async function loadPayment(forLockedRecovery = false) {
    if (paymentBusy || !canReadPayment() || (!forLockedRecovery && !canPresentPayment()) || !current()) return null;
    const version = ++paymentVersion, revision = view.participant.revision;
    paymentBusy = true; payment = null; paymentError = ''; renderAnswer();
    try {
      const result = await api('payment');
      if (version !== paymentVersion || revision !== view.participant.revision || !canReadPayment() ||
          (!forLockedRecovery && !canPresentPayment())) return null;
      payment = validatePayment(result.payment);
      if (payment.session_id) paymentLockReported = paymentLocks(payment);
      return payment;
    } catch (error) {
      if (version !== paymentVersion || suspended || ended) return null;
      if (handleAccessError(error)) return null;
      paymentError = 'ยังตรวจข้อมูลการชำระเงินไม่ได้ คำตอบของคุณบันทึกแล้ว กดตรวจสถานะอีกครั้งได้';
      return null;
    } finally {
      if (version === paymentVersion) { paymentBusy = false; renderAnswer(); }
    }
  }
  async function openPayment(kind, forLockedRecovery = false) {
    if (paymentBusy || busy || !canReadPayment() || (!forLockedRecovery && !canPresentPayment())) return;
    // Re-read authority immediately before navigation; a slip may have arrived
    // after the card was displayed. Historical proof locks editing, while the
    // server's can_pay flag still permits a separately verified balance stage.
    const latest = await loadPayment(forLockedRecovery);
    if (!latest || !current() || (!forLockedRecovery && !canPresentPayment())) return;
    if (kind === 'checkout' && !latest.can_pay) return;
    const link = kind === 'checkout' ? latest.checkout_url : latest.recovery_url;
    if (!link) return;
    try { location.assign(safePaymentUrl(link, kind === 'checkout' ? '/sigil/pay' : '/sigil/recovery')); }
    catch { paymentError = 'ยังเปิดหน้าที่ต้องการไม่ได้ กรุณาลองอีกครั้ง'; renderPayment(); }
  }
  function drainImages() {
    // Every image read rechecks the live source and request. Keep one in flight
    // per participant instead of bursting those checks for an entire gallery.
    while (activeImages < 1 && imageQueue.length) {
      const job = imageQueue.shift(); activeImages++;
      Promise.resolve().then(job.work).then(job.resolve, job.reject).finally(() => { activeImages--; drainImages(); });
    }
  }
  function imageUrl(id) {
    if (objects.has(id)) return Promise.resolve(objects.get(id));
    if (imageRequests.has(id)) return imageRequests.get(id);
    const epoch = generation;
    const promise = new Promise((resolve, reject) => {
      imageQueue.push({ resolve, reject, work: async () => {
        if (epoch !== generation || !current()) throw Object.assign(Error('aborted'), { name: 'AbortError' });
        const blob = await api('media', null, id);
        if (epoch !== generation || !current()) throw Object.assign(Error('aborted'), { name: 'AbortError' });
        const object = URL.createObjectURL(blob); objects.set(id, object); return object;
      } });
      drainImages();
    });
    imageRequests.set(id, promise);
    promise.catch(() => { if (imageRequests.get(id) === promise) imageRequests.delete(id); });
    return promise;
  }
  function paintImage(holder, photo, name, lazy = false) {
    const epoch = generation, placeholder = node('span', 'กำลังเปิดรูป…'); placeholder.className = 'photo-placeholder'; holder.append(placeholder);
    const retry = () => {
      if(holder.tagName==='BUTTON'){placeholder.textContent='รูปนี้เปิดไม่ได้ · แตะดูรูปอีกครั้ง';return;}
      placeholder.replaceChildren();const button=node('button','ลองโหลดรูปอีกครั้ง');button.type='button';
      button.onclick=()=>{placeholder.textContent='กำลังเปิดรูป…';load();};placeholder.append(button);
    };
    const load = () => {
      if (epoch !== generation || !holder.isConnected) return;
      imageUrl(photo.id).then(src => {
        if (epoch !== generation || !holder.isConnected || !current()) return;
        const img = node('img'); img.alt = name; img.draggable = false; img.decoding = 'async';
        img.onload = () => placeholder.remove();
        img.onerror = () => { img.remove();if(objects.get(photo.id)===src){objects.delete(photo.id);imageRequests.delete(photo.id);URL.revokeObjectURL(src);}retry(); };
        img.src = src; holder.prepend(img);
      }).catch(error => {
        if (epoch !== generation || !holder.isConnected || suspended || ended) return;
        if (handleAccessError(error)) return;
        retry();
      });
    };
    if (lazy && imageObserver) { observedImages.set(holder, load); imageObserver.observe(holder); }
    else load();
  }
  function openPhotos(model) {
    if (!current()) return;
    q('photos-heading').textContent = model.name; q('gallery').replaceChildren();
    for (const [index, photo] of model.photos.entries()) {
      const holder = node('div'); holder.className = 'gallery-photo'; q('gallery').append(holder); paintImage(holder, photo, model.name + ' · รูป ' + (index + 1));
    }
    q('photos').showModal();
  }
  let volumeFilter='all';
  function filterVolumes(){
    const nav=q('volume-filter');
    for(const b of nav.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.volume===volumeFilter));
    for(const el of q('models').children)el.hidden=volumeFilter!=='all'&&el.dataset.volume!==volumeFilter;
  }
  for(const b of q('volume-filter').querySelectorAll('button'))b.onclick=()=>{volumeFilter=b.dataset.volume;filterVolumes();};
  function renderModels() {
    if (imageObserver) imageObserver.disconnect(); observedImages.clear();
    q('models').replaceChildren();
    const additions = view.models.filter(m => m.volume === 2);
    q('volume-filter').hidden=!additions.length;if(!additions.length)volumeFilter='all';
    const tabs=q('volume-filter');
    tabs.querySelector('[data-volume="all"]').textContent='ทั้งหมด · '+view.models.length;
    tabs.querySelector('[data-volume="2"]').textContent='Vol. 2 · '+additions.length+' ใหม่';
    tabs.querySelector('[data-volume="1"]').textContent='Vol. 1 · '+(view.models.length-additions.length);
    q('models-heading').textContent = additions.length ? 'Vol. 2 · เพิ่ม ' + additions.length + ' คน' : 'ตัวเลือกสำหรับคุณ';
    if (additions.length) q('instructions').textContent = 'เลือกข้ามทั้งสองชุดได้ · ' + q('instructions').textContent;
    const ordered = additions.length ? [...additions, ...view.models.filter(m => m.volume !== 2)] : view.models;
    for (const model of ordered) {
      if (additions.length && model === ordered[additions.length]) {
        const heading = node('h3', 'Vol. 1 · ตัวเลือกเดิม');
        heading.style.gridColumn = '1 / -1';heading.dataset.volume='1'; q('models').append(heading);
      }
      const card = node('article'); card.className = 'card'; card.dataset.model = model.id;card.dataset.volume=model.volume===2?'2':'1';
      const photo = node('button'); photo.type = 'button'; photo.className = 'photo-open'; photo.setAttribute('aria-label', 'ดูรูปทั้งหมดของ ' + model.name);
      photo.addEventListener('click', () => openPhotos(model));
      const count = node('span', model.photos.length + ' รูป'); count.className = 'photo-count'; photo.append(count);
      const media = node('div'); media.className = 'model-media';
      const star = node('button', '☆'); star.type = 'button'; star.className = 'interest-star'; star.dataset.star = model.id;
      star.setAttribute('aria-label', 'สนใจ ' + model.name); star.setAttribute('aria-pressed', 'false');
      star.onclick = () => toggleStar(model.id); media.append(photo, star);
      const body = node('div'); body.className = 'card-body'; body.append(node('h3', model.name));
      const metrics = node('p', [model.age ? model.age + ' ปี' : '', model.height ? model.height + ' ซม.' : '', model.weight ? model.weight + ' กก.' : ''].filter(Boolean).join(' · ')); metrics.className = 'metrics'; body.append(metrics);
      if (typeof model.customer_message === 'string' && model.customer_message.trim()) {
        const message = node('details'); message.className = 'model-message';
        const copy = node('p', model.customer_message); copy.style.whiteSpace = 'pre-wrap'; copy.style.overflowWrap = 'anywhere';
        message.append(node('summary', 'ข้อความถึงคุณ'), copy); body.append(message);
      }
      const choose = node('button', 'เลือกคนนี้'); choose.type = 'button'; choose.className = 'choose'; choose.dataset.choose = model.id;
      choose.addEventListener('click', () => toggle(model.id)); body.append(choose); card.append(media, body); q('models').append(card); paintImage(photo, model.photos[0], model.name, true);
    }
    filterVolumes();renderAnswer();
  }
  function changed() { dirty = true; pendingOperation = null; status('มีการแก้ไขที่ยังไม่ได้บันทึก'); renderAnswer(); }
  function toggle(id) {
    if (busy || loading || pendingWorkflow || pendingShare || !editing || !canMutate()) return;
    if (selected.includes(id)) selected = selected.filter(value => value !== id);
    else {
      if (selected.length >= view.brief.selection_limit) { status('เลือกได้ไม่เกิน ' + view.brief.selection_limit + ' คนตามโจทย์นี้ ลบตัวเลือกก่อนเพิ่มคนใหม่', 'error'); return; }
      selected.push(id); q('no-match').checked = false;
    }
    changed();
  }
  function scheduleLabel() {
    const schedule = view.jobSchedule;
    if (!schedule || !/^\d{4}-\d{2}-\d{2}$/.test(schedule.date || '') || !/^\d{2}:\d{2}$/.test(schedule.time || '')) return 'รอยืนยันวันและเวลา';
    const date = new Date(schedule.date + 'T' + schedule.time + ':00+07:00');
    if (!Number.isFinite(date.getTime())) return 'รอยืนยันวันและเวลา';
    const day = date.toLocaleDateString('th-TH', {timeZone: 'Asia/Bangkok', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric'});
    const end = /^\d{2}:\d{2}$/.test(schedule.endTime || '') ? '–' + schedule.endTime : '';
    return day + ' · ' + schedule.time + end + ' น.' + (end && schedule.endTime < schedule.time ? ' (วันถัดไป)' : '');
  }
  function armDeadlines() {
    clearTimeout(expiryTimer);
    const next = [Date.parse(view.expiresAt), Date.parse(deadline()), Date.parse(view.deadlines.friendSelectionAt)].filter(time => time > Date.now());
    if (!next.length) return;
    expiryTimer = setTimeout(() => { if (current()) { renderAnswer(); armDeadlines(); } }, Math.min(2147483647, Math.max(1, Math.min(...next) - Date.now() + 20)));
  }
  function syncProfile() {
    q('respondent-nickname').value = view.participant.profile?.nickname || '';
    q('respondent-contact').value = ''; q('contact-permission').checked = false;
    contactEdited = false; contactRemoval = false;
  }
  function renderProfile(locked) {
    const friend = view.participant.role === 'participant', provided = view.participant.profile?.contactProvided === true;
    q('respondent').hidden = !friend;
    for (const id of ['respondent-nickname', 'respondent-contact', 'contact-permission', 'contact-remove']) q(id).disabled = locked;
    q('contact-state').hidden = !provided && !contactRemoval;
    q('contact-state').textContent = contactRemoval ? 'ช่องทางเดิมจะถูกลบเมื่อบันทึกคำตอบ' : 'ฝากช่องทางติดต่อไว้กับ MMD แล้ว · เว้นช่องว่างเพื่อเก็บช่องทางเดิม';
    q('contact-remove').hidden = !provided || contactRemoval;
  }
  function clearShareLink() {
    shareActive = null; q('share-ready').hidden = true; q('share-manual').hidden = true; q('share-url').value = '';
  }
  const shareStatus = (copy, kind = '') => { q('share-status').textContent = copy; q('share-status').dataset.kind = kind; };
  const canShare = () => current() && view.participant.role === 'primary' && !view.finalization && Date.parse(view.deadlines.friendSelectionAt) > Date.now();
  function persistShare(value) {
    if (!value) { pendingShare = null; try { sessionStorage.removeItem(shareStorageKey); } catch {} return; }
    const serialized = JSON.stringify(value); sessionStorage.setItem(shareStorageKey, serialized);
    if (sessionStorage.getItem(shareStorageKey) !== serialized) throw Error('workflow_storage_unavailable');
    pendingShare = value;
  }
  function safeFriendInvitation(value, expectedId) {
    if (!value || !idPattern.test(expectedId || '') || value.participant_id !== expectedId || expectedId === participantId || typeof value.label !== 'string' ||
        !Number.isInteger(value.invitation_version) || value.invitation_version < 1 || !Number.isFinite(Date.parse(value.expires_at))) throw Error('invalid_friend_link');
    const url = new URL(value.url), params = new URLSearchParams(url.hash.slice(1));
    if (url.origin !== 'https://mmdbkk.com' || url.pathname !== '/partner/models' || url.username || url.password ||
        [...url.searchParams.keys()].length !== 1 || url.searchParams.get('curated') !== 'selection' || [...params.keys()].length !== 3 ||
        params.get('p') !== presentationId || params.get('u') !== expectedId || !tokenPattern.test(params.get('t') || '') || params.get('t') === token) throw Error('invalid_friend_link');
    return {...value, url: url.href};
  }
  function renderShare() {
    const primary = view.participant.role === 'primary', available = primary && !view.finalization && Date.parse(view.deadlines.friendSelectionAt) > Date.now();
    const locked = !available || busy || loading || shareLoading || !!pendingWorkflow || !!pendingShare || ended || suspended;
    q('share-guide').hidden = !primary;
    q('share-deadline').textContent = available ? 'เพื่อนส่งคำตอบได้ถึง ' + dateLabel(view.deadlines.friendSelectionAt) + ' น. (เวลาไทย)' : 'ปิดการสร้างและแชร์ลิงก์หลังพ้นกำหนดของเพื่อนหรือยืนยันตัวเลือกสุดท้าย';
    if (!available) clearShareLink();
    q('share-refresh').disabled = locked; q('share-retry').hidden = !pendingShare;
    q('share-retry').disabled = !available || busy || loading || shareLoading || ended || suspended;
    q('share-native').disabled = locked || shareHandoff || !shareActive; q('share-copy').disabled = locked || shareHandoff || !shareActive;
    q('share-replace-confirm').disabled = locked; q('share-replace-cancel').disabled = busy;
    q('share-slots').replaceChildren();
    for (const friend of shareRoster?.links || []) {
      const row = node('div'); row.className = 'share-slot'; const label = node('div');
      label.append(node('strong', friend.label), node('small', ({pending: 'ยังไม่ส่งคำตอบ', draft: 'บันทึกร่างไว้แล้ว', submitted: 'ส่งคำตอบแล้ว'})[friend.status] || 'เปิดให้เพื่อนตอบ'));
      const prepare = node('button', friend.link_state === 'replacement_required' ? 'ออกลิงก์ใหม่แทนเดิม' : 'เตรียมลิงก์'); prepare.type = 'button';
      prepare.dataset.shareParticipant = friend.participant_id; prepare.disabled = locked;
      prepare.onclick = () => {
        if (!canShare() || busy || loading || pendingShare || pendingWorkflow) return;
        if (friend.link_state === 'replacement_required') {
          replacementTarget = friend; q('share-replace-copy').textContent = 'ลิงก์เดิมของ ' + friend.label + ' ต้องเปลี่ยนก่อนแชร์จากหน้านี้'; q('share-replace-dialog').showModal();
        } else prepareShare(friend, false);
      };
      row.append(label, prepare); q('share-slots').append(row);
    }
    const friendCount = shareRoster?.links.length ?? 0;
    q('share-add').hidden = !available || !shareRoster || friendCount >= 4;
    q('share-add-label').disabled = locked; q('share-add-submit').disabled = locked || !shareRoster || friendCount >= 4;
    q('share-capacity').textContent = available && shareRoster ? 'เพื่อน ' + friendCount + ' / 4 คน · รวมลูกค้าหลักได้สูงสุด 5 คน' : '';
    if (shareRoster && !shareRoster.links.length) q('share-slots').append(node('p', 'ยังไม่มีเพื่อน กด + เพิ่มเพื่อน เพื่อสร้างลิงก์แรก'));
    if (shareActive) { q('share-ready').hidden = false; q('share-recipient').textContent = 'ลิงก์สำหรับ ' + shareActive.label + ' พร้อมแล้ว'; }
  }
  async function loadShareLinks() {
    if (!canShare() || busy || loading || shareLoading || pendingShare) return;
    shareLoading = true; clearShareLink(); renderShare(); shareStatus('กำลังตรวจลิงก์เพื่อน…');
    try {
      const data = await api('share-links');
      if (!Number.isInteger(data.revision) || !Number.isInteger(data.selectionVersion) || !Number.isFinite(Date.parse(data.friendSelectionAt)) ||
          !Array.isArray(data.links) || data.links.length > 4 || new Set(data.links.map(friend => friend.participant_id)).size !== data.links.length ||
          data.links.some(friend => !idPattern.test(friend.participant_id || '') || friend.participant_id === participantId || typeof friend.label !== 'string' ||
            !Number.isInteger(friend.invitation_version) || friend.invitation_version < 1 || !['ready', 'replacement_required'].includes(friend.link_state))) throw Error('invalid_friend_links');
      if (data.revision !== view.participant.revision || data.selectionVersion !== view.selectionVersion) applyView(await api('view'), true);
      if (suspended || ended || !canShare()) return;
      shareRoster = data; shareStatus('เลือกลิงก์ของเพื่อนที่ต้องการแชร์');
    } catch (error) {
      if (suspended || ended || handleAccessError(error)) return;
      shareRoster = null; shareStatus(['friend_selection_closed', 'selection_finalized'].includes(error.message) ? workflowError(error) : 'ยังอ่านลิงก์เพื่อนไม่ได้ กดตรวจลิงก์เพื่อนอีกครั้ง', 'error');
    } finally { shareLoading = false; if (view) renderShare(); }
  }
  function shareError(error) {
    return ({friend_limit_reached: 'เพิ่มเพื่อนครบ 4 คนแล้ว', duplicate_participant_label: 'ชื่อนี้มีแล้ว เลือกชื่ออื่นหรือเว้นว่าง', invalid_participant_label: 'ใช้ชื่อเล่นสั้น ๆ ไม่เกิน 60 ตัวอักษร', friend_link_replacement_required: 'ลิงก์เดิมต้องเปลี่ยนก่อนแชร์ กดตรวจลิงก์เพื่อนแล้วเลือกออกลิงก์ใหม่',
      invitation_version_conflict: 'ลิงก์ของเพื่อนคนนี้เปลี่ยนแล้ว กดตรวจลิงก์เพื่อนอีกครั้ง', share_link_superseded: 'ลิงก์จากคำขอเดิมถูกเปลี่ยนแล้ว กดตรวจลิงก์เพื่อนเพื่อใช้ลิงก์ล่าสุด',
      revision_conflict: 'ข้อมูลมีการเปลี่ยนแปลง ตรวจลิงก์เพื่อนอีกครั้ง ตัวเลือกที่กำลังแก้ไขยังอยู่'})[error.message] || workflowError(error);
  }
  async function sendShare() {
    if (!pendingShare || busy || loading || !canShare()) return;
    const operation = pendingShare; busy = true; clearShareLink(); renderAnswer(); shareStatus('กำลังเตรียมลิงก์เฉพาะของเพื่อน…');
    try {
      const {create, ...payload} = operation;
      const result = await api(create ? 'add-friend' : 'share-link', payload); if (suspended || ended) return;
      if (!result.receipt_id) throw Error('unconfirmed_save');
      const invitation = safeFriendInvitation(result.invitation, create ? result.invitation?.participant_id : operation.participant_id), updated = validateView(result);
      if (create && invitation.invitation_version !== 1) throw Error('invalid_friend_link');
      persistShare(null); applyView(updated, true, true);
      if (shareRoster) {
        if (create && !shareRoster.links.some(friend => friend.participant_id === invitation.participant_id)) {
          shareRoster.links.push({participant_id: invitation.participant_id, label: invitation.label, status: 'pending', invitation_version: 1, link_state: 'ready'});
        } else shareRoster.links = shareRoster.links.map(friend => friend.participant_id === invitation.participant_id ? {...friend, invitation_version: invitation.invitation_version, link_state: 'ready'} : friend);
      }
      if (create) { q('share-add-label').value = ''; q('share-add').open = false; }
      shareActive = invitation; shareStatus('ลิงก์พร้อมแล้ว กดแชร์หรือคัดลอกเพื่อส่งให้เพื่อน', 'success');
    } catch (error) {
      if (suspended || ended || handleAccessError(error)) return;
      if (error.status >= 400 && error.status < 500) {
        persistShare(null); shareRoster = null;
        try { applyView(await api('view'), true); } catch (refreshError) { if (handleAccessError(refreshError)) return; }
      }
      shareStatus(pendingShare ? 'ยังยืนยันการสร้างลิงก์ไม่ได้ กดตรวจคำขอเดิมอีกครั้ง ระบบจะไม่ออกลิงก์ซ้ำ' : shareError(error), 'error');
    } finally { busy = false; if (q('share-replace-dialog').open) q('share-replace-dialog').close(); renderAnswer(); }
  }
  async function prepareShare(friend, replace) {
    if (!canShare() || busy || loading || pendingWorkflow || pendingShare) return;
    if (!replace && shareActive?.participant_id === friend.participant_id && shareActive.invitation_version === friend.invitation_version) {
      shareStatus('ลิงก์เดิมพร้อมแชร์ให้ ' + friend.label, 'success'); renderShare(); return;
    }
    try { persistShare({operation_id: crypto.randomUUID(), revision: view.participant.revision, selection_version: view.selectionVersion,
      participant_id: friend.participant_id, invitation_version: friend.invitation_version, ...(replace ? {replace: true} : {})}); }
    catch { shareStatus(workflowError(Error('workflow_storage_unavailable')), 'error'); return; }
    await sendShare();
  }
  async function prepareNewFriend() {
    if (!canShare() || busy || loading || shareLoading || pendingWorkflow || pendingShare || !shareRoster || shareRoster.links.length >= 4) return;
    const label = q('share-add-label').value.trim();
    if (label.length > 60) { shareStatus('ใช้ชื่อเล่นสั้น ๆ ไม่เกิน 60 ตัวอักษร', 'error'); return; }
    try { persistShare({create: true, operation_id: crypto.randomUUID(), revision: view.participant.revision, selection_version: view.selectionVersion, label}); }
    catch { shareStatus(workflowError(Error('workflow_storage_unavailable')), 'error'); return; }
    await sendShare();
  }
  function manualShare(copy) {
    if (!shareActive || !canShare()) return;
    q('share-url').value = shareActive.url; q('share-manual').hidden = false; q('share-url').focus(); q('share-url').select(); shareStatus(copy);
  }
  async function nativeShare() {
    if (!shareActive || !canShare() || busy || loading || pendingShare || pendingWorkflow || shareHandoff) return;
    const data = {title: 'ช่วยเลือกตัวเลือกสำหรับงานนี้', text: 'ช่วยเลือกตัวเลือกสำหรับงานนี้ · ' + scheduleLabel() + '\nเพื่อนส่งภายใน ' + dateLabel(view.deadlines.friendSelectionAt) + ' น.\nลูกค้าส่ง MMD ภายใน ' + dateLabel(view.deadlines.customerReturnAt) + ' น. (เวลาไทย)', url: shareActive.url};
    if (typeof navigator.share !== 'function' || (typeof navigator.canShare === 'function' && !navigator.canShare(data))) { manualShare('อุปกรณ์นี้ยังเปิดเมนูแชร์ไม่ได้ ใช้ปุ่มคัดลอกหรือคัดลอกลิงก์ด้านล่างได้'); return; }
    shareHandoff = true; renderShare();
    try { await navigator.share(data); if (!suspended && !ended) shareStatus('ส่งลิงก์ไปยังตัวเลือกแชร์ของอุปกรณ์แล้ว', 'success'); }
    catch (error) { if (error.name === 'AbortError') shareStatus('ปิดเมนูแชร์แล้ว ลิงก์เดิมยังใช้ได้'); else manualShare('ยังเปิดเมนูแชร์ไม่ได้ ใช้ปุ่มคัดลอกหรือคัดลอกลิงก์ด้านล่างได้'); }
    finally { shareHandoff = false; if (view) renderShare(); }
  }
  async function copyShare() {
    if (!shareActive || !canShare() || busy || loading || pendingShare || pendingWorkflow || shareHandoff) return;
    if (typeof navigator.clipboard?.writeText !== 'function') { manualShare('คัดลอกอัตโนมัติไม่ได้ แตะค้างที่ลิงก์ด้านล่างแล้วเลือกคัดลอก'); return; }
    try { await navigator.clipboard.writeText(shareActive.url); shareStatus('คัดลอกลิงก์เพื่อนคนนี้แล้ว', 'success'); }
    catch { manualShare('คัดลอกอัตโนมัติไม่ได้ แตะค้างที่ลิงก์ด้านล่างแล้วเลือกคัดลอก'); }
  }
  function renderWorkflow() {
    const primary = view.participant.role === 'primary', rounds = view.revisionRounds, queue = view.participant.queueRequest;
    const locked = busy || loading || ended || suspended || !!view.finalization || deadlinePassed() || paymentLockReported || paymentLocks(payment);
    q('primary-workflow').hidden = !primary; q('share-guide').hidden = !primary;
    q('revision-count').textContent = 'ปรับแล้ว ' + rounds.used + ' / 2';
    q('revision-state').textContent = rounds.pending ? 'รอปรับรอบ ' + rounds.pending.round + ' · ' + dateLabel(rounds.pending.requestedAt) + ' น.' : rounds.used >= 2 ? 'ใช้สิทธิ์ปรับตัวเลือกครบ 2 รอบแล้ว' : 'ขอปรับหรือเพิ่มตัวเลือกได้อีก ' + (2 - rounds.used) + ' รอบ จากทั้งหมด 2 รอบ';
    q('revision-open').disabled = locked || !!pendingWorkflow || !!pendingShare || !!rounds.pending || rounds.used >= 2;
    q('tbc-open').disabled = locked || !!pendingWorkflow || !!pendingShare || !selected.length || q('no-match').checked;
    q('tbc-cancel').hidden = !queue; q('tbc-cancel').disabled = locked || !!pendingWorkflow || !!pendingShare;
    if (queue) {
      const names = queue.modelIds.map(id => view.models.find(model => model.id === id)?.name).filter(Boolean).join(', ');
      q('tbc-state').textContent = Date.parse(queue.expiresAt) <= Date.now() || queue.selectionVersion !== view.selectionVersion
        ? 'คำขอ TBC เดิมหมดช่วงแล้ว กรุณาตรวจตัวเลือกก่อนส่งใหม่'
        : 'ส่งคำขอ TBC แล้ว: ' + names + ' · รอตรวจคิว ยังไม่ยืนยัน · ถึง ' + dateLabel(queue.expiresAt) + ' น.';
    } else q('tbc-state').textContent = 'ยังไม่มีคำขอ TBC';
    q('workflow-retry').hidden = !pendingWorkflow; q('workflow-retry').disabled = busy || loading || ended || suspended;
    if (pendingWorkflow && !q('workflow-status').textContent) q('workflow-status').textContent = 'มีคำขอเดิมรอยืนยัน กดตรวจและส่งรายการเดิมอีกครั้งได้';
    for (const id of ['revision-submit', 'revision-note', 'revision-cancel', 'tbc-submit', 'tbc-back']) q(id).disabled = busy;
    const closed = deadlinePassed();
    q('deadline-closed').hidden = !closed;
    q('deadline-closed').textContent = primary ? 'ผ่านกำหนดส่งข้อสรุปกลับ MMD แล้ว เปิดดูข้อมูลและคำตอบเดิมได้' : 'ผ่านกำหนดให้เพื่อนส่งตัวเลือกแล้ว เปิดดูข้อมูลและคำตอบเดิมได้';
    q('review-needed').hidden = !view.participant.needsReview && !rounds.pending;
    q('review-needed').textContent = rounds.pending ? 'กำลังปรับตัวเลือกตามคำขอ ยืนยันตัวเลือกสุดท้ายได้เมื่อได้รับชุดที่ปรับแล้ว' : 'มีตัวเลือกเพิ่มหรือปรับใหม่ กรุณาตรวจและส่งคำตอบอีกครั้ง';
  }
  function persistWorkflow(value) {
    if (!value) { pendingWorkflow = null; try { sessionStorage.removeItem(workflowStorageKey); } catch {} return; }
    const serialized = JSON.stringify(value);
    sessionStorage.setItem(workflowStorageKey, serialized);
    if (sessionStorage.getItem(workflowStorageKey) !== serialized) throw Error('workflow_storage_unavailable');
    pendingWorkflow = value;
  }
  function workflowError(error) {
    return ({friend_selection_closed: 'ผ่านกำหนดส่งตัวเลือกของเพื่อนแล้ว คำตอบเดิมยังเปิดดูได้', customer_return_closed: 'ผ่านกำหนดส่งกลับ MMD แล้ว คำตอบเดิมยังเปิดดูได้',
      selection_version_conflict: 'ชุดตัวเลือกมีการเปลี่ยนแปลง กรุณาตรวจชุดล่าสุดแล้วส่งอีกครั้ง', selection_review_required: 'กรุณาตรวจและส่งคำตอบสำหรับชุดล่าสุดก่อน',
      revision_pending: 'มีคำขอปรับที่กำลังรออยู่ ตรวจสถานะจากรายการเดิมได้', revision_limit_reached: 'ใช้สิทธิ์ปรับตัวเลือกครบ 2 รอบแล้ว',
      selection_finalized: 'ยืนยันตัวเลือกสุดท้ายแล้ว คำขอเพิ่มเติมนี้ยังไม่ได้บันทึก', selection_payment_locked: 'มีรายการชำระเงินแล้ว กรุณาแจ้งการเปลี่ยนแปลงผ่านหน้าติดตามงาน',
      workflow_storage_unavailable: 'หน้าต่างนี้เก็บคำขอที่รอยืนยันไม่ได้ กรุณาเปิดลิงก์เดิมในหน้าต่างปกติ'})[error.message]
      || 'ยังยืนยันผลไม่ได้ คำขอเดิมยังอยู่ กดตรวจและส่งคำขอเดิมอีกครั้งได้';
  }
  async function sendWorkflow() {
    if (!pendingWorkflow || busy || loading || !current()) return;
    const operation = pendingWorkflow;
    busy = true; renderAnswer();
    const message = operation.action === 'stars' ? 'กำลังบันทึกดาวความสนใจ…' : operation.action === 'tbc' ? 'กำลังส่งคำขอ TBC…' : 'กำลังส่งคำขอปรับตัวเลือก…';
    status(message); q('workflow-status').textContent = message;
    try {
      const result = await api(operation.action, operation.payload);
      if (suspended || ended) return;
      if (!result.receipt_id) throw Error('unconfirmed_save');
      const updated = validateView(result); persistWorkflow(null); applyView(updated, true, true);
      const saved = operation.action === 'stars' ? 'บันทึกดาวความสนใจแล้ว' : operation.action === 'tbc'
        ? operation.payload.model_ids.length ? 'ส่งคำขอ TBC แล้ว · รอตรวจคิว ยังไม่ยืนยัน' : 'ยกเลิกคำขอ TBC แล้ว'
        : 'ส่งคำขอปรับรอบ ' + view.revisionRounds.used + ' / 2 แล้ว';
      status(saved, 'success'); q('workflow-status').textContent = saved;
      if (q('revision-dialog').open) q('revision-dialog').close(); if (q('tbc-dialog').open) q('tbc-dialog').close();
    } catch (error) {
      if (suspended || ended || handleAccessError(error)) return;
      if (error.status >= 400 && error.status < 500) {
        persistWorkflow(null);
        try { applyView(await api('view'), true); } catch (refreshError) { if (handleAccessError(refreshError)) return; }
      }
      const copy = workflowError(error); status(copy, 'error'); q('workflow-status').textContent = copy;
      q('revision-error').textContent = copy; q('tbc-dialog-status').textContent = copy;
      if (pendingWorkflow) { if (q('revision-dialog').open) q('revision-dialog').close(); if (q('tbc-dialog').open) q('tbc-dialog').close(); }
    } finally { busy = false; renderAnswer(); }
  }
  async function startWorkflow(action, fields) {
    if (busy || loading || pendingWorkflow || pendingShare || !canMutate()) return;
    if (action !== 'stars' && view.participant.role !== 'primary') return;
    try { persistWorkflow({action, payload: {operation_id: crypto.randomUUID(), revision: view.participant.revision, selection_version: view.selectionVersion, ...fields}}); }
    catch { status(workflowError(Error('workflow_storage_unavailable')), 'error'); return; }
    await sendWorkflow();
  }
  function toggleStar(id) {
    if (!view?.models.some(model => model.id === id)) return;
    const stars = view.participant.starredModelIds;
    startWorkflow('stars', {model_ids: stars.includes(id) ? stars.filter(value => value !== id) : [...stars, id]});
  }
  function answerSummary(participant, models = view.models) {
    const response = participant.response, state = { pending: 'ยังไม่ได้ตอบ', draft: 'บันทึกเป็นร่าง', submitted: 'ส่งคำตอบแล้ว' }[participant.status];
    if (!response) return state;
    const choices = response.noMatch ? 'ยังไม่มีคนที่ตรงโจทย์' : (response.modelIds || []).map((id, i) => (i + 1) + '. ' + (models.find(m => m.id === id)?.name || 'โปรไฟล์ที่เคยเลือก')).join('\n');
    return [state, choices, response.note].filter(Boolean).join('\n');
  }
  function renderAnswer() {
    if (!view) return;
    const finalized = !!view.finalization;
    const locked = finalized || busy || loading || pendingWorkflow || pendingShare || !editing || ended || suspended || deadlinePassed() || paymentLockReported || paymentLocks(payment);
    for (const card of q('models').querySelectorAll('[data-model]')) {
      const rank = selected.indexOf(card.dataset.model), button = card.querySelector('[data-choose]');
      card.classList.toggle('selected', rank >= 0); button.setAttribute('aria-pressed', String(rank >= 0));
      button.textContent = rank >= 0 ? 'เลือกแล้ว · อันดับ ' + (rank + 1) : 'เลือกคนนี้'; button.disabled = locked;
      const star = card.querySelector('[data-star]'), interested = view.participant.starredModelIds.includes(card.dataset.model);
      star.textContent = interested ? '★' : '☆'; star.setAttribute('aria-pressed', String(interested));
      star.disabled = finalized || busy || loading || !!pendingWorkflow || !!pendingShare || ended || suspended || deadlinePassed();
    }
    q('ranked').replaceChildren();
    for (const [index, id] of selected.entries()) {
      const model = view.models.find(m => m.id === id); if (!model) continue;
      const row = node('li'), rank = node('span', String(index + 1)), label = node('span', model.name), actions = node('div');
      rank.className = 'rank'; label.className = 'rank-name'; actions.className = 'rank-actions';
      for (const [text, title, move] of [['↑', 'เลื่อน ' + model.name + ' ขึ้น', -1], ['↓', 'เลื่อน ' + model.name + ' ลง', 1], ['×', 'นำ ' + model.name + ' ออกจากตัวเลือก', 0]]) {
        const button = node('button', text); button.type = 'button'; button.setAttribute('aria-label', title);
        button.disabled = locked || (move === -1 && index === 0) || (move === 1 && index === selected.length - 1);
        button.onclick = () => { if (busy || pendingWorkflow || pendingShare || !editing || !canMutate()) return; if (!move) selected.splice(index, 1); else [selected[index], selected[index + move]] = [selected[index + move], selected[index]]; changed(); };
        actions.append(button);
      }
      row.append(rank, label, actions); q('ranked').append(row);
    }
    const noMatch = q('no-match').checked;
    q('empty-choice').hidden = selected.length > 0; q('empty-choice').textContent = noMatch ? 'ส่งเหตุผลเพิ่มเติมได้ เพื่อให้เราปรับตัวเลือกให้ตรงโจทย์' : 'ยังไม่ได้เลือกคนที่สนใจ';
    q('no-match').disabled = locked; q('note').disabled = locked;
    q('note-label').textContent = noMatch ? 'อะไรที่ยังไม่ตรงโจทย์' : 'สิ่งที่อยากให้เราเช็กเพิ่มเติม (ถ้ามี)';
    q('note-help').textContent = noMatch ? 'กรอกเหตุผลสั้น ๆ ก่อนส่ง เพื่อให้เราปรับตัวเลือกได้ตรงขึ้น' : 'แจ้งความชอบหรือเงื่อนไขเพิ่มเติมได้ไม่เกิน 1,000 ตัวอักษร';
    q('edit').hidden = finalized || editing || view.participant.status !== 'submitted'; q('edit').disabled = busy || loading || !!pendingWorkflow || !!pendingShare || ended || deadlinePassed() || paymentBusy || paymentLockReported || paymentLocks(payment);
    q('save-actions').hidden = finalized;
    q('draft').disabled = locked || conflicted; q('submit').disabled = locked || conflicted;
    q('submit').textContent = busy ? 'กำลังบันทึก…' : !editing && view.participant.status === 'submitted' ? 'ส่งคำตอบแล้ว' : view.participant.status === 'submitted' ? 'ส่งคำตอบใหม่' : 'ส่งคำตอบของฉัน';
    q('draft').textContent = view.participant.status === 'submitted' ? 'บันทึกเป็นร่าง' : 'บันทึกร่าง'; q('draft-note').hidden = finalized || !(editing && view.participant.status === 'submitted');
    const finalReady = view.participant.role === 'primary' && view.participant.status === 'submitted' && !editing && !dirty && !conflicted && !view.participant.needsReview && !view.revisionRounds.pending && !deadlinePassed();
    q('final-actions').hidden = !finalized && !finalReady;
    q('finalize-open').hidden = finalized; q('final-help').hidden = finalized;
    q('finalize-open').disabled = !finalReady || busy || loading || !!pendingWorkflow || !!pendingShare || ended || suspended;
    q('final-state').textContent = finalized ? (view.participant.role === 'primary' ? 'ยืนยันตัวเลือกสุดท้ายแล้ว' : 'ผู้เลือกหลักยืนยันตัวเลือกสุดท้ายแล้ว') + ' · ' + dateLabel(view.finalization.finalizedAt) : '';
    q('final-confirm-submit').disabled = busy || loading; q('final-cancel').disabled = busy;
    q('selection-count').textContent = noMatch ? 'ยังไม่มีคนที่ตรงโจทย์' : 'เลือกแล้ว ' + selected.length + ' / ' + view.brief.selection_limit + ' คน';
    q('selection-hint').textContent = dirty ? 'มีการแก้ไขที่ยังไม่ได้บันทึก' : view.participant.status === 'submitted' ? 'ส่งคำตอบแล้ว · แก้ไขได้' : view.participant.status === 'draft' ? 'บันทึกร่างแล้ว · ยังไม่ส่ง' : 'ให้ดาวได้โดยยังไม่ต้องเลือก';
    q('answer-state').textContent = view.participant.status === 'submitted' && !dirty ? 'ส่งคำตอบแล้ว' + (view.participant.response?.submittedAt ? ' · ' + dateLabel(view.participant.response.submittedAt) : '') : view.participant.status === 'draft' && !dirty ? 'บันทึกร่างแล้ว ยังไม่ได้ส่งคำตอบ' : 'เรียงลำดับคนที่สนใจ อันดับ 1 คือคนที่อยากเลือกมากที่สุด';
    if (finalized) { q('selection-hint').textContent = 'ยืนยันตัวเลือกสุดท้ายแล้ว'; q('answer-state').textContent = 'ปิดการแก้ไขหลังยืนยันตัวเลือกสุดท้าย'; }
    else if (deadlinePassed()) { q('selection-hint').textContent = 'ผ่านกำหนดส่งแล้ว · เปิดดูได้'; q('answer-state').textContent = 'เปิดดูคำตอบเดิมได้หลังผ่านกำหนดส่ง'; }
    if (paymentLockReported && dirty) q('answer-state').textContent = 'ตัวเลือกที่แก้ไขยังไม่ได้บันทึก';
    renderProfile(locked); renderWorkflow(); renderShare(); renderPayment(); renderJourney();
  }
  function renderJourney() {
    for (const panel of document.querySelectorAll('[data-journey-step]')) panel.hidden = Number(panel.dataset.journeyStep) !== journeyStep;
    for (const marker of document.querySelectorAll('[data-journey-marker]')) {
      if (Number(marker.dataset.journeyMarker) === journeyStep) marker.setAttribute('aria-current', 'step'); else marker.removeAttribute('aria-current');
    }
    q('step-back').hidden = journeyStep === 0; q('step-back').disabled = loading || ended || suspended;
    q('step-back').textContent = journeyStep === 3 ? 'กลับไปเลือก' : 'ย้อนกลับ';
    q('review').hidden = journeyStep === 3; q('review').disabled = loading || ended || suspended;
    q('review').textContent = ['เริ่มดูรายละเอียด', 'ดูตัวเลือก', 'ตรวจคำตอบ', 'ตรวจคำตอบ'][journeyStep];
    if (journeyStep === 0) { q('selection-count').textContent = 'Curated Selection'; q('selection-hint').textContent = 'เริ่มจากรายละเอียดงาน'; }
    if (journeyStep === 1) { q('selection-count').textContent = 'รายละเอียดงาน'; q('selection-hint').textContent = 'ตรวจเวลาและกำหนดส่ง'; }
  }
  function goToStep(step) {
    if (!view || ended || suspended || !Number.isInteger(step) || step < 0 || step > 3) return;
    journeyStep = step;
    try { sessionStorage.setItem(journeyStorageKey, String(step)); } catch {}
    renderAnswer();
    q(['intro-heading', 'heading', 'models-heading', 'answers-heading'][step]).focus({preventScroll: true});
    document.body.scrollIntoView({behavior: 'auto', block: 'start'});
  }
  function applyView(data, preserveEdits, ownMutation = false) {
    const oldRevision = view?.participant.revision; view = validateView(data);
    if (!current()) return;
    if (view.finalization) {
      preserveEdits = false; conflicted = false; comparison = null; pendingFinalOperation = null;
      q('conflict').hidden = true; if (q('final-confirm').open) q('final-confirm').close();
    }
    if (!(preserveEdits && dirty)) {
      selected = [...(view.participant.response?.modelIds || [])]; q('note').value = view.participant.response?.note || ''; q('no-match').checked = view.participant.response?.noMatch === true;
      dirty = false; editing = !view.finalization && (view.participant.status !== 'submitted' || view.participant.needsReview === true); pendingOperation = null;
      q('selection-locked').hidden = true; syncProfile();
    } else if (!ownMutation && oldRevision !== undefined && oldRevision !== view.participant.revision) {
      // The user's inputs survive a refresh. Replacing a newer response needs
      // an explicit choice from the comparison panel before another save.
      conflicted = true; comparison = view; showComparison();
    }
    // The API-authenticated role, not URL parameters, selects the approved hero.
    const heroRole = view.participant.role, heroTitle = heroRole === 'primary' ? 'MMD Present' : 'MMD Your Selection';
    const hero = q('presentation-hero');
    if (hero.getAttribute('src') !== heroes[heroRole]) hero.src = heroes[heroRole];
    hero.closest('.intro-card').dataset.role = heroRole;
    q('intro-heading').textContent = heroTitle;
    document.title = heroTitle + ' · MMD Privé';
    q('heading').textContent = view.brief.title; q('participant-label').textContent = 'คำตอบของ ' + view.participant.label;
    q('role-note').textContent = view.participant.role === 'primary' ? 'ลิงก์ลูกค้า · สรุปตัวเลือกและยืนยันกลับ MMD' : 'ลิงก์สำหรับเพื่อน · ให้ดาวและส่งตัวเลือกของคุณ';
    q('job-schedule').textContent = scheduleLabel(); q('intro-job-title').textContent = view.brief.title; q('intro-job-time').textContent = scheduleLabel();
    q('rules-selection').textContent = 'ให้ดาวเก็บคนที่สนใจ แล้วเรียงตัวเลือกได้ไม่เกิน ' + view.brief.selection_limit + ' คน';
    q('rules-role').textContent = view.participant.role === 'primary' ? 'ขอปรับตัวเลือกได้สูงสุด 2 รอบ ส่งคำตอบแล้วตรวจอีกครั้งก่อนยืนยันตัวเลือกสุดท้าย' : 'ส่งความเห็นของคุณก่อนกำหนดของเพื่อน ผู้เลือกหลักเป็นคนสรุปและยืนยันงาน';
    q('friend-deadline').textContent = dateLabel(view.deadlines.friendSelectionAt) + ' น. (เวลาไทย)';
    q('customer-deadline').textContent = dateLabel(view.deadlines.customerReturnAt) + ' น. (เวลาไทย)';
    q('expires').textContent = 'ลิงก์เปิดดูได้ถึง ' + dateLabel(view.expiresAt) + ' น. (เวลาไทย)';
    q('brief-copy').textContent = view.brief.details; q('personal-copy').textContent = view.participant.brief || ''; q('personal-brief').hidden = !view.participant.brief;
    q('model-count').textContent = view.models.length + ' คน'; q('instructions').textContent = '☆ เก็บคนที่สนใจ · เลือกได้ไม่เกิน ' + view.brief.selection_limit + ' คน';
    q('selection-footer').textContent = view.participant.role === 'primary'
      ? 'ส่งคำตอบแล้วตรวจอีกครั้งก่อนยืนยันตัวเลือกสุดท้าย เพื่อปล่อยคิวคนที่ไม่ได้เลือก รายละเอียดงานและการชำระเงินดูได้ในขั้นต่อไป โปรดเก็บลิงก์ รูป และข้อมูลไว้สำหรับงานนี้'
      : 'ความเห็นนี้เป็นของคุณ ส่งได้ถึงกำหนดของเพื่อน ผู้เลือกหลักเป็นคนยืนยันตัวเลือกสุดท้าย ขอเช็กคิว และดำเนินการชำระเงิน โปรดเก็บลิงก์ รูป และข้อมูลไว้สำหรับงานนี้';
    q('gate').hidden = true; q('workspace').hidden = false; q('sticky').hidden = false;
    invalidatePayment();
    armDeadlines(); watchSession(); renderModels();
    if (pendingWorkflow) status('มีคำขอเดิมรอยืนยัน กดตรวจและส่งคำขอเดิมอีกครั้งได้');
    if (canPresentPayment()) loadPayment();
  }
  async function refresh(preserveEdits = true) {
    if (loading || busy || ended || !accessValid || suspended) return;
    loading = true; q('retry').disabled = true; renderAnswer();
    try { const data = await api('view'); if (!suspended && !ended) applyView(data, preserveEdits); }
    catch (error) {
      if (suspended || ended || handleAccessError(error)) return;
      if (view && !q('workspace').hidden) status('ยังตรวจข้อมูลล่าสุดไม่ได้ ตัวเลือกที่กำลังแก้ไขยังอยู่ กรุณาลองอีกครั้ง', 'error');
      else gate('ยังเปิดข้อมูลไม่ได้', 'การเชื่อมต่อขัดข้อง กรุณาลองเปิดอีกครั้ง', true);
    } finally { loading = false; q('retry').disabled = false; renderAnswer(); }
  }
  function showComparison() {
    q('conflict').hidden = false; q('comparison').hidden = !comparison; q('compare').hidden = !!comparison;
    if (comparison) q('latest-answer').textContent = answerSummary(comparison.participant, comparison.models);
  }
  async function save(targetStatus) {
    if (busy || loading || pendingWorkflow || pendingShare || !editing || conflicted || !canMutate()) return;
    const note = q('note').value.trim(), noMatch = q('no-match').checked;
    let profile;
    if (view.participant.role === 'participant') {
      const nickname = q('respondent-nickname').value.trim(), contact = q('respondent-contact').value.trim();
      if ((targetStatus === 'submitted' && !nickname) || nickname.length > 60) { status('ใส่ชื่อเล่นสั้น ๆ เพื่อให้รู้ว่าคำตอบนี้เป็นของใคร', 'error'); q('respondent-nickname').focus(); return; }
      if (contact.length > 160 || (contact && !q('contact-permission').checked)) {
        q('contact-details').open = true; status(contact.length > 160 ? 'ใส่ LINE หรือเบอร์โทรไม่เกิน 160 ตัวอักษร' : 'หากฝากช่องทางติดต่อ กรุณาเลือกให้ MMD ติดต่อเรื่องงานนี้ได้', 'error');
        q(contact.length > 160 ? 'respondent-contact' : 'contact-permission').focus(); return;
      }
      profile = {nickname};
      if (contactRemoval) Object.assign(profile, {contact: '', contact_permission: false});
      else if (contactEdited && contact) Object.assign(profile, {contact, contact_permission: true});
    }
    if (targetStatus === 'submitted' && ((!noMatch && !selected.length) || (noMatch && !note))) {
      status(noMatch ? 'บอกเหตุผลที่ยังไม่ตรงโจทย์ก่อนส่ง' : 'เลือกคนที่สนใจ หรือเลือก “ยังไม่มีคนที่ตรงโจทย์”', 'error'); if (noMatch) { q('note-details').open = true; q('note').focus(); } return;
    }
    const fields = { revision: view.participant.revision, selection_version: view.selectionVersion, model_ids: [...selected], note, no_match: noMatch, status: targetStatus, ...(profile ? {profile} : {}) }, signature = JSON.stringify(fields);
    if (!pendingOperation || pendingOperation.signature !== signature) pendingOperation = { signature, payload: { ...fields, operation_id: crypto.randomUUID() } };
    busy = true; renderAnswer(); status(targetStatus === 'submitted' ? 'กำลังส่งคำตอบ…' : 'กำลังบันทึกร่าง…');
    try {
      const result = await api('save', pendingOperation.payload); if (suspended || ended) return;
      if (result.participant?.id !== participantId || !Number.isInteger(result.participant.revision) || !result.receipt_id) throw Error('unconfirmed_save');
      view = validateView({ ...view, ...result, participant: result.participant, finalization: result.finalization || view.finalization }); selected = [...(result.participant.response?.modelIds || [])]; q('note').value = result.participant.response?.note || '';
      q('no-match').checked = result.participant.response?.noMatch === true; syncProfile(); dirty = false; pendingOperation = null; editing = !view.finalization && result.participant.status !== 'submitted';
      status(result.participant.status === 'submitted' ? 'รับคำตอบของ ' + view.participant.label + ' แล้ว' : 'บันทึกร่างแล้ว กลับมาเลือกต่อได้จากลิงก์เดิม', 'success');
      invalidatePayment();
      if (canPresentPayment()) loadPayment();
    } catch (error) {
      if (suspended || ended || handleAccessError(error)) return;
      if (error.message === 'selection_finalized') {
        conflicted = true; comparison = null; showComparison();
        try { applyView(await api('view'), false); }
        catch (refreshError) { if (handleAccessError(refreshError)) return; }
        status('ตัวเลือกสุดท้ายได้รับการยืนยันแล้ว การแก้ไขนี้ยังไม่ได้บันทึก', 'error');
      } else if (error.message === 'selection_payment_locked') {
        paymentLockReported = true; editing = false; conflicted = false; comparison = null;
        q('conflict').hidden = true; q('selection-locked').hidden = false;
        status('งานนี้มีรายการชำระเงินหรือรับหลักฐานแล้ว ตัวเลือกที่แก้ไขยังไม่ได้บันทึก แจ้งการเปลี่ยนแปลงผ่านหน้าติดตามงานได้', 'error');
        await loadPayment(true);
      } else if (['friend_selection_closed', 'customer_return_closed', 'selection_version_conflict'].includes(error.message)) {
        try { applyView(await api('view'), true); } catch (refreshError) { if (handleAccessError(refreshError)) return; }
        status(workflowError(error), 'error');
      } else if (error.status === 409) { conflicted = true; comparison = null; showComparison(); status('ยังไม่ได้ทับคำตอบล่าสุด กรุณาเปรียบเทียบก่อนส่งอีกครั้ง', 'error'); }
      else status('ยังยืนยันการบันทึกไม่ได้ ตัวเลือกของคุณยังอยู่ กดอีกครั้งเพื่อลองใหม่', 'error');
    } finally { busy = false; renderAnswer(); }
  }
  function openFinalConfirmation() {
    if (busy || loading || pendingWorkflow || pendingShare || editing || dirty || conflicted || !canMutate() || view.participant.needsReview || view.revisionRounds.pending ||
        view.participant.role !== 'primary' || view.participant.status !== 'submitted') return;
    if (!pendingFinalOperation || pendingFinalOperation.revision !== view.participant.revision || pendingFinalOperation.selection_version !== view.selectionVersion) {
      pendingFinalOperation = {revision: view.participant.revision, selection_version: view.selectionVersion, operation_id: crypto.randomUUID(), confirmed: true};
    }
    q('final-confirm-choices').textContent = view.participant.response.noMatch ? 'ยังไม่มีคนที่ตรงโจทย์ · ปล่อยคิวทุกคนในชุดนี้' :
      view.participant.response.modelIds.map((id, index) => (index + 1) + '. ' + view.models.find(model => model.id === id).name).join('\n');
    q('final-confirm').showModal();
  }
  async function confirmFinalization() {
    if (!q('final-confirm').open || busy || loading || pendingWorkflow || pendingShare || !canMutate() || view.participant.needsReview || view.revisionRounds.pending || !pendingFinalOperation) return;
    if (editing || dirty || conflicted || pendingFinalOperation.revision !== view.participant.revision || pendingFinalOperation.selection_version !== view.selectionVersion) {
      q('final-confirm').close(); status('คำตอบเปลี่ยนแล้ว กรุณาตรวจตัวเลือกอีกครั้งก่อนยืนยัน', 'error'); return;
    }
    busy = true; renderAnswer(); status('กำลังยืนยันตัวเลือกสุดท้าย…');
    try {
      const result = await api('finalize', pendingFinalOperation); if (suspended || ended) return;
      if (result.participant?.id !== participantId || !result.finalization) throw Error('unconfirmed_finalization');
      applyView({...view, participant: result.participant, finalization: result.finalization}, false);
      status('ยืนยันตัวเลือกสุดท้ายแล้ว', 'success');
    } catch (error) {
      if (suspended || ended || handleAccessError(error)) return;
      if (error.status === 409) {
        try { applyView(await api('view'), false); } catch (refreshError) { if (handleAccessError(refreshError)) return; }
        status(view?.finalization ? 'ตัวเลือกสุดท้ายได้รับการยืนยันแล้ว' : 'คำตอบเปลี่ยนแล้ว กรุณาตรวจตัวเลือกก่อนยืนยันอีกครั้ง', view?.finalization ? 'success' : 'error');
      } else status('ยังยืนยันผลไม่ได้ กดยืนยันอีกครั้งเพื่อตรวจผลเดิม', 'error');
    } finally {
      busy = false; if (q('final-confirm').open) q('final-confirm').close(); renderAnswer();
    }
  }
  q('draft').onclick = () => save('draft'); q('submit').onclick = () => save('submitted');
  q('edit').onclick = () => { if (!busy && !pendingWorkflow && !pendingShare && !paymentBusy && !paymentLockReported && !paymentLocks(payment) && canMutate()) { editing = true; status('แก้ไขแล้วส่งคำตอบใหม่ได้ ก่อนกำหนดส่งของคุณ'); renderAnswer(); } };
  q('finalize-open').onclick = openFinalConfirmation; q('final-confirm-submit').onclick = confirmFinalization;
  q('final-cancel').onclick = () => { if (!busy) q('final-confirm').close(); };
  q('final-confirm').addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  q('note').addEventListener('input', () => { if (!busy && !pendingWorkflow && !pendingShare && editing && canMutate()) changed(); });
  q('respondent-nickname').addEventListener('input', () => { if (!busy && !pendingWorkflow && !pendingShare && editing && canMutate()) changed(); });
  q('respondent-contact').addEventListener('input', () => { if (!busy && !pendingWorkflow && !pendingShare && editing && canMutate()) { contactEdited = true; contactRemoval = false; changed(); } });
  q('contact-permission').addEventListener('change', () => { if (!busy && !pendingWorkflow && !pendingShare && editing && canMutate()) changed(); });
  q('contact-remove').onclick = () => {
    if (busy || pendingWorkflow || pendingShare || !editing || !canMutate() || !view.participant.profile?.contactProvided) return;
    contactEdited = true; contactRemoval = true; q('respondent-contact').value = ''; q('contact-permission').checked = false; changed();
  };
  q('share-guide').addEventListener('toggle', () => { if (q('share-guide').open && !shareRoster && !shareActive && !pendingShare) loadShareLinks(); });
  q('share-refresh').onclick = () => loadShareLinks(); q('share-retry').onclick = sendShare; q('share-add-submit').onclick = prepareNewFriend;
  q('share-native').onclick = nativeShare; q('share-copy').onclick = copyShare;
  q('share-replace-cancel').onclick = () => { if (!busy) { replacementTarget = null; q('share-replace-dialog').close(); } };
  q('share-replace-confirm').onclick = () => { if (q('share-replace-dialog').open && replacementTarget) prepareShare(replacementTarget, true); };
  q('share-replace-dialog').addEventListener('cancel', event => { if (busy) event.preventDefault(); else replacementTarget = null; });
  q('no-match').addEventListener('change', () => { if (!busy && !pendingWorkflow && !pendingShare && editing && canMutate()) { if (q('no-match').checked) { selected = []; q('note-details').open = true; } changed(); } });
  q('revision-open').onclick = () => {
    if (busy || pendingWorkflow || pendingShare || !canMutate() || view.participant.role !== 'primary' || view.revisionRounds.pending || view.revisionRounds.used >= 2) return;
    q('revision-help').textContent = 'คำขอครั้งนี้เป็นรอบ ' + (view.revisionRounds.used + 1) + ' จากสูงสุด 2 รอบ เพิ่มเติมเฉพาะคนที่ผ่านการคัดและตรวจรูปแล้ว';
    q('revision-error').textContent = ''; q('revision-dialog').showModal();
  };
  q('revision-submit').onclick = () => {
    const note = q('revision-note').value.trim();
    if (!note || note.length > 2000) { q('revision-error').textContent = 'บอกสิ่งที่อยากปรับสั้น ๆ ไม่เกิน 2,000 ตัวอักษร'; q('revision-note').focus(); return; }
    startWorkflow('revision-request', {note});
  };
  q('revision-cancel').onclick = () => { if (!busy) q('revision-dialog').close(); };
  q('tbc-open').onclick = () => {
    if (busy || pendingWorkflow || pendingShare || !canMutate() || view.participant.role !== 'primary' || !selected.length || selected.length > view.brief.selection_limit) return;
    q('tbc-choices').textContent = 'ขอเช็กคิว: ' + selected.map(id => view.models.find(model => model.id === id)?.name).filter(Boolean).join(', ');
    q('tbc-dialog-status').textContent = ''; q('tbc-dialog').showModal();
  };
  q('tbc-submit').onclick = () => { if (q('tbc-dialog').open && selected.length && selected.length <= view.brief.selection_limit) startWorkflow('tbc', {model_ids: [...selected]}); };
  q('tbc-back').onclick = () => { if (!busy) q('tbc-dialog').close(); };
  q('tbc-cancel').onclick = () => startWorkflow('tbc', {model_ids: []});
  q('workflow-retry').onclick = sendWorkflow;
  for (const id of ['revision-dialog', 'tbc-dialog']) q(id).addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  q('review').onclick = () => goToStep(journeyStep + 1); q('step-back').onclick = () => goToStep(journeyStep - 1);
  q('close-photos').onclick = () => q('photos').close(); q('retry').onclick = () => refresh(true);
  q('payment-refresh').onclick = () => loadPayment();
  q('payment-continue').onclick = () => openPayment('checkout');
  q('payment-recovery').onclick = event => { event.preventDefault(); openPayment('recovery'); };
  q('locked-recovery').onclick = event => { event.preventDefault(); openPayment('recovery', true); };
  q('locked-payment-retry').onclick = () => loadPayment(true);
  q('reload-locked-answer').onclick = () => refresh(false);
  q('compare').onclick = async () => {
    if (busy || loading || !current()) return;
    q('compare').disabled = true;
    try { comparison = validateView(await api('view')); if (!suspended && !ended) showComparison(); }
    catch (error) { if (!suspended && !ended && !handleAccessError(error)) status('ยังอ่านคำตอบล่าสุดไม่ได้ กรุณาลองอีกครั้ง', 'error'); }
    finally { q('compare').disabled = false; }
  };
  q('use-latest').onclick = () => {
    if (!comparison || busy || !current()) return;
    const latest = comparison; conflicted = false; comparison = null; q('conflict').hidden = true; applyView(latest, false); status('เปิดคำตอบล่าสุดแล้ว');
  };
  q('keep-local').onclick = () => {
    if (!comparison || busy || !current()) return;
    if (comparison.finalization || deadlinePassed()) { const latest = comparison; applyView(latest, false); return; }
    view = comparison; comparison = null; conflicted = false; pendingOperation = null; editing = true; dirty = true; q('conflict').hidden = true;
    renderAnswer(); status('เก็บตัวเลือกในหน้านี้ไว้แล้ว ตรวจแล้วกดส่งคำตอบอีกครั้ง');
  };
  addEventListener('pagehide', () => {
    suspended = true; clearTimeout(sessionTimer); clearTimeout(expiryTimer); releaseImages(); clearShareLink(); shareRoster = null; q('workspace').hidden = true; q('sticky').hidden = true; closeDialogs();
  });
  addEventListener('pageshow', event => {
    if (event.persisted && accessValid && !ended) { suspended = false; busy = false; loading = false; gate('กำลังเปิด Presentation', 'กำลังตรวจข้อมูลล่าสุด…', false); refresh(true); }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && view && !suspended && !busy && !loading && !shareHandoff && current()) {
      clearShareLink(); shareRoster = null;
      refresh(true).then(() => { if (q('share-guide').open && !pendingShare) loadShareLinks(); });
    }
  });
  if (!accessValid) { gate('กรุณาเปิดลิงก์สำหรับคุณ', 'เปิดลิงก์ฉบับเต็มที่ได้รับ เพื่อดูโปรไฟล์และส่งคำตอบของคุณ', false); return; }
  refresh(false);
}
