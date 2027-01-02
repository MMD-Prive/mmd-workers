// Isolated Kenji QA Gateway v463. No deployment or network calls.
import {createHash} from 'node:crypto';
function statusHeroPatch(source) {
  const url='https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6b362a52d7a284aa7cae55f9_HIRO-SIGIL-My-Status.webp';
  function change(text,from,to){
    if(text.split(from).length!==2) throw Error('Unexpected QA input');
    return text.replace(from,()=>to);
  }
  const prefix='const STATUS_CLIENT = ';
  const line=source.split('\n').find(l=>l.startsWith(prefix));
  let client=JSON.parse(line.slice(prefix.length,-1));
  const prior="  const selected = HEROES[String(i).padStart(2, '0') + '-' + world];";
  client=change(client,prior,`  const portrait = MODE==='status' && i===5 && world==='private' && CONFIG.statusPortrait;
  const selected = portrait || HEROES[String(i).padStart(2, '0') + '-' + world];`);
  const saved='    const originalClass = hero.className;';
  client=change(client,saved,saved+"\n    if (portrait) hero.classList.add('hiro-status');");
  const css=`main.private[data-mode="status"][data-step="5"] #art .s5.hiro-status{
    aspect-ratio:5/2;min-height:0;align-items:center;
  }
  #art .s5.hiro-status>img{width:100%;height:100%;object-fit:contain;object-position:right center}
  #art .s5.hiro-status::before{background:none}
  #art .s5.hiro-status .hero-title{max-width:56%}
  #art .s5.hiro-status h3{text-wrap:initial;overflow-wrap:normal;-webkit-text-size-adjust:100%;text-size-adjust:100%}`;
  source=change(source,line,prefix+JSON.stringify(client)+';');
  const config='    scenes: SCENES, heroes: HEROES, assets: ASSETS,';
  source=change(source,config,config+'\n    ...(p.intent==="status" ? {statusPortrait:'+JSON.stringify(url)+'} : {}),');
  const layout='${p.intent === "renew" ? "<style>"+RENEWAL_LAYOUT+"</style>" : ""}';
  return change(source,layout,layout+'${p.intent==="status" ? '+JSON.stringify('<style>'+css+'</style>')+' : ""}');
}
export function compose(source) {
  if (createHash('sha256').update(source).digest('hex')!=='f1f0aa08c2f13b52ea7737591144ec64799025ecabdb64c5e733ffad2fdad4b0') throw Error('Expected v463 LIFF QA input');
  return statusHeroPatch(source);
}
