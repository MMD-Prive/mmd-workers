// Run once before the original router is constructed. A fresh Home document
// must use its URL, while explicit subpages keep their existing navigation.
export function prepareR5OriginalEntry(deployment, window) {
  const root = deployment?.root;
  if (typeof root !== "string" || !window?.location ||
      window.location.pathname !== root && window.location.pathname !== root + "/") return false;
  const state = window.history?.state;
  if (!state || Object.prototype.toString.call(state) !== "[object Object]" ||
      !Object.hasOwn(state, "__tempLocation") && !Object.hasOwn(state, "__tempKey")) return false;
  const next = { ...state };
  delete next.__tempLocation;
  delete next.__tempKey;
  window.history.replaceState(next, "", window.location.href);
  return true;
}
