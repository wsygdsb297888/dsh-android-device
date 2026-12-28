import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { AndroidDeviceService } from '../src/service.js';
import { ScrcpyStream, ScreencapStream } from '../src/stream.js';

const fakeToolsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-ad-stream-test-'));
const fakeServerPath = path.join(fakeToolsDir, 'scrcpy-server');
fs.writeFileSync(fakeServerPath, Buffer.alloc(65 * 1024));

const config = {
  adbPath: 'adb',
  scrcpyServerPath: fakeServerPath,
  scrcpyPath: '',
  defaultDevice: '',
  commandTimeoutMs: 30000,
  maxOutputBytes: 65536,
  logcatDefaultLines: 20,
  maxFps: 0,
  maxSize: 0,
  bitrate: 8000000,
  streamMode: 'auto',
  streamStartupTimeoutMs: 5000,
  screenshotIntervalMs: 200,
  artifactDir: path.join(os.tmpdir(), 'dsh-android-device-test-stream'),
};

const ctx = {
  subprocess: { async resolveExecutable() { throw new Error('not found'); } },
  get() { return undefined; },
};
const logger = { info() {}, warn() {}, error() {} };

const fakePng = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from([0, 0, 0, 13]),
  Buffer.from('IHDR', 'ascii'),
  Buffer.from([0, 0, 0x04, 0x38, 0, 0, 0x09, 0x60]),
  Buffer.alloc(32),
]);

function packetBytes(flagBig, pts, data) {
  const header = Buffer.alloc(12);
  let flags = BigInt(pts);
  if (flagBig & 0x40) flags |= 0x4000000000000000n;
  if (flagBig & 0x20) flags |= 0x2000000000000000n;
  header.writeBigUInt64BE(flags, 0);
  header.writeUInt32BE(data.length, 8);
  return Buffer.concat([header, data]);
}

const fakeAdb = {
  async resolveAdbPath() { return { path: 'C:/fake/adb.exe', source: 'fake' }; },
  calls: [],
  lastSpawnArgs: null,
  server: null,
  async run(args) {
    this.calls.push(args);
    if (args[0] === 'reverse' && args.length === 3 && args[1].startsWith('localabstract:') && args[2].startsWith('tcp:')) {
      const port = Number(args[2].split(':')[1]);
      const server = this.server;
      const connect = (isVideo) => setTimeout(() => {
        const socket = net.createConnection({ host: '127.0.0.1', port }, () => {
          if (isVideo) {
            server.video = socket;
            const name = Buffer.alloc(64);
            name.write('Fake Pixel');
            const codec = Buffer.from('h264', 'ascii');
            const session = Buffer.alloc(12);
            session[0] = 0x80;
            session.writeUInt32BE(720, 4);
            session.writeUInt32BE(1280, 8);
            const config = Buffer.from([0, 0, 0, 1, 0x67, 0x42, 0x00, 0x1e, 0xda, 0x02, 0x80, 0xf6, 0x80, 0, 0, 0, 1, 0x68, 0xce, 0x3c, 0x80]);
            const key = Buffer.from([0, 0, 0, 1, 0x65, 0x88, 0x84, 0x21, 0x00, 0x01]);
            const all = Buffer.concat([
              name, codec, session,
              packetBytes(0x40, 0, config),
              packetBytes(0x20, 10000, key),
            ]);
            socket.write(all.subarray(0, 37));
            setTimeout(() => socket.write(all.subarray(37)), 5);
          } else {
            server.control = socket;
            socket.on('data', (chunk) => server.controlChunks.push(Buffer.from(chunk)));
          }
        });
        socket.on('error', (error) => server.errors.push(error));
      }, 5);
      connect(true);
      setTimeout(() => connect(false), 15);
      return { stdout: '', stderr: '', exitCode: 0 };
    }
    if (args[0] === 'exec-out' && args[1] === 'screencap') {
      return { stdoutBuffer: fakePng, stdout: '', stderr: '', exitCode: 0 };
    }
    return { stdout: '', stderr: '', exitCode: 0 };
  },
  async spawn(args) {
    this.lastSpawnArgs = args;
    const server = this.server;
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    let resolveDone;
    const done = new Promise((resolve) => { resolveDone = resolve; });
    server.procTerminated = false;
    return {
      stdout, stderr, done,
      terminate() {
        if (server.procTerminated) return;
        server.procTerminated = true;
        try { server.video?.destroy(); } catch { /* ignore */ }
        try { server.control?.destroy(); } catch { /* ignore */ }
        resolveDone({ exitCode: 0, signal: null });
      },
    };
  },
};

const service = new AndroidDeviceService(ctx, config, logger);
service.adb = fakeAdb;
fakeAdb.server = { video: null, control: null, controlChunks: [], errors: [], procTerminated: false };

