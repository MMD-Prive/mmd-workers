// Apply to the unmodified v636 module only. stdout is the patched module.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const source=readFileSync(new URL('../member-pages-worker/src/drive-access-reconcile.js',import.meta.url),'utf8');
const replacement='const handleDriveReconcile = (() => {\n'+source.replace(/^export /gm,'')+'\nreturn handleDriveReconcile;\n})();\n';
if(process.argv[2]==='--test'){
  const {handle}=await import('data:text/javascript;charset=utf-8,'+encodeURIComponent(replacement+'export {handleDriveReconcile as handle};'));
  const env={GOOGLE_DRIVE_CLIENT_ID:'mock',GOOGLE_DRIVE_CLIENT_SECRET:'mock',GOOGLE_DRIVE_REFRESH_TOKEN:'mock',DRIVE_STANDARD_PACKAGE_FOLDER_ID:'standard',DRIVE_PREMIUM_PACKAGE_FOLDER_ID:'premium',AUTH_SERVICE_AUTH_TO_MEMBER_PAGES:'test'};
  const email='test@example.invalid';
  const original=globalThis.fetch;
  try {
    for(const [action,present,status,expected,write] of [
      ['inspect',true,200,200,''],['inspect',false,503,503,''],
      ['grant',true,200,200,''],['grant',false,200,200,'POST'],['grant',false,403,409,'POST'],
      ['revoke',true,204,200,'DELETE'],['revoke',true,403,409,'DELETE'],['revoke',false,200,200,''],['revoke',true,404,200,'DELETE'],
      ['retain',true,200,200,''],['retain',false,200,409,'']
    ]){
      const writes=[];
      globalThis.fetch=async (url,opts={})=>{
        const u=new URL(url);
        if(u.hostname==='oauth2.googleapis.com')return Response.json({access_token:'mock'});
        assert.equal(u.hostname,'www.googleapis.com');
        if(opts.method==='POST'||opts.method==='DELETE'){
          writes.push(opts.method);
          assert.equal(u.pathname,'/drive/v3/files/premium/permissions'+(opts.method==='DELETE'?'/p2':''));
          if(opts.method==='POST')assert.deepEqual(JSON.parse(opts.body),{type:'user',role:'reader',emailAddress:email});
          return status===204?new Response(null,{status}):Response.json({error:{errors:[{reason:'testDenied'}]}},{status});
        }
        if(status===503)return Response.json({},{status});
        if(!u.searchParams.has('pageToken'))return Response.json({permissions:[],nextPageToken:'two'});
        assert.equal(u.searchParams.get('pageToken'),'two');
        return Response.json({permissions:present?[{type:'user',role:'reader',emailAddress:email,id:'p2'}]:[]});
      };
      const response=await handle(new Request('https://example.invalid/__internal/member-drive/reconcile',{method:'POST',headers:{'x-mmd-auth-reconcile-secret':'test'},body:JSON.stringify({member_email:email,mode:action,actions:{[action]:['premium']}})}),env);
      const result=await response.json();
      assert.equal(response.status,expected);
      assert.deepEqual(writes,write?[write]:[]);
      if(status===403)assert.equal(result.error,'drive_premium_'+action+'_testDenied');
      if(action==='inspect'&&present)assert.deepEqual(result.drive_layers,['standard','premium']);
      console.log('PASS',action,present,status);
    }
  }finally{globalThis.fetch=original}
}else{
  const entry=readFileSync(process.argv[2],'utf8');
  assert.equal(createHash('sha256').update(entry).digest('hex'),'bf97c420783f6ff77af89cc4d27f2a893bfbf51d9aaf4d4ea0a23286d1713c2d');
  const start=entry.indexOf('async function handleDriveReconcile(');
  const end=entry.indexOf('function primarySource(',start);
  assert.ok(start>0&&end>start);
  assert.ok(entry.slice(start,end).includes('.catch(() => [])'));
  process.stdout.write(entry.slice(0,start)+replacement+entry.slice(end));
}
