import {ownedJobPanelScript} from './payment-center-panel.mjs';
import {ownedJobLinkScript} from './payment-center-link.mjs';
import {ownedJobViewScript,paymentLv3Script,paymentLv3Css} from './my-mmd-owned-job-assets.mjs';
const release='d713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45';
const assetPaths={'/my-mmd/_owned-job-panel.js':ownedJobPanelScript,'/my-mmd/_owned-job-link.js':ownedJobLinkScript,
 '/my-mmd/_owned-job-view.js':ownedJobViewScript,'/my-mmd/_owned-job-lv3.js':paymentLv3Script,'/my-mmd/_owned-job-lv3.css':paymentLv3Css};
const pinned=(env,enabled)=>enabled===true && env.MY_MMD_VFINAL_PREVIEW_RELEASE===release;
export function ownedJobAsset(request,env,enabled){
 const url=new URL(request.url),script=assetPaths[url.pathname];if(!script)return null;
 if(!pinned(env,enabled)||url.search||!['GET','HEAD'].includes(request.method))return new Response(null,{status:404,headers:{'cache-control':'private, no-store'}});
 return new Response(request.method==='HEAD'?null:script,{headers:{'content-type':url.pathname.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8','cache-control':'private, no-store','x-content-type-options':'nosniff'}});
}
export function attachOwnedJobLink(html){
 const tag='<link rel="stylesheet" href="/my-mmd/_owned-job-lv3.css"><script id="mmd-owned-job-view" src="/my-mmd/_owned-job-view.js" defer></script><script id="mmd-owned-job-link" src="/my-mmd/_owned-job-link.js" defer></script><script id="mmd-owned-job-lv3" src="/my-mmd/_owned-job-lv3.js" defer></script>';
 if(html.includes('id="mmd-owned-job-link"')||html.indexOf('</body>')<0||html.indexOf('</body>')!==html.lastIndexOf('</body>'))return html;
 return html.replace('</body>',tag+'</body>');
}
export async function attachOwnedJobPanel(response,request,env,enabled){
 const url=new URL(request.url);
 if(!pinned(env,enabled)||!/^\/my-mmd\/payments\/?$/.test(url.pathname)||request.method!=='GET'||!response.ok||!/text\/html/i.test(response.headers.get('content-type')||''))return response;
 const html=await response.text();const tag='<script id="mmd-owned-job-panel-loader" src="/my-mmd/_owned-job-panel.js" defer></script>';
 const rewritten=html.includes('id="mmd-owned-job-panel-loader"')||html.indexOf('</body>')<0||html.indexOf('</body>')!==html.lastIndexOf('</body>')?html:html.replace('</body>',tag+'</body>');
 const headers=new Headers(response.headers);for(const h of ['content-length','content-encoding','etag','last-modified','content-md5'])headers.delete(h);headers.set('cache-control','private, no-store');
 return new Response(rewritten,{status:response.status,statusText:response.statusText,headers});
}
