import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';

const FPS = 30;

export async function createRecorder(page, width, height) {
  const cdp = await page.context().newCDPSession(page);
  let latestFrame;
  cdp.on('Page.screencastFrame', ({ data, sessionId }) => {
    latestFrame = Buffer.from(data, 'base64');
    void cdp.send('Page.screencastFrameAck', { sessionId }).catch((error) => {
      if (!page.isClosed()) console.warn('Screencast acknowledgement:', error.message);
    });
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 94, maxWidth: width, maxHeight: height });

  async function record(output, seconds, actions) {
    latestFrame = await page.screenshot({ type: 'jpeg', quality: 94 });
    const encoder = spawn(process.env.CADENCE_FFMPEG ?? 'ffmpeg', [
      '-hide_banner', '-loglevel', 'warning', '-y',
      '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', 'pipe:0',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '15', '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart', output,
    ], { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
    let encoderLog = '';
    encoder.stderr.setEncoding('utf8');
    encoder.stderr.on('data', (message) => { encoderLog += message; });
    const encoderClosed = once(encoder, 'close');
    const start = performance.now();
    const shotActions = actions();
    try {
      const [actionResult, frameResult] = await Promise.allSettled([
        shotActions,
        (async () => {
          const frameDuration = 1000 / FPS;
          for (let frame = 0; frame < FPS * seconds; frame += 1) {
            const delay = start + frame * frameDuration - performance.now();
            if (delay > 0) await sleep(delay);
            if (!encoder.stdin.write(latestFrame)) await once(encoder.stdin, 'drain');
          }
        })(),
      ]);
      if (actionResult.status === 'rejected') throw actionResult.reason;
      if (frameResult.status === 'rejected') throw frameResult.reason;
    } finally {
      encoder.stdin.end();
      const [status] = await encoderClosed;
      if (status !== 0) throw new Error(`FFmpeg exited with status ${status}. ${encoderLog}`);
    }
    console.log('Captured:', output);
  }

  return { record, stop: () => cdp.send('Page.stopScreencast') };
}
