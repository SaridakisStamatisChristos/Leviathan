/** Plays the built game in a real browser: node scripts/e2e.mjs [--shots]. Set CHROME to use an installed browser; set WEBGPU=1 to try WebGPU. */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { chromium } from 'playwright';
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' }, gpu = !!process.env.WEBGPU;
const srv = http.createServer(async (q, r) => { try { let p = new URL(q.url, 'http://x').pathname; if (p === '/') p = '/index.html'; const d = await readFile('dist' + p); r.setHeader('content-type', types[p.split('.').pop()] ?? 'application/json'); r.end(d); } catch { r.statusCode = 404; r.end(); } }).listen(0);
const base = `http://localhost:${srv.address().port}/${gpu ? '' : '?webgl'}`, shots = process.argv.includes('--shots'); mkdirSync('.shots', { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', ...(gpu ? ['--enable-unsafe-webgpu', '--enable-features=Vulkan,WebGPU', '--use-webgpu-adapter=swiftshader', '--use-vulkan=swiftshader'] : ['--use-angle=swiftshader'])] });
const problems = [];
async function page(o = {}) {
  const c = await browser.newContext({ viewport: { width: 640, height: 360 }, permissions: ['clipboard-read', 'clipboard-write'], acceptDownloads: true, ...o }), p = await c.newPage();
  p.on('pageerror', (e) => problems.push(String(e.stack ?? e))); p.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && !/ReadPixels|AudioContext|powerPreference|GPU stall|GL Driver Message \(OpenGL, Performance/.test(m.text()) && !(!gpu && /No available adapters|WebGPU is not available/.test(m.text())))) problems.push(m.text().slice(0, 600)); }); return p;
}
const until = (p, phase) => p.waitForFunction((f) => window.leviathan?.game.phase === f, phase, { timeout: 180000 });
const hold = (p) => p.evaluate(() => { leviathan.hold(true); leviathan.stage.renderer.setPixelRatio(1); document.getElementById('load').style.display = 'none'; });
const run = (p, n, dt = 0.05) => p.evaluate(([n, dt]) => { for (let i = 0; i < n; i++) leviathan.step(dt); }, [n, dt]);
const shot = async (p, n) => { if (shots) await p.screenshot({ path: `.shots/${n}.png` }); };
const ok = (m) => console.log('ok', m);
/** Loading a hash on an open page would only fire hashchange, so always start from a fresh page. */
async function climb(hash, o) { const p = await page(o); await p.goto(base + hash); await until(p, 'intro'); await hold(p); return p; }
async function finish(p, end) { await p.evaluate(() => leviathan.game.autopilot()); assert.equal(await p.evaluate(() => leviathan.game.phase), 'choice'); await run(p, 2); await p.click(`[data-end=${end}]`); await run(p, 3); await p.click('#b-skip'); await run(p, 2); assert.equal(await p.isVisible('#result'), true); return p.evaluate(() => leviathan.shareUrl()); }

let p = await page(); await p.goto(base); await until(p, 'menu'); await hold(p); await run(p, 3); console.log('backend:', await p.evaluate(() => leviathan.stage.backend)); if (gpu) assert.equal(await p.evaluate(() => leviathan.stage.backend), 'WebGPU');
await p.click('.go'); assert.match(await p.textContent('#name-err'), /name/); await p.fill('#name', 'Stamatis'); await p.keyboard.press('Enter'); await until(p, 'intro'); assert.match(p.url(), /#Stamatis$/); ok('title, empty name refused, name starts a climb');
await p.evaluate(() => leviathan.game.begin()); await p.keyboard.down('KeyW'); const z0 = await p.evaluate(() => leviathan.game.s.c.z); await run(p, 30); await p.keyboard.up('KeyW'); if (process.env.DEBUG) console.log(z0, await p.evaluate(() => { const g = leviathan.game, c = g.s.c; return [g.phase, g.paused, g.controls.active, g.heading, c.mode, c.tick, c.z].join(' '); })); assert.ok((await p.evaluate(() => leviathan.game.s.c.z)) > z0 + 5); ok('keyboard moves the climber');
const spun = await p.evaluate(async () => {
  const c = document.getElementById('view'), move = (x) => dispatchEvent(new MouseEvent('mousemove', { movementX: x, movementY: 0 })), yaw = () => { leviathan.step(0.02); return leviathan.game.yaw; };
  Object.defineProperty(document, 'pointerLockElement', { value: c, configurable: true }); document.dispatchEvent(new Event('pointerlockchange')); yaw(); const a = yaw(); move(-200); const b = yaw(); await new Promise((r) => setTimeout(r, 160)); move(-900); const d = yaw(); move(40); const e = yaw(); delete document.pointerLockElement; return [b - a, d - b, e - d];
}); assert.equal(spun[0], 0); assert.equal(spun[1], 0); assert.ok(spun[2] > 0.05); ok('capturing the mouse never whips the camera, real movement still turns it');
await p.keyboard.press('KeyP'); await run(p, 1); assert.equal(await p.isVisible('#d-pause'), true); const frozen = await p.evaluate(() => leviathan.game.s.c.tick); await run(p, 5); assert.equal(await p.evaluate(() => leviathan.game.s.c.tick), frozen); await p.click('#p-go'); await p.waitForFunction(() => !leviathan.game.paused); await run(p, 2); assert.ok((await p.evaluate(() => leviathan.game.s.c.tick)) > frozen); ok('pause stops time and resumes');
await p.context().close();

p = await climb('#maria'); const solo = await finish(p, 'tame'); assert.equal(solo.exact, true); assert.ok(solo.url.length <= 2000); await shot(p, 'result');
await p.click('#b-share'); assert.equal(await p.evaluate(() => navigator.clipboard.readText()), solo.url); ok(`solo climb ends, link is ${solo.url.length} characters`);
const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('leviathan.bestiary'))); assert.equal(saved.maria.endings, 2);
const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#b-card')]); assert.match(dl.suggestedFilename(), /leviathan-maria\.png/); await dl.saveAs('.shots/postcard.png'); ok('bestiary saved, postcard downloads');
await p.evaluate(() => document.getElementById('b-best').click()); await p.waitForTimeout(400); await shot(p, 'bestiary'); const [file] = await Promise.all([p.waitForEvent('download'), p.click('#x-file')]); await file.saveAs('.shots/bestiary.json'); await p.click('#x-link'); const bl = await p.evaluate(() => navigator.clipboard.readText()); assert.match(bl, /#bestiary~/); await p.context().close();
p = await page(); p.on('dialog', (d) => d.accept()); await p.goto(bl); await until(p, 'menu'); await p.waitForFunction(() => localStorage.getItem('leviathan.bestiary')); assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('leviathan.bestiary')).maria.endings), 2); await p.context().close();
p = await page(); await p.goto(base); await until(p, 'menu'); await hold(p); await p.click('#b-best'); await p.setInputFiles('#x-pick', '.shots/bestiary.json'); await p.waitForFunction(() => document.querySelectorAll('#best-list li').length === 1); ok('bestiary moves to another browser by link and by file');
await p.click('#d-best button[data-close]'); await p.click('#b-daily'); await until(p, 'intro'); assert.equal(await p.evaluate(() => leviathan.game.s.setup.names[0]), 'daily-' + new Date().toISOString().slice(0, 10)); assert.equal(await p.evaluate(() => !!leviathan.game.s.world.rescue), false); ok('daily beast uses the UTC date and allows no rescue'); await p.context().close();

