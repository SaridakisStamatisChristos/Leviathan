import { clean } from '../sim/bestiary.ts';
import type { Bestiary } from '../sim/bestiary.ts';
import type { Quality } from '../render/stage.ts';
/** Saved data. Browsers may block, clear or expire it, so every access is guarded and the bestiary can be exported. */
export interface Settings { quality: Quality | 'auto'; volume: number; sens: number; invert: boolean; toggleBrace: boolean; shake: number; pacer: 'best' | 'guide' | 'off'; taught: boolean; webgl: boolean }
const DEFAULTS: Settings = { quality: 'auto', volume: 0.8, sens: 1, invert: false, toggleBrace: false, shake: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1, pacer: 'best', taught: false, webgl: false };
const read = (k: string): unknown => { try { return JSON.parse(localStorage.getItem('leviathan.' + k) ?? 'null'); } catch { return null; } };
const write = (k: string, v: unknown): boolean => { try { localStorage.setItem('leviathan.' + k, JSON.stringify(v)); return true; } catch { return false; } };
export const loadSettings = (): Settings => {
  const raw = read('settings'), out = { ...DEFAULTS } as Record<string, unknown>;
  if (raw && typeof raw === 'object') for (const k of Object.keys(DEFAULTS)) { const v = (raw as Record<string, unknown>)[k]; if (typeof v === typeof out[k]) out[k] = v; }
  if (!['auto', 'low', 'medium', 'high'].includes(out.quality as string)) out.quality = 'auto';
  return out as unknown as Settings;
};
export const saveSettings = (s: Settings): boolean => write('settings', s);
export const loadBestiary = (): Bestiary => clean(read('bestiary'));
export function saveBestiary(b: Bestiary): boolean {
  if (write('bestiary', b)) { void navigator.storage?.persist?.().catch(() => false); return true; }
  // Out of room: ghosts are the bulk, so drop them before giving up on the beasts themselves.
  return write('bestiary', Object.fromEntries(Object.entries(b).map(([k, { ghost: _g, ...e }]) => [k, e])));
}
