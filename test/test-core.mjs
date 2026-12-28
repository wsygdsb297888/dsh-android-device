import assert from 'node:assert/strict';
import { spawn as nodeSpawn, execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AdbClient, parseAdbDevices, deviceStateProblem, DEVICE_LIST_CACHE_TTL_MS } from '../src/adb.js';
import { AndroidDeviceError } from '../src/errors.js';
import {
  AndroidDeviceService,
  buildActivityDetail,
  escapeAdbInputText,
  shortToolName,
  summarizeAndroidTool,
} from '../src/service.js';
import { parseRomProfile } from '../src/rom.js';
import { truncateUtf8, parseInteger } from '../src/util.js';
import { encodeSession, encodePacket, encodeImage, MSG } from '../src/protocol.js';
import { makeAcceptKey, encodeWsFrame, WsConnection } from '../src/ws.js';

function fakeSubprocess() {
  return {
    async resolveExecutable(command) {
      if (path.isAbsolute(command) && fs.existsSync(command)) return command;
      const found = execFileSync('where.exe', [command], { encoding: 'utf8' }).split(/\r?\n/).find(Boolean);
      if (!found) throw new Error(`not found: ${command}`);
      return found.trim();
    },
    spawn(spec) {
      const child = nodeSpawn(spec.argv[0], spec.argv.slice(1), {
        cwd: spec.cwd,
        stdio: 'pipe',
        windowsHide: true,
      });
      const done = new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('close', (exitCode, signal) => resolve({ exitCode, signal }));
      });
      return {
        stdin: child.stdin,
        stdout: child.stdout,
        stderr: child.stderr,
        done,
        terminate() { try { child.kill(); } catch { /* ignore */ } },
        async waitForExit() { await done.catch(() => {}); return true; },
      };
    },
  };
}

// A private fake adb binary placed in the OS temp directory so tests never
// depend on the developer machine's personal tool paths.
const fakeAdbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-ad-test-'));
const fakeAdbPath = path.join(fakeAdbDir, process.platform === 'win32' ? 'adb.exe' : 'adb');
fs.writeFileSync(fakeAdbPath, '');

const config = {
  adbPath: fakeAdbPath,
  scrcpyServerPath: path.join(fakeAdbDir, 'scrcpy-server'),
  scrcpyPath: '',
  defaultDevice: '',
  commandTimeoutMs: 30000,
  maxOutputBytes: 65536,
  logcatDefaultLines: 20,
  maxFps: 30,
  maxSize: 1280,
  bitrate: 8000000,
  streamMode: 'auto',
  streamStartupTimeoutMs: 12000,
  screenshotIntervalMs: 500,
  artifactDir: path.join(os.tmpdir(), 'dsh-android-device-test-artifacts'),
};

// --- pure helpers -----------------------------------------------------------
const listing = parseAdbDevices([
  'List of devices attached',
  'R58M123ABC\tdevice product:beyond1 model:SM_G973N device:beyond1 transport_id:1',
  'emulator-5554\toffline',
  '',
].join('\n'));
assert.equal(listing.length, 2);
assert.deepEqual(listing[0], {
  serial: 'R58M123ABC', state: 'device', online: true, model: 'SM G973N', product: 'beyond1', device: 'beyond1', transportId: '1',
});
assert.equal(deviceStateProblem(listing[1]).code, 'DEVICE_OFFLINE');
assert.equal(deviceStateProblem({ serial: 'x', state: 'unauthorized' }).code, 'DEVICE_UNAUTHORIZED');

const chinese = 'A安卓🙂B'.repeat(50);
for (const strategy of ['head', 'tail']) {
  const cut = truncateUtf8(chinese, 37, strategy);
  assert.equal(cut.truncated, true);
  assert.equal(cut.total, Buffer.byteLength(chinese, 'utf8'));
  assert.ok(cut.returnedBytes <= 37);
  assert.ok(!cut.text.includes('\uFFFD'));
  assert.equal(Buffer.byteLength(cut.text, 'utf8'), cut.returnedBytes);
}
const fitting = truncateUtf8('short', 10);
assert.deepEqual(fitting, { text: 'short', truncated: false, total: 5, returnedBytes: 5 });
assert.throws(() => parseInteger('x', { name: 'x' }), (error) => error instanceof AndroidDeviceError && error.code === 'INVALID_ARGUMENT');

assert.equal(escapeAdbInputText('hello world&more'), 'hello%sworld\\&more');
assert.equal(escapeAdbInputText('a_b.c'), 'a_b.c');

