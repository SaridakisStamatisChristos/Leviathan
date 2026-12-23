import { buildBeast } from '../src/sim/beast.ts';
import { makeGenome } from '../src/sim/genome.ts';
import { certify } from '../src/sim/certify.ts';
const cache = new Map<string, ReturnType<typeof certify>>();
export const proven = (n: string) => { let c = cache.get(n); if (!c) cache.set(n, c = certify(n)); return c; };
export const beastOf = (n: string) => buildBeast(makeGenome(n));
