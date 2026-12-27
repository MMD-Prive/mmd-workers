// Authenticated All Jobs enhancement. Only the Admin proxy includes this panel.
export function adminModelSchedulePanel() {
  return String.raw`
<style>
#admin-model-schedule-panel{max-width:1100px;margin:0 auto 18px;padding:14px;border:1px solid #c7b39c;border-radius:14px;background:#fffcf8;color:#29211a}
#admin-model-schedule-panel summary{font-weight:700;cursor:pointer;padding:10px 0}
#admin-model-schedule-panel form{display:flex;align-items:end;gap:8px;flex-wrap:wrap;margin:8px 0}
#admin-model-schedule-panel label{display:grid;gap:4px;flex:1;min-width:0}
#admin-model-schedule-panel input,#admin-model-schedule-panel button{min-height:44px;border:1px solid #ae9b83;border-radius:8px;padding:0 10px;background:#fff;color:#29211a}
#admin-model-schedule-panel button{background:#ffe0c5;color:#56270d;cursor:pointer}
#admin-model-schedule-panel .ams-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(250px,100%),1fr));gap:8px}
#admin-model-schedule-panel .ams-card{display:flex;gap:12px;align-items:center;border:1px solid #dacdc0;border-radius:10px;padding:10px}
#admin-model-schedule-panel .ams-card img{width:54px;height:68px;object-fit:cover;object-position:center 24%;border-radius:7px;background:#e5ddd4;flex:none}
#admin-model-schedule-panel .ams-card p{margin:3px 0;font-size:14px}
#admin-model-schedule-panel .ams-card a{color:#6c360f;text-decoration:underline;display:inline-flex;align-items:center;min-height:44px}
</style>
<details id="admin-model-schedule-panel"><summary>คิวนายแบบพร้อมรูป · เฉพาะ Admin</summary>
  <form><label>ชื่อนายแบบหรือรหัส <input type="search" name="model_q" maxlength="100" required placeholder="เช่น EMs18"></label><button type="submit">ดูคิว</button></form>
  <p role="status"></p><div class="ams-grid"></div>
</details>
<script data-mmd-admin-model-schedule="v1">
(function(){
  if(location.pathname.replace(/\/+$/,'')!=='/internal/admin/jobs/all')return;
  var panel=document.getElementById('admin-model-schedule-panel');
  var form=panel.querySelector('form'), input=form.elements.model_q, status=panel.querySelector('[role=status]'), grid=panel.querySelector('.ams-grid');
  var request=0;
  function node(tag,text){var n=document.createElement(tag);if(text)n.textContent=text;return n;}
  function hit(value){return String(value||'').normalize('NFKC').toLowerCase();}
  function coverPath(value){return /^\/v1\/admin\/booking-models\/rec[A-Za-z0-9]{14,24}\/drive-cover$/.test(String(value||''))?value:'';}
  function card(row){
    var a=node('article');a.className='ams-card';
    var path=coverPath(row.model_cover_href);
    if(path){var pic=node('img');pic.alt='';pic.loading='lazy';pic.referrerPolicy='no-referrer';pic.addEventListener('error',function(){pic.remove();},{once:true});pic.src=path;a.append(pic);}
    var details=node('div');
    details.append(node('strong',row.model_name||'นายแบบ'));
    var times=[row.time_only,row.end_time_only].filter(Boolean).join('–');
    details.append(node('p',[row.date_label,times].filter(Boolean).join(' · ')||'รอยืนยันวันและเวลา'));
    details.append(node('p',[row.customer_name,row.status].filter(Boolean).join(' · ')));
    var id=String(row.job_id||'');
    if(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,139}$/.test(id)){
      var link=node('a','เปิดงาน '+id);link.href='/internal/admin/jobs/all?job_id='+encodeURIComponent(id);details.append(link);
    }
    a.append(details);return a;
  }
  async function load(value){
    value=String(value||'').trim().slice(0,100);if(!value)return;
    var id=++request;grid.replaceChildren();status.textContent='กำลังโหลดคิว…';
    try{
      var q=new URLSearchParams({view:'jobs',q:value,page_size:'30'});
      var response=await fetch('/v1/admin/dashboard?'+q.toString(),{credentials:'same-origin',cache:'no-store',headers:{accept:'application/json'}});
      var data=await response.json();
      if(id!==request)return;
      if(!response.ok||!data.ok||!Array.isArray(data.jobs)){status.textContent='เปิดคิวไม่ได้ กรุณาตรวจสิทธิ์ Admin';return;}
      var jobs=data.jobs.filter(function(row){return hit(row.model_name).includes(hit(value));});
      jobs.forEach(function(row){grid.append(card(row));});
      status.textContent=jobs.length?'พบ '+jobs.length+' งาน · แยกการ์ดตามรหัสงาน':'ไม่พบคิวของนายแบบนี้';
    }catch(_){if(id===request)status.textContent='โหลดคิวไม่ได้ กรุณาลองอีกครั้ง';}
  }
  // Keep this server-injected panel outside the React root so hydration and
  // router-driven remounts cannot remove the panel or its loaded cards.
  document.body.prepend(panel);
  function syncRoute(){
    var active=location.pathname.replace(/\/+$/,'')==='/internal/admin/jobs/all';
    if(!active&&!panel.hidden){++request;grid.replaceChildren();status.textContent='';panel.open=false;}
    panel.hidden=!active;
  }
  var app=document.getElementById('root');
  if(app){new MutationObserver(syncRoute).observe(app,{childList:true,subtree:true});}
  window.addEventListener('popstate',syncRoute);
  form.addEventListener('submit',function(event){event.preventDefault();load(input.value);});
  var selected=new URLSearchParams(location.search).get('model_q');
  if(selected){input.value=selected.slice(0,100);panel.open=true;load(input.value);}
})();
</script>`;
}