// Wire format: double timestamps survive BE round trips.
const session = encodeSession({ transport: 'scrcpy', width: 1080, height: 2400 });
assert.equal(session.length, 11);
assert.equal(session[0], MSG.SESSION);
assert.equal(session.readUInt32BE(2), 1080);
const pkt = encodePacket({ key: true, pts: 123456, hostTs: 1700000000123.5, data: Buffer.from([1, 2, 3]) });
assert.equal(pkt.length, 25);
assert.equal(pkt[0], MSG.PACKET);
assert.equal(pkt[1], 1);
assert.equal(pkt.readDoubleBE(2), 123456);
assert.equal(pkt.readDoubleBE(10), 1700000000123.5);
const img = encodeImage({ width: 10, height: 20, hostTs: 99, data: Buffer.from([9]) });
assert.equal(img[0], MSG.IMAGE);
assert.equal(img.readUInt32BE(1), 10);
assert.equal(img.readUInt32BE(25), 1);
assert.equal(makeAcceptKey('dGhlIHNhbXBsZSBub25jZQ=='), 's3pPLMBiTxaQ9kYGzzhZRbK+xOo=');
assert.equal(encodeWsFrame(2, Buffer.from([1, 2])).toString('hex'), '82020102');
assert.equal(encodeWsFrame(2, Buffer.alloc(130)).length, 4 + 130);

// WsConnection writes header and payload separately (no per-frame concat copy).
{
  class FakeSocket extends EventEmitter {
    constructor() {
      super();
      this.writable = true;
      this.destroyed = false;
      this.writableLength = 0;
      this.chunks = [];
      this.ops = [];
    }
    setNoDelay() {}
    cork() { this.ops.push('cork'); }
    uncork() { this.ops.push('uncork'); }
    write(chunk) { this.chunks.push(chunk); this.ops.push('write'); return true; }
  }
  const socket = new FakeSocket();
  const conn = new WsConnection(socket);
  const payload = Buffer.from([1, 2, 3]);
  assert.equal(conn.sendBinary(payload), true);
  assert.equal(socket.chunks.length, 2, 'binary frame should be written as header + payload');
  assert.deepEqual(socket.ops, ['cork', 'write', 'write', 'uncork']);
  assert.deepEqual(Buffer.concat(socket.chunks), encodeWsFrame(2, payload));
}

// --- real adb discovery through an adapter matching ctx.subprocess ------------
const ctx = {
  subprocess: fakeSubprocess(),
  get() { return undefined; },
};
const logger = { info() {}, warn() {}, error() {} };
const adb = new AdbClient(ctx, config, logger);
const resolved = await adb.resolveAdbPath();
assert.ok(fs.existsSync(resolved.path));
assert.equal(resolved.source, 'config.adbPath');
// Node child_process pipes are blocked by the command sandbox (documented EPERM);
// DSH supplies ctx.subprocess in production. Here we exercise parsing/selection
// with a scripted run() result while still verifying real PATH discovery above.
adb.run = async () => ({
  stdout: 'List of devices attached\nR58M123ABC\tdevice product:beyond1 model:SM_G973N device:beyond1 transport_id:1\n',
  stderr: '', exitCode: 0, stdoutBuffer: Buffer.alloc(0), stderrBuffer: Buffer.alloc(0), signal: null,
});
const realDevices = await adb.listDevices();
assert.equal(realDevices.onlineCount, 1);
assert.equal((await adb.selectDevice()).serial, 'R58M123ABC');
console.log('ADB discovery OK:', resolved.path, 'source=', resolved.source);
adb.run = async () => ({
  stdout: 'List of devices attached\n', stderr: '', exitCode: 0,
  stdoutBuffer: Buffer.alloc(0), stderrBuffer: Buffer.alloc(0), signal: null,
});
// selectDevice reuses the listing snapshot for DEVICE_LIST_CACHE_TTL_MS, so
// the empty-list path must invalidate the previous listing first.
adb.listCache = { at: 0, listing: null };
await assert.rejects(() => adb.selectDevice(), (error) => {
  assert.ok(error instanceof AndroidDeviceError);
  assert.ok(['NO_DEVICE', 'DEVICE_OFFLINE', 'DEVICE_UNAUTHORIZED'].includes(error.code));
  return true;
});

// Listing cache: selectDevice within the TTL reuses the snapshot (no extra
// adb spawn), while listDevices always runs fresh and refreshes it.
let listingSpawns = 0;
adb.run = async () => {
  listingSpawns += 1;
  return {
    stdout: 'List of devices attached\nR58M123ABC\tdevice product:beyond1 model:SM_G973N device:beyond1 transport_id:1\n',
    stderr: '', exitCode: 0, stdoutBuffer: Buffer.alloc(0), stderrBuffer: Buffer.alloc(0), signal: null,
  };
};
adb.listCache = { at: 0, listing: null };
await adb.selectDevice();
assert.equal(listingSpawns, 1, 'cold selectDevice must resolve the listing once');
await adb.selectDevice('R58M123ABC');
assert.equal(listingSpawns, 1, 'selectDevice inside the TTL must reuse the cached listing');
await adb.listDevices();
assert.equal(listingSpawns, 2, 'listDevices must always run a fresh listing');
adb.listCache = { at: Date.now() - (DEVICE_LIST_CACHE_TTL_MS + 50), listing: null };
await adb.selectDevice();
assert.equal(listingSpawns, 3, 'selectDevice after TTL expiry must re-list');

