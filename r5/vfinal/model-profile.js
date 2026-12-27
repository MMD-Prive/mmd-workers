// V Final local preview. No LINE, cart checkout, messaging or live API.
(() => {
 const get=id=>document.getElementById(id);
 const text=document.body.dataset,key=text.key,base='/my-mmd/profiles/';
 const fav=get('fav'),add=get('add-cart'),message=get('message');
 const url=(path,params)=>base+path+'?'+new URLSearchParams({id:key,...params});
 const opts={cache:'no-store',redirect:'error',credentials:'same-origin'};
 const post=(op,id=key)=>fetch(url('action',{id,op}),{...opts,method:'POST',headers:{'X-Profile-Preview':'1'}});
 function report(){message.hidden=false;message.textContent=text.error;setTimeout(()=>message.hidden=true,2700)}
 let busy=false;
 function basket(items){
   const dialog=document.createElement('dialog');
   dialog.className='cart-sheet';
   dialog.append(...get('basket').content.cloneNode(true).firstElementChild.childNodes);
   dialog.querySelector('[data-close]').onclick=()=>dialog.close();
   const rows=dialog.querySelector('[data-rows]');
   if(!items.length)rows.textContent=text.emptycart;
   for(const entry of items){
     const row=document.createElement('div'),title=document.createElement('strong'),remove=document.createElement('button');
     row.className='cart-row';title.textContent=entry.name;
     remove.className='plain';remove.textContent=text.remove;
     remove.onclick=async()=>{dialog.close();await action('remove',entry.id,true)};
     row.append(title,remove);rows.append(row);
   }
   dialog.onclose=()=>dialog.remove();
   document.body.append(dialog);dialog.showModal();
 }
 async function action(op,id=key,show=false){
   if(busy)return;
   busy=true;
   try{
     const r=await post(op,id);
     if(!r.ok)throw Error();
     const state=await r.json();
     if(id===key){
       fav.setAttribute('aria-pressed',String(state.fav));
       fav.textContent=(state.fav?'♥':'♡')+' Fav';
     }
     const has=state.cart.some(i=>i.id===key);
     add.textContent=has?text.view:text.add;
     document.querySelector('[data-cart-count]').textContent=state.cart.length||'';
     if(show)basket(state.cart);
   }catch{report()}finally{busy=false}
 }
 fav.onclick=()=>action(fav.getAttribute('aria-pressed')==='true'?'unfav':'fav');
 add.onclick=()=>action('cart',key,true);
 document.querySelector('[data-open-cart]').onclick=()=>action('list',key,true);
 // Fetch the list only on demand. It is scoped to the mock member and the current world.
 const tiles=[...document.querySelectorAll('[data-item]')];
 for(const tile of tiles){
   if(tile.dataset.kind==='photo'){
     const image=new Image();image.draggable=false;image.alt='';
     image.onerror=()=>{tile.hidden=true};
     image.src=url('media',{mode:'thumbnail',item:tile.dataset.item});
     tile.append(image);
   }
   tile.onclick=()=>show(tiles.filter(b=>!b.hidden),tile,false);
 }
 for(const b of document.querySelectorAll('[data-protected]'))b.onclick=()=>show([b],b,true);
 // Gallery media are requested one slide at a time, after the click.
 function show(items,button,restricted){
   if(document.querySelector('dialog[open]'))return;
   const dialog=document.createElement('dialog');
   dialog.className='viewer';dialog.setAttribute('aria-label',button.getAttribute('aria-label')||button.textContent);
   const status=document.createElement('span');status.setAttribute('role','status');
   const counter=document.createElement('output');counter.className='counter';
   function control(name,label,symbol,handler){
     const el=document.createElement('button');el.className='overlay-button '+name;
     el.setAttribute('aria-label',label);el.textContent=symbol;el.onclick=handler;dialog.append(el);return el;
   }
   const close=control('close',text.close,'×',dismiss);
   const prev=control('prev',text.prev,'‹',()=>select(position-1)),next=control('next',text.next,'›',()=>select(position+1));
   dialog.append(status,counter);document.body.append(dialog);
   let position=items.indexOf(button),media,blob,serial=0,timer,startX;
   const controller=new AbortController();
   function cleanup(){
     clearTimeout(timer);
     if(media){if(media.tagName==='VIDEO')media.pause();media.removeAttribute('src');media.remove();media=null}
     if(blob)URL.revokeObjectURL(blob);
     blob=null;
   }
   function dismiss(){
     if(!dialog.open)return;
     const back=history.state?.profileViewer===true;
     serial++;controller.abort();cleanup();dialog.close();dialog.remove();
     window.removeEventListener('popstate',dismiss);
     window.removeEventListener('pagehide',dismiss);
     if(back)history.back();
     if(!button.disabled)button.focus({preventScroll:true});
   }
   async function select(i){
     if(i<0||i>=items.length)return;
     const current=++serial;
     cleanup();position=i;
     prev.disabled=i===0;next.disabled=i===items.length-1;
     counter.hidden=restricted;counter.textContent=(i+1)+' / '+items.length;
     const row=items[i].dataset,k=restricted?row.protected:row.item,film=k==='film'||row.kind==='clip';
     status.textContent=text.loading;
     try{
       const r=await (restricted?post(k):fetch(url('media',{item:k,mode:'media'}),{...opts,signal:controller.signal}));
       if(!r.ok || r.headers.get('content-type')!==(film?'video/mp4':'image/png'))throw Error();
       if(restricted && film){button.disabled=true;button.textContent=text.used}
       const data=await r.blob();
       if(serial!==current)return;
       media=document.createElement(film?'video':'img');media.draggable=false;
       blob=URL.createObjectURL(data);media.src=blob;media.oncontextmenu=e=>e.preventDefault();
       if(film){
         media.controls=!restricted;media.playsInline=true;media.muted=true;
         if(restricted)media.onended=dismiss;
       }else{
         media.alt=items[i].getAttribute('aria-label')||text.photo;
         await media.decode();
         if(current!==serial)return;
       }
       status.textContent='';dialog.append(media);
       if(film)await media.play();
       else if(restricted)timer=setTimeout(dismiss,3000);
     }catch{
       if(current===serial){cleanup();status.textContent=text.error}
     }
   }
   dialog.oncancel=e=>{e.preventDefault();dismiss()};
   dialog.onkeydown=e=>{
     if(e.target.tagName==='VIDEO'||restricted)return;
     if(e.key==='ArrowLeft')select(position-1);
     if(e.key==='ArrowRight')select(position+1);
   };
   if(!restricted){
     dialog.ontouchstart=e=>{startX=e.touches[0]?.clientX};
     dialog.ontouchend=e=>{const dx=e.changedTouches[0]?.clientX-startX;if(Math.abs(dx)>50)select(position+(dx<0?1:-1))};
   }
   window.addEventListener('popstate',dismiss);window.addEventListener('pagehide',dismiss);
   history.pushState({profileViewer:true},'');dialog.showModal();close.focus();select(position);
 }
})();
