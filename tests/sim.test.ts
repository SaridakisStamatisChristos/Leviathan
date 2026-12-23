import assert from 'node:assert/strict';
import { test } from 'node:test';
import { datan2, dcos, dsin } from '../src/sim/dmath.ts';
import { newSurface, sampleRadius, surfaceAt } from '../src/sim/beast.ts';
import { digest, FIX, spawn, step } from '../src/sim/climber.ts';
import { nameKey } from '../src/sim/genome.ts';
import { eventAt, makeSkeleton, motionAt, NODES, toWorld, writePose, footingAt, shakeIn } from '../src/sim/pose.ts';
import { Player, Recorder } from '../src/sim/replay.ts';
import { replay } from '../src/sim/ghost.ts';
import { beastOf, proven } from './helpers.ts';
import { readdirSync, readFileSync } from 'node:fs';

test('deterministic trig agrees with Math to 1e-9', () => {
  for (let i = -4000; i < 4000; i++) {
    const x = i * 0.0173;
    assert.ok(Math.abs(dsin(x) - Math.sin(x)) < 1e-9 && Math.abs(dcos(x) - Math.cos(x)) < 1e-9);
    const a = Math.sin(i) * 9, b = Math.cos(i * 1.7) * 9;
    assert.ok(Math.abs(datan2(a, b) - Math.atan2(a, b)) < 1e-9);
  }
});
test('the simulation uses no engine-dependent maths, clocks or randomness', () => {
  // bestiary, link and lore are not part of the replayed simulation.
  for (const f of readdirSync('src/sim').filter((q) => !/bestiary|link|lore/.test(q))) {
    const src = readFileSync('src/sim/' + f, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
    const bad = src.match(/Math\.(sin|cos|tan|atan2?|asin|acos|exp|log\w*|pow|hypot|cbrt|random|sinh|cosh|tanh)\b|Date\b|performance\b/g);
    assert.equal(bad, null, f + ': ' + bad);
    for (const m of src.matchAll(/(\*\* ?)([\w.(]+)/g)) assert.equal(m[2]!.replace(/\D.*/, ''), '2', f + ' uses a power other than 2');
  }
});
test('the same name always grows the same beast', () => {
  const a = beastOf('Stamatis'), b = beastOf('  stamatis ');
  assert.deepEqual(a.radius, b.radius); assert.deepEqual(a.props, b.props); assert.notDeepEqual(a.radius, beastOf('maria').radius);
  assert.equal(nameKey('ΣΤΑΜΆΤΗΣ'), nameKey('σταμάτης'));
});
test('surface normals are unit length and point outwards', () => {
  const b = beastOf('normals'), s = newSurface();
  for (let z = 60; z < 900; z += 13) for (let t = -3; t < 3; t += 0.37) {
    const r = sampleRadius(b, z, t); surfaceAt(b, dsin(t) * r, dcos(t) * r, z, s);
    assert.ok(Math.abs(s.d) < 1e-6 && Math.abs(s.nx ** 2 + s.ny ** 2 + s.nz ** 2 - 1) < 1e-9 && s.nx * dsin(t) + s.ny * dcos(t) > 0);
  }
});
test('simulated height matches the rendered spine', () => {
  const b = beastOf('pose'), g = b.g, sk = makeSkeleton(g), pose = new Float32Array(NODES * 16), o = { x: 0, y: 0, z: 0 }, f = { ux: 0, uy: 0, uz: 0, height: 0 };
  for (const t of [0, 17.3, 61, 143.7]) {
    const m = motionAt(g, t); writePose(g, sk, t, m, pose);
    for (let z = 80; z < g.length - 90; z += 41) {
      footingAt(g, sk, z, t, m, f); toWorld(pose, sk.dz, 0, 0, z, o); assert.ok(Math.abs(o.y - f.height) < 0.05, `${o.y} vs ${f.height}`);
      const h = f.height; toWorld(pose, sk.dz, 0, 30, z, o); assert.ok(Math.abs(o.y - h - 30 * f.uy) < 1.6);
    }
  }
});
test('events never overlap and shakes are announced', () => {
  const g = beastOf('events').g;
  for (let i = 0; i < 300; i++) {
    const a = eventAt(g, i), b = eventAt(g, i + 1); assert.ok(a.end < b.start);
    if (a.kind === 'shake') { assert.ok(shakeIn(g, a.start - 1, []) <= 1.0001); assert.ok(motionAt(g, a.start + 1.5).shake > 0.9); }
  }
});
test('climber state stays on the integer lattice', () => {
  const { beast, cert } = proven('stamatis'), w = { beast, strikes: [] }, c = spawn(w), p = new Player(cert.log);
  while (!p.over) { step(w, c, p.next()); for (const v of [c.x, c.y, c.z, c.vx, c.vy, c.vz, c.stamina]) assert.ok(Number.isInteger(v * FIX)); }
  assert.equal(digest(c), cert.digest);
});
test('a certificate replays to the heart, and a tampered one does not verify', () => {
  for (const n of ['stamatis', 'maria', 'σταμάτης']) {
    const { beast, cert } = proven(n);
    assert.equal(replay(beast, cert.log, cert.digest).verified, true);
    const bad = { ...cert.log, changes: cert.log.changes.map((c, i) => (i === 9 ? { ...c, heading: 1 + ((c.heading + 11) % 48) } : c)) };
    assert.equal(replay(beast, bad, cert.digest).verified, false);
  }
});
test('nobody stands through a shake without bracing', () => {
  const { beast } = proven('stamatis');
  for (const brace of [true, false]) {
    const w = { beast, strikes: [3] }, c = spawn(w); let thrown = false;
    for (let i = 0; i < 330; i++) { step(w, c, { heading: 0, brace, jump: false, hook: -1 }); if (i > 180 && c.mode === 'air') thrown = true; }
    assert.equal(thrown, !brace);
  }
});
test('a tamed companion catches exactly one fall, and the replay agrees', () => {
  const { beast } = proven('stamatis'), run = (rescue: boolean) => {
    const w = { beast, strikes: [], rescue }, c = spawn(w), rec = new Recorder();
    // Walk off the flank twice.
    for (let i = 0; i < 9000 && c.falls + Number(c.rescued) < 2; i++) { const inp = { heading: 13, brace: false, jump: i % 50 === 0, hook: -1 }; rec.push(inp); step(w, c, inp); }
    return { c, log: rec.finish() };
  };
  const a = run(true), b = run(false); assert.deepEqual([a.c.rescued, a.c.falls, b.c.rescued, b.c.falls], [true, 1, false, 2]);
  const w = { beast, strikes: [], rescue: true }, c = spawn(w), p = new Player(a.log); while (!p.over) step(w, c, p.next()); assert.equal(digest(c), digest(a.c));
});
test('golden digests: these change only when the game rules change', () => {
  const golden = JSON.parse(readFileSync('tests/golden.json', 'utf8')) as Record<string, [number, number, number]>;
  for (const [n, want] of Object.entries(golden)) { const { cert } = proven(n); assert.deepEqual([cert.variant, cert.par, cert.digest], want, n); }
});
