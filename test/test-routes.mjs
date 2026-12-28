import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn as nodeSpawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { apply, Config } from '../index.js';

const ctx = {
  logger: { info() {}, warn() {}, error() {} },
  effect(fn) { this.cleanup = fn(); },
  on() { return () => {}; },
  tools: { register() { return () => {}; } },
  webServer: {
    register(route) { this.routes.push(route); return () => {}; },
    registerUpgrade(route) { this.upgrades.push(route); return () => {}; },
    routes: [], upgrades: [],
  },
  subprocess: {
    async resolveExecutable(command) {
      if (path.isAbsolute(command) && fs.existsSync(command)) return command;
      const found = execFileSync('where.exe', [command], { encoding: 'utf8' }).split(/\r?\n/).find(Boolean);
      if (!found) throw new Error(`not found: ${command}`);
      return found.trim();
    },
    spawn(spec) {
      const child = nodeSpawn(spec.argv[0], spec.argv.slice(1), { cwd: spec.cwd, stdio: 'pipe', windowsHide: true });
      const done = new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('close', (exitCode, signal) => resolve({ exitCode, signal }));
      });
      return {
        stdin: child.stdin, stdout: child.stdout, stderr: child.stderr, done,
        terminate() { try { child.kill(); } catch { /* ignore */ } },
        async waitForExit() { await done.catch(() => {}); return true; },
      };
    },
  },
  get() { return undefined; },
};

const config = Config.parse({
  adbPath: 'adb',
  artifactDir: path.join(os.tmpdir(), 'dsh-android-device-route-test'),
});
fs.mkdirSync(config.artifactDir, { recursive: true });
const fixturePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5]);
fs.writeFileSync(path.join(config.artifactDir, 'screenshot-fixture.png'), fixturePng);
apply(ctx, config);

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const exact = ctx.webServer.routes.find((r) => r.kind === 'exact' && r.path === url.pathname);
    let best;
    for (const route of ctx.webServer.routes) {
      if (route.kind !== 'prefix') continue;
      if (url.pathname !== route.path && !url.pathname.startsWith(`${route.path}/`)) continue;
      if (!best || route.path.length > best.path.length) best = route;
    }
    const route = exact || best;
    if (!route) {
      res.statusCode = 404;
      res.end('no route');
      return;
    }
    await route.handler(req, res);
  } catch (error) {
    res.statusCode = 500;
    res.end(String(error));
  }
});
server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://localhost');
  const upgrade = ctx.webServer.upgrades.find((r) => r.path === url.pathname);
  if (upgrade) upgrade.handler(req, socket, head);
  else socket.destroy();
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;

async function request(method, pathname, body, headers = {}) {
  const response = await fetch(base + pathname, {
    method, headers: { ...headers }, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)),
  });
  const text = await response.text();
  let json;
  try { json = JSON.parse(text); } catch { json = undefined; }
  return { status: response.status, text, json, headers: response.headers };
}

let res = await request('POST', '/api/android-device/rpc', { action: 'list_devices', params: {} }, { 'Content-Type': 'application/json' });
assert.equal(res.status, 200);
assert.equal(res.json.ok, true);
assert.ok(Array.isArray(res.json.value.devices));
console.log('HTTP RPC list_devices OK; onlineCount=', res.json.value.onlineCount, 'adbSource=', res.json.value.adbSource);

if (res.json.value.onlineCount === 0) {
  res = await request('POST', '/api/android-device/rpc', { action: 'device_info', params: { device: 'nope' } }, { 'Content-Type': 'application/json' });
  assert.equal(res.status, 409);
  assert.equal(res.json.error.code, 'DEVICE_NOT_FOUND');
  res = await request('POST', '/api/android-device/rpc', { action: 'current_focus', params: {} }, { 'Content-Type': 'application/json' });
  assert.equal(res.status, 409);
  assert.equal(res.json.error.code, 'NO_DEVICE');
}

// The observation feed works without a connected device or stream.
res = await request('POST', '/api/android-device/rpc', { action: 'activity', params: {} }, { 'Content-Type': 'application/json' });
assert.equal(res.status, 200);
assert.equal(res.json.ok, true);
assert.ok(Array.isArray(res.json.value.events));

// Panel-only operation RPCs were removed together with the manual controls.
for (const removedAction of ['press_key', 'adjust_volume', 'rotate', 'screenshot', 'launch_app', 'input_text', 'tap_normalized', 'swipe_normalized']) {
  res = await request('POST', '/api/android-device/rpc', { action: removedAction, params: {} }, { 'Content-Type': 'application/json' });
  assert.equal(res.status, 400, `${removedAction} must be UNKNOWN_ACTION now`);
  assert.equal(res.json.error.code, 'UNKNOWN_ACTION');
}

res = await request('POST', '/api/android-device/rpc', { action: 'does_not_exist', params: {} }, { 'Content-Type': 'application/json' });
assert.equal(res.status, 400);
assert.equal(res.json.ok, false);
assert.equal(res.json.error.code, 'UNKNOWN_ACTION');

res = await request('POST', '/api/android-device/rpc', '{bad json', { 'Content-Type': 'application/json' });
assert.equal(res.status, 400);
assert.equal(res.json.error.code, 'INVALID_ARGUMENT');

res = await request('GET', '/api/android-device/rpc');
assert.equal(res.status, 405);

// The panel APK-upload route is gone; AI installs go through android_install_apk.
res = await request('POST', '/api/android-device/install-apk?filename=x.apk', Buffer.from('x'));
assert.equal(res.status, 404);

res = await request('GET', '/api/android-device/artifact/../cordis.patch.yml');
assert.equal(res.status, 404);
res = await request('GET', '/api/android-device/artifact/nope.png');
assert.equal(res.status, 404);
const artifact = await fetch(`${base}/api/android-device/artifact/screenshot-fixture.png`);
assert.equal(artifact.status, 200);
assert.equal(artifact.headers.get('content-type'), 'image/png');
assert.deepEqual(Buffer.from(await artifact.arrayBuffer()), fixturePng);
console.log('Artifact prefix route serves a real screenshot file');

const upgradeStatus = await new Promise((resolve, reject) => {
  const req = http.request({
    host: '127.0.0.1', port, path: '/api/android-device/stream?streamId=missing',
    headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==' },
  });
  req.on('upgrade', (response, socket) => { socket.destroy(); resolve('upgraded'); });
  req.on('response', (response) => { response.resume(); resolve(response.statusCode); });
  req.on('error', reject);
  req.end();
});
assert.equal(upgradeStatus, 404);
console.log('Upgrade route rejects unknown stream with 404');

await new Promise((resolve) => server.close(resolve));
if (typeof ctx.cleanup === 'function') await ctx.cleanup();
console.log('All HTTP route integration tests passed.');
