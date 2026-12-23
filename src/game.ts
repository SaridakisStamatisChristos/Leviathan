import * as THREE from 'three/webgpu';
import { Score } from './audio/score.ts';
import { prove } from './prover.ts';
import { BeastView } from './render/beastview.ts';
import { Env, makeOcean, makeRain, makeSky } from './render/env.ts';
import { Figure } from './render/figure.ts';
import { T } from './render/skin.ts';
import { makeBirds, Sparks } from './render/sparks.ts';
import { PRESETS } from './render/stage.ts';
import type { Stage } from './render/stage.ts';
import { buildBeast, sampleRadius, VENT_PERIOD, zoneOf } from './sim/beast.ts';
import type { Beast } from './sim/beast.ts';
import type { Certificate } from './sim/certify.ts';
import { canHook, digest, HEADINGS, spawn, step, TICK } from './sim/climber.ts';
import type { Climber, Input, World } from './sim/climber.ts';
import { hashString } from './sim/dmath.ts';
import { makeGenome } from './sim/genome.ts';
import { fromTrace, replay, strikesFrom, trackAt, TrackRecorder } from './sim/ghost.ts';
import type { GhostPose, Track } from './sim/ghost.ts';
import type { Ending, Ghost } from './sim/link.ts';
import { makeLore } from './sim/lore.ts';
import type { Lore } from './sim/lore.ts';
import { currentEvent, dirToWorld, motionAt, shakeIn, TELEGRAPH, toWorld, writePose } from './sim/pose.ts';
import type { Finale, Motion } from './sim/pose.ts';
import { Player, Recorder } from './sim/replay.ts';
import type { Controls } from './ui/controls.ts';

export type Phase = 'empty' | 'menu' | 'intro' | 'climb' | 'choice' | 'finale' | 'result';
export interface Setup { names: string[]; side?: 0 | 1; ghost?: Ghost | null; best?: Ghost | null; pacer: 'best' | 'guide' | 'off'; rescue: boolean; attract?: boolean }
export interface GhostRunner { track: Track; figure: Figure; label: string; pose: GhostPose }
export interface Session {
  setup: Setup; beast: Beast; cert: Certificate; lore: Lore; world: World; c: Climber; rec: Recorder; trk: TrackRecorder;
  ghosts: GhostRunner[]; rival: { name: string; beast: Beast; view: BeastView; cert: Certificate; seals: number[]; finish: number; track: Track | null } | null; linkVerified: boolean | null;
}
export interface Hud { x: number; y: number; on: boolean; behind: boolean }

const V = () => new THREE.Vector3();
const ease = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const WHITE = new THREE.Color(0xe8f2f4), DUST = new THREE.Color(0xb8a98c), RED = new THREE.Color(0xff6a40), GOLD = new THREE.Color(0xffd27a), ICE = new THREE.Color(0xa8eaff);

export class Game {
  phase: Phase = 'empty'; paused = false; s: Session | null = null; ending: Ending | null = null; shakeScale = 1;
  readonly audio = new Score(); private stage: Stage; private controls: Controls;
  private env!: Env; private view!: BeastView; private hero!: Figure; private sparks!: Sparks; private birdsAt = T.uniform(new THREE.Vector3());
  private acc = 0; private prev = { x: 0, y: 0, z: 0 }; private yaw = 0; private pitch = -0.12; private fwd = new THREE.Vector3(0, 0, 1); private camDist = 9; private camPos = V(); private eye = V();
  private heading = 0; private jumpQ = 0; private hookQ = false; private phaseT = 0; private clock = 0; private auto: Player | null = null; private face = new THREE.Vector3(0, 0, 1); private lookT = V(); private beatPhase = 0; private stepT = 0; private beatN = 0;
  private menuCut = 0; private finaleFrom = 0; private finaleEye = V(); private rivalLunge = 0; private lastMode = ''; private token = 0; private lastSeals = 0; private lastShrine = 0; private lastRelics = 0; private lastFalls = 0; private lastRescue = false; private struck = 0; private warned = -1; private roared = -1;
  target = -1; heroAt = V(); heroUp = V(); event: { kind: string; sign: number; in: number } | null = null; motion: Motion | null = null;
  on: { phase(p: Phase): void; toast(t: string, big?: boolean): void; echo(i: number): void } = { phase() {}, toast() {}, echo() {} };
  constructor(stage: Stage, controls: Controls) { this.stage = stage; this.controls = controls; }

  private set(p: Phase): void { this.phase = p; this.phaseT = 0; this.controls.enable(p === 'climb' && !this.paused); this.on.phase(p); }

