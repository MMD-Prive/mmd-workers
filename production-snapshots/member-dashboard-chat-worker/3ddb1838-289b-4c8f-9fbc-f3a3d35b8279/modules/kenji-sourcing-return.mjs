// Runs inside the existing authenticated Home after its own app initialization.
export function restoreSourcing(){
  if(location.hash!=='#kenji-model-request')return;
  async function open(){
    let draft;
    try{draft=JSON.parse(sessionStorage.getItem('kenji.sourcing.draft'))}catch{return}
    if(!draft || Date.now()-draft.at>600000)return;
    const button=document.querySelector('[data-new-model-request]');
    if(!button || !document.body.classList.contains('app-entered'))return;
    observer.disconnect();
    // Verify the current LINE scope before displaying any previous draft.
    const res=await fetch('/member/kenji',{cache:'no-store',credentials:'same-origin'});
    if(!res.ok)return;
    const page=new DOMParser().parseFromString(await res.text(),'text/html');
    if(!draft.thread || page.body.dataset.thread!==draft.thread)return;
    button.click();
    const field=document.querySelector('#sourcing-spec');
    if(!field || field.disabled || document.querySelector('#requested-model-mode')?.value!=='new')return;
    if(!field.value)field.value=draft.spec;
    field.dispatchEvent(new Event('input',{bubbles:true}));field.focus();
    history.replaceState(history.state,'',location.pathname+location.search);
    sessionStorage.removeItem('kenji.sourcing.draft');
  }
  const observer=new MutationObserver(()=>open().catch(()=>{}));
  observer.observe(document.body,{attributes:true,attributeFilter:['class']});
  open().catch(()=>{});
}
