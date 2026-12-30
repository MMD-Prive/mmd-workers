// Offline composer for the pinned isolated QA export. The V Final origin is unchanged.
import {bundleHash} from './staging.mjs';

export const neutralBase = '886e3c20-73af-4cc3-a151-bf88574b56a6';
const pin = '77d5006a8748955cbd78e29bbf6da2011303c71dba18fad4785a2b103b6a2847';

// Inserted inside the existing SHA-checked runtime adapter, before its other edits.
export function neutralRuntime(once) {
  once("const worldPending = () => rt.session === 'checking' && !worldInUrl && !OPENING.includes(current);",
       "const worldPending = () => rt.session !== 'ok';");
  once('app.innerHTML = `<main>${RT.pendingWorld()}</main>`;', [
    "document.documentElement.dataset.mmdApp = '2027';",
    "if (R.session !== 'checking') {",
    "  app.innerHTML = '<main role=\"status\"><a href=\"/my-mmd/entry\">ยังยืนยันบัญชีไม่ได้ · ลองอีกครั้ง</a></main>';",
    "  document.title = 'ยังยืนยันบัญชีไม่ได้';",
    "  delete document.documentElement.dataset.mmdWorld;",
    "  return;",
    "}",
    'app.innerHTML = `<main>${RT.pendingWorld()}</main>`;'
  ].join('\n    '));
}

// The skin scripts run before next-runtime. Hide their provisional render even on slow connections.
export const curtain = 'html:not([data-mmd-world]) #app:not(.world-pending){display:none!important}' +
  'html:not([data-mmd-world]) #app.world-pending main[role=status]{display:grid;place-items:center;min-height:70vh}' +
  'html:not([data-mmd-world]) #app.world-pending main[role=status] a{color:inherit}';

export function composeNeutral(version,files) {
  if (version !== neutralBase || Object.keys(files).length !== 156 || bundleHash(files) !== pin)
    throw Error('QA baseline mismatch');
  const entry = 'entry3250.mjs', shell = 'hardlock-home.mjs';
  function insert(name,anchor,extra) {
    const source = files[name].toString();
    if (source.split(anchor).length !== 2) throw Error('QA anchor mismatch: '+name);
    return source.replace(anchor,()=>anchor+extra);
  }
  return {...files,
    [entry]:insert(entry,'function adapt(source,watch,clear) {','\n  ('+neutralRuntime+')(once);'),
    [shell]:insert(shell,`if (key==='_qa-receipt.css') return new Response(request.method==='HEAD'?null:"`,curtain)
  };
}