  /** Prove the beast, grow it, and put it on stage. Later calls win over earlier ones. */
  async load(setup: Setup): Promise<boolean> {
    const my = ++this.token, side = setup.side ?? 0, name = setup.names[side]!, duel = setup.names.length > 1;
    const cert = await prove(name), rivalCert = duel ? await prove(setup.names[1 - side]!) : null;
    if (my !== this.token) return false;
    const beast = buildBeast(makeGenome(name, cert.variant));
    let strikes: number[] = [], rivalTrack: Track | null = null, rivalSeals: number[] = [], finish = 0, rivalBeast: Beast | null = null, linkVerified: boolean | null = null;
    const g = setup.ghost;
    if (rivalCert) {
      rivalBeast = buildBeast(makeGenome(setup.names[1 - side]!, rivalCert.variant));
      rivalSeals = rivalCert.sealTicks; finish = rivalCert.par;
      if (g && g.side !== side) {
        // The first climber fought against this beast's guide, so those blows belong to the replay.
        rivalTrack = g.log ? replay(rivalBeast, g.log, g.digest, strikesFrom(cert.sealTicks, cert.par, rivalCert.par)) : fromTrace(g.trace!);
        linkVerified = rivalTrack.verified; rivalSeals = rivalTrack.sealTicks; finish = g.ticks;
      }
      strikes = strikesFrom(rivalSeals, rivalCert.par, cert.par);
    }
    const st = this.stage, p = PRESETS[st.q];
    if (this.s) { this.view.dispose(); this.s.rival?.view.dispose(); }
    st.scene.clear(); this.env = new Env(st.scene, beast.g.weather);
    const L = this.env.light; L.castShadow = p.shadow > 0; if (p.shadow) { L.shadow.mapSize.set(p.shadow, p.shadow); const q = L.shadow.camera; q.left = q.bottom = -75; q.right = q.top = 75; q.near = 40; q.far = 480; L.shadow.bias = -0.0008; L.shadow.normalBias = 0.35; }
    this.view = new BeastView(beast, this.env, { shadows: p.shadow > 0, coarse: p.coarse, lean: st.q === 'medium' }); st.scene.add(this.view.group, makeSky(this.env), makeOcean(this.env, this.view.hull(), p.rings), makeRain(this.env, p.rain), makeBirds(this.env.time, this.birdsAt, p.birds));
    this.hero = new Figure(false); this.hero.addTo(st.scene); this.sparks = new Sparks(p.coarse ? 260 : 700); st.scene.add(this.sparks.mesh);
    let rival: Session['rival'] = null;
    if (rivalBeast && rivalCert) {
      const v = new BeastView(rivalBeast, this.env, { shadows: false, coarse: true, bare: true }); v.hull(); st.scene.add(v.group);
      rival = { name: setup.names[1 - side]!, beast: rivalBeast, view: v, cert: rivalCert, seals: rivalSeals.map((t) => t * cert.par / rivalCert.par), finish: finish * cert.par / rivalCert.par, track: rivalTrack };
    }
    const world: World = { beast, strikes, rescue: setup.rescue }, ghosts: GhostRunner[] = [];
    const addGhost = (track: Track, label: string, colour: number) => { const figure = new Figure(true, colour); figure.addTo(st.scene); ghosts.push({ track, figure, label, pose: { x: 0, y: 0, z: 0, mode: 'ground', anchor: -1, over: false } }); };
    if (!duel && !setup.attract) {
      if (g) { const t = g.log ? replay(beast, g.log, g.digest, [], !!g.rescue) : fromTrace(g.trace!); linkVerified = t.verified; addGhost(t, 'Challenger', 0x55c8ff); }
      if (setup.pacer === 'best' && setup.best?.log) addGhost(replay(beast, setup.best.log, setup.best.digest, [], !!setup.best.rescue), 'Your best', 0xffc65a);
      if (setup.pacer === 'guide') addGhost(replay(beast, cert.log, cert.digest), 'The guide', 0xb8ff9a);
    }
    const c = spawn(world);
    this.s = { setup, beast, cert, lore: makeLore(beast.g), world, c, rec: new Recorder(), trk: new TrackRecorder(), ghosts, rival, linkVerified };
    this.auto = setup.attract ? new Player(cert.log) : null;
    this.audio.tune(hashString(beast.g.key)); this.reset(); this.set(setup.attract ? 'menu' : 'intro'); if (setup.attract) this.phaseT = 0;
    return true;
  }
  private reset(): void {
    const c = this.s!.c; this.prev = { x: c.x, y: c.y, z: c.z }; this.acc = 0; this.yaw = 0; this.pitch = -0.1; this.heading = 0; this.jumpQ = 0; this.hookQ = false; this.ending = null; this.target = -1; this.rivalLunge = 0; this.lastMode = '';
    this.lastSeals = this.lastShrine = this.lastRelics = this.lastFalls = this.struck = 0; this.lastRescue = false; this.warned = this.roared = -1; this.menuCut = 0; this.event = null;
    this.view.setProgress(0, 0); this.view.life.value = 1; this.view.gold.value = 0; this.stage.fade.value = 1; this.fwd.set(0, 0, 1); this.camDist = 9;
  }
  begin(): void { if (this.phase === 'intro') { this.set('climb'); this.audio.playing = true; } }
  pause(on: boolean): void { this.paused = on; this.controls.enable(!on && this.phase === 'climb'); this.audio.suspend(on); }
  choose(e: Ending): void {
    this.ending = e; this.finaleEye.copy(this.camPos); this.finaleFrom = this.s!.c.tick * TICK; this.set('finale'); this.stage.fade.value = 1;
    this.audio.sfx(e === 'tame' ? 'end' : e === 'wake' ? 'roar' : 'strike'); if (e === 'tame') this.audio.major();
    this.env.turn(e === 'tame' ? 'calm' : e === 'slay' ? 'fog' : 'storm');
  }
  finishFinale(): void { if (this.phase === 'finale') this.set('result'); }
  get digest(): number { return digest(this.s!.c); }

