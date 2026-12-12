const mediaId = /^media_(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i;
const modelKey = /^[a-z0-9][a-z0-9_-]{0,79}$/i;

export function approvedProfile(payload, key) {
  if (!modelKey.test(key) || payload?.ok !== true || payload.asset_policy !== 'approved_media_registry_v1') return null;
  const matches = (Array.isArray(payload.items) ? payload.items : []).filter(row =>
    row?.scope === 'public' && typeof row.model_key === 'string' && row.model_key.toLowerCase() === key.toLowerCase());
  if (matches.length !== 1 || typeof matches[0].display_name !== 'string') return null;
  const model = matches[0];
  if (!model.public_profile || typeof model.public_profile !== 'object' || Array.isArray(model.public_profile)) return null;
  return {model};
}

async function fetchProfile(key) {
  const url = new URL('/api/member/app/model-profile',location.origin);
  url.searchParams.set('model',key);
  const response = await fetch(url,{credentials:'same-origin',cache:'no-store',redirect:'error'});
  return response.ok ? approvedProfile(await response.json(),key) : null;
}

async function hasPrivateMedia(key) {
  // Availability is an indicator only. This API does not prove the booking's
  // deposit or authorize delivery, so this screen never requests a grant.
  const url = new URL('/api/member/app/private-teaser/availability',location.origin);
  url.searchParams.set('model_slug',key);
  const response = await fetch(url,{credentials:'same-origin',cache:'no-store',redirect:'error'});
  const body = response.ok ? await response.json() : null;
  return body?.ok === true && body.availability?.eligible === true;
}

async function openProfile({model},key) {
  const media = [];
  if (/^rec[a-z0-9]{14}$/i.test(model.model_id || '')) {
    const endpoint = '/api/member/app/profile-media?';
    const query = new URLSearchParams({model_id:model.model_id});
    try {
      const response = await fetch(endpoint + query,{credentials:'same-origin',cache:'no-store',redirect:'error'});
      const body = response.ok ? await response.json() : null;
      if (body?.ok === true && Array.isArray(body.media)) {
        for (const item of body.media) {
          if (!mediaId.test(item?.media_id) || !['photo','clip'].includes(item.kind)) continue;
          const url = endpoint + new URLSearchParams({model_id:model.model_id,media:item.media_id});
          media.push({id:item.media_id,kind:item.kind,url});
        }
      }
    } catch {}
  }
  const get = id => document.getElementById(id);
  const details = model.public_profile || {};
  const name = typeof details.folder_display_name === 'string' ? details.folder_display_name : model.display_name;
  get('model-name').textContent = name;
  get('cart-name').textContent = name;
  const tiers = new Map([['standard','Standard'],['premium','Premium'],['vip','VIP'],['exclusive','Exclusive']]);
  const tier = tiers.get(String(model.access_folder || '').toLowerCase());
  if (tier) {
    const badge = document.createElement('span');
    badge.textContent = tier;
    get('service').append(badge);
  }
  const lanes = Array.isArray(details.work_capabilities) ? details.work_capabilities : [];
  if (lanes.includes('pn')) {
    const badge = document.createElement('span');
    badge.textContent = lanes.includes('vip') ? 'PN + VIP' : 'PN เท่านั้น';
    get('service').append(badge);
  }
  const customerLanes = new Map([['straight','Straight'],['gay','Gay'],['both','Straight / Gay']]);
  const fields = [
    ['สายงาน',customerLanes.get(details.customer_lane)],
    ['ส่วนสูง',Number.isFinite(model.height_cm) ? model.height_cm + ' ซม.' : ''],
    ['น้ำหนัก',Number.isFinite(model.weight_kg) ? model.weight_kg + ' กก.' : ''],
    ['รูปร่าง',model.body_type],['สีผิว',model.skin_tone],
    ['จังหวัด',details.province],['สัญชาติ',details.nationality],
  ];
  for (const [label,value] of fields) {
    if (typeof value !== 'string' || !value) continue;
    const group = document.createElement('div');
    const term = document.createElement('dt');
    const detail = document.createElement('dd');
    term.textContent = label;
    detail.textContent = value;
    group.append(term,detail);
    get('facts').append(group);
  }
  const cart = get('cart-sheet');
  const viewer = get('viewer');
  const rail = get('rail');
  const list = get('public-media');
  let position = 0;
  const storageKey = 'my-mmd-profile:' + key.toLowerCase() + ':';
  const read = name => {try {return localStorage.getItem(storageKey + name) === '1';} catch {return false;}};
  const save = (name,value) => {try {localStorage.setItem(storageKey + name,value ? '1' : '0');} catch {}};
  let fav = read('fav');
  let inCart = read('cart');
  const renderActions = () => {
    get('fav').setAttribute('aria-pressed',String(fav));
    get('fav').textContent = fav ? '♥ Fav' : '♡ Fav';
    get('add-cart').textContent = inCart ? 'ดูตะกร้า · 1' : 'Add to cart';
    document.querySelector('[data-cart-count]').textContent = inCart ? '1' : '0';
    get('cart-empty').hidden = inCart;
    get('cart-row').hidden = !inCart;
  };
  get('fav').onclick = () => {fav = !fav; save('fav',fav); renderActions();};
  get('add-cart').onclick = () => {inCart = true; save('cart',true); renderActions(); cart.showModal();};
  document.querySelector('[data-open-cart]').onclick = () => cart.showModal();
  get('close-cart').onclick = () => cart.close();
  get('remove-cart').onclick = () => {inCart = false; save('cart',false); renderActions(); get('close-cart').focus();};
  renderActions();

  const renderPosition = () => {
    get('counter').textContent = (position + 1) + ' / ' + media.length;
    get('prev').disabled = position === 0;
    get('next').disabled = position >= media.length - 1;
    [...rail.children].forEach((slide,index) => {if (index !== position) slide.querySelector('video')?.pause();});
  };
  const select = index => {
    position = Math.max(0,Math.min(media.length - 1,index));
    rail.scrollTo({left:position * rail.clientWidth,behavior:'instant'});
    renderPosition();
  };
  const showGallery = index => {
    if (viewer.open || !media[index]) return;
    history.pushState({profileViewer:true}, '', location.href);
    for (const item of media) {
      const slide = document.createElement('div');
      slide.className = 'slide';
      const asset = document.createElement(item.kind === 'photo' ? 'img' : 'video');
      asset.src = item.url;
      asset.draggable = false;
      if (item.kind === 'photo') asset.alt = 'ภาพโปรไฟล์';
      else {asset.controls = true; asset.playsInline = true; asset.preload = 'none';}
      slide.append(asset);
      rail.append(slide);
    }
    viewer.showModal();
    document.body.classList.add('gallery-open');
    select(index);
  };
  window.addEventListener('popstate', () => { if (viewer.open) viewer.close(); });
  viewer.addEventListener('close',() => {
    if (history.state?.profileViewer === true) history.back();
    rail.querySelectorAll('video').forEach(video => video.pause());
    rail.replaceChildren();
    document.body.classList.remove('gallery-open');
  });
  get('close').onclick = () => viewer.close();
  get('prev').onclick = () => select(position - 1);
  get('next').onclick = () => select(position + 1);
  rail.addEventListener('scroll',() => {
    if (!viewer.open || !rail.clientWidth) return;
    position = Math.round(rail.scrollLeft / rail.clientWidth);
    renderPosition();
  },{passive:true});
  viewer.addEventListener('keydown',event => {
    if (!['ArrowLeft','ArrowRight'].includes(event.key) || event.target.tagName === 'VIDEO') return;
    event.preventDefault();
    select(position + (event.key === 'ArrowRight' ? 1 : -1));
  });
  const firstPhoto = media.findIndex(item => item.kind === 'photo');
  const hero = document.querySelector('.hero');
  if (firstPhoto >= 0) {
    hero.querySelector('img').src = media[firstPhoto].url;
    hero.hidden = false;
    hero.onclick = () => showGallery(firstPhoto);
  }
  get('public-title').hidden = false;
  get('public-media-status').hidden = media.length > 0;
  media.forEach((item,index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label',(item.kind === 'photo' ? 'เปิดรูป ' : 'เปิดคลิป ') + (index + 1));
    if (item.kind === 'photo') {
      const img = document.createElement('img');
      img.src = item.url;
      img.alt = '';
      button.append(img);
    } else button.textContent = '▶';
    button.onclick = () => showGallery(index);
    list.append(button);
  });
  get('load-status').hidden = true;
  get('profile-view').hidden = false;
  const booking = new URLSearchParams(location.search).get('booking');
  const showPrivate = () => {
    get('private-badge').hidden = false;
    get('private-panel').hidden = false;
  };
  hasPrivateMedia(key).then(available => {if (available) showPrivate();}).catch(() => {});
  if (booking && /^[a-z0-9][a-z0-9_.:-]{0,159}$/i.test(booking) && /^rec[a-z0-9]{14}$/i.test(model.model_id || '')) {
    const context = {purpose:'profile_booking_deposit',booking,model_id:model.model_id};
    const base = '/api/member/app/private-teaser/';
    const options = {credentials:'same-origin',cache:'no-store',redirect:'error'};
    const status = document.querySelector('#private-panel p');
    fetch(base + 'availability?' + new URLSearchParams(context),options).then(async response => {
      if (!response.ok) return;
      const {availability} = await response.json();
      if (availability?.eligible !== true) return;
      showPrivate();
      status.textContent = 'ยืนยันสิทธิ์ของการจองนี้แล้ว';
      for (const [count,kind,label] of [
        [availability.pic_count,'private_pic','ดูรูป Private · 3 วินาที'],
        [availability.clip_count,'private_clip','ดูคลิป Private · ครั้งเดียว']
      ]) {
        if (!Number.isInteger(count) || count < 1) continue;
        const button = document.createElement('button');
        button.className = 'plain';
        button.type = 'button';
        button.textContent = label;
        button.onclick = async () => {
          button.disabled = true;
          try {
            const grant = await fetch(base + 'grant',{
              ...options,method:'POST',headers:{'content-type':'application/json'},
              body:JSON.stringify({...context,kind}),
            });
            const body = grant.ok ? await grant.json() : null;
            const viewerUrl = body?.grant?.viewer_url;
            if (body?.ok !== true || typeof viewerUrl !== 'string' ||
              !/^\/api\/member\/app\/private-preview\/view#t=[A-Za-z0-9_-]+$/.test(viewerUrl)) throw new Error();
            location.assign(viewerUrl);
          } catch {
            status.textContent = 'ยังเปิดสื่อไม่ได้ กรุณาตรวจสิทธิ์อีกครั้ง';
            button.disabled = false;
          }
        };
        get('private-panel').append(button);
      }
    }).catch(() => {});
  }
}

if (typeof document !== 'undefined') {
  const key = new URLSearchParams(location.search).get('model') || '';
  const unavailable = () => {
    document.getElementById('return-home').hidden = false;
    document.getElementById('load-status').textContent = 'ยังเปิดโปรไฟล์นี้ไม่ได้';
  };
  if (modelKey.test(key)) fetchProfile(key).then(profile => {
    if (profile) return openProfile(profile,key);
    else unavailable();
  }).catch(unavailable);
  else unavailable();
}
