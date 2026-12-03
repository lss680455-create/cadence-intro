import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';

type FixtureResult = { response?: string; error?: string };
type Fixture = (args: string[], prompt: string) => Promise<FixtureResult>;

let cli: Fixture = async () => ({ response: 'ok' });

export function setAgyFixture(fixture: Fixture): void {
  cli = fixture;
}

export function spawn(_exe: string, args: string[]) {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const stdin = new PassThrough();
  const child = Object.assign(new EventEmitter(), { stdout, stderr, stdin });
  let input = '';
  stdin.on('data', (data) => { input += String(data); });
  stdin.on('end', () => {
    void cli(args, input).then(({ response, error }) => {
      if (error) {
        stderr.end(error);
        child.emit('close', 1);
      } else {
        stdout.end(JSON.stringify({ event: 'result', result: { response } }) + '\n');
        child.emit('close', 0);
      }
    }).catch((error: unknown) => child.emit('error', error));
  });
  return child;
}

export default {
  createConnection: () => {
    const socket = Object.assign(new EventEmitter(), { setTimeout: () => {}, destroy: () => {} });
    queueMicrotask(() => socket.emit('connect'));
    return socket;
  },
};