  private input(dt: number): void {
    const c = this.s!.c, i = this.controls.read(dt);
    this.yaw += i.yaw; this.pitch = Math.max(-1.25, Math.min(1.25, this.pitch + i.pitch));
    if (i.pause) { this.pause(true); this.on.phase(this.phase); return; }
    if (i.jump) this.jumpQ = 8; if (i.hook) this.hookQ = true;
    const l = Math.hypot(i.mx, i.my);
    if (l < 0.25) this.heading = 0;
    else {
      // A little hysteresis keeps the recorded log short without being felt.
      const a = (this.yaw + Math.atan2(i.mx, i.my)) * HEADINGS / (Math.PI * 2), cur = this.heading - 1; let d = ((a - cur) % HEADINGS + HEADINGS) % HEADINGS; if (d > HEADINGS / 2) d -= HEADINGS;
      if (!this.heading || Math.abs(d) > 0.8) this.heading = 1 + ((Math.round(a) % HEADINGS) + HEADINGS) % HEADINGS;
      if (this.controls.touch && Math.abs(i.mx) > 0.2 && c.mode !== 'climb') this.yaw += i.mx * dt * 0.8;
    }
    this.brace = i.brace;
  }
  private brace = false;

  /** The anchor nearest the line of sight that a rope could reach right now. */
  private aim(): void {
    const s = this.s!, c = s.c, d = this.stage.camera.getWorldDirection(V()), p = V(), list: [number, number][] = []; this.target = -1;
    const cone = this.controls.touch ? 0.84 : 0.9;
    s.beast.anchors.forEach((a, i) => { if (Math.abs(a.z - c.z) > 50) return; toWorld(this.view.skin.data, s.beast.sk.dz, a.x, a.y, a.z, p); const q = p.sub(this.camPos), l = q.length(), k = q.dot(d) / l; if (k > cone) list.push([k - l * 0.0006, i]); });
    list.sort((a, b) => b[0] - a[0]); for (const [, i] of list.slice(0, 5)) if (canHook(s.world, c, i)) { this.target = i; break; }
  }
  private tick(): void {
    const s = this.s!, c = s.c; this.prev = { x: c.x, y: c.y, z: c.z };
    let inp: Input;
    if (this.auto) { if (this.auto.over || c.done) { s.c = spawn(s.world); this.auto = new Player(s.cert.log); this.view.setProgress(0, 0); this.lastSeals = 0; return; } inp = this.auto.next(); }
    else {
      const wantJump = this.jumpQ > 0 && (c.mode === 'ground' || c.mode === 'climb' || c.mode === 'hook' || c.mode === 'swim');
      let hook = -1, jump = wantJump; if (this.hookQ) { this.hookQ = false; if (c.mode === 'hook') jump = true; else hook = this.target; }
      inp = { heading: this.heading, brace: this.brace, jump, hook }; if (wantJump) this.jumpQ = 0; else if (this.jumpQ) this.jumpQ--;
      s.rec.push(inp);
    }
    this.motion = step(s.world, c, inp); if (!this.auto) s.trk.see(c);
    if (c.done && this.phase === 'climb') { this.set('choice'); this.audio.sfx('shrine'); }
  }

  frame(dt: number): void {
    const s = this.s; if (!s) return;
    dt = Math.min(dt, 0.1); if (this.paused) { this.stage.render(); return; }
    this.clock += dt; this.phaseT += dt;
    if (this.phase === 'climb') { this.input(dt); if (this.paused) return; this.aim(); }
    if (this.phase === 'climb' || this.phase === 'menu') { this.acc += dt; while (this.acc >= TICK) { this.acc -= TICK; this.tick(); if (this.phase !== 'climb' && this.phase !== 'menu') break; } }
    this.draw(dt);
  }
  /** Beast time keeps running behind menus and endings; during the climb it is exactly the simulation's. */
  private time(): number { const s = this.s!, base = s.c.tick * TICK; if (this.phase === 'climb' || this.phase === 'menu') return Math.max(0, base - TICK + this.acc); return this.phase === 'intro' ? 0 : base + (this.phase === 'choice' ? this.phaseT * 0.25 : this.phase === 'finale' ? this.phaseT : 30); }
  private finale(): Finale {
    const f: Finale = { curl: 1, lift: 0, thrash: 1, spin: 0, forward: 0 }; if (!this.ending) return f; const t = this.phase === 'result' ? 24 + this.phaseT * 0.4 : this.phaseT;
    if (this.ending === 'slay') { f.curl = 1 - 0.82 * ease(1.5, 13, t); f.lift = -115 * ease(9, 24, t) - Math.max(0, t - 24) * 0.6; f.thrash = 1 - ease(0, 5, t); }
    else if (this.ending === 'tame') { f.curl = 1 - 0.38 * ease(1, 12, t); f.lift = 7 * ease(4, 14, t); f.thrash = 1 + 0.3 * ease(6, 14, t); f.forward = Math.max(0, t - 6) * 7; }
    else { f.curl = 1 - 0.6 * ease(4, 14, t); f.lift = 520 * ease(4, 26, t) + Math.max(0, t - 26) * 5; f.thrash = 1 + 3.2 * ease(2, 9, t); f.spin = 0.9 * ease(9, 24, t); f.forward = 260 * ease(9, 26, t); }
    return f;
  }

