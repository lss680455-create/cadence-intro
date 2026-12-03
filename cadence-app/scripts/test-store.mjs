import esbuild from 'esbuild';
import { mkdtemp, rmdir, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, toNamespacedPath } from 'node:path';
import { after } from 'node:test';
import { pathToFileURL } from 'node:url';

const directory = await mkdtemp(join(tmpdir(), 'cadence-store-tests-'));
const outfile = join(directory, 'store.test.mjs');
after(async () => {
  await unlink(outfile).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
  });
  await rmdir(join(directory, 'projects')).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
  });
  await rmdir(directory);
});

await esbuild.build({
  stdin: {
    resolveDir: process.cwd(),
    contents: "import './src/store/useDawStore.test'; import './electron/agyRunner.test';",
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  outfile,
  plugins: [{
    name: 'test-electron-user-data',
    setup(build) {
      build.onResolve({ filter: /^node:(child_process|net)$/ }, (entry) =>
        /[/\\]agyRunner\.ts$/.test(entry.importer)
          ? { path: resolve('electron/agyRunner.fixture.ts') } : undefined);
      build.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'test' }));
      build.onLoad({ filter: /^electron$/, namespace: 'test' }, () => ({
        contents: `export const app = { getPath: () => ${JSON.stringify(toNamespacedPath(directory))} };`,
      }));
    },
  }],
});
await import(pathToFileURL(outfile).href);