// Missing configured adb must produce an actionable error, not ENOENT noise.
const missing = new AdbClient(ctx, { ...config, adbPath: 'Z:/definitely/missing/adb.exe' }, logger);
// Simulate a scrubbed PATH too by temporarily replacing the fake resolver's failure for bare adb.
missing.resolveExecutable = async (command) => {
  if (command === 'adb') throw new Error('not on PATH');
  return ctx.subprocess.resolveExecutable(command);
};
const previousPath = process.env.PATH;
process.env.PATH = '';
try {
  await assert.rejects(() => missing.resolveAdbPath(), (error) => error instanceof AndroidDeviceError && error.code === 'ANDROID_ADB_NOT_FOUND');
} finally {
  process.env.PATH = previousPath;
}

// --- service with a scripted adb --------------------------------------------
const service = new AndroidDeviceService(ctx, config, logger);
const calls = [];
let fakePng = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from([0, 0, 0, 13]),
  Buffer.from('IHDR', 'ascii'),
  Buffer.from([0, 0, 0x04, 0x38, 0, 0, 0x09, 0x60]),
  Buffer.alloc(32),
]);
const fakeAdb = {
  async listDevices() {
    return { adbPath: config.adbPath, adbSource: 'fake', devices: [], onlineCount: 0 };
  },
  async selectDevice() { return { serial: 'FAKE123', state: 'device', online: true }; },
  async run(args, options = {}) {
    calls.push({ args, serial: options.serial });
    const joined = args.join(' ');
    if (joined.startsWith('exec-out screencap')) return { stdoutBuffer: fakePng, stdout: '', stderr: '', exitCode: 0 };
    if (joined.startsWith('exec-out cat')) return { stdoutBuffer: Buffer.from('<hierarchy/>'), stdout: '<hierarchy/>', stderr: '', exitCode: 0 };
    if (joined.startsWith('logcat')) return { stdoutBuffer: Buffer.alloc(0), stdout: 'line1\nline2', stderr: '', exitCode: 0 };
    if (joined.startsWith('shell uiautomator dump')) return { stdoutBuffer: Buffer.alloc(0), stdout: 'UI hierchary dumped to:', stderr: '', exitCode: 0 };
    if (joined.startsWith('shell input text')) return { stdoutBuffer: Buffer.alloc(0), stdout: '', stderr: '', exitCode: 0 };
    if (joined === 'shell cmd uimode night') return { stdoutBuffer: Buffer.from('Night mode: no'), stdout: 'Night mode: no', stderr: '', exitCode: 0 };
    if (joined.includes('cmd uimode night; echo ==CSEP==; settings get system dark_mode_enable; echo ==CSEP==; settings get secure ui_night_mode')) {
      // Device shells do not echo commands; segments are exactly the outputs.
      const merged = 'Night mode: no\n==CSEP==\n0\n==CSEP==\n1';
      return { stdoutBuffer: Buffer.from(merged), stdout: merged, stderr: '', exitCode: 0 };
    }
    if (joined === 'shell dumpsys uimode') return { stdoutBuffer: Buffer.from('  mNightMode=2 (yes)  mNightModeLocked=true'), stdout: '  mNightMode=2 (yes)  mNightModeLocked=true', stderr: '', exitCode: 0 };
    if (joined === 'shell settings get system dark_mode_enable') return { stdoutBuffer: Buffer.from('0'), stdout: '0', stderr: '', exitCode: 0 };
    if (joined === 'shell settings get secure ui_night_mode') return { stdoutBuffer: Buffer.from('1'), stdout: '1', stderr: '', exitCode: 0 };
    if (joined === 'shell settings get system font_scale') return { stdoutBuffer: Buffer.from('1.0'), stdout: '1.0', stderr: '', exitCode: 0 };
    if (joined === 'shell wm density') return { stdoutBuffer: Buffer.from('Physical density: 440'), stdout: 'Physical density: 440', stderr: '', exitCode: 0 };
    if (joined.startsWith('shell getprop ro.miui.ui.version.name')) return { stdoutBuffer: Buffer.from('V12.5'), stdout: 'V12.5', stderr: '', exitCode: 0 };
    if (joined.startsWith('push ')) return { stdoutBuffer: Buffer.from('1 file pushed'), stdout: '1 file pushed', stderr: '', exitCode: 0 };
    if (joined.startsWith('pull ')) {
      fs.writeFileSync(args[2], 'hello');
      return { stdoutBuffer: Buffer.from('1 file pulled'), stdout: '1 file pulled', stderr: '', exitCode: 0 };
    }
    if (joined.includes('wm set-user-rotation') || joined.includes('wm set-fix-to-user-rotation')) return { stdoutBuffer: Buffer.alloc(0), stdout: '', stderr: '', exitCode: 0 };
    if (joined.startsWith('install')) return { stdoutBuffer: Buffer.alloc(0), stdout: 'Performing Streamed Install\nSuccess', stderr: '', exitCode: 0 };
    if (joined.startsWith('shell monkey')) return { stdoutBuffer: Buffer.alloc(0), stdout: 'Events injected: 1', stderr: '', exitCode: 0 };
    return { stdoutBuffer: Buffer.alloc(0), stdout: '', stderr: '', exitCode: 0 };
  },
  async spawn() { throw new Error('not used'); },
};
service.adb = fakeAdb;
calls.length = 0;
const tapped = await service.tap({ x: 100, y: 200 });
assert.deepEqual(tapped, { tapped: true, device: 'FAKE123', x: 100, y: 200 });
assert.deepEqual(calls.at(-1).args, ['shell', 'input', 'tap', '100', '200']);
await service.swipe({ x1: 1, y1: 2, x2: 3, y2: 4 });
assert.deepEqual(calls.at(-1).args, ['shell', 'input', 'swipe', '1', '2', '3', '4', '300']);
assert.deepEqual(await service.pressKey({ key: 'recents' }), { pressed: 'APP_SWITCH', device: 'FAKE123' });
assert.equal(calls.at(-1).args.at(-1), 'APP_SWITCH');
// Panel quick keys use the persistent stream control socket and must not spawn
// `adb devices -l` or `adb shell input keyevent` first.
const injectedKeys = [];
service.streams.current = {
  state: 'streaming', transport: 'scrcpy', device: { serial: 'FAKE123', online: true },
  injectKeycode(keycode) { injectedKeys.push(keycode); return true; },
};
const callsBeforeKey = calls.length;
const quickKey = await service.pressKey({ key: 'BACK', preferScrcpy: true });
assert.deepEqual(quickKey, { pressed: 'BACK', device: 'FAKE123', method: 'scrcpy-control' });
assert.deepEqual(injectedKeys, [4]);
assert.equal(calls.length, callsBeforeKey, 'quick key must not spawn adb while a stream is active');
service.streams.current = null;
await service.adjustVolume({ direction: 'up' });
assert.deepEqual(calls.at(-1).args, ['shell', 'media volume --stream 3 --adj raise']);
const asciiText = await service.inputText({ text: 'hello world' });
assert.equal(asciiText.method, 'adb-input');
assert.deepEqual(calls.at(-1).args, ['shell', 'input', 'text', 'hello%sworld']);
await assert.rejects(() => service.inputText({ text: '中文输入' }), (error) => error.code === 'NON_ASCII_INPUT_UNSUPPORTED');
const rotated = await service.rotate({});
assert.equal(rotated.rotated, true);
assert.equal(rotated.rotation, 1);
assert.deepEqual(calls.find((c) => c.args.join(' ').includes('wm set-user-rotation')).args, ['shell', 'wm', 'set-user-rotation', 'lock', '1']);
assert.deepEqual(calls.at(-1).args, ['shell', 'wm', 'set-fix-to-user-rotation', 'enabled']);
const shot = await service.screenshot({});
assert.equal(shot.width, 1080);
assert.equal(shot.height, 2400);
assert.ok(fs.existsSync(shot.path));
fs.unlinkSync(shot.path);
const shell = await service.runShell({ command: 'echo hi' });
assert.equal(shell.exitCode, 0);
assert.equal(shell.truncated, false);
assert.equal(shell.total, 0);
const png = await service.captureRawScreenshot('FAKE123');
assert.equal(png.width, 1080);

