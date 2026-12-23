import { build, context } from 'esbuild';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
const serve = process.argv.includes('--serve');
await rm('dist', { recursive: true, force: true }); await mkdir('dist');
await cp('public', 'dist', { recursive: true });
const opt = { entryPoints: { main: 'src/main.ts', worker: 'src/worker.ts' }, outdir: 'dist', bundle: true, format: 'esm', target: 'es2022', minify: !serve, sourcemap: serve, legalComments: 'linked', logLevel: 'info' };
const res = await build(opt), html = await readFile('dist/index.html', 'utf8'), id = createHash('sha256').update(await readFile('dist/main.js')).update(await readFile('dist/worker.js')).update(await readFile('dist/style.css')).digest('hex').slice(0, 10); void res;
await writeFile('dist/main.js', (await readFile('dist/main.js', 'utf8')).replaceAll('./worker.js', './worker.js?v=' + id));
await writeFile('dist/index.html', html.replaceAll('%BUILD%', id)); await writeFile('dist/.nojekyll', '');
console.log('build', id, (await stat('dist/main.js')).size, 'bytes');
if (serve) { const c = await context({ ...opt, minify: false }); const s = await c.serve({ servedir: 'dist', port: 8080 }); console.log(`http://localhost:${s.port}`); }
