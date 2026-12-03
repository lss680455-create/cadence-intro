import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, readFile, rename } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { openCadence, prepareLocalProducer } from './capture-state.mjs';
import { installCapturePointer } from './capture-pointer.mjs';
import { createRecorder } from './record-shot.mjs';

const PROMPT = 'Humanize the timing and velocity of the selected clip.';
const SECONDS_PER_SHOT = 8;
const { electronApp, page, assets, work, width, height } = await openCadence();

const transport = {
  left: page.getByTitle('Toggle Left Browser (Ctrl+Alt+L)'),
  lower: page.getByTitle('Toggle Lower Zone (Ctrl+Alt+B)'),
  agent: page.getByTitle('Toggle AI Agent Panel (Ctrl+Alt+R)'),
  cursor: page.getByTitle(/^Click\/Drag: Scrub/),
  play: page.getByTitle('Play / Pause (Space)'),
  playhead: page.getByTitle('Click to toggle primary Bars:Beats / Time readout'),
  export: page.getByTitle('Export MIDI / Audio / Project'),
};
const exportModal = page.getByRole('dialog', { name: 'Export & Studio Mixdown' });
const exportMidi = exportModal.getByRole('button', { name: /^Standard MIDI File/ });
const result = exportModal.getByText('Exported SMF Type 1 MIDI to signal_bloom.mid', { exact: true });
const prompt = page.getByPlaceholder(/^指令编曲/);
const run = page.getByRole('button', { name: 'Run', exact: true });
const review = page.getByText('Pending Review', { exact: true });
const modified = page.getByText('~14', { exact: true });
const midiPath = path.join(work, 'signal_bloom.mid');
const staging = path.join(work, 'recorded');

async function liftClip() {
  const track = await page.getByText('Glass Arpeggio', { exact: true }).first().boundingBox();
  for (const candidate of await page.getByText('Lift', { exact: true }).all()) {
    const clip = await candidate.boundingBox();
    if (clip && track && Math.abs(clip.y - track.y) < 14) return candidate;
  }
  throw new Error('Unable to locate Glass Arpeggio’s Lift clip at bar 17.');
}

async function seek(bar) {
  const ruler = await transport.cursor.boundingBox();
  assert(ruler);
  await page.mouse.click(ruler.x + (bar - 1) * 18 + 1, ruler.y + 20);
}

async function exportAndReadMidi() {
  await transport.export.click();
  await exportModal.waitFor();
  await exportMidi.click();
  await result.waitFor();
  return readFile(midiPath);
}