  private draw(dt: number): void {
    const s = this.s!, c = s.c, g = s.beast.g, sk = s.beast.sk, pose = this.view.skin.data, t = this.time(), fin = this.finale();
    const m = this.phase === 'finale' || this.phase === 'result' ? { ...motionAt(g, this.finaleFrom), shake: 0, whip: 0, roar: 0 } : motionAt(g, t, s.world.strikes); this.motion = m;
    if (this.phase === 'finale' || this.phase === 'result') { const k = 1 - ease(0, 4, this.phase === 'result' ? 9 : this.phaseT); m.roll *= k; m.dive *= k; }
    writePose(g, sk, t, m, pose, fin); this.view.update();
    const k = this.phase === 'climb' || this.phase === 'menu' ? this.acc / TICK : 1, far = Math.abs(c.z - this.prev.z) > 5;
    const x = far ? c.x : this.prev.x + (c.x - this.prev.x) * k, y = far ? c.y : this.prev.y + (c.y - this.prev.y) * k, z = far ? c.z : this.prev.z + (c.z - this.prev.z) * k;
    toWorld(pose, sk.dz, x, y, z, this.heroAt);
    const n = V(); dirToWorld(pose, sk.dz, z, c.nx, c.ny, c.nz, n); const up = c.mode === 'climb' ? n : c.mode === 'ground' ? n.clone().lerp(new THREE.Vector3(0, 1, 0), 0.75).normalize() : new THREE.Vector3(0, 1, 0); this.heroUp.copy(up);
    const vel = V(), sp = Math.hypot(c.vx, c.vy, c.vz); if (sp > 0.05) dirToWorld(pose, sk.dz, z, c.vx, c.vy, c.vz, vel); if (sp > 0.6 && c.mode !== 'climb') this.face.lerp(vel, 1 - Math.exp(-dt * 12)).normalize();
    // On a wall, the climber's face points into it: "forward" is up the wall.
    const face = c.mode === 'climb' ? new THREE.Vector3(0, 1, 0).sub(n.clone().multiplyScalar(n.y)).normalize() : this.face;
    const hookP = c.mode === 'hook' && c.anchor >= 0 ? V() : null; if (hookP) { const a = s.beast.anchors[c.anchor]!; toWorld(pose, sk.dz, a.x, a.y, a.z, hookP); }
    const wind = new THREE.Vector3(-10 - m.roar * 30, 1, -14 - m.roar * 40);
    if (c.mode === 'climb') { this.hero.update(this.heroAt.clone().addScaledVector(n, 0.32), face, n.clone().negate(), c.mode, sp, this.brace, null, dt, wind); } else this.hero.update(this.heroAt, up, face, c.mode, sp, this.brace && this.phase === 'climb', hookP, dt, wind);
    this.hero.visible = c.mode !== 'lost' && !(this.phase === 'finale' && this.phaseT > 8) && this.phase !== 'result';
    for (const q of s.ghosts) { trackAt(q.track, c.tick + k, q.pose); const w = V(); toWorld(pose, sk.dz, q.pose.x, q.pose.y, q.pose.z, w); const gu = new THREE.Vector3(0, 1, 0), gf = V(); dirToWorld(pose, sk.dz, q.pose.z, 0, 0, 1, gf); q.figure.visible = !q.pose.over && q.pose.mode !== 'lost' && (this.phase === 'climb') && w.distanceTo(this.heroAt) > 1.6; const ha = q.pose.mode === 'hook' ? s.beast.anchors[q.pose.anchor] : undefined, hw = ha ? V() : null; if (ha && hw) toWorld(pose, sk.dz, ha.x, ha.y, ha.z, hw); q.figure.update(w, gu, gf, q.pose.mode, 5, false, hw, dt, wind); }
    if (s.rival) this.drawRival(t, dt);
    const near = Math.max(0, Math.min(1, (c.z - s.beast.start) / (s.beast.heart.z - s.beast.start)));
    this.camera(dt, t, m, near); this.effects(dt, t, m, near, sp);
    this.stage.render();
  }
  private drawRival(t: number, dt: number): void {
    const s = this.s!, r = s.rival!, v = r.view, tick = s.c.tick, won = this.phase === 'finale' || this.phase === 'result'; this.rivalLunge *= Math.exp(-dt * 1.1);
    const gap = 470 - this.rivalLunge * 190, sink = won && tick <= r.finish ? -170 * ease(4, 20, this.phase === 'result' ? 30 : this.phaseT) : 0;
    v.offset.value.set(gap, sink, (s.beast.g.length - r.beast.g.length) * 0.5 + this.rivalLunge * 40);
    writePose(r.beast.g, r.beast.sk, t + 7, motionAt(r.beast.g, t + 7), v.skin.data); v.update(); v.beat.value = t * 0.8; v.jaw.value = 0.1 + this.rivalLunge * 0.7;
  }