// list_devices on the real service still sees this machine's actual adb (none connected).
const state = await service.handleRpc('state', {});
assert.equal(state.devices.length, 0);
assert.equal(state.stream, null);
assert.equal(state.defaultDevice, undefined);

// --- observation feed (activity buffer + summaries) --------------------------
assert.equal(service.activityBuffer.length, 0);
service.recordActivity({ kind: 'tool', name: 'android_tap', agentId: 'session-a', ok: true, summary: summarizeAndroidTool('android_tap', { x: 10, y: 20 }) });
service.recordActivity({ kind: 'tool', name: 'android_get_ui_tree', agentId: 'session-a', ok: true, summary: summarizeAndroidTool('android_get_ui_tree', { returnedBytes: 1234, truncated: true }), detail: '<hierarchy/>' });
service.recordActivity({ kind: 'tool', name: 'android_screenshot', agentId: 'session-b', ok: false, summary: summarizeAndroidTool('android_screenshot', undefined, { message: '设备没有返回有效的 PNG' }) });
const feed = service.listActivity({ sinceSeq: 0, limit: 10 });
assert.equal(feed.events.length, 3);
assert.equal(feed.lastSeq, 3);
assert.equal(feed.truncatedHead, false);
assert.equal(feed.events[0].summary, '点击 (10, 20)');
assert.equal(feed.events[1].summary, '抓取 UI 树（1234 字节，已截断）');
assert.equal(feed.events[1].hasDetail, true);
assert.equal(feed.events[1].detail, undefined, 'list responses must not carry long-form detail');
assert.ok(feed.events[2].summary.startsWith('失败：'));
assert.equal(feed.events[2].ok, false);
// Session filtering keeps stream lifecycle events but hides other agents' tools.
service.recordActivity({ kind: 'stream', name: 'connect', ok: true, summary: '连接投屏：FAKE123' });
const filtered = service.listActivity({ sinceSeq: 0, sessionId: 'session-a', limit: 10 });
assert.deepEqual(filtered.events.map((entry) => entry.kind), ['tool', 'tool', 'stream']);
const feedDetail = service.activityDetail(2);
assert.equal(feedDetail.detail, '<hierarchy/>');
assert.throws(() => service.activityDetail(999), (error) => error.code === 'ACTIVITY_NOT_FOUND');
// Ring buffer keeps at most 300 entries and signals rotation to the client.
for (let i = 0; i < 320; i += 1) service.recordActivity({ kind: 'tool', name: 'android_tap', summary: 'x' });
assert.equal(service.activityBuffer.length, 300);
const capped = service.listActivity({ sinceSeq: 1, limit: 100 });
assert.equal(capped.truncatedHead, true, 'rotation past the last seen seq must ask the client to reset');
assert.equal(summarizeAndroidTool('android_unknown_thing', {}), 'unknown_thing');
assert.equal(shortToolName('android_tap'), 'tap');
assert.ok(buildActivityDetail('android_run_shell', { stdout: 'out', stderr: 'err' }).includes('stderr'));

