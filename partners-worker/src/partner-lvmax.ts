// LV Max: task-first presentation over the existing authenticated Partner contract.
export const PARTNER_LVMAX_JS = String.raw`
  var lvOrder = [], lvRevision = null, lvOrderReady = false, lvOrderBusy = false, lvSortMode = false, lvHomeQuery = "";
  function jobPortrait(job) {
    var id=job.model_record_id;
    var model=id && (state.data.models||[]).find(function(m){return m.model_record_id===id;});
    if(!model)return '';
    var cover=state.modelCoverUrls&&state.modelCoverUrls[id]||model.image_url;
    return '<span class="lv-job-thumb" data-job-cover="'+esc(id)+'" aria-hidden="true">'+(cover?'<img src="'+esc(cover)+'" alt="" loading="lazy" referrerpolicy="no-referrer">':'<span>'+esc(String(model.display_name||job.model_name||'M').slice(0,1))+'</span>')+'</span>';
  }
  function jobCard(job) {
    var when = job.start_at || job.date;
    var date = when ? new Date(when) : null;
    var valid = date && !isNaN(date.getTime());
    var dateLabel = valid ? date.toLocaleDateString('th-TH',{day:'numeric',month:'short',timeZone:'Asia/Bangkok'}) : 'รอยืนยันวัน';
    var timeLabel = valid && !/^\d{4}-\d{2}-\d{2}$/.test(when) ? date.toLocaleTimeString('th-TH',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Bangkok'}) : 'รอยืนยันเวลา';
    var end = job.end_at && !/^\d{4}-\d{2}-\d{2}$/.test(job.end_at) ? new Date(job.end_at) : null;
    var endLabel = valid && !/^\d{4}-\d{2}-\d{2}$/.test(when) && end && end.getTime()>date.getTime() ? (dayKey(end)!==dayKey(date) ? end.toLocaleDateString('th-TH',{day:'numeric',month:'short',timeZone:'Asia/Bangkok'})+' ' : '') + end.toLocaleTimeString('th-TH',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Bangkok'}) : '';
    var conflicts = conflictFor(job);
    return '<details class="lv-job"><summary><span class="lv-job-date"><b>'+esc(dateLabel)+'</b><span>'+esc(timeLabel)+'</span>'+(endLabel?'<span class="lv-job-end">ถึง '+esc(endLabel)+'</span>':'')+'</span><span class="lv-job-person">'+jobPortrait(job)+'<span class="lv-job-info"><strong>'+esc(job.model_name || 'รอยืนยันนายแบบ')+'</strong><span>'+esc(job.work_type || job.work_lane || 'รายละเอียดงาน')+'</span></span></span><span class="lv-job-location">'+esc(job.location || 'รอยืนยันจุดนัด')+'</span><span class="lv-job-state">'+esc(label(job.status))+'<span aria-hidden="true">↗</span></span></summary><div class="lv-job-detail">'+(conflicts.length?'<p class="pcr-collision">คิวชน '+conflicts.length+' รายการ · ตรวจตารางก่อนยืนยัน</p>':'')+detailedJobCard(job)+'</div></details>';
  }
  function renderMissionJobs(jobs) {
    var now=Date.now(),day=dayKey(new Date()),finished=/^(declined|cancelled|canceled|completed|closed|expired|void)$/i;
    var upcoming=[],current=[],history=[],unknown=[];
    jobs.forEach(function(j){var when=j.start_at||j.date||'',start=Date.parse(when),end=Date.parse(j.end_at||'');
      if(finished.test(j.lifecycle_status)||finished.test(j.status)){history.push(j);return;}
      if(!Number.isFinite(start)){unknown.push(j);return;}
      if(/^\d{4}-\d{2}-\d{2}$/.test(when)?when>=day:start>=now){upcoming.push(j);return;}
      if((Number.isFinite(end)&&end>now)||/^(en_route|nearby|traveling|arrived|met_customer|work_started|in_progress|working|work_finished|separated)$/.test(j.lifecycle_status)){current.push(j);return;}
      history.push(j);
    });
    function ordered(rows){return rows.slice().sort(function(a,b){return Date.parse(a.start_at||a.date)-Date.parse(b.start_at||b.date);}).map(jobCard).join('');}
    $('[data-jobs]',root).innerHTML=(current.length?'<div class="lv-subhead">งานที่อยู่ในช่วงนัด</div>'+ordered(current):'')+
      (upcoming.length?ordered(upcoming.slice(0,2))+(upcoming.length>2?'<details class="lv-history"><summary>งานถัดไปอีก '+(upcoming.length-2)+' งาน</summary>'+ordered(upcoming.slice(2))+'</details>':''):'<div class="pcr-empty">ยังไม่มีงานถัดไปที่ยืนยันวันนัดแล้ว</div>')+
      (unknown.length?'<details class="lv-history"><summary>ข้อมูลวันนัดยังไม่ครบ · '+unknown.length+' งาน</summary>'+unknown.map(jobCard).join('')+'</details>':'')+
      (history.length?'<details class="lv-history"><summary>งานที่ผ่านมาและงานอื่น · '+history.length+' งาน</summary>'+ordered(history)+'</details>':'');
  }
  function lvModels(data){
    var source=data.models||[],byId=new Map(source.map(function(m){return[m.model_record_id,m];}));
    return lvOrder.filter(function(id){return byId.has(id);}).map(function(id){return byId.get(id);}).concat(source.filter(function(m){return lvOrder.indexOf(m.model_record_id)<0;}));
  }
  function lvModelCard(m){
    var approved=m.sales_control&&m.sales_control.approved_policy,proposal=m.sales_control&&m.sales_control.proposal;
    var active=m.roster_active!==false,visible=approved&&approved.sales_visibility==='on';
    var laneRates=(m.sales_control&&m.sales_control.lane_policies||[]).map(function(x){return '<span>'+esc(x.lane.toUpperCase())+' <b>'+esc(x.policy?money(x.policy.partner_source_rate_thb):'ยังไม่มีเรทเฉพาะ')+'</b></span>';}).join('');
    var readiness=[];if(!(m.profile_summary||m.skills_summary||m.sales_copy))readiness.push('ข้อมูลแนะนำ');if(!approved)readiness.push('เรทที่อนุมัติ');
    var activeModels=lvModels(state.data).filter(function(x){return x.roster_active!==false;}),rank=activeModels.findIndex(function(x){return x.model_record_id===m.model_record_id;});
    var cover=state.modelCoverUrls&&state.modelCoverUrls[m.model_record_id]||m.image_url;
    var image=cover?'<img src="'+esc(cover)+'" alt="" loading="lazy" referrerpolicy="no-referrer">':'<span>'+esc(String(m.display_name||'M').slice(0,1))+'</span>';
    return '<article class="pcr-model lv-model" data-model="'+esc(m.model_record_id)+'">'+
      '<div class="pcr-model-image">'+image+'</div><div class="pcr-model-copy"><div class="lv-model-identity"><div class="pcr-model-title"><div><span class="lv-rank">'+(active?'NO. '+String(rank+1).padStart(2,'0'):'ประวัติ')+'</span><h3>'+esc(m.display_name)+'</h3></div></div>'+
      '<p class="lv-model-summary">'+esc(m.sales_copy||m.profile_summary||m.skills_summary||'ยังไม่มีข้อมูลแนะนำ')+'</p>'+
      '<div class="lv-model-facts"><span>'+esc(m.height_cm==null?'—':m.height_cm)+' cm · '+esc(m.weight_kg==null?'—':m.weight_kg)+' kg</span><span>'+esc(({available:'พร้อมรับงาน',busy:'ติดคิว',away:'อยู่นอกพื้นที่',off:'พักรับงาน'})[m.availability_status]||m.availability_status||'ยังไม่ระบุความพร้อม')+'</span></div>'+
      (readiness.length?'<p class="lv-readiness">ยังไม่ครบ: '+esc(readiness.join(' · '))+'</p>':'')+'</div><div class="lv-model-commercial">'+
      '<div class="lv-rates"><span>เรทถึงตัว <b>'+esc(approved?money(approved.partner_source_rate_thb):'ยังไม่ยืนยัน')+'</b></span><span>เรทขาย <b>'+esc(approved?money(approved.customer_sell_rate_thb):'ยังไม่ยืนยัน')+'</b></span></div>'+
      (laneRates?'<div class="lv-rates">'+laneRates+'</div><small>เรทถึงตัวตามประเภทงาน · ใช้ตามกลุ่มลูกค้าและตารางที่อนุมัติ</small>':'')+
      (proposal&&/^(review|pending_review)$/i.test(proposal.status)?'<p class="lv-pending">มีข้อเสนอเรท / การมองเห็นรอตรวจ</p>':'')+
      '<button type="button" class="lv-visibility '+(visible?'is-on':'')+'" data-edit-model="visibility" aria-label="ขอเปลี่ยนการมองเห็น '+esc(m.display_name)+'"><span aria-hidden="true" class="lv-toggle"></span><span>'+(!approved?'รอตรวจ':visible?'ON ตามเงื่อนไข':'OFF')+' · ขอเปลี่ยน</span></button></div>'+
      '<div class="lv-model-actions"><div class="pcr-quick-actions"><button type="button" data-edit-model>แก้โปรไฟล์ / เรท</button><button type="button" class="ghost" data-edit-model="photo">อัปโหลดรูปใหม่</button>'+(active?'<button type="button" class="ghost" data-edit-model="selling">ตั้งค่าขาย</button>':'')+'</div>'+
      (lvSortMode&&active?'<div class="lv-order-controls"><button type="button" data-order-move="top" '+(rank===0||lvOrderBusy||!lvOrderReady?'disabled':'')+'>วางบนสุด</button><button type="button" data-order-move="up" aria-label="เลื่อน '+esc(m.display_name)+' ขึ้น" '+(rank===0||lvOrderBusy||!lvOrderReady?'disabled':'')+'>↑</button><button type="button" data-order-move="down" aria-label="เลื่อน '+esc(m.display_name)+' ลง" '+(rank===activeModels.length-1||lvOrderBusy||!lvOrderReady?'disabled':'')+'>↓</button></div>':'')+'</div></div></article>';
  }
  function renderLvModels(data){
    var markup=lvModels(data).map(modelCard).join('');
    var pending=(data.model_changes||[]).filter(function(x){return x.action==='add_model'&&x.status==='review';});
    markup+=pending.map(function(x){return '<article class="lv-pending-model"><b>'+esc(x.payload&&x.payload.display_name||'นายแบบใหม่')+'</b><span>รอตรวจข้อมูลเข้าร่วมสังกัด</span></article>';}).join('');
    $$('[data-models],[data-home-models]',root).forEach(function(target){target.innerHTML=markup||'<div class="pcr-empty">ยังไม่มีนายแบบในสังกัด</div>';});
    $$('[data-model-count]',root).forEach(function(e){e.textContent=(data.models||[]).filter(function(m){return m.roster_active!==false;}).length;});
    $$('[data-home-models] [data-model]',root).forEach(function(card){var m=modelById(card.dataset.model);card.hidden=m.roster_active===false||!String(m.display_name).toLowerCase().includes(lvHomeQuery);});
  }
  function loadRosterOrder(){
    lvOrderReady=false;
    return api('/v1/partner/roster-order').then(function(p){lvOrder=p.model_ids||[];lvRevision=p.revision;lvOrderReady=true;if(state.data){renderModels(state.data);bindDynamic();filterRoster();}}).catch(function(){if(!state.authBlocked)setFlash('โหลดลำดับนายแบบไม่สำเร็จ · กดลองโหลดลำดับอีกครั้ง','error');});
  }
  function moveLvModel(button){
    if(!lvOrderReady||lvOrderBusy||state.stale)return;
    var id=button.closest('[data-model]').dataset.model,ids=lvModels(state.data).filter(function(m){return m.roster_active!==false;}).map(function(m){return m.model_record_id;}),from=ids.indexOf(id),to=button.dataset.orderMove==='top'?0:from+(button.dataset.orderMove==='up'?-1:1);
    if(from<0||to<0||to>=ids.length)return;ids.splice(from,1);ids.splice(to,0,id);
    lvOrderBusy=true;$$('[data-order-move]',root).forEach(function(b){b.disabled=true;});
    api('/v1/partner/roster-order',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({revision:lvRevision,model_ids:ids})}).then(function(p){lvOrder=p.model_ids;lvRevision=p.revision;setFlash('บันทึกลำดับนายแบบใน MY PARTNER แล้ว','success');}).catch(function(e){lvOrderReady=false;setFlash(e.message+' · กดลองโหลดลำดับอีกครั้ง','error');}).finally(function(){lvOrderBusy=false;if(state.authBlocked)return;renderModels(state.data);bindDynamic();filterRoster();var focus=$('[data-home-models] [data-model="'+id+'"] [data-order-move="'+button.dataset.orderMove+'"]',root);if(focus&&!focus.disabled)focus.focus();});
  }
  var lvEtaTimer=null;
  var lvLifecycleLabels={pending_confirmation:'รอยืนยันงาน',confirmed:'ยืนยันงานแล้ว',preparing:'เตรียมตัว',en_route:'กำลังเดินทาง',nearby:'ใกล้ถึงจุดนัด',arrived:'ถึงจุดนัดแล้ว',met_customer:'พบลูกค้าแล้ว',final_payment_pending:'รอตรวจชำระของลูกค้า',final_payment_confirmed:'ระบบยืนยันชำระครบ',work_started:'เริ่มงานแล้ว',in_progress:'กำลังทำงาน',work_finished:'งานเสร็จ',separated:'แยกย้าย',completed:'ปิดงานแล้ว',cancelled:'ยกเลิกงาน',checking:'ยังยืนยันสถานะไม่ได้'};
  function lvCoordinate(id,kind){
    var form=$('[data-console-form]',root);
    state.consoleDrafts=state.consoleDrafts||{};
    var previous=form.elements.session_record_id.value;
    state.consoleDrafts[previous]=form.elements.message.value;
    form.elements.message.value=state.consoleDrafts[id]||'';
    showView('console');
    var menu=$('[data-view="console"]',root);if(menu&&menu.parentElement.matches('details'))menu.parentElement.open=true;
    form.elements.session_record_id.value=id;
    // Keep an existing draft. Submission still requires the existing explicit share control.
    var prefix=({issue:'ขอประสานงาน: ',wrong_place:'แจ้งไปผิดจุด — ขอให้ตรวจหมุดล่าสุดและทางเข้าสถานที่: ',cancel:'ขอพิจารณายกเลิกงาน (ยังไม่ใช่การยกเลิกที่ยืนยันแล้ว): '})[kind]||'';
    if(!form.elements.message.value.startsWith(prefix))form.elements.message.value=prefix+form.elements.message.value;
    form.elements.share_with_mmd.checked=false;form.elements.message.focus();
  }
  function lvLoadDetail(button){
    if(button.disabled||state.stale||state.authBlocked)return;
    var id=button.closest('[data-job]').dataset.job,host=button.parentElement.querySelector('[data-live-job]');
    button.disabled=true;host.textContent='กำลังตรวจข้อมูลล่าสุด…';
    api('/v1/partner/jobs/detail?session_record_id='+encodeURIComponent(id)).then(function(p){
      var d=p.detail,r=d.reconfirm||{},eta=d.eta||{},travel=/^(en_route|nearby)$/.test(d.lifecycle);
      var etaCopy=eta.status==='active'&&travel?'<p data-eta-countdown data-arrival="'+esc(eta.arrival_at)+'" data-server-now="'+esc(eta.server_now)+'" data-read-at="'+Date.now()+'"></p>': '<p>'+ (eta.status==='expired'?'ETA เดิมผ่านแล้ว · รออัปเดต':!travel?'ETA จะแสดงระหว่างเดินทาง':'ยังไม่มีข้อมูลเวลาเดินทางที่ยืนยันได้')+'</p>';
      host.innerHTML='<div class="lv-live-heading"><b>'+esc(lvLifecycleLabels[d.lifecycle]||'ยังยืนยันสถานะไม่ได้')+'</b><small>ตรวจข้อมูล '+dateTime(d.updated_at)+'</small></div>'+etaCopy+
        (eta.updated_at?'<small>ETA อัปเดต '+dateTime(eta.updated_at)+'</small>':'')+
        '<p>'+esc(d.location||'รอยืนยันจุดนัด')+'</p>'+(d.map_url?'<a class="mmdp-btn ghost" href="'+esc(d.map_url)+'" target="_blank" rel="noopener noreferrer">เปิดหมุดจุดนัด</a>':'')+
        '<details class="lv-history"><summary>การรับทราบก่อนวันงาน</summary>'+(r.recorded_acknowledged_at?'<p>ระบบบันทึกการรับทราบ '+dateTime(r.recorded_acknowledged_at)+'</p><small>ยังไม่ยืนยันว่าเป็นรายละเอียดฉบับล่าสุด</small>':'<p>ยังไม่มีเวลารับทราบที่ยืนยันได้</p>')+
        (r.scheduled_at?'<p>กำหนดแจ้ง '+dateTime(r.scheduled_at)+'<br>กำหนดส่งให้เปอร์ตรวจหากยังไม่รับทราบ '+dateTime(r.owner_review_at)+'</p><small>กำหนดการนี้ไม่ใช่หลักฐานว่าส่งแจ้งเตือนแล้ว</small>':'')+'</details>'+
        (d.co_model_html || '<p class="lv-incomplete">MY CO MODEL · ยังอ่านข้อมูลไม่ได้</p>');
      mountJobSales(host,id);
      lvTickEta();
    }).catch(function(e){if(state.authBlocked)return;host.textContent='อัปเดตไม่ได้ · '+e.message;}).finally(function(){button.disabled=false;button.textContent='อัปเดตสถานะหน้างาน';});
  }
  function lvTickEta(){
    $$('[data-eta-countdown]',root).forEach(function(el){var now=Date.parse(el.dataset.serverNow)+(Date.now()-Number(el.dataset.readAt)),left=Date.parse(el.dataset.arrival)-now;
      el.textContent=Number.isFinite(left)&&left>0?'คาดว่าจะถึงอีกประมาณ '+Math.ceil(left/60000)+' นาที · ตาม ETA ที่แจ้ง':'ETA เดิมผ่านแล้ว · รออัปเดต';
    });
  }
  function bindLvActions(){
    if(!lvEtaTimer)lvEtaTimer=setInterval(lvTickEta,30000);
    $$('[data-load-job-detail]',root).forEach(function(b){b.onclick=function(){lvLoadDetail(b);};});
    $$('[data-coordinate]',root).forEach(function(b){b.onclick=function(){lvCoordinate(b.closest('[data-job]').dataset.job,b.dataset.coordinate);};});
    $$('[data-order-move]',root).forEach(function(b){b.onclick=function(){moveLvModel(b);};});
  }
  function renderLvAttention(data){
    var changed=(data.jobs||[]).filter(function(j){return j.notification_status==='pending_change';}).length;
    var response=(data.jobs||[]).filter(function(j){return j.confirmation_allowed===true&&!/^(confirmed|declined)$/.test(j.status);}).length;
    var el=$('[data-lv-attention]',root);if(!el)return;el.hidden=!(changed||response);
    el.textContent=[changed?'รายละเอียดเปลี่ยน '+changed+' งาน':'',response?'รอคำตอบ '+response+' งาน':''].filter(Boolean).join(' · ');
  }
  var modelSalesOptionNames = ["MK", "BURN", "LIVE", "GROUP", "GG", "PK", "Other"];
  function mountModelSalesSettings(grid) {
    var panel = document.createElement("fieldset");
    panel.className = "wide lv-model-selling";
    panel.dataset.editorGroup = "selling";
    var options = modelSalesOptionNames.map(function(name) {
      return '<div class="lv-selling-option"><label><input type="checkbox" name="selling_option_'+name+'"><span>'+name+'</span></label>'+
        (name === "Other" ? '<label><span>ชื่อ Other</span><input name="selling_other_name" maxlength="80"></label>' : '')+
        '<label><span>เรท '+name+' (บาท)</span><input name="selling_rate_'+name+'" type="number" min="0" step="1" inputmode="numeric"></label></div>';
    }).join("");
    panel.innerHTML = '<legend>ตั้งค่าขายสำหรับนายแบบคนนี้</legend><p>เก็บใน Private Vault ของ Partner</p>'+
      '<p data-selling-locked><button type="button" class="ghost" data-selling-unlock>ไปปลดล็อก Private Vault</button></p>'+
      '<fieldset data-selling-fields><legend>กำลังจ่าย Points ลูกค้า และเรท</legend><div class="pcr-form-grid">'+
      '<label><span>Tier กำลังจ่าย</span><input name="selling_tier" maxlength="60"></label>'+
      '<label><span>งบขั้นต่ำ (บาท)</span><input name="selling_budget_min" type="number" min="0" step="1" inputmode="numeric"></label>'+
      '<label><span>งบสูงสุด (บาท)</span><input name="selling_budget_max" type="number" min="0" step="1" inputmode="numeric"></label>'+
      '<label><span>Points ขั้นต่ำ</span><input name="selling_points_min" type="number" min="500" max="900000" step="1" inputmode="numeric"></label>'+
      '<label><span>Points สูงสุด</span><input name="selling_points_max" type="number" min="500" max="900000" step="1" inputmode="numeric"></label>'+
      '<label><span>ช่องทางส่งรูปที่เลือก</span><select name="selling_channel"><option value="">ยังไม่เลือก</option><option value="line_single">ส่งรูปทีละรูปทาง LINE ลูกค้าเท่านั้น</option><option value="my_mmd">ส่งรูปผ่าน MY MMD เท่านั้น</option></select></label>'+
      '<label><span>Standard Rate (บาท)</span><input name="selling_standard" type="number" min="0" step="1" inputmode="numeric"></label>'+
      '<label><span>Minimum Rate (บาท)</span><input name="selling_minimum" type="number" min="0" step="1" inputmode="numeric"></label></div>'+
      '<p>เลือกช่องทางไว้สำหรับใช้ตอนขายงาน การบันทึกนี้ไม่ได้ส่งรูปให้ลูกค้า</p>'+
      '<fieldset><legend>Options และเรท</legend>'+options+'</fieldset>'+
      '<button type="button" data-selling-save>บันทึกการตั้งค่าขาย</button></fieldset>';
    grid.append(panel);
    $('[data-selling-unlock]',panel).onclick = function() {
      panel.closest("dialog").close();
      ensurePrivate();
      $('[data-vault-pin]',root).focus();
    };
    $('[data-selling-save]',panel).onclick = saveModelSalesSettings;
    modelSalesOptionNames.forEach(function(name) {
      $('[name="selling_option_'+name+'"]',panel).onchange = function() { syncModelSalesOption(panel,name); };
    });
  }

  function syncModelSalesOption(panel,name) {
    var selected = $('[name="selling_option_'+name+'"]',panel).checked;
    $('[name="selling_rate_'+name+'"]',panel).disabled = !selected;
    if (name === "Other") $('[name="selling_other_name"]',panel).disabled = !selected;
  }

  function loadModelSalesSettings(form,model) {
    var panel = $(".lv-model-selling",form);
    var modelNotes = state.vault && state.vault.models;
    var settings = modelNotes && modelNotes[model.model_record_id] && modelNotes[model.model_record_id].selling || {};
    $('[data-selling-locked]',panel).hidden = Boolean(state.vault) || model.roster_active === false;
    updateModelSalesAccess(form,model);
    ["tier","budget_min","budget_max","points_min","points_max","channel","standard","minimum"].forEach(function(key) {
      form.elements["selling_"+key].value = settings[key] == null ? "" : settings[key];
    });
    modelSalesOptionNames.forEach(function(name) {
      var option = settings.options && settings.options[name];
      form.elements["selling_option_"+name].checked = Boolean(option);
      form.elements["selling_rate_"+name].value = option && option.rate != null ? option.rate : "";
      if (name === "Other") form.elements.selling_other_name.value = option && option.name || "";
      syncModelSalesOption(panel,name);
    });
  }

  function updateModelSalesAccess(form,model) {
    var fields = $('[data-selling-fields]',form);
    fields.hidden = !state.vault || !model || model.roster_active === false;
    fields.disabled = fields.hidden || form.dataset.editorMode !== "selling";
  }

  function readModelSalesSettings(form) {
    function field(key) { return form.elements["selling_"+key]; }
    function number(key) {
      var input = field(key);
      var value = input.valueAsNumber;
      if (input.validity.badInput || (input.value !== "" && (!Number.isSafeInteger(value) || value < Number(input.min) || (input.max !== "" && value > Number(input.max))))) {
        input.focus();
        throw new Error(input.labels[0].textContent.trim()+" ต้องเป็นจำนวนเต็มในช่วงที่ระบุ");
      }
      return input.value === "" ? null : value;
    }
    var settings = {
      tier:field("tier").value.trim(), channel:field("channel").value,
      budget_min:number("budget_min"), budget_max:number("budget_max"),
      points_min:number("points_min"), points_max:number("points_max"),
      standard:number("standard"), minimum:number("minimum"), options:{}
    };
    if (settings.budget_min !== null && settings.budget_max !== null && settings.budget_min > settings.budget_max) throw new Error("งบสูงสุดต้องไม่ต่ำกว่างบขั้นต่ำ");
    if (settings.points_min !== null && settings.points_max !== null && settings.points_min > settings.points_max) throw new Error("Points สูงสุดต้องไม่ต่ำกว่า Points ขั้นต่ำ");
    if (settings.standard !== null && settings.minimum !== null && settings.minimum > settings.standard) throw new Error("Minimum Rate ต้องไม่สูงกว่า Standard Rate");
    modelSalesOptionNames.forEach(function(name) {
      if (!field("option_"+name).checked) return;
      var option = {rate:number("rate_"+name)};
      if (name === "Other") {
        option.name = field("other_name").value.trim();
        if (!option.name || option.rate === null) throw new Error("ระบุชื่อและเรทของ Other");
      }
      settings.options[name] = option;
    });
    return settings;
  }

  async function saveModelSalesSettings(event) {
    var button = event.currentTarget;
    if (button.disabled || !state.vault || !state.model || state.stale || state.model.roster_active === false) return;
    var form = button.closest("form");
    var settings;
    try { settings = readModelSalesSettings(form); }
    catch (error) { return setFlash(error.message,"error"); }
    var modelId = state.model.model_record_id;
    var vault = state.vault;
    vault.models = vault.models || {};
    var previous = vault.models[modelId];
    var updated = Object.assign({},previous,{selling:settings});
    vault.models[modelId] = updated;
    button.disabled = true;
    try {
      await saveVault();
      setFlash("บันทึกการตั้งค่าขายใน Private Vault แล้ว","success");
    } catch (error) {
      if (vault.models[modelId] === updated) {
        if (previous) vault.models[modelId] = previous;
        else delete vault.models[modelId];
      }
      setFlash(error.message,"error");
    } finally {
      button.disabled = false;
    }
  }

  function setLvEditorMode(mode){
    var dialog=$('[data-model-dialog]',root),form=$('[data-model-form]',dialog),grid=$('.pcr-form-grid',form);
    if(!$('[data-editor-tabs]',dialog)){
      var tabs=document.createElement('div');tabs.className='lv-editor-tabs';tabs.dataset.editorTabs='';tabs.setAttribute('role','group');tabs.setAttribute('aria-label','ส่วนแก้ไขนายแบบ');
      tabs.innerHTML=[['profile','โปรไฟล์'],['sales','เรท / การมองเห็น'],['selling','ตั้งค่าขาย'],['media','รูปภาพ'],['more','เพิ่มเติม']].map(function(t){return '<button type="button" data-editor-tab="'+t[0]+'">'+t[1]+'</button>';}).join('');$('.pcr-dialog-head',dialog).after(tabs);
      $$('[data-editor-tab]',tabs).forEach(function(b){b.onclick=function(){setLvEditorMode(b.dataset.editorTab);};});
      Array.from(grid.children).forEach(function(el){var group='profile';if(el.matches('.pcr-consent'))group='all';else if(el.matches('.pcr-private-field')||el.querySelector('[name=working_system],[data-model-history]'))group='more';else if(el.querySelector('[name=partner_source_rate_thb],[name=schedule_type]'))group='sales';else if(el.querySelector('[name=model_file],[data-model-assets]'))group='media';el.dataset.editorGroup=group;});
      var note=document.createElement('p');note.className='lv-editor-note';note.dataset.editorGroup='sales';note.textContent='การเปลี่ยนเรทและการมองเห็นเป็นคำขอให้ตรวจ สถานะเดิมยังมีผลจนระบบยืนยัน';grid.prepend(note);mountModelSalesSettings(grid);
    }
    form.dataset.editorMode = mode;
    updateModelSalesAccess(form,state.model);
    $$('[data-editor-group]',form).forEach(function(el){el.hidden=el.dataset.editorGroup!==mode&&(el.dataset.editorGroup!=='all'||mode==='selling');});
    $$('[data-editor-tab]',dialog).forEach(function(b){b.setAttribute('aria-pressed',String(b.dataset.editorTab===mode));});
    $('[data-save-profile]',form).hidden=mode!=='profile';$('[data-remove-model]',form).hidden=mode!=='more';
    var feedback=$('[data-dialog-feedback]',dialog);if(feedback){feedback.textContent='';feedback.hidden=true;}
    $('.pcr-dialog-head h2',dialog).textContent=state.model?state.model.display_name:'แก้ไขนายแบบ';
  }
  function prepareLvHome(){
    if($('[data-lv-tools]',root))return;
    var home=$('[data-view-panel="home"]',root),top=$('.pcr-top',home),roster=$('.pcr-mission-roster',home),jobs=$('[data-jobs]',home).parentElement;
    root.dataset.lv='max';
    $('[data-hero-title]',root).textContent='Our Mission';
    $('.pcr-hero-copy span',root).textContent='งานที่กำลังจะเกิดขึ้น แล้วดูแลนายแบบต่อได้เลย';
    $('.pcr-hero-copy p',root).textContent='MY PARTNER · WORKSPACE';
    top.innerHTML='<span data-partner-name hidden></span><div><p class="mmdp-eyebrow">UPCOMING / BANGKOK</p><h2>งานที่กำลังจะเกิดขึ้น</h2></div><button type="button" class="ghost" data-lv-refresh>อัปเดตข้อมูล</button>';
    var attention=document.createElement('p');attention.className='lv-attention';attention.dataset.lvAttention='';attention.hidden=true;top.after(attention);
    var heading=$('.pcr-section-head',jobs);heading.hidden=true;
    var filter=$('.pcr-toolbar',jobs),detail=document.createElement('details');detail.className='lv-filter';detail.innerHTML='<summary>ค้นหาและกรองงาน</summary>';filter.before(detail);detail.append(filter);
    var privateDetails=document.createElement('details');privateDetails.className='lv-private';privateDetails.innerHTML='<summary>คิวส่วนตัวและงานนอก</summary>';
    var after=$('[data-jobs]',jobs).nextSibling;var move=[];while(after){move.push(after);after=after.nextSibling;}move.forEach(function(n){privateDetails.append(n);});jobs.append(privateDetails);
    $('.pcr-section-head',roster).innerHTML='<div><p class="mmdp-eyebrow">YOUR ROSTER</p><h3>MY CO MODELS <span class="lv-count" data-model-count></span></h3></div><button type="button" data-lv-sort aria-pressed="false">จัดลำดับ Top</button>';
    var tools=document.createElement('div');tools.dataset.lvTools='';tools.className='lv-roster-tools';tools.innerHTML='<label><span class="lv-sr">ค้นหานายแบบในสังกัด</span><input type="search" data-lv-search placeholder="ค้นหานายแบบในสังกัด"></label><button type="button" data-lv-order-reload>โหลดลำดับอีกครั้ง</button><p>จัดลำดับเฉพาะพื้นที่ MY PARTNER ของบัญชีนี้</p>';$('[data-home-models]',roster).before(tools);
    $('[data-lv-sort]',root).onclick=function(event){var control=event.currentTarget;lvSortMode=!lvSortMode;control.setAttribute('aria-pressed',String(lvSortMode));control.textContent=lvSortMode?'เสร็จแล้ว':'จัดลำดับ Top';renderModels(state.data);bindDynamic();filterRoster();};
    $('[data-lv-search]',root).oninput=function(event){lvHomeQuery=event.currentTarget.value.trim().toLowerCase();$$('[data-home-models] [data-model]',root).forEach(function(card){var m=modelById(card.dataset.model);card.hidden=m.roster_active===false||!String(m.display_name).toLowerCase().includes(lvHomeQuery);});};
    $('[data-lv-order-reload]',root).onclick=function(){loadRosterOrder();};
    $('[data-lv-refresh]',root).onclick=function(event){var b=event.currentTarget;b.disabled=true;load().finally(function(){b.disabled=false;});};
    var nav=$('.pcr-side',root),more=document.createElement('details');more.className='lv-more';more.innerHTML='<summary>เพิ่มเติม</summary>';
    $$('[data-view]',nav).forEach(function(b){if(!['home','models','earnings'].includes(b.dataset.view))more.append(b);});nav.append(more);
    // Desktop exposes the workspace modules; mobile keeps the same routes in a compact menu.
    var wideNav=window.matchMedia('(min-width: 961px)');
    function syncNav(){more.open=wideNav.matches;}
    syncNav();wideNav.addEventListener('change',syncNav);
    $('[data-view="home"]',nav).textContent='Our Mission';$('[data-view="models"]',nav).textContent='MY CO MODELS';$('[data-view="earnings"]',nav).textContent='รายได้';
    var privacy=$('.pcr-privacy',root),privacyDetails=document.createElement('details');privacyDetails.className='lv-privacy-details';privacyDetails.innerHTML='<summary>ความเป็นส่วนตัวและการแชร์ข้อมูล</summary>';privacy.before(privacyDetails);privacyDetails.append(privacy);home.append(privacyDetails);
  }
`;

