import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { _electron as electron } from 'playwright-core';

const DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE = path.dirname(DIRECTORY);
const WIDTH = 1600;
const HEIGHT = 900;

export async function openCadence() {
  const appRoot = process.env.CADENCE_APP_ROOT ?? path.join(
    os.homedir(), '.gemini', 'antigravity', 'scratch', 'cadence-daw',
  );
  const projectPath = process.env.CADENCE_PROJECT ?? path.join(
    WORKSPACE, 'assets', 'music', 'Signal Bloom.cadence.json',
  );
  const assets = path.join(WORKSPACE, 'assets', 'capture');
  const work = path.join(DIRECTORY, '.capture-work');
  await Promise.all([mkdir(assets, { recursive: true }), mkdir(work, { recursive: true })]);
  const profile = await mkdtemp(path.join(os.tmpdir(), 'cadence-capture-'));
  const projectSource = JSON.parse(await readFile(projectPath, 'utf8'));
  if (projectSource.meta?.name !== 'Signal Bloom' || projectSource._cadenceWorkspace) {
    throw new Error('Expected the Signal Bloom project with its private workspace history removed.');
  }
  const electronApp = await electron.launch({
    executablePath: path.join(appRoot, 'node_modules', 'electron', 'dist', 'electron.exe'),
    args: ['--force-device-scale-factor=1', path.join(DIRECTORY, 'launch-cadence.cjs')],
    cwd: work,
    env: {
      ...process.env,
      VITE_DEV_SERVER_URL: '',
      CADENCE_CAPTURE_APP: appRoot,
      CADENCE_CAPTURE_PROJECT: projectPath,
      CADENCE_CAPTURE_PROFILE: profile,
      CADENCE_CAPTURE_MIDI: 'signal_bloom.mid',
    },
    timeout: 25000,
  });
  const page = await electronApp.firstWindow();
  page.setDefaultTimeout(5500);
  page.on('pageerror', (error) => console.error('Cadence renderer:', error.message));
  page.on('dialog', (dialog) => {
    void dialog.accept().catch((error) => console.warn('Closing Cadence dialog:', error.message));
  });
  await electronApp.evaluate(({ BrowserWindow }, size) => {
    const window = BrowserWindow.getAllWindows()[0];
    window.setContentSize(size.width, size.height);
    window.center();
  }, { width: WIDTH, height: HEIGHT });
  await page.waitForFunction(({ width, height }) => innerWidth === width && innerHeight === height, {
    width: WIDTH, height: HEIGHT,
  });
  await page.getByTitle('Import Project (.cadence.json) or MIDI (.mid) as New Song').click();
  await page.getByTitle('Double-click to rename project').filter({ hasText: 'Signal Bloom' }).waitFor();

  return { electronApp, page, assets, work, width: WIDTH, height: HEIGHT };
}

export async function prepareLocalProducer(page) {
  await page.getByTitle('AI Model, MCP & Audio Settings').click();
  const settings = page.getByRole('dialog', { name: 'Cadence Settings' });
  await settings.getByRole('button', { name: 'Antigravity (AGY · Local CLI)', exact: true }).click();
  await page.getByRole('button', { name: 'OpenAI', exact: true }).click();
  await settings.getByRole('button', { name: 'OpenAI', exact: true }).waitFor();
  await settings.getByLabel('Model ID').fill('');
  await page.keyboard.press('Escape');
  await settings.waitFor({ state: 'hidden' });
}