// --- file transfer + compatibility toggles ------------------------------------
const pushSource = path.join(config.artifactDir, `push-src-${Date.now()}.txt`);
fs.writeFileSync(pushSource, 'hello');
const pushResult = await service.pushFile({ path: pushSource, device: 'FAKE123', baseDir: os.tmpdir() });
assert.equal(pushResult.pushed, true);
assert.equal(pushResult.remotePath, `/sdcard/Download/${path.basename(pushSource)}`);
assert.deepEqual(calls.at(-1).args, ['push', pushSource, pushResult.remotePath]);
assert.equal(pushResult.bytes, 5);
await assert.rejects(() => service.pushFile({ path: 'Z:/definitely/missing.bin', device: 'FAKE123' }), (error) => error.code === 'FILE_NOT_FOUND');

const pulled = await service.pullFile({ remotePath: '/sdcard/Download/hello.txt', device: 'FAKE123' });
assert.equal(pulled.pulled, true);
assert.equal(pulled.bytes, 5);
assert.ok(fs.existsSync(pulled.path));
assert.deepEqual(calls.at(-1).args, ['pull', '/sdcard/Download/hello.txt', pulled.path]);

const compat = await service.compatSet({ dark: 'yes', fontScale: 1.3, density: 480, device: 'FAKE123' });
assert.deepEqual(compat.applied, ['深色=yes', '字体缩放=1.3', '密度=480']);
assert.equal(compat.darkEffective, true, 'framework night mode must be verified after applying dark');
assert.equal(compat.darkStrategy, 'aosp', 'stock Android must win with the AOSP knob');
assert.ok(calls.some((c) => c.args[0] === 'shell' && c.args[1].includes('cmd uimode night') && c.args[1].includes('dark_mode_enable') && c.args[1].includes('ui_night_mode')), 'previous dark state must be read in one merged spawn before changing it');
assert.ok(calls.some((c) => c.args.join(' ') === 'shell settings put system font_scale 1.3'));
assert.ok(calls.some((c) => c.args.join(' ') === 'shell wm density 480'));
// A strategy that verifies must short-circuit the chain: writing vendor keys
// after the framework already switched would be a wasted spawn and a state
// change the user did not ask for.
assert.ok(!calls.some((c) => c.args.join(' ') === 'shell settings put system dark_mode_enable 1'), 'a working AOSP strategy must not touch vendor keys');
assert.ok(!calls.some((c) => c.args.join(' ') === 'shell settings put secure ui_night_mode 2'), 'a working AOSP strategy must not touch vendor keys');
await assert.rejects(() => service.compatSet({ device: 'FAKE123' }), (error) => error.code === 'INVALID_ARGUMENT');
const compatReset = await service.compatReset({ device: 'FAKE123' });
assert.equal(compatReset.changed, true);
assert.deepEqual(compatReset.restored, ['深色=no', '字体缩放=1.0', '密度=物理默认']);
assert.ok(calls.some((c) => c.args.join(' ') === 'shell wm density reset'));
assert.ok(calls.some((c) => c.args.join(' ') === 'shell settings put system dark_mode_enable 0'));
assert.ok(calls.some((c) => c.args.join(' ') === 'shell settings put secure ui_night_mode 1'));
const resetAgain = await service.compatReset({ device: 'FAKE123' });
assert.equal(resetAgain.changed, false);
assert.equal(summarizeAndroidTool('android_push_file', pushResult), `推送文件：${path.basename(pushSource)} → /sdcard/Download/${path.basename(pushSource)}`);
assert.equal(summarizeAndroidTool('android_compat_set', compat), '兼容设置：深色=yes，字体缩放=1.3，密度=480');
assert.equal(summarizeAndroidTool('android_compat_set', { applied: ['深色=yes'], darkEffective: false }), '兼容设置：深色=yes（深色可能未生效，见提示）');
assert.equal(summarizeAndroidTool('android_compat_reset', compatReset), '恢复兼容设置：深色=no，字体缩放=1.0，密度=物理默认');
assert.ok(buildActivityDetail('android_pull_file', pulled).includes('设备：/sdcard/Download/hello.txt'));

