'use strict';
// Bounded tab-local diagnostics only: no identity, storage, network or raw errors.
(() => {
  try {
    const ref = crypto.randomUUID();
    const rows = [], seen = new Set();
    let boot = false;
    const codes = new Set(['bridge_load_failed','script_load_failed','preboot_error','preboot_rejection','bridge_missing','boot_entered']);
    const emit = code => {
      if (!codes.has(code) || seen.has(code) || rows.length >= 6) return;
      seen.add(code);
      const row = Object.freeze({event:'qa_boot_diagnostic', flow_ref:ref, code});
      rows.push(row);
      try { console.info(row); } catch {}
    };
    window.addEventListener('error', event => {
      if (boot) return;
      if (event.target instanceof HTMLScriptElement) {
        let bridge = false;
        try { bridge = new URL(event.target.src, location.href).pathname === '/my-mmd-next-lv/bridge.js'; } catch {}
        emit(bridge ? 'bridge_load_failed' : 'script_load_failed');
      } else emit('preboot_error');
    }, true);
    window.addEventListener('unhandledrejection', () => { if (!boot) emit('preboot_rejection'); });
    Object.defineProperty(window, 'MMDBootDiagnostic', {value:Object.freeze({
      enter() { if (!window.MMDBridge?.provider) emit('bridge_missing'); boot = true; emit('boot_entered'); },
      snapshot() { return rows.slice(); },
    })});
  } catch {} // Diagnostics must never stop the application.
})();
