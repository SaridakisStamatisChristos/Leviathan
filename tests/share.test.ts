import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeRng } from '../src/sim/dmath.ts';
import { spawn, step } from '../src/sim/climber.ts';
import type { Input } from '../src/sim/climber.ts';
import { clean, fromFile, fromLink, merge, record, toFile, toLink } from '../src/sim/bestiary.ts';
import type { Bestiary } from '../src/sim/bestiary.ts';
import { fromTrace, replay, strikesFrom, TrackRecorder } from '../src/sim/ghost.ts';
import { dailyName, decodeGhost, encodeGhost, fitGhost, hashFor, LINK_LIMIT, parseHash, splitNames, untilNextDaily } from '../src/sim/link.ts';
import type { Ghost } from '../src/sim/link.ts';
import { decodeLog, decodeTrace, encodeLog, encodeTrace, Recorder } from '../src/sim/replay.ts';
import { proven } from './helpers.ts';

const ghostOf = (n: string): Ghost => { const { cert } = proven(n); return { side: 0, ending: 'tame', ticks: cert.par, par: cert.par, variant: cert.variant, digest: cert.digest, log: cert.log }; };

test('input logs survive the range coder, including random ones', () => {
  for (let s = 0; s < 40; s++) {
    const r = makeRng(s), rec = new Recorder(); let h = 0, b = false;
    for (let i = 0; i < 4000; i++) {
      if (r.chance(0.05)) h = r.int(0, 48); if (r.chance(0.01)) b = !b;
      rec.push({ heading: h, brace: b, jump: r.chance(0.01), hook: r.chance(0.004) ? r.int(0, 300) : -1 });
    }
    const log = rec.finish(); assert.deepEqual(decodeLog(encodeLog(log)), log);
  }
});
test('traces round-trip', () => {
  const t = { ticks: 5000, every: 30, sealTicks: [9, 800, 4000], pts: Array.from({ length: 150 }, (_, i) => [i % 7 - 3, 80 + i, i * 9] as [number, number, number]) };
  assert.deepEqual(decodeTrace(encodeTrace(t)), t);
});
test('a ghost link round-trips and still verifies', () => {
  const g = ghostOf('stamatis'), url = hashFor(['Stamatis'], encodeGhost(g)), p = parseHash(url);
  assert.deepEqual(p.names, ['Stamatis']); assert.deepEqual(p.ghost, g);
  assert.equal(replay(proven('stamatis').beast, p.ghost!.log!, p.ghost!.digest).verified, true);
});
test('a link cut by a chat app is reported, never half-loaded', () => {
  const url = hashFor(['maria'], encodeGhost(ghostOf('maria')));
  for (let cut = 8; cut < url.length - 7; cut += 3) { const p = parseHash(url.slice(0, url.length - cut)); assert.equal(p.ghost, null); assert.deepEqual(p.names, ['maria']); assert.ok(p.damaged || !url.slice(0, url.length - cut).split('~')[1]); }
});
test('thirty restless minutes still fit in the link limit', () => {
  const { beast, cert } = proven('stamatis'), w = { beast, strikes: [] }, c = spawn(w), r = makeRng(5), rec = new Recorder(), tr = new TrackRecorder();
  let inp: Input = { heading: 1, brace: false, jump: false, hook: -1 };
  for (let i = 0; i < 60 * 60 * 30 - 1; i++) {
    if (i % 8 === 0) inp = { heading: r.int(1, 48), brace: r.chance(0.2), jump: r.chance(0.1), hook: -1 }; else inp = { ...inp, jump: false };
    rec.push(inp); step(w, c, inp); tr.see(c);
  }
  const base = 'https://saridakisstamatischristos.github.io/Leviathan/', names = ['σταμάτης-σαριδάκης', 'maria'], room = LINK_LIMIT - base.length - hashFor(names).length - 1;
  const g: Ghost = { side: 0, ending: 'wake', ticks: c.tick, par: cert.par, variant: 0, digest: 1, log: rec.finish() };
  const { code, exact } = fitGhost(g, (e) => tr.trace(c.tick, e), room), url = base + hashFor(names, code);
  assert.equal(exact, false); assert.ok(url.length <= LINK_LIMIT, String(url.length));
  const back = parseHash(new URL(url).hash).ghost!; assert.equal(back.ticks, c.tick); assert.ok(fromTrace(back.trace!).pos.length > 100);
});
test('names in links: Greek, spaces, duels', () => {
  assert.deepEqual(parseHash(hashFor(['σταμάτης', 'Maria K'])).names, ['σταμάτης', 'Maria-K']);
  assert.deepEqual(splitNames('Stamatis vs Maria'), ['Stamatis', 'Maria']); assert.deepEqual(splitNames('elvsa'), ['elvsa']);
  assert.deepEqual(parseHash('#%E0%A4%A').names, ['%E0%A4%A']);
});
test('the daily beast changes at midnight UTC, whatever the local time zone', () => {
  const a = Date.UTC(2026, 11, 23, 23, 59, 59, 999); assert.equal(dailyName(a), 'daily-2026-12-23'); assert.equal(dailyName(a + 1), 'daily-2026-12-24'); assert.equal(untilNextDaily(a), 1);
  assert.equal(parseHash('#daily-2026-12-23').daily, '2026-12-23');
});
test('duel blows scale with the two pars', () => { assert.deepEqual(strikesFrom([600, 1200], 6000, 12000), [20, 40]); });

const sample = (n: number, s: number): Bestiary => { let b: Bestiary = {}; const r = makeRng(s); for (let i = 0; i < n; i++) b = record(b, 'beast ' + r.int(0, n), r.int(5000, 50000), 8000, r.pick(['slay', 'tame', 'wake'] as const), r.int(0, 7), 1.79e12 + i * 6e7, 'g' + i); return b; };
test('bestiary merge is order-free, repeatable and loses nothing', () => {
  const a = sample(40, 1), b = sample(40, 2), m = merge(a, b);
  assert.deepEqual(m, merge(b, a)); assert.deepEqual(merge(m, a), m);
  for (const [k, e] of Object.entries({ ...a })) { assert.equal(m[k]!.endings & e.endings, e.endings); assert.ok(m[k]!.ticks <= e.ticks); }
});
test('bestiary export: file keeps everything, link respects its limit and says what stayed behind', () => {
  const b = sample(300, 3); assert.deepEqual(fromFile(toFile(b)), b);
  const l = toLink(b); assert.ok(l.code.length <= 2000 && l.kept > 20 && l.left > 0); assert.equal(Object.keys(fromLink(l.code)).length, l.kept);
  const small = sample(5, 4), back = fromLink(toLink(small).code); for (const k of Object.keys(small)) assert.equal(back[k]!.endings, small[k]!.endings);
});
test('hostile bestiary files are filtered', () => {
  assert.deepEqual(clean([{ name: ' ~# ', ticks: 5 }, { name: 5 }, null, { name: 'x', ticks: NaN }]), {});
  assert.throws(() => fromFile('{"a":1}')); assert.throws(() => decodeGhost('AAAA'));
});