p = await climb(solo.url.slice(solo.url.indexOf('#'))); assert.equal(await p.evaluate(() => leviathan.game.s.linkVerified), true); await p.evaluate(() => leviathan.game.begin()); await run(p, 12); await shot(p, 'ghost'); assert.equal(await p.evaluate(() => leviathan.game.s.ghosts.length), 1); ok('a friend opens the link and races a verified ghost'); await p.context().close();
p = await climb(solo.url.slice(solo.url.indexOf('#'), -9)); assert.equal(await p.evaluate(() => leviathan.game.s.ghosts.length), 0); assert.match(await p.textContent('#note'), /cut short/); ok('a cut link still opens the beast and says so'); await p.context().close();

p = await climb('#stamatis-vs-maria'); await p.evaluate(() => leviathan.game.follow(3000)); await run(p, 3); await shot(p, 'duel'); const a = await p.evaluate(() => { const g = leviathan.game; return { n: g.s.world.strikes.length, rival: g.s.rival.name }; }); assert.deepEqual(a, { n: 5, rival: 'maria' }); await p.context().close();
p = await climb('#stamatis-vs-maria');
// Blows change the climb, so the solo proof may not finish here; play the first name through the real rules until the heart, whatever it takes.
await p.evaluate(() => { const s = leviathan.game.s; s.world.strikes = []; leviathan.game.autopilot(); }); await run(p, 2); await p.click('[data-end=wake]'); await run(p, 2); await p.click('#b-skip'); await run(p, 1); const duel = await p.evaluate(() => leviathan.shareUrl()); await shot(p, 'duel-result'); await p.context().close();
p = await climb(duel.url.slice(duel.url.indexOf('#'))); const b = await p.evaluate(() => ({ me: leviathan.game.s.setup.names[leviathan.game.s.setup.side], rival: leviathan.game.s.rival.name, track: !!leviathan.game.s.rival.track })); assert.deepEqual(b, { me: 'maria', rival: 'stamatis', track: true }); ok('duel link hands the second beast to the friend'); await p.context().close();

p = await climb('#σταμάτης', { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true }); await p.evaluate(() => leviathan.game.begin()); await run(p, 4); await shot(p, 'phone'); assert.equal(await p.isVisible('[data-act=jump]'), true);
const cdp = await p.context().newCDPSession(p), t = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y, id]) => ({ x, y, id })) }), y0 = await p.evaluate(() => leviathan.game.s.c.z);
await t('touchStart', [[80, 640, 1]]); await t('touchMove', [[80, 600, 1]]); await t('touchMove', [[80, 570, 1]]); await p.waitForTimeout(150); await run(p, 30); if (process.env.DEBUG) console.log(y0, await p.evaluate(() => { const g = leviathan.game, c = g.s.c; return [g.phase, g.paused, g.controls.active, g.heading, JSON.stringify(g.controls.stick), c.mode, c.z].join(' '); })); assert.ok((await p.evaluate(() => leviathan.game.s.c.z)) > y0 + 5); await t('touchEnd', []); await run(p, 4); ok('touch stick moves the climber on a phone layout'); await p.context().close();

await browser.close(); srv.close(); assert.deepEqual(problems, [], 'browser reported problems'); console.log('all browser checks passed');
