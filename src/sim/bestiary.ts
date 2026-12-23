import { nameKey } from './genome.ts';
import { ENDINGS, seal, unseal } from './link.ts';
import type { Ending } from './link.ts';

export interface Entry {
  name: string; ticks: number; par: number;
  /** Bitmasks: endings reached (slay, tame, wake) and echoes found. */
  endings: number; relics: number; climbs: number; at: number;
  /** Best climb as a ghost payload; kept in files and storage, left out of links. */
  ghost?: string;
}
export type Bestiary = Record<string, Entry>;
export const EXPORT_LIMIT = 2000;

const int = (v: unknown, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(hi, Math.floor(v))) : 0);
/** Accept only what we recognise; an imported file is untrusted. */
export function clean(raw: unknown): Bestiary {
  const out: Bestiary = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const v of Object.values(raw as Record<string, unknown>).slice(0, 5000)) {
    if (!v || typeof v !== 'object') continue;
    const e = v as Record<string, unknown>;
    if (typeof e.name !== 'string') continue;
    const name = e.name.slice(0, 32), key = nameKey(name), ticks = int(e.ticks, 108000);
    if (!key || key === '__proto__' || !ticks) continue;
    const q: Entry = { name, ticks, par: int(e.par, 65535), endings: int(e.endings, 7), relics: int(e.relics, 7), climbs: Math.max(1, int(e.climbs, 1e6)), at: int(e.at, 1e13) };
    if (typeof e.ghost === 'string' && e.ghost.length < 60000 && /^[\w-]+$/.test(e.ghost)) q.ghost = e.ghost;
    out[key] = q;
  }
  return out;
}
/** Merging never loses anything and gives the same result in either order. */
export function merge(a: Bestiary, b: Bestiary): Bestiary {
  const out: Bestiary = { ...a };
  for (const [k, y] of Object.entries(b)) {
    const x = out[k];
    if (!x) { out[k] = y; continue; }
    const best = x.ticks !== y.ticks ? (x.ticks < y.ticks ? x : y) : (x.ghost ?? '') >= (y.ghost ?? '') ? x : y;
    const q: Entry = { name: x.name < y.name ? x.name : y.name, ticks: best.ticks, par: Math.max(x.par, y.par), endings: x.endings | y.endings, relics: x.relics | y.relics, climbs: Math.max(x.climbs, y.climbs), at: Math.max(x.at, y.at) };
    if (best.ghost) q.ghost = best.ghost;
    out[k] = q;
  }
  return out;
}
export function record(b: Bestiary, name: string, ticks: number, par: number, ending: Ending, relics: number, at: number, ghost: string): Bestiary {
  const key = nameKey(name), old = b[key];
  const next = merge(b, { [key]: { name, ticks, par, endings: 1 << ENDINGS.indexOf(ending), relics, climbs: 1, at, ghost } });
  next[key] = { ...next[key]!, climbs: (old?.climbs ?? 0) + 1 };
  return next;
}
export const isTamed = (e: Entry): boolean => (e.endings & 2) !== 0;

export function toFile(b: Bestiary): string { return JSON.stringify({ leviathan: 'bestiary', version: 1, beasts: b }, null, 1); }
export function fromFile(text: string): Bestiary {
  const o = JSON.parse(text) as { leviathan?: string; beasts?: unknown };
  if (o?.leviathan !== 'bestiary') throw new Error('Not a Leviathan bestiary');
  return clean(o.beasts);
}
/** Compact link payload: newest beasts first until the limit. Reports how many had to stay behind. */
export function toLink(b: Bestiary, limit = EXPORT_LIMIT): { code: string; kept: number; left: number } {
  const all = Object.values(b).sort((x, y) => y.at - x.at || (x.name < y.name ? -1 : 1));
  const pack = (n: number) => seal(new TextEncoder().encode('1' + all.slice(0, n).map((e) => [e.name.replace(/[|;]/g, ' '), ...[e.ticks, e.par, (e.endings << 3) | e.relics, e.climbs, Math.floor(e.at / 60000)].map((v) => v.toString(36))].join('|')).join(';')));
  let lo = 0, hi = all.length;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (pack(m).length <= limit) lo = m; else hi = m - 1; }
  return { code: pack(lo), kept: lo, left: all.length - lo };
}
export function fromLink(code: string): Bestiary {
  const s = new TextDecoder().decode(unseal(code));
  if (s[0] !== '1') throw new Error('This link was made by another version');
  return clean(Object.fromEntries(s.slice(1).split(';').filter(Boolean).map((row, i) => {
    const [name = '', ...r] = row.split('|'), [ticks = 0, par = 0, bits = 0, climbs = 1, at = 0] = r.map((v) => parseInt(v, 36));
    return [i, { name, ticks, par, endings: bits >> 3, relics: bits & 7, climbs, at: at * 60000 }];
  })));
}
