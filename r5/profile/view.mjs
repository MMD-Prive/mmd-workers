import {sampleThumbnail} from './thumbnails.mjs';
import {assets,root,bar,link,strings,esc} from '../worker/r5-ui.mjs';
import {languages} from '../worker/fold-copy.mjs';
import {groups,photosFor,canSetAudience} from './policy.mjs';

const words={
 th:['โปรไฟล์ของฉัน','รูปหลักใน MY MMD','เลือก 1 รูปจากภาพที่ผ่านการอนุมัติ','ใครเห็นโปรไฟล์ได้บ้าง','เลือกได้หลายกลุ่ม · ใช้ Points สะสมตลอดอายุสมาชิก','ยังไม่เคยใช้บริการ','เคยใช้บริการแล้ว','เฉพาะสมาชิก Exclusive','บันทึกในพรีวิว','ตัวอย่างที่ลูกค้าเห็น','เก็บชั่วคราวแล้ว','พรีวิวจำลอง · ไม่มีการเผยแพร่','ยังไม่มีรูปที่อนุมัติ','รูปที่','สมาชิก'],
 en:['My profile','Main photo on MY MMD','Choose one approved photo','Who can see my profile?','Select groups by lifetime Points earned.','No service yet','Returning customer','Exclusive members only','Save preview','Customer view','Preview saved','Mock data · Nothing is published','No approved photos','Photo','Member'],
 zh:['我的资料','MY MMD 主图','从已审核的照片中选择一张','谁可以看到我的资料？','可多选 · 使用会员累计获得的积分','未使用过服务','曾使用过服务','仅限专属会员','保存预览','客户看到的效果','已临时保存','模拟数据 · 不会发布','暂无审核通过的照片','照片','会员']
};
export function render(entry,copy,card,example,error=false,folderName=''){
 const {lang,htmlLang,text}=copy,w=words[lang],c=strings(lang),path=root+'/profile';
 const labels=[w[5],w[6],'Premium','VIP','Blackcard'];
 const range=['≤ 20','≤ 50',({th:'50 ถึงก่อน 120',en:'50 to under 120',zh:'50 至不足 120'})[lang],'120 – 250',w[7]];
 const list=photosFor(entry),editable=canSetAudience(entry.tier);
 const langLinks='<nav class="r5-lang">'+languages.map(([key,label])=>'<a lang="'+(key==='zh'?'zh-Hans':key)+'" href="'+link(path,key)+'"'+(lang===key?' aria-current="true"':'')+'>'+label+'</a>').join('')+'</nav>';
 const head=bar(entry.side,c,langLinks,'console',text,lang);
 const image=p=>'<img src="'+assets+'tart-'+esc(p.role)+'-'+entry.side+'-r5.png" alt="'+w[13]+' '+(list.indexOf(p)+1)+'">';
 const photos=list.map(p=>'<label><input required type="radio" name="main" value="'+esc(p.media_id)+'"'+(entry.main===p.media_id?' checked':'')+'>'+image(p)+'</label>').join('');
 const audience=editable?'<fieldset data-audience><legend>'+w[3]+'</legend><p>'+w[4]+'</p>'+groups.map((key,i)=>
   '<label class="aud-row"><input type="checkbox" name="group" value="'+key+'"'+(entry.groups.includes(key)?' checked':'')+'><span>'+labels[i]+'</span><small>'+range[i]+(i<4?(lang==='zh'?' 积分':' pts'):'')+'</small></label>').join('')+'</fieldset>':'';
 const warning=error?'<p class="warning" role="alert">'+({th:'เลือกอย่างน้อยหนึ่งกลุ่มก่อนบันทึก',en:'Choose at least one group before saving.',zh:'请至少选择一组客户。'})[lang]+'</p>':'';
 const main=list.find(p=>p.media_id===card?.photo);
 const exampleLabel=editable?labels[groups.indexOf(example)]:w[14];
 const thumbnail=main && sampleThumbnail(main.role,entry.side);
 const customer=thumbnail?'<details class="mmd-example"><summary>'+w[9]+' · '+exampleLabel+'</summary><article data-customer-card><img src="'+thumbnail+'" alt="'+w[1]+'"></article></details>':
   '<p data-customer-unavailable>'+({th:'บัญชีตัวอย่างยังดูรูปหลักนี้ไม่ได้',en:'This sample member cannot view the main photo.',zh:'此示例会员暂时无法查看主图。'})[lang]+'</p>';
 const css=['r5-home.css','r5-worker.css','r5-profile.css'].map(f=>'<link rel="stylesheet" href="'+assets+f+'">').join('');
 return '<!doctype html><html lang="'+htmlLang+'" data-world="'+(entry.side==='sigil'?'sigil':'curated')+'"><head><meta charset="utf-8">'+
   '<meta name="viewport" content="width=device-width, initial-scale=1"><title>'+w[0]+'</title>'+css+'</head><body data-fold-world="'+entry.side+'">'+
   '<main class="model-v1-app qa-r5">'+head+'<div class="edit-r5"><header><h1>'+w[0]+'</h1><strong>'+esc(entry.tier.toUpperCase())+'</strong></header>'+
   (folderName?'<p>Model ID · <bdi data-model-id>'+esc(folderName)+'</bdi></p>':'')+
   '<form method="post" action="'+link(path,lang)+'"><input type="hidden" name="revision" value="'+entry.revision+'">'+
   '<fieldset><legend>'+(entry.side==='sigil'?({th:'รูปหลักที่ลูกค้าเห็น',en:'Customer-facing photo',zh:'客户可见主图'})[lang]:w[1])+'</legend><p>'+(list.length?w[2]:w[12])+'</p><div class="main-picks">'+photos+'</div></fieldset>'+audience+warning+
   '<button type="submit"'+(list.length?'':' disabled')+'>'+w[8]+'</button></form>'+
   '<p role="status">'+(entry.revision?w[10]+' · ':'')+w[11]+'</p>'+customer+'<a href="'+link(root,lang)+'">← '+text.back+'</a></div></main></body></html>';
}
