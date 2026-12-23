import { Game } from './game.ts';
import type { Phase, Setup } from './game.ts';
import { Stage } from './render/stage.ts';
import type { Quality } from './render/stage.ts';
import { HEADINGS } from './sim/climber.ts';
import { fromFile, fromLink, isTamed, merge, record, toFile, toLink } from './sim/bestiary.ts';
import type { Bestiary } from './sim/bestiary.ts';
import { nameKey } from './sim/genome.ts';
import { dailyName, decodeGhost, encodeGhost, fitGhost, hashFor, isDaily, LINK_LIMIT, parseHash, splitNames, untilNextDaily } from './sim/link.ts';
import type { Ending, Ghost } from './sim/link.ts';
import { TICK } from './sim/climber.ts';
import { Controls } from './ui/controls.ts';
import { drawSilhouette, portrait } from './ui/silhouette.ts';
import { loadBestiary, loadSettings, saveBestiary, saveSettings } from './ui/store.ts';

const $ = <E extends HTMLElement = HTMLElement>(id: string): E => document.getElementById(id) as E;
const settings = loadSettings(); let bestiary: Bestiary = loadBestiary();
const canvas = $<HTMLCanvasElement>('view'), controls = new Controls(canvas, $('touch'));
const auto = (): Quality => (controls.touch ? ((navigator.hardwareConcurrency || 4) >= 6 ? 'medium' : 'low') : 'high');
const quality = (): Quality => (settings.quality === 'auto' ? auto() : settings.quality);
const stage = new Stage(canvas, quality(), settings.webgl || new URLSearchParams(location.search).has('webgl')), game = new Game(stage, controls);
const clock = (ticks: number): string => { const s = ticks * TICK; return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`; };
let noteT = 0; const note = (t: string, ms = 3800) => { $('note').textContent = t; $('note').classList.add('on'); clearTimeout(noteT); noteT = window.setTimeout(() => $('note').classList.remove('on'), ms); };
const loading = (t: string | null) => { $('load').classList.toggle('off', t === null); if (t) $('l-text').textContent = t; };
const nice = (n: string) => (isDaily(n) ? 'Beast of ' + nameKey(n).slice(6) : n.replace(/[-_]+/g, ' ').replace(/(^|\s)\S/g, (c) => c.toLocaleUpperCase()));

function apply(): void {
  controls.sens = settings.sens; controls.invert = settings.invert; controls.toggleBrace = settings.toggleBrace; game.shakeScale = settings.shake; game.audio.volume(settings.volume); saveSettings(settings);
  document.body.classList.toggle('touch', controls.touch);
}
controls.onTouch = () => { document.body.classList.add('touch'); $('touch').classList.toggle('show', controls.active); };

/* ---- starting climbs ---- */
let lastSetup: Setup | null = null;
async function start(names: string[], ghost: Ghost | null = null): Promise<void> {
  const side = (names.length > 1 && ghost ? 1 - ghost.side : 0) as 0 | 1, key = nameKey(names[side]!), e = bestiary[key]; let best: Ghost | null = null; if (e?.ghost) try { best = decodeGhost(e.ghost); } catch { /* an old recording */ }
  const tamed = names.length === 1 && !isDaily(names[0]!) && Object.entries(bestiary).some(([k, q]) => k !== key && isTamed(q));
  await run({ names, side, ghost, best, pacer: settings.pacer, rescue: tamed });
}
async function run(setup: Setup): Promise<void> {
  lastSetup = setup; game.audio.start(); loading(`${nice(setup.names[setup.side ?? 0]!)} is waking`); await new Promise((r) => setTimeout(r, 40));
  try { if (!(await game.load(setup))) return; } catch (e) { console.error(e); loading(null); note('This beast would not wake. Try another name.'); void home(); return; }
  if (!setup.attract) { const want = hashFor(setup.names); if (!location.hash.startsWith(want)) history.replaceState(null, '', want); }
  loading(null); canvas.focus(); controls.lock();
}
async function home(): Promise<void> {
  if (game.paused) game.pause(false); history.replaceState(null, '', location.pathname + location.search); game.audio.playing = false; loading('Waking the sea');
  await game.load({ names: [dailyName(Date.now())], pacer: 'off', rescue: false, attract: true }); loading(null);
}

/* ---- phases ---- */
let recorded = false;
game.on.phase = (p: Phase) => {
  $('title').hidden = p !== 'menu'; $('intro').hidden = p !== 'intro'; $('hud').hidden = p !== 'climb'; $('choice').hidden = p !== 'choice'; $('b-skip').hidden = p !== 'finale'; $('result').hidden = p !== 'result';
  if (game.paused && p === 'climb') { if (!$<HTMLDialogElement>('d-pause').open) $<HTMLDialogElement>('d-pause').showModal(); return; }
  const s = game.s; if (!s) return;
  if (p === 'menu') refreshTitle();
  if (p === 'intro') {
    recorded = false; lesson = settings.taught ? 99 : 0; const L = s.lore; $('i-kind').textContent = `${Math.round(s.beast.g.length)} metres of ${{ serpent: 'sea serpent', whale: 'broadback', tortoise: 'island-back', drake: 'horned drake', isopod: 'plated deep-walker' }[s.beast.g.kind]}`; $('i-title').textContent = L.title; $('i-epi').textContent = L.epithet;
    const su = s.setup; $('i-note').textContent = s.rival ? `Against ${nice(s.rival.name)}${s.rival.track ? ', who has already climbed' : ''}. Tap to begin.` : su.ghost ? `A challenger’s ghost climbs with you${s.linkVerified ? ' (replayed and verified)' : ''}. Tap to begin.` : su.rescue ? 'A beast you tamed swims beside you. Tap to begin.' : 'Break the five seals, then reach the heart. Tap to begin.';
  }
  if (p === 'result') showResult();
};
$('intro').style.pointerEvents = 'auto'; $('intro').addEventListener('click', () => { controls.lock(); game.begin(); }); addEventListener('keydown', (e) => { if (game.phase === 'intro' && (e.code === 'Space' || e.code === 'Enter')) game.begin(); });
document.querySelectorAll<HTMLElement>('[data-end]').forEach((b) => b.addEventListener('click', () => { const e = b.dataset.end as Ending; commit(e); game.choose(e); }));
$('b-skip').onclick = () => game.finishFinale();

let ghostOut: Ghost | null = null;
function commit(ending: Ending): void {
  const s = game.s!; if (recorded) return; recorded = true; const log = s.rec.finish(), side = s.setup.side ?? 0;
  ghostOut = { side, ending, ticks: s.c.tick, par: s.cert.par, variant: s.cert.variant, digest: game.digest, log }; if (s.world.rescue) ghostOut.rescue = true;
  // Duel climbs depend on the rival's blows, so only solo climbs are kept as personal ghosts.
  bestiary = record(bestiary, s.setup.names[side]!, s.c.tick, s.cert.par, ending, s.c.relics, Date.now(), s.rival ? '' : encodeGhost(ghostOut));
  if (!saveBestiary(bestiary)) note('This browser will not save your bestiary. Export it before you leave.');
  if (!settings.taught) { settings.taught = true; saveSettings(settings); }
}
function showResult(): void {
  const s = game.s!, c = s.c, e = game.ending!, par = s.cert.par, name = s.lore.title;
  $('r-title').textContent = { slay: `${name} is dead`, tame: `${name} is yours`, wake: `${name} is awake` }[e];
  $('r-line').textContent = { slay: `The lights of ${s.lore.city} went under one by one.`, tame: `It will know your weight on its back.`, wake: `It never belonged to the sea.` }[e];
  $('r-time').textContent = clock(c.tick); $('r-par').textContent = clock(par); $('r-falls').textContent = String(c.falls); $('r-echo').textContent = `${[0, 1, 2].filter((i) => c.relics & (1 << i)).length} of 3`;
  let n = c.tick < par ? 'Faster than the guide.' : '';
  if (s.rival) { const mine = c.tick, theirs = s.rival.finish, who = nice(s.rival.name); n = mine <= theirs ? `You win. ${who} needed ${clock(theirs)}, scaled to your beast.` : `${who} wins with ${clock(theirs)}, scaled to your beast.`; if (!s.rival.track) n += ' That was their beast’s guide. Send the link so they can answer.'; }
  else if (s.ghosts[0]?.label === 'Challenger') { const d = c.tick - s.ghosts[0].track.ticks; n = d <= 0 ? `You beat the challenger by ${clock(-d)}.` : `The challenger was ${clock(d)} faster.`; }
  $('r-note').textContent = n; $('b-share').textContent = s.rival ? (s.rival.track ? 'Send your answer' : 'Send the duel') : 'Challenge a friend';
}
function shareUrl(): { url: string; exact: boolean } {
  const s = game.s!, base = location.origin + location.pathname, names = s.setup.names, room = LINK_LIMIT - base.length - hashFor(names).length - 1, g: Ghost = { ...ghostOut! };
  if (s.rival?.track) delete g.log; const { code, exact } = fitGhost(g, (every) => s.trk.trace(s.c.tick, every), room); return { url: base + hashFor(names, code), exact };
}
async function send(url: string, text: string, done: string): Promise<void> {
  if (controls.touch && navigator.share) try { await navigator.share({ title: 'Leviathan', text, url }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); note(done); } catch { window.prompt('Copy this link', url); }
}
$('b-share').onclick = () => { const { url, exact } = shareUrl(), s = game.s!; void send(url, s.rival ? `My leviathan is waiting for ${nice(s.rival.name)}.` : `I climbed ${s.lore.title} in ${clock(s.c.tick)}. Climb it with my ghost.`, exact ? 'Link copied. Your exact climb is inside.' : 'Link copied. The climb was long, so it carries a simplified trail.'); };
$('b-card').onclick = () => {
  const s = game.s!; stage.render(); const o = document.createElement('canvas'), W = canvas.width, H = canvas.height; o.width = W; o.height = H; const x = o.getContext('2d')!; x.drawImage(canvas, 0, 0); const u = Math.min(W, H) / 100, g = x.createLinearGradient(0, H * 0.55, 0, H); g.addColorStop(0, '#08131800'); g.addColorStop(1, '#081318e0'); x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.fillStyle = '#eef3ee'; let f = 11; const face = '"Iowan Old Style",Palatino,Georgia,serif'; do x.font = `500 ${f * u}px ${face}`; while (x.measureText($('r-title').textContent!).width > W - 12 * u && (f -= 0.5) > 3); x.fillText($('r-title').textContent!, 6 * u, H - 14 * u); x.font = `${4 * u}px ${face}`; x.fillText(`${s.lore.epithet}. Climbed in ${clock(s.c.tick)}.`, 6 * u, H - 7 * u, W - 12 * u);
  o.toBlob((b) => { if (b) save(b, `leviathan-${nameKey(s.setup.names[s.setup.side ?? 0]!)}.png`); }, 'image/png');
};
function save(b: Blob, name: string): void { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
$('b-again').onclick = () => { const s = lastSetup!; if (s.names.length === 1) void start(s.names, s.ghost ?? null); else void run(s); }; $('b-home').onclick = () => void home();

/* ---- title ---- */
function refreshTitle(): void {
  const n = Object.keys(bestiary).length; $('best-count').textContent = n ? `${n} beast${n > 1 ? 's' : ''} met` : 'Nothing yet'; $('gfx').textContent = `${stage.q}, ${stage.backend}`; const s = game.s; if (s) $('now').textContent = `On the water: ${s.lore.title}, ${s.lore.epithet.replace(/^The/, 'the')}. Its guide is climbing it now.`; tickDaily();
}
function tickDaily(): void { const m = Math.ceil(untilNextDaily(Date.now()) / 60000), done = bestiary[dailyName(Date.now())]; $('daily-left').textContent = `${done ? 'Your best ' + clock(done.ticks) + '. ' : ''}New in ${Math.floor(m / 60)}h ${m % 60}m`; }
setInterval(() => { if (game.phase === 'menu') tickDaily(); }, 20000);
$('f-name').addEventListener('submit', (e) => { e.preventDefault(); const v = $<HTMLInputElement>('name').value, names = splitNames(v); if (!names.length) { $('name-err').textContent = 'Type a name first.'; $('name').focus(); return; } $('name').blur(); void start(names); });
$('name').addEventListener('input', () => { $('name-err').textContent = ''; });
$('b-daily').onclick = () => void start([dailyName(Date.now())]);
$('b-duel').onclick = () => { $('duel-err').textContent = ''; $<HTMLDialogElement>('d-duel').showModal(); };
$('f-duel').addEventListener('submit', (e) => { const a = $<HTMLInputElement>('d-a').value, b = $<HTMLInputElement>('d-b').value; if (!nameKey(a) || !nameKey(b) || nameKey(a) === nameKey(b)) { e.preventDefault(); $('duel-err').textContent = 'A duel needs two different names.'; return; } void start([a.trim(), b.trim()]); });
document.querySelectorAll<HTMLElement>('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog')!.close()));

/* ---- bestiary ---- */
function showBestiary(): void {
  const list = Object.values(bestiary).sort((a, b) => b.at - a.at); $('best-list').replaceChildren(...list.slice(0, 60).map((e, i) => {
    const li = document.createElement('li'), cv = document.createElement('canvas'), d = document.createElement('div'), b = document.createElement('b'), sp = document.createElement('span'), go = document.createElement('button');
    b.textContent = nice(e.name); const ends = ['killed', 'tamed', 'woken'].filter((_, k) => e.endings & (1 << k)).join(', '); sp.textContent = `${ends || 'met'}. Best ${clock(e.ticks)}, echoes ${[0, 1, 2].filter((k) => e.relics & (1 << k)).length}/3`; go.textContent = 'Climb'; go.onclick = () => { $<HTMLDialogElement>('d-best').close(); void start([e.name]); };
    d.append(b, sp); li.append(cv, d, go); if (i < 14) setTimeout(() => portrait(cv, e.name), 60 + i * 130); return li;
  })); $('best-say').textContent = list.length ? `${list.length} met, ${list.filter(isTamed).length} tamed.` : 'Every beast you finish is kept here, with how it ended.'; for (const id of ['x-link', 'x-file']) $<HTMLButtonElement>(id).disabled = !list.length;
}
$('b-best').onclick = () => { showBestiary(); $<HTMLDialogElement>('d-best').showModal(); };
$('x-link').onclick = () => { const base = location.origin + location.pathname + '#bestiary~', { code, left } = toLink(bestiary, LINK_LIMIT - base.length); void send(base + code, 'My bestiary', left ? `Copied. ${left} older beasts did not fit; save a file to keep them all.` : 'Bestiary link copied. Personal ghosts travel only in the file.'); };
$('x-file').onclick = () => save(new Blob([toFile(bestiary)], { type: 'application/json' }), 'leviathan-bestiary.json');
$('x-in').onclick = () => $('x-pick').click();
$<HTMLInputElement>('x-pick').onchange = async (e) => { const f = (e.target as HTMLInputElement).files?.[0]; (e.target as HTMLInputElement).value = ''; if (!f) return; try { take(fromFile(await f.text())); showBestiary(); } catch { note('That file is not a Leviathan bestiary.'); } };
function take(more: Bestiary): void { const before = Object.keys(bestiary).length; bestiary = merge(bestiary, more); saveBestiary(bestiary); note(`${Object.keys(more).length} beasts read, ${Object.keys(bestiary).length - before} new.`); if (game.phase === 'menu') refreshTitle(); }

/* ---- settings and pause ---- */
const set = <K extends keyof typeof settings>(k: K, v: (typeof settings)[K]) => { settings[k] = v; apply(); };
function showSettings(): void { $<HTMLSelectElement>('s-quality').value = settings.quality; $<HTMLInputElement>('s-vol').value = String(settings.volume); $<HTMLInputElement>('s-sens').value = String(settings.sens); $<HTMLSelectElement>('s-pacer').value = settings.pacer; $<HTMLInputElement>('s-invert').checked = settings.invert; $<HTMLInputElement>('s-toggle').checked = settings.toggleBrace; $<HTMLInputElement>('s-shake').checked = settings.shake > 0; $<HTMLInputElement>('s-webgl').checked = settings.webgl; $('set-note').textContent = `Running on ${stage.backend}. Graphics changes apply after a reload.`; $<HTMLDialogElement>('d-set').showModal(); }
$('b-set').onclick = $('p-set').onclick = showSettings;
$('s-quality').onchange = (e) => set('quality', (e.target as HTMLSelectElement).value as Quality); $('s-vol').oninput = (e) => set('volume', Number((e.target as HTMLInputElement).value)); $('s-sens').oninput = (e) => set('sens', Number((e.target as HTMLInputElement).value)); $('s-pacer').onchange = (e) => set('pacer', (e.target as HTMLSelectElement).value as typeof settings.pacer);
$('s-invert').onchange = (e) => set('invert', (e.target as HTMLInputElement).checked); $('s-toggle').onchange = (e) => set('toggleBrace', (e.target as HTMLInputElement).checked); $('s-shake').onchange = (e) => set('shake', (e.target as HTMLInputElement).checked ? 1 : 0); $('s-webgl').onchange = (e) => set('webgl', (e.target as HTMLInputElement).checked);
const pauseDlg = $<HTMLDialogElement>('d-pause'); const pause = () => { if (game.phase === 'climb' && !game.paused) { game.pause(true); pauseDlg.showModal(); } };
$('b-pause').onclick = pause; document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); game.audio.suspend(true); } else if (!game.paused) game.audio.suspend(false); });
let leaving = false; pauseDlg.addEventListener('close', () => { if (leaving) { leaving = false; return; } if (game.paused) { game.pause(false); controls.lock(); } });
$('p-go').onclick = () => pauseDlg.close(); $('p-again').onclick = () => { leaving = true; pauseDlg.close(); game.pause(false); void run(lastSetup!); }; $('p-home').onclick = () => { leaving = true; pauseDlg.close(); void home(); };

/* ---- hud ---- */
let toastT = 0; game.on.toast = (t, big) => { const e = $('toast'); e.textContent = t; e.className = big ? 'on big' : 'on'; clearTimeout(toastT); toastT = window.setTimeout(() => (e.className = big ? 'big' : ''), big ? 2600 : 2000); };
game.on.echo = (i) => { $('e-text').textContent = game.s!.lore.echoes[i]!; game.pause(true); $<HTMLDialogElement>('d-echo').showModal(); }; $('d-echo').addEventListener('close', () => { game.pause(false); controls.lock(); });
let lesson = 99, lessonT = 0;
function teach(dt: number): string {
  const c = game.s!.c, t = controls.touch; if (lesson > 6) return ''; lessonT += dt;
  if (c.mode === 'climb' && lesson < 9) return `You climb by walking into walls. The ring is your strength; rest on flat ground. ${t ? 'Jump' : 'Space'} lunges upwards`;
  const L: [string, boolean][] = [[t ? 'Left thumb moves. Drag on the right to look' : 'WASD moves, the mouse looks', c.z > c.best - 1 && c.z > game.s!.beast.start + 9], [t ? 'When a gold ring appears, press Hook' : 'When a gold ring appears, click to throw the hook', c.hooks > 0], ['The red light is a seal. Stand beside it until it breaks', c.seals > 0]];
  const q = L[lesson]; if (!q) return ''; if (q[1]) { lesson++; lessonT = 0; } return q[0];
}
const WARN: Record<string, (sign: number, soon: boolean) => string> = { shake: () => 'It shakes. Hold Brace', strike: () => 'The rival strikes. Hold Brace', roll: (s) => `It rolls. Keep to the ${s > 0 ? 'right' : 'left'}`, dive: () => 'It dives. Get higher', roar: () => 'It roars. Brace against the wind' };
function hud(dt: number): void {
  const s = game.s!, c = s.c; $('h-title').textContent = s.lore.title; $('h-zone').textContent = game.zone; $('h-time').textContent = clock(c.tick); $('h-par').textContent = 'guide ' + clock(s.cert.par);
  const at = drawSilhouette($<HTMLCanvasElement>('map'), s.beast, '#e4eeeab0'), x = $<HTMLCanvasElement>('map').getContext('2d')!, dot = (z: number, col: string, r: number, up = 5) => { const [a, b] = at(z, up); x.fillStyle = col; x.beginPath(); x.arc(a, b, r, 0, 7); x.fill(); };
  s.beast.shrines.forEach((q, i) => { if (i <= c.shrine) dot(q.z, '#a8eaff', 1.6); }); s.beast.seals.forEach((q, i) => { if (!(c.seals & (1 << i))) dot(q.z, '#ff7a50', 2.6); }); dot(s.beast.heart.z, c.seals === 31 ? '#ffd07a' : '#8c4a3a', 3.4, 7); for (const g of s.ghosts) if (!g.pose.over) dot(g.pose.z, g.label === 'Challenger' ? '#55c8ff' : '#ffd07a', 2); dot(c.z, '#fff', 3);
  const G = $('grip'), p = game.project(c.x, c.y, c.z, 1.6), low = c.stamina < 25 || c.spent; G.style.opacity = c.stamina < 99 && c.mode !== 'lost' && !p.behind ? '1' : '0'; G.classList.toggle('low', low); G.style.left = p.x + 34 + 'px'; G.style.top = p.y - 40 + 'px'; $('grip-arc').setAttribute('stroke-dasharray', `${c.channel ? (c.channel / 150) * 100 : c.stamina} 100`);
  const R = $('ring'); if (game.target >= 0 && c.mode !== 'hook') { const a = s.beast.anchors[game.target]!, q = game.project(a.x, a.y, a.z); R.style.opacity = q.behind ? '0' : '1'; R.style.transform = `translate(${q.x}px,${q.y}px)`; } else R.style.opacity = '0';
  const goal = game.goal!, q = game.project(goal.x, goal.y, goal.z, 9), M = $('mark'), pad = 46; let mx = q.x, my = q.y; if (q.behind) { mx = innerWidth - mx; my = innerHeight - 90; } mx = Math.min(innerWidth - pad, Math.max(pad, mx)); my = Math.min(innerHeight - (controls.touch ? 220 : 90), Math.max(170, my)); M.style.transform = `translate(calc(${mx}px - 50%),${my}px)`; M.querySelector('span')!.textContent = `${goal.label} ${Math.round(Math.hypot(goal.x - c.x, goal.y - c.y, goal.z - c.z))} m`;
  const e = game.event, W = $('warn'); W.classList.toggle('on', !!e); if (e) { const t = WARN[e.kind]!(e.sign, e.in > 0); if (W.textContent !== t) W.textContent = t; W.classList.toggle('now', e.in <= 0); }
  $('rival').hidden = !s.rival; if (s.rival) { const f = Math.min(1, c.tick / s.rival.finish), broken = s.rival.seals.filter((t) => t <= c.tick).length; $('r-name').textContent = f >= 1 ? `${nice(s.rival.name)} reached the heart` : `${nice(s.rival.name)}: ${broken} of 5 seals`; $('r-bar').style.width = f * 100 + '%'; }
  const h = teach(dt), H = $('hint'); H.classList.toggle('on', !!h); if (h && H.textContent !== h) H.textContent = h;
}

/* ---- run ---- */
let last = 0, held = false;
function loop(now: number): void {
  requestAnimationFrame(loop); if (held || document.hidden) { last = now; return; } const dt = Math.min(0.25, (now - last) / 1000); last = now; if (dt <= 0) return;
  game.frame(dt); stage.pace(dt); if (game.phase === 'climb' && !game.paused) hud(dt);
  if (game.phase === 'finale' && performance.now() - finaleAt > 27000) game.finishFinale(); if (game.phase !== 'finale') finaleAt = performance.now();
}
let finaleAt = 0;
addEventListener('resize', () => stage.resize());
async function follow(): Promise<void> {
  const r = parseHash(location.hash);
  if (r.bestiary) { try { const more = fromLink(r.bestiary); await home(); if (window.confirm(`Add ${Object.keys(more).length} beasts from this link to your bestiary?`)) take(more); } catch { await home(); note('That bestiary link is damaged. Ask for it again.'); } return; }
  if (!r.names.length) { await home(); return; } if (r.damaged) note('This link was cut short, so the ghost is missing. The beast is whole.', 6000);
  await start(r.names, r.ghost);
}
addEventListener('hashchange', () => { const r = parseHash(location.hash); if (r.names.length || r.bestiary) void follow(); });
/** Handle for tests and the curious. */
Object.assign(window, { leviathan: { game, stage, hold: (v: boolean) => { held = v; }, step: (dt: number) => { game.frame(dt); if (game.phase === 'climb') hud(dt); }, shareUrl, HEADINGS } });
void (async () => {
  try { await stage.init(); } catch (e) { console.error(e); $('l-text').textContent = 'This browser cannot draw the beast. Leviathan needs WebGL 2 or WebGPU.'; $('load').querySelector('i')!.remove(); return; }
  apply(); await follow(); last = performance.now(); requestAnimationFrame(loop);
})();
