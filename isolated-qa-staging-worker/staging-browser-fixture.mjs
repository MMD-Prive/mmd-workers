// Exercise the recorded Worker through its public LIFF entry. All identities
// and storage are synthetic. Never construct a login or a browser ID by hand.
import assert from 'node:assert/strict';
import { buildOrigin } from '../my-mmd-vfinal-origin/build.mjs';
export const origin = 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
export const {release, files} = buildOrigin();
export const homePath = '/my-mmd/_vfinal/' + release + '/_home';

export function stagingBindings() {
  const records = new Map();
  return {
    MY_MMD_VFINAL_STAGING_RELEASE: release,
    MY_MMD_VFINAL_STAGING_ORIGIN: {
      async fetch(req) {
        assert.equal(req.url, 'https://my-mmd-vfinal-origin.internal/');
        return new Response(files.get('index.html'), {headers:{
          'content-type':'text/html', 'x-mmd-next-lv-release':release,
        }});
      }
    },
    QA_STORAGE: {
      async get(k) {
        const row = records.get(k);
        return row ? Object.assign(new Response(row.body), {etag:row.etag}) : null;
      },
      async put(k, body, {onlyIf}={}) {
        const old = records.get(k);
        if (onlyIf?.etagDoesNotMatch === '*' && old) return null;
        if (onlyIf?.etagMatches && onlyIf.etagMatches !== old?.etag) return null;
        const etag = crypto.randomUUID();
        records.set(k,{etag,body});
        return {etag};
      },
      async delete(k) { records.delete(k); },
    },
  };
}

export function browser(app, env) {
  const jar = new Map();
  const cookie = () => Array.from(jar, ([k,v]) => k+'='+v).join('; ');
  async function send(path, init={}) {
    const req = new Request(new URL(path,origin), {
      ...init, headers:{Origin:origin, Cookie:cookie(), ...init.headers},
    });
    const res = await app.fetch(req,env,{waitUntil(){}});
    for (const line of res.headers.getSetCookie()) {
      const pair = line.split(';')[0], i = pair.indexOf('=');
      const name = pair.slice(0,i), value = pair.slice(i+1);
      if (value) jar.set(name,value);
      else jar.delete(name);
    }
    return res;
  }
  async function start(id_token) {
    const first = await send('/member/liff');
    assert.equal(first.status,303);
    assert.equal(first.headers.get('location'),origin+'/member/liff');
    assert.ok(jar.has('__Host-mmdQaBrowser'));
    const res = await send('/member/api/liff/start', {
      method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({id_token}),
    });
    assert.equal(res.status,200);
    assert.ok(jar.has('__Host-mmd-qa'));
    return cookie();
  }
  return {send,start,cookie};
}