// --- dark-state read hardening ------------------------------------------------
// MIUI prints harmless stack traces to stderr for these calls. The merged read
// must parse stdout only and reduce each segment to one validated line, so a
// diagnostic can never leak into the restore command.
const stderrService = new AndroidDeviceService(ctx, config, logger);
stderrService.adb = {
  async selectDevice() { return { serial: 'FAKE123', state: 'device', online: true }; },
  async run(args) {
    const joined = args.join(' ');
    if (joined.includes('cmd uimode night; echo ==CSEP==')) {
      return {
        stdoutBuffer: Buffer.alloc(0),
        stdout: 'Night mode: no\n==CSEP==\n0\n==CSEP==\n1\n',
        // Diagnostic noise that must not end up in a restored value.
        stderr: 'java.lang.IllegalStateException: ThemeCompatibility\n\tat miui.os.Build.<clinit>',
        exitCode: 0,
      };
    }
    return { stdoutBuffer: Buffer.alloc(0), stdout: '', stderr: '', exitCode: 0 };
  },
};
await stderrService.compatSet({ dark: 'yes', device: 'FAKE1' });
const stderrHistory = stderrService.compatHistory.get('FAKE123');
assert.equal(stderrHistory.dark.miuiDark, '0', 'stderr must not corrupt the recorded dark value');
assert.equal(stderrHistory.dark.uiNightMode, '1');
const stderrCalls = [];
const originalRun = stderrService.adb.run.bind(stderrService.adb);
stderrService.adb.run = async (args, options) => { stderrCalls.push(args.join(' ')); return originalRun(args, options); };
const stderrReset = await stderrService.compatReset({ device: 'FAKE1' });
assert.equal(stderrReset.changed, true);
assert.ok(stderrCalls.every((call) => !call.includes('IllegalStateException')), 'stderr noise must never reach a shell command');
assert.ok(stderrCalls.some((call) => call === 'shell settings put system dark_mode_enable 0'));

// An unparseable original value is left untouched instead of being deleted.
const unknownService = new AndroidDeviceService(ctx, config, logger);
unknownService.adb = {
  async selectDevice() { return { serial: 'FAKE123', state: 'device', online: true }; },
  async run(args) {
    const joined = args.join(' ');
    if (joined.includes('cmd uimode night; echo ==CSEP==')) {
      return { stdoutBuffer: Buffer.alloc(0), stdout: 'Night mode: no\n==CSEP==\ngarbage\n==CSEP==\nnull', stderr: '', exitCode: 0 };
    }
    return { stdoutBuffer: Buffer.alloc(0), stdout: '', stderr: '', exitCode: 0 };
  },
};
await unknownService.compatSet({ dark: 'yes', device: 'FAKE2' });
const unknownHistory = unknownService.compatHistory.get('FAKE123');
assert.equal(unknownHistory.dark.miuiDark, undefined, 'unparseable values stay unknown');
assert.equal(unknownHistory.dark.uiNightMode, 'null', '"null" means the key was absent');
const unknownCalls = [];
const unknownRun = unknownService.adb.run.bind(unknownService.adb);
unknownService.adb.run = async (args, options) => { unknownCalls.push(args.join(' ')); return unknownRun(args, options); };
await unknownService.compatReset({ device: 'FAKE2' });
assert.ok(!unknownCalls.some((call) => call.includes('dark_mode_enable')), 'an unknown value must not be deleted or rewritten');
assert.ok(unknownCalls.some((call) => call === 'shell settings delete secure ui_night_mode'));