let recorder;
try {
  await prepareLocalProducer(page);
  await transport.left.click();
  await transport.lower.click();
  await transport.agent.click();
  for (let i = 0; i < 6; i += 1) await page.getByTitle('Zoom Out Timeline').click();
  console.log('Signal Bloom opened in real Electron at', `${width}×${height}`);

  const baselineMidi = await exportAndReadMidi();
  assert.equal(baselineMidi.subarray(0, 4).toString('ascii'), 'MThd');
  assert.equal(baselineMidi.readUInt16BE(8), 1);
  assert.equal(baselineMidi.readUInt16BE(10), 10);
  await page.keyboard.press('Escape');
  await exportModal.waitFor({ state: 'hidden' });

  if (process.env.CADENCE_CAPTURE_POINTER !== '0') await installCapturePointer(page);
  await mkdir(staging, { recursive: true });
  recorder = await createRecorder(page, width, height);
  async function shot(name, actions) {
    if (Number(name.slice(0, 2)) < Number(process.env.CADENCE_CAPTURE_FROM_SHOT ?? '1')) {
      await actions();
      return;
    }
    const filename = `${name}.mp4`;
    const stagedPath = path.join(staging, filename);
    await recorder.record(stagedPath, SECONDS_PER_SHOT, actions);
    if (process.env.CADENCE_CAPTURE_STAGE !== '1') {
      await rename(stagedPath, path.join(assets, filename));
    }
  }

  await seek(17);
  await transport.play.click();
  await shot('01-arrangement', async () => {
    const before = await transport.playhead.innerText();
    await wait(650);
    assert.notEqual(await transport.playhead.innerText(), before, 'Transport must advance during playback.');
  });
  await transport.play.click();

  await shot('02-context-prompt', async () => {
    await wait(700);
    await transport.agent.click();
    await wait(550);
    await (await liftClip()).click();
    await page.getByText('@Lift · B17-24', { exact: true }).waitFor();
    await wait(740);
    await prompt.pressSequentially(PROMPT, { delay: 28 });
    await run.hover();
  });

  await shot('03-agent-review', async () => {
    await wait(680);
    await run.click();
    await review.waitFor();
    await page.getByText('Glass Arpeggio · Lift', { exact: true }).waitFor();
    await modified.first().waitFor();
    console.log('Local producer proposed 14 changed notes for Glass Arpeggio · Lift.');
    await wait(2300);
    await page.getByRole('button', { name: 'Original (A)', exact: true }).click();
    await wait(1200);
    await page.getByRole('button', { name: 'Proposed (B)', exact: true }).click();
  });

  await shot('04-piano-roll', async () => {
    await wait(400);
    const label = await (await liftClip()).boundingBox();
    assert(label);
    await page.mouse.dblclick(label.x + 34, label.y + 28);
    await page.getByTitle('Maximize Lower Zone (Shift+E)').click();
    await modified.last().waitFor();
    await page.mouse.move(700, 570, { steps: 10 });
    await page.mouse.wheel(0, 230);
    await wait(1750);
    await page.getByRole('button', { name: 'Accept All', exact: true }).click();
    await page.getByText('已应用', { exact: true }).waitFor();
    await wait(440);
    const grid = await page.locator('[data-cursor-tool-canvas="true"] > canvas').first().boundingBox();
    assert(grid);
    // The selected clip starts with an E4 at beat 0.5. Target the middle of that note.
    const note = { x: grid.x + 0.75 * 46, y: grid.y + (108 - 64 + 0.5) * 14 };
    await page.mouse.move(note.x, note.y, { steps: 14 });
    await page.mouse.click(note.x, note.y);
    const pitchUp = page.getByTitle('Semitone Up (+1)');
    await pitchUp.waitFor();
    await wait(380);
    await pitchUp.click();
    const pitchLabel = page.getByTitle('Semitone Down (-1)').locator('xpath=following-sibling::span[1]');
    assert.equal(await pitchLabel.innerText(), 'F4');
    await wait(900);
    const undo = page.getByTitle('Undo (Ctrl+Z)');
    await undo.click();
    assert.equal(await pitchLabel.innerText(), 'E4');
    await wait(650);
    await undo.click();
    await review.waitFor({ state: 'hidden' });
    console.log('Manually moved E4 to F4, then restored both manual and Agent edits with Undo.');
  });

  await transport.lower.click();
  await transport.agent.click();
  await shot('05-midi-export', async () => {
    await wait(600);
    await transport.export.click();
    await exportModal.waitFor();
    await wait(2600);
    await exportMidi.click();
    await result.waitFor();
    const exportedMidi = await readFile(midiPath);
    assert(exportedMidi.equals(baselineMidi), 'The MIDI export differs from the pre-edit baseline after undo.');
    console.log('Exported SMF Type 1, 10 tracks including the tempo track, byte-identical to the pre-edit export.');
  });

  await page.keyboard.press('Escape');
  await seek(37);
  await transport.play.click();
  await shot('06-showcase', async () => {
    const before = await transport.playhead.innerText();
    await wait(650);
    assert.notEqual(await transport.playhead.innerText(), before, 'Transport must advance during playback.');
  });
  await transport.play.click();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  if (recorder && !page.isClosed()) await recorder.stop();
  await electronApp.close();
}
