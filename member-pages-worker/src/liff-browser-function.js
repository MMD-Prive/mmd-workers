// Rebundling the live Worker can rename esbuild's keepNames helper (__name2, etc.).
// Browser functions are serialized without the Worker scope and share the shell's __name.
export function serializeLiffBrowserFunction(fn) {
  return fn.toString().replace(/\b__name\d+(?=\s*\()/g, '__name');
}
