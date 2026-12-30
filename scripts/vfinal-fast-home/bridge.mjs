// Preserve the original normalizers and keep session proof out of display data.
export function bindBridge(source) {
  function change(s, a, b) {
    if (s.split(a).length !== 2) throw Error('Bridge source drift');
    return s.replace(a, () => b);
  }
  let b = source;
  b=change(b,'body:JSON.parse(l)', 'proof:a.headers.get("X-MMD-Session-Proof"),body:JSON.parse(l)');
  b=change(b,'async function A(e,n){','const tags=new WeakMap;function tagged(v,p){const out={...v};tags.set(out,p);return out}async function A(e,n){');
  b=change(b,'status:t,body:r}=await R','status:t,body:r,proof:tag}=await R');
  b=change(b,'return n(r)}function Se','return tagged(n(r),tag)}function Se');
  b=change(b,'let{body:e}=await R(bn,{method:"GET"});return En(e)','let{body:e,proof:tag}=await R(bn,{method:"GET"});return tagged(En(e),tag)');
  b=change(b,'window.MMDBridge={','window.MMDBridge={proofOf:v=>tags.get(v),');
  b=change(b,'fetch(e,{credentials:"same-origin",...n','fetch(e,{credentials:"same-origin",cache:"no-store",redirect:"error",...n');
  return b;
}
