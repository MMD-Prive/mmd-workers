import {pr23Page} from './pr23-pages.mjs'
import {discoveryHome} from './discovery-home.mjs'
import {reviewHeroAssets,localFiles} from './next-lv-assets.mjs'
const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev'
export const routes=[
 ['guest_models','/profiles','PUBLIC MODELS'],['guest_booking','/booking','BOOKING'],
 ['guest_services','/services/companion','PUBLIC SERVICES'],['guest_stories','/tmib','MMD STORIES'],
 ['public_models','/profiles','PUBLIC MODELS'],['public_booking','/booking','BOOKING'],['prive_access','/sigil/start','PRIVÉ ACCESS']
].map(([key,path,label],i)=>({key,path,label,role:i<4?'Guest':'Public',url:'/qa/line-menu'+path+'?source=line&entry_route=rich_menu_'+key}))
const headers={'cache-control':'private, no-store','content-type':'text/html;charset=utf-8','referrer-policy':'no-referrer','x-robots-tag':'noindex','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}
const html=(name,body)=>new Response('<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+name+' · QA</title><style>body{background:#181513;color:#fcf4e6;margin:0 auto;max-width:470px;padding:18px;font:16px/1.55 system-ui}a{color:#f4d597;text-decoration:none}h1{font:26px Georgia,serif;margin:16px 0}small{color:#d8bc90}nav a,article{display:block;padding:12px;border-bottom:1px solid #66574a}img{width:100%;border-radius:10px}.models{display:grid;grid-template-columns:1fr 1fr;gap:12px}.model-card{display:grid}.model-card img{height:210px;object-fit:cover}span.round-arrow,svg{display:none}svg{width:16px}span{display:block;color:#dbd2c5}</style>'+body+'</html>',{headers})
const back='<a href="/qa/line-menu">‹ Rich Menu</a>'
export async function menuQA(r,e,verify){
 const u=new URL(r.url),deny=status=>new Response(null,{status,headers})
 if(u.origin!==origin||e.QA_ENABLED!=='true'||r.method!=='GET'||!e.QA_LINE_SUBJECT)return deny(404)
 const row=routes.find(x=>origin+x.url===u.href)
 if(!row&&u.href!==origin+'/qa/line-menu')return deny(404)
 if((r.headers.get('cookie')?.match(/(?:^|;\s*)__Host-mmd-qa=/g)||[]).length!==1)return deny(401)
 const account=await verify(r,e).catch(()=>null)
 if(!account?.accountKey||account.subject!==e.QA_LINE_SUBJECT||account.fixtureId!=='qa-private-line-fixture')return deny(403)
 if(!row)return html('Rich Menu','<small>MODELING · LINE QA</small><h1>Rich Menu</h1><nav><a href="https://liff.line.me/2012247942-w3oDpgpB/?intent=status&amp;view=home&amp;section=updates"><small>Private</small> PRIVÉ UPDATE ↗</a>'+routes.map(x=>'<a href="'+x.url.replace('&','&amp;')+'"><small>'+x.role+'　</small>'+x.label+' ↗</a>').join('')+'</nav>')
 const top=back+'<p><small>LINE QA · '+row.role+'</small></p><h1>'+row.label+'</h1>'
 if(row.path==='/profiles'){
  const cards=discoveryHome(u,false,'',s=>s.split('data-page="newest">')[1]?.split('</section>')[0]?.split('<div class="models">')[1]?.split('</div><a class="catalog"')[0])
  if(typeof cards!=='string'||!cards.includes('NINE')||!cards.includes('WIN')||cards.includes('https://'))return deny(503)
  return html(row.label,top+'<div class="models">'+cards.replace(/<a\b[^>]*>/g,'<div class="model-card">').replaceAll('</a>','</div>')+'</div>')
 }
 if(row.path==='/tmib')return html(row.label,top+'<h2>TMIB · YEAR FOUR</h2><img alt="HIEI" src="data:image/webp;base64,'+reviewHeroAssets['25-HIEI-Year-Four.webp']+'"><p>HIEI · ทางเดินปีสี่</p>')
 if(row.path==='/services/companion'){
  const choices=localFiles['app.js'].split('function servicePage()')[1].split('\n')[0]
  const tiles=[...choices.matchAll(/\['\w+','([^']+)','([^']+)'\]/g)]
  if(tiles.length!==6)return deny(503)
  return html(row.label,top+'<small>CURATED EXPERIENCES · Companion</small>'+tiles.map(([,t,d])=>'<article><b>'+t+'</b><span>'+d+'</span></article>').join('')+'<p>รูปแบบงานและรายละเอียดบริการต้องได้รับการยืนยันก่อนเสมอ</p>')
 }
 const page=pr23Page(row.path==='/booking'?'curated-booking':'about-sigil')
 return new Response(page.replace(/<a\b[^>]*>/g,'<span>').replaceAll('</a>','</span>').replace('</style>','</style><nav style="position:sticky;top:0;background:#181513;color:white;z-index:999;padding:14px;font:15px system-ui"><a style="color:#f4d597" href="/qa/line-menu">‹ ทั้ง 7 ปุ่ม</a>　QA · '+row.role+' · '+row.label+'</nav>'),{headers})
}
