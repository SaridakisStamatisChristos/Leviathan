/** Certify many random names: node scripts/certify.ts [count] ; --golden rewrites tests/golden.json */
import { writeFileSync } from 'node:fs';
import { certify } from '../src/sim/certify.ts';
if (process.argv[2] === '--golden') {
  const out: Record<string, number[]> = {};
  for (const n of ['stamatis', 'maria', 'σταμάτης', 'leviathan', 'daily-2026-12-23', 'athens', 'moby', 'nyx']) { const { cert } = certify(n); out[n] = [cert.variant, cert.par, cert.digest]; }
  writeFileSync('tests/golden.json', JSON.stringify(out, null, 1) + '\n'); console.log(out);
} else {
  const n = Number(process.argv[2] ?? 200), pars: number[] = [], hist: number[] = []; let failed = 0;
  for (let i = 0; i < n; i++) {
    try { const { cert } = certify('sweep-' + i); pars.push(cert.par / 60); hist[cert.variant] = (hist[cert.variant] ?? 0) + 1; } catch (e) { failed++; console.error(String(e)); }
  }
  pars.sort((a, b) => a - b); const q = (p: number) => pars[Math.floor(p * (pars.length - 1))]!.toFixed(0) + 's';
  console.log({ names: n, failed, terrainAttempts: hist, par: { min: q(0), median: q(0.5), p95: q(0.95), max: q(1) } }); process.exitCode = failed ? 1 : 0;
}