  private camera(dt: number, t: number, m: Motion, near: number): void {
    const s = this.s!, c = s.c, cam = this.stage.camera, sk = s.beast.sk, pose = this.view.skin.data, L = s.beast.g.length;
    if (this.phase === 'climb' || this.phase === 'choice') {
      const f = V(); dirToWorld(pose, sk.dz, c.z, 0, 0, 1, f); f.y = 0; if (f.lengthSq() > 0.01) this.fwd.lerp(f.normalize(), 1 - Math.exp(-dt * 9)).normalize();
      const right = new THREE.Vector3().crossVectors(this.fwd, new THREE.Vector3(0, 1, 0)), flat = this.fwd.clone().multiplyScalar(Math.cos(this.yaw)).addScaledVector(right, Math.sin(this.yaw));
      const dir = flat.multiplyScalar(Math.cos(this.pitch)).add(new THREE.Vector3(0, Math.sin(this.pitch), 0));
      if (this.phase === 'choice') this.yaw += dt * 0.12;
      const want = this.phase === 'choice' ? 17 : c.mode === 'climb' ? 9.5 : c.mode === 'hook' ? 11 : c.mode === 'air' ? 9.5 : 8; this.camDist += (want - this.camDist) * (1 - Math.exp(-dt * 3));
      const tgt = this.heroAt.clone().add(new THREE.Vector3(0, 1.9, 0)); if (c.mode === 'climb') { const n = V(); dirToWorld(pose, sk.dz, c.z, c.nx, c.ny, c.nz, n); tgt.addScaledVector(n, 1.4); }
      if (this.lookT.distanceTo(tgt) > 30) this.lookT.copy(tgt); this.lookT.lerp(tgt, 1 - Math.exp(-dt * 16));
      // March back from the climber and stop at the hide.
      let dist = 1.2; const p = V(); for (let d = 1.2; d <= this.camDist; d += 0.5) { p.copy(this.lookT).addScaledVector(dir, -d); if (this.depth(p) < 0.7) break; dist = d; }
      this.eye.copy(this.lookT).addScaledVector(dir, -dist).add(new THREE.Vector3(0, 0.35, 0)); if (this.eye.y < 0.8) this.eye.y = 0.8;
      this.camPos.copy(this.eye); cam.position.copy(this.camPos); cam.lookAt(this.lookT.clone().addScaledVector(dir, 12));
    } else if (this.phase === 'menu' || this.phase === 'intro') {
      const q = V(), a = this.clock * 0.05 + 2.4;
      if (this.phase === 'intro') {
        const u = Math.min(1, this.phaseT / 5.5), e = ease(0, 1, u), h = V(); toWorld(pose, sk.dz, 0, 60, L * 0.62, h);
        const wide = new THREE.Vector3(h.x + 330, h.y + 60, h.z + 380), f = V(); dirToWorld(pose, sk.dz, c.z, 0, 0, 1, f); f.y = 0; f.normalize(); this.fwd.copy(f);
        const close = this.heroAt.clone().addScaledVector(f, -8).add(new THREE.Vector3(0, 3, 0)); this.eye.lerpVectors(wide, close, e); this.eye.y += Math.sin(e * Math.PI) * 70; q.lerpVectors(h, this.heroAt.clone().addScaledVector(f, 12).add(new THREE.Vector3(0, 1.2, 0)), ease(0.15, 1, u)); this.lookT.copy(this.heroAt).y += 1.9;
        if (this.phaseT > 5.5) this.begin();
      } else {
        if (this.phaseT > this.menuCut + 13) this.menuCut = this.phaseT; const wide = Math.floor(this.menuCut / 13) % 2 === 0;
        if (wide) { toWorld(pose, sk.dz, 0, 0, L * 0.72, q); q.y = Math.max(40, q.y * 0.75); const R = innerWidth < innerHeight ? 680 : 520; this.eye.set(q.x + Math.cos(a) * R, 28 + 40 * (1 + Math.sin(a * 0.7)), q.z + Math.sin(a) * R); }
        else { q.copy(this.heroAt).y += 2; const f = V(); dirToWorld(pose, sk.dz, c.z, 0, 0, 1, f); this.eye.copy(q).add(new THREE.Vector3(Math.cos(a * 3) * 20, 12, 0)).addScaledVector(f, -20); for (let i = 0; i < 12 && this.depth(this.eye) < 2; i++) this.eye.y += 3; }
      }
      this.camPos.copy(this.eye); cam.position.copy(this.eye); cam.lookAt(q);
    } else {
      const q = V(), u = this.phase === 'result' ? 24 + this.phaseT : this.phaseT; toWorld(pose, sk.dz, 0, 0, L * 0.7, q); const a = 0.7 + u * 0.045, R = (innerWidth < innerHeight ? 640 : 470) + (this.ending === 'wake' ? 130 : 0);
      const wide = new THREE.Vector3(q.x + Math.cos(a) * R, Math.max(24, q.y * (this.ending === 'wake' ? 0.3 : 0.55) + 40), q.z + Math.sin(a) * R); const h = V(), b = this.s!.beast.heart; toWorld(pose, sk.dz, b.x, b.y, b.z, h);
      this.eye.lerpVectors(this.finaleEye, wide, ease(0.8, 9, u)); this.eye.y += Math.sin(Math.PI * ease(0.8, 9, u)) * 60;
      for (let i = 0; i < 30 && this.depth(this.eye) < 6; i++) this.eye.y += 4;
      this.camPos.copy(this.eye); cam.position.copy(this.eye); q.y = Math.max(this.ending === 'slay' ? 12 : 30, q.y);
      // Leave room for the words: the beast sits above them, and to the right on wide screens.
      const room = this.phase === 'result' ? ease(0, 2.5, this.phaseT) : 0, right = new THREE.Vector3().subVectors(q, this.eye).cross(new THREE.Vector3(0, 1, 0)).normalize(); q.y -= 95 * room; if (innerWidth > innerHeight) q.addScaledVector(right, -130 * room);
      this.lookT.lerpVectors(h, q, ease(2, 9, u)); cam.lookAt(this.lookT);
    }
    const j = (m.shake * 0.35 + this.rivalLunge * 0.25 + (this.phase === 'finale' && this.ending === 'wake' ? 0.3 * ease(2, 5, this.phaseT) * (1 - ease(14, 20, this.phaseT)) : 0)) * this.shakeScale;
    if (j > 0.005) { cam.position.x += Math.sin(t * 47) * j; cam.position.y += Math.sin(t * 59 + 1) * j; cam.rotation.z += Math.sin(t * 31) * j * 0.035; }
    cam.updateMatrixWorld(); void near;
  }
  /** Clearance above the hide at a world point, treating the body as rigid around the nearest node. */
  private depth(p: THREE.Vector3): number {
    const b = this.s!.beast, d = this.view.skin.data, dz = b.sk.dz; let z = this.phase === 'climb' || this.phase === 'choice' ? this.s!.c.z : b.g.length * 0.5, x = 0, y = 0;
    for (let it = 0; it < 4; it++) { const i = Math.max(0, Math.min(128, Math.round(z / dz))), o = i * 16, vx = p.x - d[o]!, vy = p.y - d[o + 1]!, vz = p.z - d[o + 2]!; x = vx * d[o + 4]! + vy * d[o + 5]! + vz * d[o + 6]!; y = vx * d[o + 8]! + vy * d[o + 9]! + vz * d[o + 10]!; z = Math.max(0, Math.min(b.g.length, i * dz + vx * d[o + 12]! + vy * d[o + 13]! + vz * d[o + 14]!)); }
    return Math.hypot(x, y) - sampleRadius(b, z, Math.atan2(x, y));
  }

