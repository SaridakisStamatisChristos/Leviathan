/** Proves the same beasts inside several browser engines and compares every digest with tests/golden.json: node scripts/parity.mjs chromium firefox webkit */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import * as pw from 'playwright';
const golden = JSON.parse(await readFile('tests/golden.json', 'utf8'));
const srv = http.createServer(async (q, r) => { const js = q.url.startsWith('/worker.js'); r.setHeader('content-type', js ? 'text/javascript' : 'text/html'); r.end(js ? await readFile('dist/worker.js') : '<!doctype html>'); }).listen(0);
for (const engine of process.argv.slice(2).length ? process.argv.slice(2) : ['chromium']) {
  const b = await pw[engine].launch({ executablePath: (engine === 'chromium' && process.env.CHROME) || undefined, args: engine === 'chromium' ? ['--no-sandbox'] : [] }), p = await b.newPage(); await p.goto(`http://localhost:${srv.address().port}/`);
  const got = await p.evaluate((names) => new Promise((ok, no) => { const w = new Worker('worker.js', { type: 'module' }), out = {}; w.onerror = (e) => no(new Error(e.message)); w.onmessage = ({ data: d }) => { out[names[d.id]] = [d.cert.variant, d.cert.par, d.cert.digest]; if (Object.keys(out).length === names.length) ok(out); }; names.forEach((name, id) => w.postMessage({ id, name })); }), Object.keys(golden));
  assert.deepEqual(got, golden, engine + ' disagrees'); console.log(`${engine} ${b.version()}: ${Object.keys(golden).length} climbs bit-identical`); await b.close();
}
srv.close();
