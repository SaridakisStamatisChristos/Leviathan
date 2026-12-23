import { buildBeast } from './beast.ts';
import type { Beast } from './beast.ts';
import { digest, spawn, step, TICK } from './climber.ts';
import type { Climber, World } from './climber.ts';
import { makeGenome } from './genome.ts';
import { makeGuide, planRoutes } from './guide.ts';
import { Recorder } from './replay.ts';
import type { Log } from './replay.ts';

export interface Certificate { variant: number; par: number; falls: number; digest: number; log: Log; /** Ticks at which each seal broke. */ sealTicks: number[] }
/** The guide must arrive within this many seconds for a beast to be accepted. */
export const PROOF_LIMIT = 300;
export const MAX_VARIANTS = 12;

export function tryClimb(beast: Beast): { c: Climber; log: Log; sealTicks: number[] } {
  const w: World = { beast, strikes: [] }, c = spawn(w), guide = makeGuide(w, planRoutes(beast)), rec = new Recorder(), sealTicks: number[] = []; let seals = 0;
  while (!c.done && c.tick < PROOF_LIMIT / TICK) {
    const i = guide(c); rec.push(i); step(w, c, i);
    if (c.seals !== seals) { seals = c.seals; sealTicks.push(c.tick); }
  }
  return { c, log: rec.finish(), sealTicks };
}
/** Find the first terrain for this name that the guide can climb. Everyone lands on the same one. */
export function certify(name: string): { beast: Beast; cert: Certificate } {
  for (let variant = 0; variant < MAX_VARIANTS; variant++) {
    const beast = buildBeast(makeGenome(name, variant)), { c, log, sealTicks } = tryClimb(beast);
    if (c.done) return { beast, cert: { variant, par: c.tick, falls: c.falls, digest: digest(c), log, sealTicks } };
  }
  throw new Error(`No climbable form found for "${name}"`);
}
