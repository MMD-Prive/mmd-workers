// Runs an original script's CLI with the fake Airtable in place of the network, as the GitHub workflow does.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
export async function runOriginal(script, args, handle, token) {
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const reply = await handle(new Request('https://api.airtable.com' + req.url, {
      method: req.method, headers: { authorization: req.headers.authorization }, body: chunks.length ? Buffer.concat(chunks) : undefined,
    }));
    res.writeHead(reply.status, { 'content-type': 'application/json' }).end(await reply.text());
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const patch = 'data:text/javascript,' + encodeURIComponent(
    `const f=fetch;globalThis.fetch=(u,o)=>f(String(u).replace('https://api.airtable.com',${JSON.stringify(origin)}),o)`);
  try {
    return await new Promise(done => {
      const child = spawn(process.execPath, ['--import', patch, script, ...args], {
        cwd: root, env: { PATH: process.env.PATH, AIRTABLE_API_KEY: token }, stdio: ['ignore', 'ignore', 'pipe'],
      });
      let stderr = '';
      child.stderr.on('data', data => { stderr += data; });
      child.on('close', code => done({ code, stderr }));
    });
  } finally { server.close(); }
}