const stream = await service.streams.start({ serial: 'FAKE123', online: true }, 'scrcpy');
assert.ok(stream instanceof ScrcpyStream);
assert.equal(stream.state, 'streaming');
assert.equal(stream.transport, 'scrcpy');
assert.equal(stream.width, 720);
assert.equal(stream.height, 1280);
assert.equal(stream.deviceName, 'Fake Pixel');
const serverCommand = fakeAdb.lastSpawnArgs.join(' ');
assert.ok(serverCommand.includes('video_bit_rate=8000000'));
assert.ok(!serverCommand.includes('max_fps='), 'maxFps=0 must omit max_fps so the device frame rate is not capped');
assert.ok(!serverCommand.includes('max_size='), 'maxSize=0 must omit max_size so the display stays native');

// Snapshot for a late subscriber. No viewer was attached while the stream
// started, so (by design) no GOP was cached: the first subscriber gets
// session + config only. A subscriber is then attached before the next
// keyframe + delta so the cached GOP is available for a later viewer.
const received = [];
const ws = {
  closed: false, bufferedAmount: 0,
  sendBinary(buffer) { received.push(Buffer.from(buffer)); },
  close(code, reason) { this.closed = true; this.closeInfo = { code, reason }; this.onClose?.(); },
};
stream.attach(ws);
assert.equal(received.length, 2);
assert.equal(received[0][0], 1); // SESSION
assert.equal(received[0].readUInt32BE(2), 720);
assert.equal(received[1][0], 2);
assert.equal(received[1][1], 2); // config flag

// With a viewer attached, the keyframe + delta are now cached for the next
// late subscriber (the keyframe is the replay presentable frame).
// The scrcpy frame's first byte carries the key flag (0x20); 0x65 is just the
// IDR NAL type inside the payload.
const keyframe = Buffer.from([0, 0, 0, 1, 0x65, 0x88, 0x02]);
const delta = Buffer.from([0, 0, 0, 1, 0x41, 0x9a, 0x01]);
fakeAdb.server.video.write(packetBytes(0x20, 20000, keyframe));
await new Promise((resolve) => setTimeout(resolve, 30));
fakeAdb.server.video.write(packetBytes(0, 21000, delta));
await new Promise((resolve) => setTimeout(resolve, 30));
assert.equal(received.length, 4);
assert.equal(received[2][0], 2);
assert.equal(received[2][1] & 1, 1); // live keyframe to the attached viewer
assert.equal(received[3][1] & 1, 0); // live delta
assert.equal(received[3].readUInt32BE(18), delta.length);

// A late viewer gets the cached GOP marked as catch-up: only the final cached
// frame is presentable, so reattaching does not flood drawing/statistics.
const late = [];
const wsLate = {
  closed: false, bufferedAmount: 0,
  sendBinary(buffer) { late.push(Buffer.from(buffer)); },
  close() { this.closed = true; this.onClose?.(); },
};
stream.attach(wsLate);
assert.equal(late.length, 4);
assert.equal(late[0][0], 1); // SESSION
assert.equal(late[1][0], 2); // config packet is unaffected by replay flags
assert.equal(late[1][1], 2);
assert.equal(late[2][1] & 1, 1); // keyframe
assert.equal(late[2][1] & 4, 4); // decode, do not present
assert.equal(late[2][1] & 8, 0);
assert.equal(late[3][1] & 4, 4); // decode and present the final cached delta
assert.equal(late[3][1] & 8, 8);
assert.equal(late[3][1] & 1, 0);

// An oversized cached GOP is not blasted to a late viewer: only session/config
// are sent and the encoder is asked for a fresh keyframe instead.
const savedGop = stream.gop;
const savedGopBytes = stream.gopBytes;
const shape = stream.gop.at(-1);
stream.gop = Array.from({ length: 181 }, () => ({ ...shape }));
stream.gopBytes = stream.gop.reduce((total, item) => total + item.data.length, 0);
const oversize = [];
const wsOversize = {
  closed: false, bufferedAmount: 0,
  sendBinary(buffer) { oversize.push(Buffer.from(buffer)); },
  close() { this.closed = true; this.onClose?.(); },
};
fakeAdb.server.controlChunks.length = 0;
stream.attach(wsOversize);
assert.equal(oversize.length, 2, 'large GOP replay must be skipped');
assert.equal(oversize[0][0], 1);
assert.equal(oversize[1][0], 2);
assert.equal(oversize[1][1], 2);
await new Promise((resolve) => setTimeout(resolve, 30));
const resetControl = Buffer.concat(fakeAdb.server.controlChunks);
assert.equal(resetControl[0], 17); // RESET_VIDEO / request fresh IDR
stream.gop = savedGop;
stream.gopBytes = savedGopBytes;
fakeAdb.server.controlChunks.length = 0;