export const PARTNER_LVMAX_CSS = String.raw`
body[data-mmd-partner-page="partner-dashboard"]{--mmdp-ivory:#30241c;--mmdp-copy:#47392d;--mmdp-muted:#685a4c;--mmdp-gold:#705335;--mmdp-gold-2:#705335;--mmdp-ink:#fffdf8;--mmdp-line:#ded1bf;--pcr-line:#ded1bf;--pcr-copy:#30241c;--pcr-bg:#f7f2ea;--pcr-panel:#fffdf8;background:#f7f2ea;color:#30241c}
body[data-mmd-partner-page="partner-dashboard"] .mmd-partner-system{max-width:1560px;padding:28px 40px 48px}
body[data-mmd-partner-page="partner-dashboard"] .mmdp-nav{margin-bottom:22px;border-color:#ded1bf;padding-bottom:16px}
body[data-mmd-partner-page="partner-dashboard"] .mmdp-brand b{color:#30241c;font-size:20px;letter-spacing:.12em}
body[data-mmd-partner-page="partner-dashboard"] .mmdp-brand span{color:#685a4c}
body[data-mmd-partner-page="partner-dashboard"] .mmdp-nav a{color:#47392d}
body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] {font-size:16px;line-height:1.6}
body[data-mmd-partner-page="partner-dashboard"] .pcr-shell{grid-template-columns:188px minmax(0,1fr);gap:40px}
body[data-mmd-partner-page="partner-dashboard"] .pcr-main{max-width:none;min-width:0}
body[data-mmd-partner-page="partner-dashboard"] .pcr-side{display:flex;flex-direction:column;gap:6px;align-items:stretch;align-self:start;overflow:visible;border:0;z-index:20;position:sticky;top:24px;padding:0;max-height:calc(100dvh - 48px);overflow-y:auto}
body[data-mmd-partner-page="partner-dashboard"] .pcr-side button{font:500 14px/1.4 Anuphan,system-ui,sans-serif;background:transparent;color:#685a4c;border:0;box-shadow:none;white-space:normal}
body[data-mmd-partner-page="partner-dashboard"] .pcr-side button[aria-current="page"]{background:#30241c;color:#fff9ef;box-shadow:none}
body[data-mmd-partner-page="partner-dashboard"] .pcr-side small{color:#685a4c;font-size:10px;letter-spacing:.16em}
body[data-mmd-partner-page="partner-dashboard"] .pcr-photo-hero{min-height:0;border:0;border-radius:0;box-shadow:none;background:transparent;margin:0 0 26px;overflow:visible}
body[data-mmd-partner-page="partner-dashboard"] .pcr-photo-hero:before,body[data-mmd-partner-page="partner-dashboard"] .pcr-photo-hero:after,body[data-mmd-partner-page="partner-dashboard"] .pcr-photo-hero img,body[data-mmd-partner-page="partner-dashboard"] .pcr-hero-rail,body[data-mmd-partner-page="partner-dashboard"] .pcr-hero-foot{display:none}
body[data-mmd-partner-page="partner-dashboard"] .pcr-hero-copy{padding:0}
body[data-mmd-partner-page="partner-dashboard"] .pcr-hero-copy p{font-size:10px;letter-spacing:.14em;color:#705335;margin-bottom:10px}
body[data-mmd-partner-page="partner-dashboard"] .pcr-hero-copy h1{font-size:clamp(34px,5vw,48px);font-weight:500;line-height:1.15;color:#30241c!important;-webkit-text-fill-color:#30241c!important;letter-spacing:-.04em}
body[data-mmd-partner-page="partner-dashboard"] .pcr-hero-copy span{color:#685a4c;font-size:15px;display:block;margin-top:12px}
body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] :is(h2,h3){color:#30241c!important;-webkit-text-fill-color:#30241c!important;letter-spacing:-.02em}
body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] :is(.pcr-top,.pcr-section-head){flex-direction:row;align-items:center;gap:12px;margin-bottom:16px}
body[data-mmd-partner-page="partner-dashboard"] .pcr-top h2{font-size:18px}
body[data-mmd-partner-page="partner-dashboard"] .mmdp-eyebrow{font-size:10px;color:#705335;letter-spacing:.14em;margin:0 0 6px}
body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] :is(.pcr-section,.pcr-metrics article,.pcr-job,.pcr-model,.pcr-vault-card){background:#fffdf8;border-color:#ded1bf;border-radius:12px;box-shadow:none}
body[data-mmd-partner-page="partner-dashboard"] [data-view-panel="home"]>.pcr-section{padding:0;border:0;background:transparent}
body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] .pcr-mission-roster{margin-top:32px}
body[data-mmd-partner-page="partner-dashboard"] .pcr-mission-roster h3{font-size:22px;font-weight:500;letter-spacing:-.04em}
body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] :is(button,.mmdp-btn){min-height:44px;font-family:inherit;font-size:14px;padding:9px 13px;border-radius:7px;background:#493521;color:#fffdf8;border:1px solid #493521;cursor:pointer}
body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] :is(button.ghost,[data-lv-sort],[data-lv-order-reload],[data-order-move]){background:transparent;color:#493521;border-color:#bda78e}
body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] button:disabled{cursor:not-allowed;opacity:.5}
body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] :is(input,textarea,select){background:#fffdf8;border:1px solid #ab947c;color:#30241c;min-height:44px;font:inherit;border-radius:7px;padding:10px;max-width:100%;box-sizing:border-box}
body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] input::placeholder{color:#766554}
body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] :is(button,input,select,textarea,a,summary):focus-visible{outline:3px solid #845629;outline-offset:3px}
body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] :is(.pcr-top p,.pcr-model-copy p,.pcr-toolbar label,.pcr-form label>span,.pcr-telegram span){color:#685a4c}
body[data-mmd-partner-page="partner-dashboard"] .pcr-jobs{gap:10px}
body[data-mmd-partner-page="partner-dashboard"] .lv-job{border:1px solid #ded1bf;background:#fffdf8;border-radius:12px;overflow:hidden}
body[data-mmd-partner-page="partner-dashboard"] .lv-job>summary{display:grid;grid-template-columns:78px minmax(0,1.1fr) minmax(0,1fr) minmax(100px,.65fr);gap:22px;align-items:center;padding:20px;cursor:pointer;list-style:none;min-height:44px}
body[data-mmd-partner-page="partner-dashboard"] summary::-webkit-details-marker{display:none}
body[data-mmd-partner-page="partner-dashboard"] .lv-job:first-of-type{border-color:#ab947c;background:#f1e6d6}
body[data-mmd-partner-page="partner-dashboard"] .lv-job-date{border-right:1px solid #ded1bf;padding-right:14px;display:grid;gap:4px;color:#705335;font-variant-numeric:tabular-nums}
body[data-mmd-partner-page="partner-dashboard"] .lv-job-date b{font-size:16px;font-weight:600}
body[data-mmd-partner-page="partner-dashboard"] .lv-job-date>span{font-size:14px}
body[data-mmd-partner-page="partner-dashboard"] .lv-job-person{display:flex;align-items:center;gap:10px;min-width:0}
body[data-mmd-partner-page="partner-dashboard"] .lv-job-thumb{display:grid;place-items:center;flex:0 0 38px;width:38px;height:46px;border-radius:8px;overflow:hidden;background:#e8dccb;color:#705335;font-weight:650}
body[data-mmd-partner-page="partner-dashboard"] .lv-job-thumb img{width:100%;height:100%;object-fit:cover;object-position:center 24%;display:block}
body[data-mmd-partner-page="partner-dashboard"] .lv-job-date .lv-job-end{line-height:1.25;overflow-wrap:anywhere}
body[data-mmd-partner-page="partner-dashboard"] .lv-job-info{display:grid;min-width:0;gap:3px}
body[data-mmd-partner-page="partner-dashboard"] .lv-job-info strong{font-size:18px;font-weight:600;color:#30241c}
body[data-mmd-partner-page="partner-dashboard"] .lv-job-info>span{font-size:14px;color:#685a4c;overflow-wrap:anywhere}
body[data-mmd-partner-page="partner-dashboard"] .lv-job-location{font-size:15px;color:#685a4c;min-width:0;overflow-wrap:anywhere}
body[data-mmd-partner-page="partner-dashboard"] .lv-job-state{display:flex;justify-content:space-between;align-items:center;gap:12px;font-size:14px;color:#705335}
body[data-mmd-partner-page="partner-dashboard"] .lv-job-state>span{font-size:23px}
body[data-mmd-partner-page="partner-dashboard"] .lv-job-detail{border-top:1px solid #ded1bf;padding:10px}
body[data-mmd-partner-page="partner-dashboard"] .lv-job-detail .pcr-job{border:0;background:transparent;padding:10px}
body[data-mmd-partner-page="partner-dashboard"] .lv-job-detail .pcr-job-main{display:none}
body[data-mmd-partner-page="partner-dashboard"] .lv-job-detail .pcr-job dl{margin-top:0}
body[data-mmd-partner-page="partner-dashboard"] .pcr-job dl div{background:#f7f2ea}
body[data-mmd-partner-page="partner-dashboard"] .pcr-job dd{color:#30241c}
body[data-mmd-partner-page="partner-dashboard"] .pcr-job-locked{background:#f1eee6;border-color:#ded1bf;color:#493521}
body[data-mmd-partner-page="partner-dashboard"] .pcr-job-locked :is(b,span){color:#493521}
body[data-mmd-partner-page="partner-dashboard"] :is(.lv-filter,.lv-history,.lv-private,.lv-privacy-details,.pcr-mission-extra){font-size:14px;color:#685a4c;margin:8px 0}
body[data-mmd-partner-page="partner-dashboard"] :is(.lv-filter,.lv-history,.lv-private,.lv-privacy-details,.pcr-mission-extra)>summary{min-height:44px;display:flex;align-items:center;gap:12px;cursor:pointer;padding:8px 0}
body[data-mmd-partner-page="partner-dashboard"] :is(.lv-filter,.lv-history,.lv-private,.lv-privacy-details,.pcr-mission-extra)>summary:after{content:'+';margin-left:auto;font-size:20px}
body[data-mmd-partner-page="partner-dashboard"] details[open]>summary:after{content:'−'}
body[data-mmd-partner-page="partner-dashboard"] .lv-subhead{font-size:13px;color:#705335;padding:8px 0}
body[data-mmd-partner-page="partner-dashboard"] .lv-attention{border-left:3px solid #845629;background:#ecdfcd;padding:12px 16px;border-radius:0 8px 8px 0;color:#493521;font-size:14px}
body[data-mmd-partner-page="partner-dashboard"] .lv-roster-tools{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:16px}
body[data-mmd-partner-page="partner-dashboard"] .lv-roster-tools label{flex:1 1 180px;min-width:0}
body[data-mmd-partner-page="partner-dashboard"] .lv-roster-tools input{width:100%}
body[data-mmd-partner-page="partner-dashboard"] .lv-roster-tools p{width:100%;margin:0;font-size:12px;color:#685a4c}
body[data-mmd-partner-page="partner-dashboard"] .lv-roster-tools [data-lv-order-reload]{font-size:12px}
body[data-mmd-partner-page="partner-dashboard"] .lv-count{font-size:13px;border:1px solid #ded1bf;border-radius:20px;padding:3px 8px;vertical-align:middle;letter-spacing:0}
body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] .lv-model{grid-template-columns:84px minmax(0,1fr);padding:22px 0;gap:22px;border-radius:0;border-width:0 0 1px;background:transparent;align-items:start}
body[data-mmd-partner-page="partner-dashboard"] .lv-model .pcr-model-copy{display:grid;grid-template-columns:minmax(0,1fr) minmax(180px,.85fr) minmax(160px,.7fr);gap:24px;align-items:start}
body[data-mmd-partner-page="partner-dashboard"] .lv-model .pcr-model-copy>div{min-width:0}
body[data-mmd-partner-page="partner-dashboard"] .lv-model-actions .pcr-quick-actions{display:grid;grid-template-columns:minmax(0,1fr);margin:0}
body[data-mmd-partner-page="partner-dashboard"] .lv-model-commercial>small{display:block;font-size:12px;line-height:1.6;color:#685a4c}
body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] .pcr-models{gap:0;border-top:1px solid #ded1bf;grid-template-columns:minmax(0,1fr)}
body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] .pcr-model-image{height:112px;min-height:0;border-radius:9px;aspect-ratio:3/4;background:#ecdfcd;color:#705335;font-size:30px}
body[data-mmd-partner-page="partner-dashboard"] .pcr-model-image img{object-position:50% 15%}
body[data-mmd-partner-page="partner-dashboard"] .lv-rank{font-size:10px;letter-spacing:.14em;color:#705335}
body[data-mmd-partner-page="partner-dashboard"] .lv-model h3{font-size:21px;margin:1px 0}
body[data-mmd-partner-page="partner-dashboard"] .lv-model-summary{font-size:14px;line-height:1.6;margin:6px 0;overflow-wrap:anywhere}
body[data-mmd-partner-page="partner-dashboard"] .lv-model-facts{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:12px;color:#685a4c;margin:6px 0}
body[data-mmd-partner-page="partner-dashboard"] .lv-rates{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 16px;font-size:14px;margin:0 0 10px;color:#685a4c}
body[data-mmd-partner-page="partner-dashboard"] .lv-rates b{display:block;color:#30241c;font-weight:500}
body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] .lv-visibility{background:transparent;border:0;color:#685a4c;padding:6px 0;display:flex;align-items:center;gap:7px;font-size:13px;min-width:44px;flex-shrink:0;text-align:left}
body[data-mmd-partner-page="partner-dashboard"] .lv-toggle{display:block;width:30px;height:18px;border-radius:12px;background:#b4a38e;padding:3px;box-sizing:border-box;flex-shrink:0}
body[data-mmd-partner-page="partner-dashboard"] .lv-toggle:before{content:'';display:block;width:12px;height:12px;background:#fffdf8;border-radius:50%}
body[data-mmd-partner-page="partner-dashboard"] .is-on .lv-toggle{background:#556a52}
body[data-mmd-partner-page="partner-dashboard"] .is-on .lv-toggle:before{transform:translateX(12px)}
body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] .lv-readiness,body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] .lv-pending{font-size:12px;color:#705335;margin:8px 0}
body[data-mmd-partner-page="partner-dashboard"] .lv-order-controls{display:flex;gap:8px;margin-top:12px}
body[data-mmd-partner-page="partner-dashboard"] .lv-order-controls button{min-width:44px}
body[data-mmd-partner-page="partner-dashboard"] .lv-pending-model{display:flex;justify-content:space-between;gap:12px;padding:20px 0;border-bottom:1px solid #ded1bf;color:#685a4c}
body[data-mmd-partner-page="partner-dashboard"] .lv-more{position:relative;flex:1;width:100%;border-top:1px solid #ded1bf;margin-top:14px;padding-top:12px}
body[data-mmd-partner-page="partner-dashboard"] .lv-more>summary{display:none}
body[data-mmd-partner-page="partner-dashboard"] .lv-more>summary{padding:10px 12px;min-height:44px;box-sizing:border-box;cursor:pointer;font-size:14px;list-style:none}
body[data-mmd-partner-page="partner-dashboard"] .lv-more[open]{background:transparent;box-shadow:none;border-radius:9px}
body[data-mmd-partner-page="partner-dashboard"] .lv-more button{display:block;width:100%;text-align:left}
body[data-mmd-partner-page="partner-dashboard"] .pcr-flash{top:8px;background:#fffdf8;color:#30241c;border-color:#bda78e;box-shadow:0 6px 20px #30241c12}
body[data-mmd-partner-page="partner-dashboard"] .pcr-flash[data-tone=error]{background:#fff3ee;color:#733c29;border-color:#ac7052}
body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] :is(.pcr-dialog,.pcr-dialog-head){background:#fffdf8;color:#30241c;border-color:#ded1bf}
body[data-mmd-partner-page="partner-dashboard"] .pcr-dialog::backdrop{background:#30241c80;backdrop-filter:blur(4px)}
body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] .pcr-dialog{max-height:90dvh;width:min(760px,calc(100% - 24px));height:auto;padding:0;border-radius:14px}
body[data-mmd-partner-page="partner-dashboard"] .pcr-dialog .pcr-form{padding:20px}
body[data-mmd-partner-page="partner-dashboard"] :is(.pcr-form,[data-console-form]){min-width:0;grid-template-columns:minmax(0,1fr)}
body[data-mmd-partner-page="partner-dashboard"] :is(.pcr-form,[data-console-form]) :is(label,fieldset,select,textarea,input){min-width:0}
body[data-mmd-partner-page="partner-dashboard"] :is(.pcr-form,[data-console-form]) select{width:100%}
body[data-mmd-partner-page="partner-dashboard"] .pcr-dialog fieldset{border-color:#ded1bf}
body[data-mmd-partner-page="partner-dashboard"] :is(.pcr-telegram,.pcr-privacy){background:#f1e6d6;border-color:#ded1bf;color:#493521}
body[data-mmd-partner-page="partner-dashboard"] .pcr-privacy :is(b,p),body[data-mmd-partner-page="partner-dashboard"] .pcr-telegram :is(b,small){color:#493521}
body[data-mmd-partner-page="partner-dashboard"] .pcr-empty{padding:24px 14px;text-align:left;color:#685a4c;font-size:14px}
body[data-mmd-partner-page="partner-dashboard"] .lv-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
body[data-mmd-partner-page="partner-dashboard"] .lv-model-selling{min-width:0}
body[data-mmd-partner-page="partner-dashboard"] .lv-model-selling [data-selling-fields]{min-width:0;margin-top:10px}
body[data-mmd-partner-page="partner-dashboard"] .lv-model-selling :is(button,input,select){min-height:44px}
body[data-mmd-partner-page="partner-dashboard"] .lv-selling-option{display:grid;grid-template-columns:minmax(70px,1fr) repeat(2,minmax(0,1fr));gap:8px;align-items:center;margin-bottom:8px}
body[data-mmd-partner-page="partner-dashboard"] .lv-selling-option>label:first-child{display:flex;align-items:center;gap:8px;min-height:44px}
body[data-mmd-partner-page="partner-dashboard"] .lv-selling-option input[type="checkbox"]{width:18px;min-height:0;height:18px}
body[data-mmd-partner-page="partner-dashboard"] .lv-selling-option>label:last-child{grid-column:2 / -1}
body[data-mmd-partner-page="partner-dashboard"] .lv-selling-option:has([name="selling_other_name"])>label:last-child{grid-column:3}
@media(max-width:540px){
 body[data-mmd-partner-page="partner-dashboard"] .lv-selling-option:has([name="selling_other_name"]){grid-template-columns:repeat(2,minmax(0,1fr))}
 body[data-mmd-partner-page="partner-dashboard"] .lv-selling-option:has([name="selling_other_name"])>label:first-child{grid-column:1 / -1}
 body[data-mmd-partner-page="partner-dashboard"] .lv-selling-option:has([name="selling_other_name"])>label:last-child{grid-column:2}
}
body[data-mmd-partner-page="partner-dashboard"] .lv-editor-tabs{display:flex;flex-wrap:wrap;gap:6px;padding:14px 20px 0}
body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] .lv-editor-tabs button{background:transparent;color:#493521;border-color:#ded1bf}
body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] .lv-editor-tabs button[aria-pressed=true]{background:#493521;color:#fffdf8;border-color:#493521}
body[data-mmd-partner-page="partner-dashboard"] .lv-dialog-feedback{margin:12px 20px;padding:12px;background:#f1e6d6;color:#493521;border-radius:8px}
body[data-mmd-partner-page="partner-dashboard"] .lv-editor-note{grid-column:1/-1;color:#685a4c;font-size:14px}
body[data-mmd-partner-page="partner-dashboard"] .mmdp-nav{position:static;background:transparent;backdrop-filter:none;box-shadow:none;min-height:0}
body[data-mmd-partner-page="partner-dashboard"] .mmdp-nav>div{display:none}
body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] .pcr-side button{background:transparent;color:#685a4c;border:0;box-shadow:none}
body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] .pcr-side button[aria-current=page]{background:#30241c;color:#fff9ef}
body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] [data-view-panel="home"]>.pcr-section{background:transparent;border:0;padding:0}
body[data-mmd-partner-page="partner-dashboard"] .pcr-quick-actions button{flex:0 1 auto}
body[data-mmd-partner-page="partner-dashboard"] .pcr-dashboard-links{color:#685a4c}
/* Desktop is the primary workspace; smaller screens retain the same account and actions. */
body[data-mmd-partner-page="partner-dashboard"] .pcr-side button{width:100%;text-align:left}
body[data-mmd-partner-page="partner-dashboard"] .pcr-side small{display:block;margin:6px 12px 12px}
body[data-mmd-partner-page="partner-dashboard"] .mmd-partner-canon-footer{background:#f7f2ea;color:#685a4c;min-height:60px;padding:20px max(18px,env(safe-area-inset-left)) max(20px,env(safe-area-inset-bottom));border-top:1px solid #ded1bf}
@media(max-width:1200px){
 body[data-mmd-partner-page="partner-dashboard"] .mmd-partner-system{padding:24px 28px 40px}
 body[data-mmd-partner-page="partner-dashboard"] .pcr-shell{grid-template-columns:168px minmax(0,1fr);gap:28px}
 body[data-mmd-partner-page="partner-dashboard"] .lv-model .pcr-model-copy{grid-template-columns:minmax(0,1fr) minmax(170px,.8fr);gap:14px 22px}
 body[data-mmd-partner-page="partner-dashboard"] .lv-model-actions{grid-column:1/-1}
 body[data-mmd-partner-page="partner-dashboard"] .lv-model-actions .pcr-quick-actions{grid-template-columns:repeat(2,minmax(0,1fr))}
 body[data-mmd-partner-page="partner-dashboard"] .lv-job>summary{grid-template-columns:72px minmax(0,1fr) minmax(110px,.55fr);gap:8px 18px}
 body[data-mmd-partner-page="partner-dashboard"] .lv-job-date{grid-row:1/3}
 body[data-mmd-partner-page="partner-dashboard"] .lv-job-location{grid-column:2}
 body[data-mmd-partner-page="partner-dashboard"] .lv-job-state{grid-column:3;grid-row:1/3}
}
@media(max-width:960px){
 body[data-mmd-partner-page="partner-dashboard"] .pcr-shell{grid-template-columns:minmax(0,1fr);gap:20px}
 body[data-mmd-partner-page="partner-dashboard"] .pcr-side{position:relative;top:auto;max-height:none;overflow:visible;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;padding:0;margin:0}
 body[data-mmd-partner-page="partner-dashboard"] .pcr-side small{display:none}
 body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] .pcr-side button{text-align:center;margin:0;min-width:0;font-size:14px}
 body[data-mmd-partner-page="partner-dashboard"] .lv-more{margin:0;padding:0;border:0;min-width:0}
 body[data-mmd-partner-page="partner-dashboard"] .lv-more>summary{display:block;text-align:center;min-height:44px}
 body[data-mmd-partner-page="partner-dashboard"] .lv-more[open]{grid-column:1/-1;background:#fffdf8;border:1px solid #ded1bf;padding:4px 8px 8px}
 body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] .lv-more[open] button{display:inline-block;width:50%;text-align:left;vertical-align:top;padding:12px}
 body[data-mmd-partner-page="partner-dashboard"] .pcr-photo-hero{margin-bottom:22px}
}
@media(max-width:600px){
 body[data-mmd-partner-page="partner-dashboard"] .mmd-partner-system{padding:16px max(16px,env(safe-area-inset-right)) max(28px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left))}
 body[data-mmd-partner-page="partner-dashboard"] .mmdp-nav{margin-bottom:18px;padding-bottom:14px}
 body[data-mmd-partner-page="partner-dashboard"] .pcr-side{grid-template-columns:repeat(auto-fit,minmax(min(100%,8em),1fr))}
 body[data-mmd-partner-page="partner-dashboard"] .pcr-shell{gap:22px}
 body[data-mmd-partner-page="partner-dashboard"] .pcr-hero-copy p{display:none}
 body[data-mmd-partner-page="partner-dashboard"] .pcr-hero-copy h1{font-size:32px}
 body[data-mmd-partner-page="partner-dashboard"] .pcr-hero-copy span{font-size:15px;margin-top:8px}
 body[data-mmd-partner-page="partner-dashboard"] .pcr-top{flex-wrap:wrap}
 body[data-mmd-partner-page="partner-dashboard"] .pcr-top h2{font-size:18px}
 body[data-mmd-partner-page="partner-dashboard"] .pcr-top .mmdp-eyebrow{display:none}
 body[data-mmd-partner-page="partner-dashboard"] .lv-job>summary{grid-template-columns:64px minmax(0,1fr);gap:6px 12px;padding:16px 12px}
 body[data-mmd-partner-page="partner-dashboard"] .lv-job-date{grid-row:1/3;padding-right:8px;align-self:start}
 body[data-mmd-partner-page="partner-dashboard"] .lv-job-date b{font-size:15px}
 body[data-mmd-partner-page="partner-dashboard"] .lv-job-info strong{font-size:17px}
 body[data-mmd-partner-page="partner-dashboard"] .lv-job-location{font-size:15px;grid-column:2;grid-row:2}
 body[data-mmd-partner-page="partner-dashboard"] .lv-job-state{grid-column:2;grid-row:3;font-size:14px}
 body[data-mmd-partner-page="partner-dashboard"] .lv-job-detail{padding:6px}
 body[data-mmd-partner-page="partner-dashboard"] .lv-job-detail .pcr-job{padding:6px}
 body[data-mmd-partner-page="partner-dashboard"] .lv-job-detail .pcr-job dl{grid-template-columns:minmax(0,1fr)}
 body[data-mmd-partner-page="partner-dashboard"] .lv-job-detail .pcr-actions{display:grid;grid-template-columns:minmax(0,1fr)}
 body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] .lv-model{grid-template-columns:64px minmax(0,1fr);gap:14px;padding:22px 0}
 body[data-mmd-partner-page="partner-dashboard"] .lv-model .pcr-model-copy{display:contents}
 body[data-mmd-partner-page="partner-dashboard"] .lv-model-identity{grid-column:2;grid-row:1}
 body[data-mmd-partner-page="partner-dashboard"] .lv-model-commercial,body[data-mmd-partner-page="partner-dashboard"] .lv-model-actions{grid-column:1/-1}
 body[data-mmd-partner-page="partner-dashboard"] .lv-model-commercial{border-top:1px solid #ded1bf;padding-top:12px}
 body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] .pcr-model-image{height:86px;grid-column:1;grid-row:1}
 body[data-mmd-partner-page="partner-dashboard"] .lv-model h3{font-size:20px}
 body[data-mmd-partner-page="partner-dashboard"] .lv-model-facts{font-size:14px}
 body[data-mmd-partner-page="partner-dashboard"] .lv-rates{font-size:15px}
 body[data-mmd-partner-page="partner-dashboard"] .lv-model-actions .pcr-quick-actions{gap:8px}
 body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] .pcr-quick-actions button{font-size:14px;padding:10px 8px}
 body[data-mmd-partner-page="partner-dashboard"] .pcr-mission-roster h3{font-size:21px}
 body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] .pcr-section-head{flex-wrap:wrap}
 body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] .pcr-dialog{width:calc(100% - 16px);max-height:calc(100dvh - 24px);margin:auto;padding-bottom:env(safe-area-inset-bottom)}
 body[data-mmd-partner-page="partner-dashboard"] .pcr-dialog .pcr-form{padding:14px}
 body[data-mmd-partner-page="partner-dashboard"] .lv-editor-tabs{padding:12px 14px 0}
 body[data-mmd-partner-page="partner-dashboard"] .pcr-form-grid{grid-template-columns:minmax(0,1fr)}
}
body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] :is(button,summary,h1,h2,h3,span,p){overflow-wrap:anywhere}
body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] .lv-job-state,body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] .lv-visibility{min-width:0;flex-wrap:wrap}
body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] .lv-model .pcr-model-title{flex-wrap:wrap}
@media(prefers-reduced-motion:no-preference){body[data-mmd-partner-page="partner-dashboard"] [data-partner-control-room] button{transition:background .15s ease,color .15s ease}body[data-mmd-partner-page="partner-dashboard"] .lv-job[open] .lv-job-detail{animation:lv-reveal .16s ease-out}@keyframes lv-reveal{from{opacity:.5;transform:translateY(-3px)}to{opacity:1;transform:translateY(0)}}}
@media(prefers-reduced-motion:reduce){body[data-mmd-partner-page="partner-dashboard"] *,body[data-mmd-partner-page="partner-dashboard"] *:before{animation:none!important;transition:none!important;scroll-behavior:auto!important}}

.lv-live-job{margin-top:18px;padding-top:16px;border-top:1px solid #ded1bf}
.lv-live-heading{display:flex;flex-direction:column;gap:4px;margin-top:14px}.lv-live-heading small,.lv-incomplete{color:#685a4c;font-size:13px}
[data-live-job] p{margin:12px 0}[data-live-job] a{display:inline-flex;text-decoration:none}
`;
