import { certify } from './sim/certify.ts';
import type { Certificate } from './sim/certify.ts';
import { nameKey } from './sim/genome.ts';
const cache = new Map<string, Promise<Certificate>>(); let worker: Worker | null = null, broken = false, seq = 0;
const waiting = new Map<number, { ok(c: Certificate): void; no(e: Error): void; name: string }>();
function local(name: string): Certificate { return certify(name).cert; }
function start(): Worker | null {
  if (worker || broken) return worker;
  try {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; cert?: Certificate; error?: string }>) => { const w = waiting.get(e.data.id); waiting.delete(e.data.id); if (e.data.cert) w?.ok(e.data.cert); else w?.no(new Error(e.data.error)); };
    worker.onerror = () => { broken = true; worker = null; for (const w of waiting.values()) { try { w.ok(local(w.name)); } catch (e) { w.no(e as Error); } } waiting.clear(); };
  } catch { broken = true; worker = null; }
  return worker;
}
export function prove(name: string): Promise<Certificate> {
  const k = nameKey(name); let p = cache.get(k);
  if (!p) {
    p = new Promise<Certificate>((ok, no) => { const w = start(); if (!w) { setTimeout(() => { try { ok(local(name)); } catch (e) { no(e as Error); } }, 30); return; } const id = ++seq; waiting.set(id, { ok, no, name }); w.postMessage({ id, name }); });
    cache.set(k, p); p.catch(() => cache.delete(k));
  }
  return p;
}