// Touch coordinates are frame pixels, not CSS pixels.
await stream.tapNormalized(0.5, 0.25);
await new Promise((resolve) => setTimeout(resolve, 40));
let controlFlat = Buffer.concat(fakeAdb.server.controlChunks);
assert.equal(controlFlat.length, 64);
const tapMessages = [controlFlat.subarray(0, 32), controlFlat.subarray(32, 64)];
for (const chunk of tapMessages) {
  assert.equal(chunk.length, 32);
  assert.equal(chunk.readUInt8(0), 2);
  assert.equal(chunk.readUInt32BE(10), 360);
  assert.equal(chunk.readUInt32BE(14), 320);
  assert.equal(chunk.readUInt16BE(18), 720);
  assert.equal(chunk.readUInt16BE(20), 1280);
  assert.equal(chunk.readBigUInt64BE(2), 0xfffffffffffffffen);
}
assert.equal(tapMessages[0].readUInt8(1), 0); // DOWN
assert.equal(tapMessages[0].readUInt16BE(22), 0xffff);
assert.equal(tapMessages[1].readUInt8(1), 1); // UP
assert.equal(tapMessages[1].readUInt16BE(22), 0);

fakeAdb.server.controlChunks.length = 0;
await stream.swipeNormalized([0.1, 0.2], [0.9, 0.8], 200);
await new Promise((resolve) => setTimeout(resolve, 40));
controlFlat = Buffer.concat(fakeAdb.server.controlChunks);
assert.ok(controlFlat.length >= 4 * 32);
assert.equal(controlFlat.length % 32, 0);
const swipeMessages = [];
for (let offset = 0; offset < controlFlat.length; offset += 32) swipeMessages.push(controlFlat.subarray(offset, offset + 32));
assert.equal(swipeMessages[0].readUInt8(1), 0);
assert.equal(swipeMessages.at(-1).readUInt8(1), 1);
assert.equal(swipeMessages[1].readUInt8(1), 2);

fakeAdb.server.controlChunks.length = 0;
stream.rotateDevice();
await new Promise((resolve) => setTimeout(resolve, 30));
controlFlat = Buffer.concat(fakeAdb.server.controlChunks);
assert.equal(controlFlat.length, 1);
assert.equal(controlFlat[0], 11);
fakeAdb.server.controlChunks.length = 0;
assert.equal(stream.injectText('你好'), true);
await new Promise((resolve) => setTimeout(resolve, 30));
controlFlat = Buffer.concat(fakeAdb.server.controlChunks);
assert.equal(controlFlat[0], 1);
assert.equal(controlFlat.readUInt32BE(1), 6);
assert.equal(controlFlat.subarray(5).toString('utf8'), '你好');
fakeAdb.server.controlChunks.length = 0;
assert.equal(stream.pasteText('你好 world'), true);
await new Promise((resolve) => setTimeout(resolve, 30));
controlFlat = Buffer.concat(fakeAdb.server.controlChunks);
assert.equal(controlFlat[0], 9); // SET_CLIPBOARD
assert.equal(controlFlat.readBigUInt64BE(1), 0n);
assert.equal(controlFlat[9], 1); // paste
const pasted = '你好 world';
assert.equal(controlFlat.readUInt32BE(10), Buffer.byteLength(pasted, 'utf8'));
assert.equal(controlFlat.subarray(14).toString('utf8'), pasted);

