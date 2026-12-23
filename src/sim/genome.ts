import { hashString, makeRng } from './dmath.ts';

export const GENOME_VERSION = 1;
export type Kind = 'serpent' | 'whale' | 'tortoise' | 'drake' | 'isopod';
export type Weather = 'storm' | 'dusk' | 'dawn' | 'fog' | 'night';
export type Biome = 'wrecks' | 'forest' | 'city' | 'rifts';

export interface Genome {
  name: string; key: string; seed: number; variant: number;
  kind: Kind; weather: Weather;
  length: number; girth: number; neckLength: number; neckGirth: number; neckPitch: number; headLength: number;
  humps: number; humpAmp: number; flat: number; rough: number; armor: number; moss: number;
  scarps: number; rifts: number; scute: number;
  swayYaw: number; swayPitch: number; swayWave: number; swayRate: number;
  breath: number; breathPeriod: number; heartRate: number;
  temper: number; eventPeriod: number; rollAmp: number; diveAmp: number;
  biomes: Biome[]; horns: number; fins: number; tentacles: number; eyes: number;
  /** Hues in [0,1): hide, glow, accent. */
  hue: number; glow: number; accent: number; sat: number; dark: number;
}

/** The identity of a beast: case, width and spacing never matter. */
export function nameKey(name: string): string {
  return name.normalize('NFKC').toLowerCase().trim().replace(/[\s_]+/g, '-').replace(/[~#]/g, '').slice(0, 32);
}

const SHAPES: Record<Kind, { len: [number, number]; girth: [number, number]; neck: [number, number]; ng: [number, number]; pitch: [number, number] }> = {
  serpent: { len: [1080, 1240], girth: [27, 33], neck: [210, 260], ng: [19, 23], pitch: [62, 70] },
  whale: { len: [880, 1000], girth: [46, 54], neck: [130, 160], ng: [28, 32], pitch: [50, 58] },
  tortoise: { len: [860, 980], girth: [56, 66], neck: [160, 190], ng: [22, 26], pitch: [58, 66] },
  drake: { len: [980, 1120], girth: [36, 44], neck: [190, 230], ng: [20, 24], pitch: [62, 71] },
  isopod: { len: [900, 1040], girth: [42, 50], neck: [140, 170], ng: [26, 30], pitch: [54, 62] },
};

export function makeGenome(name: string, variant = 0): Genome {
  const key = nameKey(name) || 'nameless';
  const seed = hashString(key, Math.imul(variant, 0x5bd1e995) ^ GENOME_VERSION);
  // Species, colours and weather belong to the name; only the terrain is regrown when a variant is refused.
  const id = makeRng(hashString(key, 77));
  const r = makeRng(seed);
  const kind = id.pick(['serpent', 'whale', 'tortoise', 'drake', 'isopod'] as const);
  const weather = id.pick(['storm', 'dusk', 'dawn', 'fog', 'night'] as const);
  const s = SHAPES[kind];
  const hue = id(), temper = id();
  const biomes: Biome[] = r.chance(0.5) ? ['wrecks', 'forest', 'city', 'rifts'] : ['wrecks', 'city', 'forest', 'rifts'];
  if (r.chance(0.35)) { biomes[3] = biomes[2]!; biomes[2] = 'rifts'; }
  return {
    name, key, seed, variant, kind, weather,
    length: r.range(...s.len), girth: r.range(...s.girth),
    neckLength: r.range(...s.neck), neckGirth: r.range(...s.ng), neckPitch: r.range(...s.pitch) * Math.PI / 180,
    headLength: r.range(75, 100),
    humps: r.range(1.2, 2.4), humpAmp: r.range(5, 12) * Math.PI / 180,
    flat: r.range(0.04, 0.14), rough: r.range(0.7, 1.3), armor: r(), moss: r.range(0.3, 0.8),
    scarps: r.int(4, 6), rifts: r.int(2, 3), scute: r.range(20, 26),
    swayYaw: r.range(3, 6) * Math.PI / 180, swayPitch: r.range(0.6, 1.3) * Math.PI / 180,
    swayWave: r.range(300, 460), swayRate: r.range(0.35, 0.6),
    breath: r.range(0.7, 1.5), breathPeriod: r.range(6, 9), heartRate: r.range(38, 54),
    temper, eventPeriod: 25 - 7 * temper, rollAmp: r.range(28, 46) * Math.PI / 180, diveAmp: r.range(12, 22),
    biomes,
    horns: id.int(1, 4), fins: kind === 'serpent' ? id.int(3, 6) : id.int(2, 3), tentacles: id.chance(0.45) ? id.int(4, 9) : 0,
    eyes: id.pick([1, 1, 2, 3, 4]),
    hue, glow: (hue + id.range(0.35, 0.65)) % 1, accent: id(), sat: id.range(0.15, 0.5), dark: id.range(0.25, 0.6),
  };
}
