import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('dist-electron');
fs.mkdirSync(outDir, { recursive: true });

await Promise.all([
  esbuild.build({
    entryPoints: ['electron/main.ts'],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    outfile: 'dist-electron/main.cjs',
    external: ['electron'],
    sourcemap: false,
  }),
  esbuild.build({
    entryPoints: ['electron/preload.ts'],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    outfile: 'dist-electron/preload.cjs',
    external: ['electron'],
    sourcemap: false,
  }),
]);

console.log('[build-electron] Built dist-electron/main.cjs and dist-electron/preload.cjs');