// --- auto compatibility (ROM profile + strategy negotiation) -----------------
function makeFakeService(handler) {
  const fakeCalls = [];
  const fakeService = new AndroidDeviceService(ctx, config, logger);
  fakeService.adb = {
    async selectDevice() { return { serial: 'FAKE123', state: 'device', online: true }; },
    async run(args) {
      const joined = args.join(' ');
      fakeCalls.push(joined);
      const out = handler(joined);
      if (!out) return { stdoutBuffer: Buffer.alloc(0), stdout: '', stderr: '', exitCode: 0, signal: null };
      const stdout = out.stdout || '';
      const stderr = out.stderr || '';
      return {
        stdoutBuffer: Buffer.from(stdout),
        stdout,
        stderr,
        exitCode: out.exitCode === undefined ? 0 : out.exitCode,
        signal: null,
      };
    },
  };
  return { fakeService, fakeCalls };
}

// Pure profile parsing covers every vendor family without a device.
assert.deepEqual(
  (({ romLabel, family, prefersVendorDarkKeys }) => ({ romLabel, family, prefersVendorDarkKeys }))(parseRomProfile({ miui: 'V12.5' })),
  { romLabel: 'MIUI V12.5', family: 'miui', prefersVendorDarkKeys: true },
);
assert.equal(parseRomProfile({ hyperos: '1.0.4' }).romLabel, 'HyperOS 1.0.4');
assert.equal(parseRomProfile({ hyperos: '1.0.4' }).prefersVendorDarkKeys, true);
assert.equal(parseRomProfile({ emui: '10.1.0' }).romLabel, 'EMUI 10.1.0');
assert.equal(parseRomProfile({ emui: '10.1.0' }).prefersVendorDarkKeys, false);
assert.equal(parseRomProfile({ oplus: '12.1' }).family, 'coloros');
assert.equal(parseRomProfile({ vivo: '3.0' }).family, 'originos');
assert.equal(parseRomProfile({ oneui: '5.1' }).family, 'oneui');
assert.equal(parseRomProfile({ manufacturer: 'samsung' }).romLabel, 'samsung AOSP');
assert.equal(parseRomProfile({}).family, 'aosp');

// deviceInfo learns the ROM in the same spawn as the rest of the identity.
const { fakeService: infoService } = makeFakeService((joined) => {
  if (!joined.includes('getprop ro.product.model; echo ==DSEP==')) return null;
  const segments = [
    'MIX 2S', '10', '29', 'arm64-v8a',
    'Physical size: 1080x2160', 'Physical density: 440',
    'Xiaomi', 'Xiaomi', 'V12.5', '', '', '', '', '',
  ];
  return { stdout: segments.join('\n==DSEP==\n') };
});
const romInfo = await infoService.deviceInfo({ device: 'FAKE123' });
assert.equal(romInfo.rom, 'MIUI V12.5', 'device info must expose the detected ROM');
assert.equal(romInfo.manufacturer, 'Xiaomi');
assert.equal(romInfo.apiLevel, '29');

// MIUI profile: its own keys lead the chain and win on the first strategy.
const miuiState = { dark: false };
const { fakeService: miuiService, fakeCalls: miuiCalls } = makeFakeService((joined) => {
  if (joined === 'shell settings put system dark_mode_enable 1') { miuiState.dark = true; return null; }
  if (joined === 'shell settings put system dark_mode_enable 0') { miuiState.dark = false; return null; }
  if (joined === 'shell settings put secure ui_night_mode 2') { miuiState.dark = true; return null; }
  if (joined === 'shell settings put secure ui_night_mode 1') { miuiState.dark = false; return null; }
  if (joined === 'shell dumpsys uimode') {
    return { stdout: `  mNightMode=${miuiState.dark ? 2 : 1} (${miuiState.dark ? 'yes' : 'no'})  mNightModeLocked=true` };
  }
  if (joined.includes('cmd uimode night; echo ==CSEP==')) {
    return { stdout: 'Night mode: no\n==CSEP==\n0\n==CSEP==\n1' };
  }
  return null;
});
miuiService.romCache.set('FAKE123', parseRomProfile({ miui: 'V12.5' }));
const miuiCompat = await miuiService.compatSet({ dark: 'yes', device: 'FAKE123' });
assert.equal(miuiCompat.darkEffective, true);
assert.equal(miuiCompat.darkStrategy, 'vendor-keys', 'MIUI must try its own keys first');
assert.ok(!miuiCalls.some((call) => call === 'shell cmd uimode night yes'), 'a MIUI profile must not waste a spawn on the AOSP knob first');
assert.ok(!miuiCompat.hint.includes('厂商皮肤服务'), 'a verified switch needs no caveat');

