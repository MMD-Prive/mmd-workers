// The flag only suppresses the intro on repeated visits. It never selects a lane.
(() => {
  const dialog=document.querySelector('dialog.blend-opening');
  if (!dialog || !dialog.showModal) return;
  const key='tart.r5.opening.'+document.body.dataset.foldWorld;
  try { if (sessionStorage.getItem(key)) return; } catch {}
  dialog.showModal();
  try { sessionStorage.setItem(key,'1'); } catch {}
  setTimeout(()=>{if(dialog.open)dialog.close()},3200);
})();
function openPanel(){
  if (location.hash==='#account') document.getElementById('account')?.setAttribute('open','');
}
openPanel();
addEventListener('hashchange',openPanel);
