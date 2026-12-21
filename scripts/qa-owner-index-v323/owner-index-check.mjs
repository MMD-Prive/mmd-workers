import {authorizeEnrollmentOwner} from './enrollment-access.mjs';
import {inspectIndex} from './index-binding.mjs';

export const checkPath='/qa/owner/static/index-sha256';
const endpoint='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev'+checkPath;
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const deny=()=>new Response(null,{status:404,headers});

export async function checkOwnerIndex(request,env){
  if(request.url!==endpoint || request.method!=='GET' || request.body!==null ||
     env.QA_ENABLED!=='true' || env.MY_MMD_QA_MEMBER_SESSION!=='true' ||
     !request.headers.get('Cf-Access-Jwt-Assertion') ||
     request.headers.get('Sec-Fetch-Site')==='cross-site')return deny();
  if(!await authorizeEnrollmentOwner(request,env))return deny();
  const receipt=await inspectIndex(env);
  const status=receipt.result==='STATIC_MATCH'?200:receipt.result==='STATIC_MISMATCH'?409:503;
  return Response.json(receipt,{status,headers});
}