  private effects(dt: number, t: number, m: Motion, near: number, sp: number): void {
    const s = this.s!, c = s.c, g = s.beast.g, play = this.phase === 'climb', A = this.audio, P = this.sparks, w = V();
    const rate = (g.heartRate + near * 62) / 60 * (this.ending === 'slay' ? Math.max(0.0, 1 - this.phaseT / 4) : 1); this.beatPhase += dt * rate; this.view.beat.value = this.beatPhase; A.bpm = Math.max(20, rate * 60); A.near = play ? near : this.phase === 'finale' ? 0.8 : 0.1; A.update(Math.max(0, this.camPos.y), play ? sp : 0, m.shake);
    this.env.update(this.clock, dt, this.phase === 'climb' || this.phase === 'choice' || this.phase === 'intro' ? this.heroAt : this.lookT);
    if (g.weather === 'storm' || this.ending === 'wake') if (Math.random() < dt * (this.ending === 'wake' ? 0.8 : 0.09)) { this.env.flash.value = 1; if (this.shakeScale === 0) this.env.flash.value = 0.25; }
    const roar = Math.max(m.roar, this.ending === 'wake' ? ease(1, 3, this.phaseT) * (1 - ease(12, 18, this.phaseT)) : 0); this.view.jaw.value += ((0.1 + roar * 0.75 + Math.sin(t * 0.8) * 0.03) - this.view.jaw.value) * (1 - Math.exp(-dt * 5));
    if (this.ending) { const e = this.phaseT; if (this.ending === 'slay') this.view.life.value = 1 - ease(0.5, 6, this.phase === 'result' ? 9 : e); if (this.ending === 'tame') { this.view.gold.value = this.phase === 'result' ? 1 : ease(0.5, 6, e); this.view.life.value = 1.5; } if (this.ending === 'wake') this.view.life.value = 1 + 2.2 * (this.phase === 'result' ? 1 : ease(0.5, 6, e)); }
    toWorld(this.view.skin.data, s.beast.sk.dz, 0, 40, g.length * 0.66, w); this.birdsAt.value.copy(w);
    // Light shafts track the sun on screen.
    const sun = this.env.sunDir.value.clone().multiplyScalar(4000).add(this.camPos).project(this.stage.camera), front = this.stage.camera.getWorldDirection(V()).dot(this.env.sunDir.value); this.stage.sunUv.value.set(sun.x * 0.5 + 0.5, 0.5 - sun.y * 0.5); this.stage.shaft.value = Math.max(0, front) * 0.4 * (1 - this.env.cloud.value * 0.6);
    this.stage.tint.value += ((play && (c.spent || c.stamina < 18) ? 0.8 : 0) - this.stage.tint.value) * (1 - Math.exp(-dt * 6));
    // Spray where the hull meets the sea, embers at the heart, steam at the vents.
    const d = this.view.skin.data;
    if (Math.random() < dt * 26) { const z = 30 + Math.random() * (g.length * 0.55), i = Math.min(127, Math.round(z / s.beast.sk.dz)) * 16, y = d[i + 1]!, r = sampleRadius(s.beast, z, 1.5), sd = Math.random() < 0.5 ? -1 : 1; if (Math.abs(y) < r) { const e = Math.sqrt(r * r - y * y); P.emit(d[i]! + sd * e, 1, d[i + 2]!, sd * 5, 7 + Math.random() * 6, 0, 1.6, 2.2, 1.7, WHITE, 0.35, 9); } }
    const h = s.beast.heart; if (Math.abs(c.z - h.z) < 160 && Math.random() < dt * 14) { toWorld(d, s.beast.sk.dz, h.x + (Math.random() - 0.5) * 14, h.y - 3, h.z + (Math.random() - 0.5) * 20, w); P.emit(w.x, w.y, w.z, 0, 2 + Math.random() * 2, 0, 0.12, 0, 3, this.ending === 'tame' ? GOLD : RED, 0.9, -0.4); }
    for (const v of s.beast.vents) { const e = (t + v.phase) % VENT_PERIOD; if (e < 0.7 && Math.abs(v.z - c.z) < 130) { toWorld(d, s.beast.sk.dz, v.x, v.y, v.z, w); const q = V(); dirToWorld(d, s.beast.sk.dz, v.z, v.ax, v.ay, v.az, q); for (let i = 0; i < 2; i++) P.emit(w.x, w.y, w.z, q.x * 24 + (Math.random() - 0.5) * 4, q.y * 24, q.z * 24 + (Math.random() - 0.5) * 4, 0.7, 2.6, 0.9, WHITE, 0.4, 10); if (play && e < dt * 1.5 && Math.abs(v.z - c.z) < 30) A.sfx('vent'); } }
    if (m.shake > 0.3 && Math.random() < dt * 40) { const r = V().copy(this.heroAt).add(new THREE.Vector3((Math.random() - 0.5) * 30, 1, (Math.random() - 0.5) * 30)); P.emit(r.x, r.y, r.z, 0, 3, 0, 0.6, 1.4, 1.2, DUST, 0.4, 6); }
    if (this.phase === 'finale' && this.ending !== 'tame' && this.phaseT > 5 && this.phaseT < 22) for (let i = 0; i < 2; i++) { const z = Math.random() * g.length * 0.8, k = Math.min(127, Math.round(z / s.beast.sk.dz)) * 16; if (Math.abs(d[k + 1]!) < 70) P.emit(d[k]! + (Math.random() - 0.5) * 90, 2, d[k + 2]!, (Math.random() - 0.5) * 16, 24 + Math.random() * 22, (Math.random() - 0.5) * 16, 6, 9, 2.6, WHITE, 0.4, 14); }
    P.update(dt);
    // Announce what the beast is about to do.
    const e = currentEvent(g, t), lead = e.start - t; this.event = null;
    if (play) {
      if (e.kind !== 'calm' && lead < TELEGRAPH && t < e.end - 0.6) { this.event = { kind: e.kind, sign: e.sign, in: Math.max(0, lead) }; if (this.warned !== e.start) { this.warned = e.start; A.sfx('warn'); } if (lead <= 0 && this.roared !== e.start) { this.roared = e.start; if (e.kind === 'shake') A.sfx('shake'); if (e.kind === 'roar') A.sfx('roar'); } }
      const q = s.world.strikes; if (this.struck < q.length && t > q[this.struck]! - 2.2) { const st = q[this.struck]!; if (t < st) { this.event = { kind: 'strike', sign: 1, in: st - t }; this.rivalLunge = Math.max(this.rivalLunge, ease(2.2, 0, st - t)); } else { this.struck++; this.rivalLunge = 1.2; this.env.flash.value = this.shakeScale ? 1 : 0.25; A.sfx('strike'); } }
      this.reactions(dt, sp);
    } else if (this.phase === 'menu' && c.seals !== this.lastSeals) { this.lastSeals = c.seals; this.view.setProgress(c.seals, c.relics); }
    void shakeIn; void this.beatN;
  }
  private reactions(dt: number, sp: number): void {
    const s = this.s!, c = s.c, A = this.audio, P = this.sparks, at = this.heroAt;
    if (c.mode !== this.lastMode) {
      if (c.mode === 'hook') { A.sfx('hook'); setTimeout(() => A.sfx('bite'), 120); } if (c.mode === 'air' && (this.lastMode === 'ground' || this.lastMode === 'climb')) A.sfx('jump');
      if ((c.mode === 'ground' || c.mode === 'climb') && this.lastMode === 'air') { A.sfx('land'); P.burst(at, 6, 2.2, 0.25, 0.6, DUST, 0.4, 4); } if (c.mode === 'lost' || (c.mode === 'swim' && this.lastMode === 'air')) { A.sfx('splash'); P.burst(at, 40, 13, 1.2, 1.5, WHITE, 0.6, 16, 0.85); }
      this.lastMode = c.mode;
    }
    if ((c.mode === 'ground' || c.mode === 'climb') && sp > 1) { this.stepT += dt * sp; if (this.stepT > (c.mode === 'climb' ? 1.5 : 2.2)) { this.stepT = 0; A.sfx(c.mode === 'climb' ? 'grip' : 'step'); if (c.mode === 'ground') P.burst(at, 1, 0.8, 0.18, 0.5, DUST, 0.3, 1); } }
    if (c.channel > 0 && c.tick % 9 === 0 && this.lastTick !== c.tick) { this.lastTick = c.tick; A.sfx('tick'); P.burst(at.clone().add(new THREE.Vector3(0, 1.5, 0)), 2, 3, 0.15, 0.8, RED, 1, -2); }
    if (c.seals !== this.lastSeals) { this.lastSeals = c.seals; this.view.setProgress(c.seals, c.relics); A.sfx('seal'); this.env.flash.value = this.shakeScale ? 0.7 : 0.2; P.burst(at.clone().add(new THREE.Vector3(0, 3, 0)), 90, 16, 0.4, 1.8, RED, 1, 5); const left = 5 - s.trk.sealTicks.length; this.on.toast(left ? `Seal broken. ${left} left` : 'The heart is open', true); }
    if (c.shrine > this.lastShrine) { this.lastShrine = c.shrine; A.sfx('shrine'); P.burst(at.clone().add(new THREE.Vector3(0, 2, 0)), 24, 4, 0.2, 1.6, ICE, 1, -1.5); this.on.toast('Shrine reached'); }
    if (c.relics !== this.lastRelics) { const i = Math.log2(c.relics ^ this.lastRelics); this.lastRelics = c.relics; this.view.setProgress(c.seals, c.relics); A.sfx('relic'); P.burst(at.clone().add(new THREE.Vector3(0, 1.5, 0)), 30, 5, 0.2, 1.8, GOLD, 1, -1); this.on.echo(i); }
    if (c.falls !== this.lastFalls) { this.lastFalls = c.falls; this.on.toast('The sea takes you back to the last shrine'); }
    if (c.rescued && !this.lastRescue) { this.lastRescue = true; this.on.toast('Your tamed beast catches you', true); A.sfx('roar'); }
    if (c.spent && !this.wasSpent) { A.sfx('tired'); this.on.toast('Out of strength. Find flat ground'); } this.wasSpent = c.spent;
  }
  private wasSpent = false; private lastTick = 0;

