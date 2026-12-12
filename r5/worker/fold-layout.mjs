export const foldStyles = `
  * { box-sizing: border-box }
  :root { font-family: system-ui, -apple-system, sans-serif; color-scheme: light }
  body {
    margin: 0; color: #2b201e; background: #f6f3ed;
    background-image: radial-gradient(ellipse at top, #f6f3ed, transparent 620px);
  }
  body[data-fold-world=sigil] {
    color-scheme: dark; color: #f3eadb; background: #101315;
    background-image: radial-gradient(ellipse at top, #101315, transparent 620px);
  }
  body[data-fold-world=neutral] { color: #252525; background: #f5f5f5 }
  main { max-width: 450px; margin: auto; padding: 13px 15px 22px }
  h1, h2, p, dl { margin: 0 }
  h1 { font-size: clamp(24px, 7vw, 30px); line-height: 1.2; letter-spacing: -.035em }
  h2 { font-size: 19px; line-height: 1.25; overflow-wrap: anywhere }
  a { color: inherit }
  a:focus-visible, summary:focus-visible { outline: 2px solid currentColor; outline-offset: 3px }
  .masthead { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 14px }
  .language { display: flex; gap: 2px; border: 1px solid currentColor; border-radius: 22px; padding: 2px }
  .language a { display: grid; place-items: center; min-width: 37px; min-height: 38px; padding-inline: 4px; border-radius: 20px; font-size: 12px; text-decoration: none }
  .language a[aria-current=true] { background: #2b201e; color: #fff9f0 }
  [data-fold-world=sigil] .language a[aria-current=true] { background: #dfc08b; color: #21180d }
  section {
    --surface: #fcfaf5; --surface-low: #f3e8df; --ink: #221e1d;
    --muted: #67544c; --line: #d6cfc3; --accent: #98162b; --on-accent: #fff7ef;
    background: var(--surface); color: var(--ink); border: 1px solid var(--line);
    border-radius: 20px; padding: 12px; margin-bottom: 9px;
    box-shadow: 0 9px 28px #2c100b0b;
  }
  section[data-fold-side=sigil] {
    --surface: #201d19; --surface-low: #2b251d; --ink: #f1ede4;
    --muted: #cebea4; --line: #443f37; --accent: #dfc08b; --on-accent: #23190d;
    box-shadow: 0 9px 28px #0004;
  }
  header img { width: 78px; height: 33px; object-fit: contain; object-position: left center; display: block }
  .job-heading { display: flex; align-items: center; justify-content: space-between; gap: 9px; margin-bottom: 10px }
  .status { font-size: 12px; font-weight: 700; color: var(--accent); background: var(--surface-low); border-radius: 9px; padding: 4px 7px; text-align: center }
  .job-hero {
    position: relative; isolation: isolate; display: grid; align-items: end;
    min-height: clamp(150px, 45vw, 196px); overflow: hidden;
    padding: 14px; border-radius: 13px; color: #fff9ef; background: #231b17;
  }
  .job-hero::after {
    content: ""; position: absolute; inset: 0; z-index: -1;
    background: linear-gradient(180deg, transparent 51%, #160f0b00 62%, #160f0bcf 100%),
      linear-gradient(65deg, #160f0b88, transparent 51%);
  }
  .job-hero h2 { font-size: 21px; line-height: 1.24 }
  .hero-photo {
    position: absolute; inset: 0; z-index: -2;
    display: block; width: 100%; height: 100%; object-fit: cover; object-position: center top;
  }
  [data-view=console] .job-hero { min-height: clamp(145px, 42.5vw, 178px) }
  [data-view=tart] .job-hero { min-height: clamp(150px, 47vw, 204px) }
  .next, .job-summary { font-size: 13px; line-height: 1.4; overflow-wrap: anywhere }
  .next { margin-top: 8px; color: var(--muted) }
  .fold-facts { display: grid; grid-template-columns: minmax(0, 35%) minmax(0, 1fr); gap: 3px 8px;
    margin-top: 9px; padding: 8px 9px; border-radius: 11px; background: var(--surface-low);
    font-size: 13px; line-height: 1.4; overflow-wrap: anywhere }
  .fold-facts dt, small { color: var(--muted) }
  .fold-facts dd { margin: 0 }
  small { display: block; overflow-wrap: anywhere; font: 11px ui-monospace, monospace; margin-top: 7px }
  nav { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin-top: 8px }
  button { border-radius: 8px; border: 1px solid var(--line); color: var(--muted); background: var(--surface-low); padding: 3px 8px; font: inherit; font-size: 12px }
  .primary { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%;
    min-height: 44px; border-radius: 11px; padding: 8px 11px; background: var(--accent); color: var(--on-accent);
    font-size: 14px; font-weight: 700; text-decoration: none }
  details { margin-top: 8px }
  summary { cursor: pointer; padding: 9px; min-height: 40px; border-radius: 11px; font-size: 14px; font-weight: 650; background: var(--surface-low, #ffffff12) }
  details[open] > summary { margin-bottom: 7px }
  .fold-back { padding-top: 3px; font-size: 13px }
  .fold-back a { display: inline-flex; align-items: center; min-height: 44px; text-underline-offset: 3px }
  .error { padding: 16px }
`;
