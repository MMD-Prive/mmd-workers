import {renderCareBackAd} from './entry-brand.mjs';
import {localeCss,localeScript} from './member-locale.mjs';
import {door,privateLogo,curatedLogo} from './locale-art.mjs';
import {fonts} from './locale-fonts.mjs';
import {curatedHome} from './curated-03e3931b.mjs';
import {readCuratedPublications} from './curated-publication.mjs';

const css=' #home:has(.sigil-mast)::before{content:none}.sigil-menu-title{margin:20px 6% 8px}.sigil-mast{display:flex;align-items:center;justify-content:space-between;padding:8px 18px;color:#e5d7b8;letter-spacing:.1em}.sigil-mast img{width:90px;height:44px;object-fit:contain}.sigil-now{position:relative}.sigil-now img{width:100%;height:155px;object-fit:cover;display:block}.sigil-now h1{position:absolute;bottom:12px;left:20px;margin:0;color:#fff8ed;font-size:24px}.next-brand.is-mmd{height:38px}.next-brand.is-mmd img{position:static;width:auto;height:100%!important;max-width:100%!important;object-fit:contain}.sigil-dock{pointer-events:auto;background:#111312;border-top:1px solid #353431}.sigil-dock nav{display:flex;justify-content:space-evenly}.sigil-dock button{min-height:52px;flex:1;background:transparent;border:0;color:#e6d7b5}.sigil-dock svg{width:18px;height:18px;display:block;margin:0 auto 3px;fill:none;stroke:currentColor;stroke-width:1.6}.mmd-discovery a,.mmd-discovery a:visited{display:inline-flex;align-items:center;min-height:44px;color:inherit}.mmd-discovery h2{margin:0}.mmd-discovery p{margin:4px 0}';
const escape=value=>String(value).replace(/[<>&"']/g,c=>'&#'+c.charCodeAt(0)+';');

function mount(html, isPrivate, style='') {
  const extras='<style>'+style+localeCss+'</style><script>'+localeScript('home',isPrivate?'sigil':'public')+'</script>';
  return html.replace('</html>',()=>extras+'</html>');
}

export function localizeAd(html,isPrivate) {
  return mount(renderCareBackAd(html,isPrivate),isPrivate,fonts);
}

export async function localizedHome(html,isPrivate,bucket) {
  if(isPrivate){
    html=html.replace(/(<main id="home"[^>]*>)<img [^>]*>/,(_,main)=>main+
      '<header class="sigil-mast"><img src="'+privateLogo+'" alt="SĪGIL 2027"><span>SĪGIL PRIVATE</span></header>'+
      '<section class="sigil-now"><img src="'+door+'" alt=""><h1>SĪGIL NOW</h1></section>');
    html=html.replace(/<img src="[^"]+" alt="ค้นหาและจอง งานของฉัน เมนูของคุณ">/,'<h2 class="sigil-menu-title" data-mmd-label>เมนูของคุณ</h2>');
    const dock=curatedHome('th').match(/<nav class="bottom-nav"[^>]*>[\s\S]*?<\/nav>/)?.[0];
    if(dock){
      const destinations={home:'/my-mmd/home',booking:'/my-mmd/home?view=discovery',membership:'/qa/kenji-cta/resume/member/payments',menu:'#sigil-menu'};
      const nav=dock.replace(/<button data-go="(home|booking|membership|menu)"[^>]*>([\s\S]*?)<\/button>/g,(_,key,content)=>'<a data-mmd-label href="'+destinations[key]+'">'+content+'</a>');
      html=html.replace(/<footer><img [^>]*><\/footer>/,()=>'<footer class="sigil-dock">'+nav+'</footer>');
      html=html.replace('class="sigil-menu-title"','id="sigil-menu" class="sigil-menu-title"');
    }
  }else{
    html=html.replace(/(<span class="next-brand is-mmd"><img src=")[^"]+"/,(_,prefix)=>prefix+curatedLogo+'"');
  }
  const state=isPrivate?null:await readCuratedPublications(bucket);
  const list=state?.profiles.length?'<ul>'+state.profiles.slice(0,8).map(profile=>'<li><a href="/my-mmd/home?view=discovery&amp;model='+escape(profile.id)+'" data-profile-name>'+escape(profile.name)+'</a></li>').join('')+'</ul>':
    state?'<p role="status" data-mmd-label>'+(state.read?'ยังไม่มีนายแบบใหม่ที่ยืนยันวันเปิดโปรไฟล์':'ยังอ่านรายชื่อนายแบบใหม่ไม่ได้')+'</p>':'';
  const panel='<section class="mmd-discovery" style="margin:16px;padding:16px"><h2 data-mmd-label>นายแบบใหม่</h2>'+list+
    '<a data-mmd-label href="https://drive.google.com/drive/folders/1pr8X4sk7A_5vPZxG5syp5fmgEs9fZF77">ดูแคตตาล็อก</a>'+
    '<p><a data-mmd-label href="/qa/kenji-chat/'+(isPrivate?'private':'public')+'">ให้ Kenji หาตามสเปก</a></p></section>';
  if(isPrivate)html=html.replace(/(<section id="member-status"[^>]*>[\s\S]*?<\/section>)/,(_,status)=>status+panel);
  else html=html.replace('<main>',()=>'<main>'+panel);
  return mount(html,isPrivate,fonts+css+' .sigil-dock a{display:grid;align-content:center;text-align:center;text-decoration:none;color:#e6d7b5;min-height:52px;flex:1}');
}
