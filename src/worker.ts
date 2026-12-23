import { certify } from './sim/certify.ts';
import type { Certificate } from './sim/certify.ts';
/** Proving a beast takes a second or two on a phone, so it happens off the main thread. */
self.onmessage = (e: MessageEvent<{ id: number; name: string }>) => {
  const { id, name } = e.data;
  try { const cert: Certificate = certify(name).cert; self.postMessage({ id, cert }); } catch (err) { self.postMessage({ id, error: String(err) }); }
};