// Panel quick keys use the persistent control socket (two 14-byte INJECT_KEYCODE records).
fakeAdb.server.controlChunks.length = 0;
assert.equal(stream.injectKeycode(24), true);
await new Promise((resolve) => setTimeout(resolve, 30));
controlFlat = Buffer.concat(fakeAdb.server.controlChunks);
assert.equal(controlFlat.length, 28);
assert.equal(controlFlat.readUInt8(0), 0); // INJECT_KEYCODE DOWN
assert.equal(controlFlat.readUInt8(1), 0);
assert.equal(controlFlat.readUInt32BE(2), 24); // VOLUME_UP
assert.equal(controlFlat.readUInt8(14), 0); // INJECT_KEYCODE UP
assert.equal(controlFlat.readUInt8(15), 1);
assert.equal(controlFlat.readUInt32BE(16), 24);
assert.equal(typeof ws.onMessage, 'function');
// Live pointer path: DOWN + MOVE + UP over the WebSocket, no per-gesture RPC.
fakeAdb.server.controlChunks.length = 0;
ws.onMessage(1, Buffer.from(JSON.stringify({ type: 'touch', action: 0, x: 0.5, y: 0.25 })));
ws.onMessage(1, Buffer.from(JSON.stringify({ type: 'touch', action: 2, x: 0.55, y: 0.3 })));
ws.onMessage(1, Buffer.from(JSON.stringify({ type: 'touch', action: 1, x: 0.6, y: 0.35 })));
await new Promise((resolve) => setTimeout(resolve, 30));
controlFlat = Buffer.concat(fakeAdb.server.controlChunks);
assert.equal(controlFlat.length, 96);
for (let i = 0; i < 3; i += 1) {
  const message = controlFlat.subarray(i * 32, (i + 1) * 32);
  assert.equal(message.readUInt8(0), 2);
  assert.equal(message.readUInt8(1), [0, 2, 1][i]);
  assert.equal(message.readUInt32BE(10), [360, 396, 432][i]);
  assert.equal(message.readUInt32BE(14), [320, 384, 448][i]);
}
// A disappearing viewer mid-drag releases the phone's touch instead of leaving it down.
fakeAdb.server.controlChunks.length = 0;
stream.releasePointer();
await new Promise((resolve) => setTimeout(resolve, 30));
controlFlat = Buffer.concat(fakeAdb.server.controlChunks);
assert.equal(controlFlat.length, 0, 'already-released pointer must not send a second UP');
fakeAdb.server.controlChunks.length = 0;
ws.onMessage(1, Buffer.from(JSON.stringify({ type: 'touch', action: 0, x: 0.5, y: 0.25 })));
stream.releasePointer();
await new Promise((resolve) => setTimeout(resolve, 30));
controlFlat = Buffer.concat(fakeAdb.server.controlChunks);
assert.equal(controlFlat.length, 64, 'DOWN then synthetic UP on viewer close');
assert.equal(controlFlat.readUInt8(1), 0);
assert.equal(controlFlat.readUInt8(33), 1);

await service.streams.stop('test');
assert.equal(ws.closed, true);
assert.equal(fakeAdb.server.procTerminated, true);
assert.equal(service.streams.current, null);
assert.ok(fakeAdb.calls.some((args) => args[0] === 'reverse' && args[1] === '--remove'));

// A per-stream FPS override (the UI refresh-rate picker) reaches scrcpy-server.
fakeAdb.server = { video: null, control: null, controlChunks: [], errors: [], procTerminated: false };
const limited = await service.streams.start({ serial: 'FAKE123', online: true }, 'scrcpy', undefined, { maxFps: 90 });
assert.equal(limited.maxFps, 90);
assert.ok(fakeAdb.lastSpawnArgs.includes('max_fps=90'), 'target frame-rate override must be sent to scrcpy-server');
assert.ok(!fakeAdb.lastSpawnArgs.join(' ').includes('max_size='), 'resolution cap stays omitted when maxSize=0');
await service.streams.stop('test');

// Screencap fallback: explicitly labelled and uses the same normalized touch mapping.
fakeAdb.server = { video: null, control: null, controlChunks: [], errors: [], procTerminated: false };
fakeAdb.calls.length = 0;
const oldTap = service.adbTapAt;
let tapArgs = null;
service.adbTapAt = async (...args) => { tapArgs = args; };
const fallback = await service.streams.start({ serial: 'FAKE123', online: true }, 'screencap');
assert.ok(fallback instanceof ScreencapStream);
assert.equal(fallback.transport, 'screencap');
assert.equal(fallback.width, 1080);
assert.equal(fallback.height, 2400);
const shotMessages = [];
const ws2 = { closed: false, bufferedAmount: 0, sendBinary(b) { shotMessages.push(Buffer.from(b)); }, close() { this.closed = true; this.onClose?.(); } };
fallback.attach(ws2);
assert.ok(shotMessages.some((message) => message[0] === 3)); // IMAGE
await fallback.tapNormalized(0.25, 0.5);
assert.deepEqual(tapArgs, ['FAKE123', 270, 1200]);
service.adbTapAt = oldTap;
await service.streams.stop('test');
assert.equal(ws2.closed, true);

// Missing scrcpy-server in auto mode falls back with a reason instead of claiming live mirror.
service.adb = { ...fakeAdb, resolveAdbPath: async () => ({ path: 'C:/fake/adb.exe', source: 'fake' }) };
service.config = { ...config, scrcpyServerPath: 'Z:/missing/scrcpy-server', scrcpyPath: '', streamMode: 'auto' };
fakeAdb.server = { video: null, control: null, controlChunks: [], errors: [], procTerminated: false };
const autoFallback = await service.streams.start({ serial: 'FAKE123', online: true }, 'auto');
assert.ok(autoFallback instanceof ScreencapStream);
assert.ok(autoFallback.fallbackReason && autoFallback.fallbackReason.includes('scrcpy-server'));
await service.streams.stop('test');
fs.rmSync(fakeToolsDir, { recursive: true, force: true });

console.log('All fake-protocol stream tests passed.');