// A device where no strategy moves the framework: honest report, one-time probe.
const { fakeService: deadService, fakeCalls: deadCalls } = makeFakeService((joined) => {
  if (joined === 'shell dumpsys uimode') return { stdout: '  mNightMode=1 (no)  mNightModeLocked=true' };
  if (joined.includes('cmd uimode night; echo ==CSEP==')) {
    return { stdout: 'Night mode: no\n==CSEP==\n0\n==CSEP==\n1' };
  }
  return null;
});
deadService.romCache.set('FAKE123', parseRomProfile({ miui: 'V12.5' }));
const deadCompat = await deadService.compatSet({ dark: 'yes', device: 'FAKE123' });
assert.equal(deadCompat.darkEffective, false);
assert.equal(deadCompat.darkStrategy, undefined);
assert.ok(deadCompat.hint.includes('MIUI V12.5'), 'the caveat must name the detected ROM');
assert.ok(deadCompat.hint.includes('厂商皮肤服务'), 'MIUI keeps the skin-service explanation');
const deadCallsBefore = deadCalls.length;
const deadAgain = await deadService.compatSet({ dark: 'yes', device: 'FAKE123' });
assert.equal(deadCalls.length, deadCallsBefore, 'an unavailable capability must not be re-probed on every call');
assert.equal(deadAgain.darkEffective, false, 'the honest negative answer must persist');

// Foreground detection prefers the cheap window dump and falls back to
// `dumpsys activity` only when the window dump gives no usable focus.
const { fakeService: focusService, fakeCalls: focusCalls } = makeFakeService((joined) => {
  if (joined === 'shell dumpsys window | grep -m1 mCurrentFocus') return { stdout: '  mCurrentFocus=null\n' };
  if (joined === 'shell dumpsys activity activities | grep -m1 -E "mResumedActivity|topResumedActivity|mFocusedApp"') {
    return {
      stdout: [
        '  mResumedActivity: ActivityRecord{123 u0 com.android.settings/.Settings t42}',
        '  topResumedActivity=ActivityRecord{456 u0 com.example.app/.MainActivity t43}',
      ].join('\n'),
    };
  }
  return null;
});
const focusResult = await focusService.currentFocus({ device: 'FAKE123' });
assert.equal(focusResult.focus, 'com.android.settings/.Settings');
assert.equal(focusCalls.length, 2, 'fallback should run only when the window dump has no focus');
const { fakeService: fastFocusService, fakeCalls: fastFocusCalls } = makeFakeService((joined) => {
  if (joined === 'shell dumpsys window | grep -m1 mCurrentFocus') {
    return { stdout: '  mCurrentFocus=Window{1 u0 com.example.app/com.example.app.MainActivity}\n' };
  }
  return null;
});
const fastFocus = await fastFocusService.currentFocus({ device: 'FAKE123' });
assert.equal(fastFocus.focus, 'com.example.app/com.example.app.MainActivity');
assert.equal(fastFocusCalls.length, 1, 'window dump fast path must use one adb spawn');

// Rotation falls through to `cmd window` on builds without the `wm` subcommand.
const { fakeService: rotateService, fakeCalls: rotateCalls } = makeFakeService((joined) => {
  if (joined === 'shell settings get system user_rotation') return { stdout: '0\n' };
  if (joined === 'shell wm set-user-rotation lock 1') return { stderr: 'Error: Unknown command' };
  if (joined === 'shell wm user-rotation lock 1') return { stderr: 'Error: Unknown command' };
  if (joined === 'shell cmd window user-rotation lock 1') return { stdout: '' };
  return null;
});
const rotatedViaCmd = await rotateService.rotate({ device: 'FAKE123' });
assert.equal(rotatedViaCmd.method, 'adb-cmd-window-rotation');
assert.equal(rotatedViaCmd.rotation, 1);
assert.ok(rotateCalls.includes('shell cmd window user-rotation lock 1'));

fs.unlinkSync(pushSource);
fs.unlinkSync(pulled.path);
fs.rmSync(fakeAdbDir, { recursive: true, force: true });

console.log('All core tests passed.');