  /** Project a body-space point to the page. */
  project(x: number, y: number, z: number, lift = 0): Hud {
    const p = V(); toWorld(this.view.skin.data, this.s!.beast.sk.dz, x, y, z, p); p.y += lift; const v = p.clone().applyMatrix4(this.stage.camera.matrixWorldInverse), behind = v.z > 0; p.project(this.stage.camera);
    return { x: (p.x * 0.5 + 0.5) * innerWidth, y: (0.5 - p.y * 0.5) * innerHeight, behind, on: !behind && Math.abs(p.x) < 1 && Math.abs(p.y) < 1 };
  }
  get zone(): string { const s = this.s!; return s.lore.zones[zoneOf(s.beast, s.c.z).biome] ?? ''; }
  get goal(): { x: number; y: number; z: number; label: string } | null {
    const s = this.s; if (!s) return null; const left = s.beast.seals.filter((_, i) => !(s.c.seals & (1 << i))); if (!left.length) return { ...s.beast.heart, label: 'Heart' };
    const q = left[0]!; return { ...q, label: 'Seal' };
  }
  /** Drive the climb with the proof itself; used by the browser tests. */
  autopilot(): void { const s = this.s!; if (this.phase === 'intro') this.begin(); const p = new Player(s.cert.log); while (!p.over && !s.c.done) { const i = p.next(); s.rec.push(i); this.motion = step(s.world, s.c, i); s.trk.see(s.c); } this.prev = { x: s.c.x, y: s.c.y, z: s.c.z }; this.lastSeals = s.c.seals; this.view.setProgress(s.c.seals, s.c.relics); if (s.c.done) this.set('choice'); }
  /** Advance the proof by some ticks and stop there; used for screenshots. */
  follow(ticks: number): void { const s = this.s!; if (this.phase === 'intro') this.begin(); this.pilot ??= new Player(s.cert.log); for (let i = 0; i < ticks && !this.pilot.over; i++) { const q = this.pilot.next(); s.rec.push(q); this.motion = step(s.world, s.c, q); s.trk.see(s.c); } this.prev = { x: s.c.x, y: s.c.y, z: s.c.z }; this.view.setProgress(s.c.seals, s.c.relics); this.lastSeals = s.c.seals; }
  private pilot: Player | null = null;
}
