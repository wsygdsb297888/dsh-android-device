import { randomBytes, randomInt } from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { AndroidDeviceError, serializeError, toAndroidError } from './errors.js';
import { encodeImage, encodePacket, encodeSession, encodeStats, encodeStreamError } from './protocol.js';
import { abortError, clamp, sleep } from './util.js';

const SCRCPY_SERVER_VERSION = '4.1'; // Stream header version of the bundled QtScrcpy 4.2.1 server.
const SCRCPY_REMOTE_PATH = '/data/local/tmp/dsh-scrcpy-server.jar';
const GOP_CACHE_LIMIT = 12 * 1024 * 1024;
// A newly attached viewer may receive a small cached GOP to show a picture
// immediately. Never replay a multi-megabyte GOP synchronously: it would make
// the viewer fall behind by seconds and can trip the WebSocket backpressure
// guard. In that case send session/config and ask the encoder for a fresh IDR.
const GOP_SNAPSHOT_BYTE_LIMIT = 2 * 1024 * 1024;
const GOP_SNAPSHOT_FRAME_LIMIT = 180;
const WS_BACKPRESSURE_LIMIT = 8 * 1024 * 1024;
const POINTER_ID_FINGER = 0xfffffffffffffffen;

function signalError(signal, fallbackCode = 'ABORTED', fallbackMessage = '操作已取消') {
  if (signal?.reason instanceof AndroidDeviceError) return signal.reason;
  if (signal?.reason instanceof Error && signal.reason.name === 'AbortError') return abortError();
  if (signal?.reason instanceof Error) return signal.reason;
  return new AndroidDeviceError(fallbackCode, fallbackMessage);
}

function isStoppingState(state) {
  return state === 'stopping' || state === 'stopped' || state === 'error';
}

/** Shared subscriber, stats, cache, and lifecycle mechanics for both transports. */
class BaseStream extends EventEmitter {
  constructor(manager, device, transport) {
    super();
    this.manager = manager;
    this.service = manager.service;
    this.config = manager.service.config;
    this.logger = manager.service.logger;
    this.id = `stream-${randomBytes(8).toString('hex')}`;
    this.device = device;
    this.transport = transport;
    this.state = 'starting';
    this.width = 0;
    this.height = 0;
    this.deviceName = '';
    this.subscribers = new Set();
    this.latestSession = null;
    this.lastConfig = null;
    this.gop = [];
    this.gopBytes = 0;
    this.cacheBroken = false;
    this.latestImage = null;
    this.startedAt = 0;
    this.windowStartedAt = 0;
    this.windowFrames = 0;
    this.windowBytes = 0;
    this.totalFrames = 0;
    this.statsTimer = null;
    this.stopPromise = null;
    this.cleanupDone = false;
    this.lifecycle = new AbortController();
    this.fallbackReason = undefined;
    this.lastError = undefined;
  }

  markStreaming() {
    this.state = 'streaming';
    this.startedAt = Date.now();
    this.windowStartedAt = Date.now();
    this.windowFrames = 0;
    this.windowBytes = 0;
    this.totalFrames = 0;
    this.statsTimer = setInterval(() => this.#emitStats(), 1000);
    this.statsTimer.unref?.();
  }

  attach(ws) {
    if (this.state !== 'streaming') {
      ws.sendBinary(encodeStreamError(new AndroidDeviceError('STREAM_NOT_READY', '投屏尚未就绪')));
      ws.close(4000, 'not ready');
      return;
    }
    this.subscribers.add(ws);
    ws.onClose = () => {
      this.subscribers.delete(ws);
      this.releasePointer?.();
    };
    if (this.transport === 'scrcpy') {
      ws.onMessage = (opcode, payload) => this.handleClientControl(opcode, payload);
    }
    const replay = this.transport === 'scrcpy' && this.#canReplayGop();
    this.#sendSnapshot(ws, replay);
    if (this.transport === 'scrcpy' && this.lastConfig && !replay) {
      // No small cached GOP is available. Drop any partial GOP accumulated
      // mid-stream and ask the server for a fresh IDR so the viewer does not
      // stare at undecodable P-frames or stale frames.
      this.gop = [];
      this.gopBytes = 0;
      this.cacheBroken = true;
      try { this.requestKeyframe(); } catch { /* the stream may still be starting */ }
    }
  }

  #canReplayGop() {
    return this.gop.length > 0
      && this.gop.length <= GOP_SNAPSHOT_FRAME_LIMIT
      && this.gopBytes <= GOP_SNAPSHOT_BYTE_LIMIT;
  }

  #sendSnapshot(ws, replay) {
    if (this.latestSession) ws.sendBinary(this.latestSession);
    if (this.lastConfig) {
      ws.sendBinary(encodePacket({ ...this.lastConfig, hostTs: Date.now() }));
    }
    if (replay) {
      for (let index = 0; index < this.gop.length; index += 1) {
        const record = this.gop[index];
        ws.sendBinary(encodePacket({
          ...record,
          hostTs: Date.now(),
          replay: true,
          replayPresent: index === this.gop.length - 1,
        }));
      }
    }
    if (this.latestImage) {
      ws.sendBinary(encodeImage({ ...this.latestImage, hostTs: Date.now() }));
    }
  }

  _broadcast(payload) {
    // Iterate the Set directly (no per-frame array copy). Deleting the current
    // entry while iterating is well-defined for Set.
    for (const ws of this.subscribers) {
      if (ws.closed) {
        this.subscribers.delete(ws);
        continue;
      }
      if (ws.bufferedAmount > WS_BACKPRESSURE_LIMIT) {
        this.subscribers.delete(ws);
        ws.close(1013, 'backpressure');
        continue;
      }
      ws.sendBinary(payload);
    }
  }

  _emitSession(width, height, clientResized = false, transport = this.transport) {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      throw new AndroidDeviceError('STREAM_PROTOCOL_ERROR', `无效的视频尺寸：${width}x${height}`);
    }
    const changed = width !== this.width || height !== this.height;
    this.width = width;
    this.height = height;
    this.latestSession = encodeSession({ transport, width, height, clientResized });
    this.lastConfig = null;
    this.gop = [];
    this.gopBytes = 0;
    this.cacheBroken = false;
    this.livePointerDown = false;
    if (this.subscribers.size > 0) this._broadcast(this.latestSession);
    if (changed) this.emit('size', { width, height });
  }

  _emitPacket({ pts, key, config, data }) {
    // Only copy the frame bytes when someone actually needs an owned Buffer:
    // a config packet kept for later attaches, or a live frame while viewers
    // are connected (cache + broadcast). An unviewed stream does zero copies
    // and zero protocol encoding per frame.
    const hasViewers = this.subscribers.size > 0;
    const keep = hasViewers || Boolean(config);
    const record = {
      pts: Number.isFinite(pts) ? pts : 0,
      key: Boolean(key),
      config: Boolean(config),
      data: keep ? Buffer.from(data) : null,
      hostTs: Date.now(),
    };
    const bytes = data.length;
    if (record.config) {
      this.lastConfig = record;
    } else {
      this.windowFrames += 1;
      this.totalFrames += 1;
      this.windowBytes += bytes;
      if (record.key) {
        this.gop = [];
        this.gopBytes = 0;
        this.cacheBroken = false;
      }
      // With no viewer attached the cached GOP serves no purpose (the next
      // attach replays it or asks for a fresh keyframe) yet still costs the
      // server the memory of every encoded frame up to the 12 MB limit.
      // Skip accumulation so a long unviewed stream cannot grow the cache.
      if (hasViewers && !this.cacheBroken) {
        this.gop.push(record);
        this.gopBytes += bytes;
        if (this.gopBytes > GOP_CACHE_LIMIT) {
          // A cache that starts in the middle of a GOP cannot be decoded.
          // Keep it empty until the next keyframe rather than send garbage.
          this.gop = [];
          this.gopBytes = 0;
          this.cacheBroken = true;
        }
      }
    }
    if (hasViewers) this._broadcast(encodePacket(record));
  }

  _emitImage({ width, height, data }) {
    const imageBytes = Buffer.isBuffer(data) ? data : Buffer.from(data);
    if (!this.latestImage || this.latestImage.width !== width || this.latestImage.height !== height) {
      this.width = width;
      this.height = height;
      this.latestSession = encodeSession({ transport: 'screencap', width, height });
      if (this.subscribers.size > 0) this._broadcast(this.latestSession);
    }
    this.latestImage = {
      width,
      height,
      data: imageBytes,
      pts: Date.now() * 1000,
    };
    this.windowFrames += 1;
    this.totalFrames += 1;
    this.windowBytes += imageBytes.length;
    if (this.subscribers.size > 0) this._broadcast(encodeImage({ ...this.latestImage, hostTs: Date.now() }));
  }

  #emitStats() {
    const now = Date.now();
    const seconds = Math.max(0.1, (now - this.windowStartedAt) / 1000);
    const stats = {
      fps: Math.round((this.windowFrames / seconds) * 10) / 10,
      bytesPerSec: Math.round(this.windowBytes / seconds),
      totalFrames: this.totalFrames,
      width: this.width,
      height: this.height,
      transport: this.transport,
      subscribers: this.subscribers.size,
      state: this.state,
      ...(this.fallbackReason ? { fallbackReason: this.fallbackReason } : {}),
    };
    this.windowFrames = 0;
    this.windowBytes = 0;
    this.windowStartedAt = now;
    if (this.subscribers.size > 0) this._broadcast(encodeStats(stats));
  }

  _stopStats() {
    if (this.statsTimer) clearInterval(this.statsTimer);
    this.statsTimer = null;
  }

  _fail(error) {
    if (isStoppingState(this.state)) return;
    const androidError = toAndroidError(error);
    this.lastError = serializeError(androidError);
    this.logger?.warn?.(`[dsh-android-device] stream failed ${this.id}: ${androidError.code}: ${androidError.message}`);
    this.state = 'error';
    this._stopStats();
    if (this.subscribers.size > 0) this._broadcast(encodeStreamError(androidError));
    this.stopPromise = this._shutdown(4000, 'stream error').then(() => {
      this.manager._ended(this, androidError);
    });
  }

  async stop(reason = 'stopped') {
    if (this.stopPromise) return this.stopPromise;
    this.state = 'stopping';
    this._stopStats();
    this.stopPromise = this._shutdown(1000, reason).then(() => {
      this.state = 'stopped';
      this.manager._ended(this, null);
    });
    return this.stopPromise;
  }

  async _shutdown(code, reason) {
    if (!this.lifecycle.signal.aborted) {
      this.lifecycle.abort(new AndroidDeviceError('STREAM_STOPPED', '投屏已停止'));
    }
    for (const ws of [...this.subscribers]) {
      ws.close(code, reason);
    }
    this.subscribers.clear();
    await this._cleanup();
  }

  async _cleanup() {
    if (this.cleanupDone) return;
    this.cleanupDone = true;
  }

  requestKeyframe() { /* transports without a control channel may ignore */ }
  async tapNormalized() {
    throw new AndroidDeviceError('CONTROL_UNAVAILABLE', '当前投屏通道不支持触控');
  }
  async swipeNormalized() {
    throw new AndroidDeviceError('CONTROL_UNAVAILABLE', '当前投屏通道不支持滑动');
  }
  injectText() {
    return false;
  }
  rotateDevice() {
    return false;
  }
  releasePointer() { /* transports with live touch may override */ }
}

/** Real-time H.264 mirror using the bundled scrcpy-server 4.1 protocol. */
export class ScrcpyStream extends BaseStream {
  constructor(manager, device, overrides = {}) {
    super(manager, device, 'scrcpy');
    this.maxFps = overrides.maxFps === undefined ? this.config.maxFps : overrides.maxFps;
    this.tcpServer = null;
    this.videoSocket = null;
    this.controlSocket = null;
    this.proc = null;
    this.reverseName = null;
    this.serverPath = null;
    this.stderrTail = '';
    this.stdoutTail = '';
    this.parserBuffer = Buffer.alloc(0);
    /** Coalescing queue for #feed; emptied into parserBuffer by #drainPending. */
    this.pendingChunks = [];
    this.pendingBytes = 0;
  }

  async start(externalSignal) {
    const timeoutMs = this.config.streamStartupTimeoutMs ?? 12000;
    const timeoutCtl = new AbortController();
    const timer = setTimeout(() => {
      timeoutCtl.abort(new AndroidDeviceError('STREAM_START_TIMEOUT', `投屏启动超时（${timeoutMs} ms）`, {
        hint: '确认手机已解锁并允许 USB 调试；可尝试断开重连或改用兼容截图模式。',
      }));
    }, timeoutMs);
    const failureCtl = new AbortController();
    const signal = AbortSignal.any([
      this.lifecycle.signal,
      timeoutCtl.signal,
      failureCtl.signal,
      ...(externalSignal ? [externalSignal] : []),
    ]);
    try {
      await this.#startInner(signal, failureCtl, timeoutCtl);
    } catch (error) {
      const reason = signal.aborted ? signalError(signal) : error;
      const normalized = reason instanceof AndroidDeviceError
        ? reason
        : toAndroidError(reason);
      this.state = 'error';
      this.lastError = serializeError(normalized);
      await this._cleanup();
      throw normalized;
    } finally {
      clearTimeout(timer);
    }
  }

  async #startInner(signal, failureCtl, timeoutCtl) {
    const serial = this.device.serial;
    this.serverPath = await this.manager.findScrcpyServer();
    const push = await this.service.adb.run(['push', this.serverPath, SCRCPY_REMOTE_PATH], {
      serial,
      signal,
      timeoutMs: Math.max(20000, this.config.commandTimeoutMs),
    });
    if (push.exitCode !== 0) {
      throw new AndroidDeviceError('SCRCPY_PUSH_FAILED', '无法把 scrcpy-server 推送到手机', {
        hint: push.stderr || '检查手机存储空间和 USB 连接状态。',
        details: { exitCode: push.exitCode, stderr: push.stderr },
      });
    }

    const scid = randomInt(1, 0x7fffffff);
    const scidHex = scid.toString(16).padStart(8, '0');
    const abstract = `scrcpy_${scidHex}`;
    this.reverseName = abstract;

    /** @type {net.Socket[]} */
    const queued = [];
    /** @type {{resolve: Function, reject: Function, onAbort: Function}[]} */
    const waiters = [];
    this.tcpServer = net.createServer((socket) => {
      socket.setNoDelay(true);
      const waiter = waiters.shift();
      if (waiter) waiter.resolve(socket);
      else queued.push(socket);
    });
    await new Promise((resolve, reject) => {
      const onError = (error) => reject(new AndroidDeviceError('STREAM_LISTEN_FAILED', `本机投屏端口监听失败：${error.message}`, { cause: error }));
      this.tcpServer.once('error', onError);
      this.tcpServer.listen(0, '127.0.0.1', () => {
        this.tcpServer.off('error', onError);
        resolve();
      });
    });
    const address = this.tcpServer.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const nextSocket = () => new Promise((resolve, reject) => {
      if (queued.length > 0) {
        resolve(queued.shift());
        return;
      }
      if (signal.aborted) {
        reject(signalError(signal));
        return;
      }
      const entry = {
        resolve: (socket) => {
          signal.removeEventListener('abort', entry.onAbort);
          resolve(socket);
        },
        reject,
        onAbort: () => {
          const index = waiters.indexOf(entry);
          if (index >= 0) waiters.splice(index, 1);
          reject(signalError(signal));
        },
      };
      waiters.push(entry);
      signal.addEventListener('abort', entry.onAbort, { once: true });
    });

    const reverse = await this.service.adb.run(['reverse', `localabstract:${abstract}`, `tcp:${port}`], {
      serial,
      signal,
      timeoutMs: Math.max(5000, Math.min(this.config.commandTimeoutMs, 12000)),
    });
    if (reverse.exitCode !== 0) {
      throw new AndroidDeviceError('STREAM_TUNNEL_FAILED', '无法建立 adb reverse 投屏隧道', {
        hint: reverse.stderr || '尝试重插 USB、重新授权调试，或确认手机没有禁用 adb reverse。',
        details: { exitCode: reverse.exitCode, stderr: reverse.stderr },
      });
    }

    const serverArgs = [
      'shell',
      `CLASSPATH=${SCRCPY_REMOTE_PATH}`,
      'app_process',
      '/',
      'com.genymobile.scrcpy.Server',
      SCRCPY_SERVER_VERSION,
      `scid=${scidHex}`,
      'log_level=warn',
      `video_bit_rate=${this.config.bitrate}`,
    ];
    // 0 matches QtScrcpy's MaxFps=0 / no resolution cap: omit the option so
    // scrcpy uses the device display's native size and refresh rate.
    if (this.config.maxSize > 0) serverArgs.push(`max_size=${this.config.maxSize}`);
    if (this.maxFps > 0) serverArgs.push(`max_fps=${this.maxFps}`);
    serverArgs.push('audio=false', 'control=true', 'stay_awake=true');
    this.proc = await this.service.adb.spawn(serverArgs, { serial });
    const appendTail = (which) => (chunk) => {
      const key = which === 'stdout' ? 'stdoutTail' : 'stderrTail';
      const next = (this[key] + chunk.toString('utf8')).slice(-8000);
      this[key] = next;
    };
    this.proc.stdout?.on('data', appendTail('stdout'));
    this.proc.stderr?.on('data', appendTail('stderr'));
    this.proc.done.then((outcome) => {
      const message = `scrcpy-server 已退出（code=${outcome.exitCode}, signal=${outcome.signal ?? 'none'}）${this.stderrTail ? `：${this.stderrTail.slice(-900)}` : ''}`;
      const failure = new AndroidDeviceError('STREAM_SERVER_EXITED', message, {
        hint: '手机可能锁屏、服务端不兼容或 USB 连接中断。',
      });
      if (this.state === 'starting') {
        failureCtl.abort(failure);
      } else if (!isStoppingState(this.state)) {
        this._fail(failure);
      }
    }).catch((error) => {
      if (this.state === 'starting') failureCtl.abort(error);
      else if (!isStoppingState(this.state)) this._fail(error);
    });

    const videoSocket = await nextSocket();
    const controlSocket = await nextSocket();
    this.videoSocket = videoSocket;
    this.controlSocket = controlSocket;
    controlSocket.on('data', () => { /* device->host messages are not used in v1 */ });
    controlSocket.on('error', () => {
      if (!isStoppingState(this.state)) this._fail(new AndroidDeviceError('STREAM_CONTROL_CLOSED', '投屏控制通道已断开'));
    });
    controlSocket.on('close', () => {
      if (!isStoppingState(this.state)) this._fail(new AndroidDeviceError('STREAM_CONTROL_CLOSED', '投屏控制通道已关闭'));
    });

    const initial = await readExactly(videoSocket, 80, signal);
    if (signal.aborted) throw signalError(signal);
    videoSocket.pause();
    const head = initial.head;
    this.deviceName = head.subarray(0, 64).toString('utf8').replace(/\0.*$/s, '').trim();
    const codec = head.subarray(64, 68).toString('ascii');
    if (codec !== 'h264') {
      throw new AndroidDeviceError('STREAM_UNSUPPORTED_CODEC', `不支持的投屏编码：${codec}`, {
        hint: '当前面板的 WebCodecs 解码链路只支持 H.264，请确认 scrcpy-server 版本与设备编码器。',
      });
    }
    if ((head[68] & 0x80) === 0) {
      throw new AndroidDeviceError('STREAM_PROTOCOL_ERROR', 'scrcpy 初始视频会话头格式不符');
    }
    const width = head.readUInt32BE(72);
    const height = head.readUInt32BE(76);
    this._emitSession(width, height, Boolean(head[71] & 0x01));
    this.markStreaming();

    videoSocket.on('data', (chunk) => this.#feed(chunk));
    videoSocket.on('error', (error) => this._fail(new AndroidDeviceError('STREAM_VIDEO_ERROR', `视频流读取失败：${error.message}`, { cause: error })));
    videoSocket.on('close', () => {
      if (!isStoppingState(this.state)) this._fail(new AndroidDeviceError('STREAM_VIDEO_CLOSED', '视频流连接已关闭'));
    });
    if (initial.rest.length > 0) this.#feed(initial.rest);
    videoSocket.resume();
  }

  #feed(chunk) {
    try {
      // Queue the arrival, then coalesce queued chunks once. When a partial
      // packet is retained between chunks, prepend it so concat happens once
      // per arrival instead of once per packet; when the parser drained
      // everything, the common single-chunk case avoids any copy.
      this.pendingChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      this.pendingBytes += chunk.length;
      if (this.parserBuffer.length > 0) {
        this.pendingChunks.unshift(this.parserBuffer);
        this.pendingBytes += this.parserBuffer.length;
        this.parserBuffer = Buffer.alloc(0);
      }
      this.#drainPending();
      this.#parseBuffer();
    } catch (error) {
      this._fail(error);
    }
  }

  #drainPending() {
    if (this.pendingChunks.length === 0) return;
    this.parserBuffer = this.pendingChunks.length === 1
      ? this.pendingChunks[0]
      : Buffer.concat(this.pendingChunks, this.pendingBytes);
    this.pendingChunks = [];
    this.pendingBytes = 0;
  }

  #parseBuffer() {
    while (this.parserBuffer.length >= 12) {
      const first = this.parserBuffer[0];
      if (first & 0x80) {
        const width = this.parserBuffer.readUInt32BE(4);
        const height = this.parserBuffer.readUInt32BE(8);
        const clientResized = Boolean(this.parserBuffer[3] & 0x01);
        this.parserBuffer = this.parserBuffer.subarray(12);
        this._emitSession(width, height, clientResized);
        continue;
      }
      const length = this.parserBuffer.readUInt32BE(8);
      if (length <= 0 || length > 32 * 1024 * 1024) {
        throw new AndroidDeviceError('STREAM_PROTOCOL_ERROR', `scrcpy 数据包长度异常：${length}`);
      }
      if (this.parserBuffer.length < 12 + length) break;
      const pts = Number(this.parserBuffer.readBigUInt64BE(0) & 0x1fffffffffffffffn);
      const key = Boolean(first & 0x20);
      const config = Boolean(first & 0x40);
      const data = this.parserBuffer.subarray(12, 12 + length);
      this.parserBuffer = this.parserBuffer.subarray(12 + length);
      this._emitPacket({ pts, key, config, data });
    }
  }

  #touch(action, x, y, width, height) {
    const buffer = Buffer.alloc(32);
    buffer.writeUInt8(2, 0); // SC_CONTROL_MSG_TYPE_INJECT_TOUCH_EVENT
    buffer.writeUInt8(action, 1); // DOWN=0, UP=1, MOVE=2
    buffer.writeBigUInt64BE(POINTER_ID_FINGER, 2);
    buffer.writeInt32BE(Math.max(0, Math.min(width, Math.round(x))), 10);
    buffer.writeInt32BE(Math.max(0, Math.min(height, Math.round(y))), 14);
    buffer.writeUInt16BE(width, 18);
    buffer.writeUInt16BE(height, 20);
    buffer.writeUInt16BE(action === 1 ? 0 : 0xffff, 22);
    buffer.writeUInt32BE(0, 24);
    buffer.writeUInt32BE(0, 28);
    this.#writeControl(buffer);
  }

  #writeControl(buffer) {
    const socket = this.controlSocket;
    if (!socket || socket.destroyed || !socket.writable) {
      throw new AndroidDeviceError('STREAM_CONTROL_CLOSED', '投屏控制通道尚未就绪或已断开');
    }
    socket.write(buffer);
  }

  requestKeyframe() {
    this.#writeControl(Buffer.from([17])); // SC_CONTROL_MSG_TYPE_RESET_VIDEO
  }

  rotateDevice() {
    this.#writeControl(Buffer.from([11])); // SC_CONTROL_MSG_TYPE_ROTATE_DEVICE
    return true;
  }

  /**
   * Send Android keycode down+up through the persistent scrcpy control socket
   * (same wire format as scrcpy's INJECT_KEYCODE, 14 bytes each). This avoids
   * spawning a new adb process for every quick-key press.
   */
  injectKeycode(keycode) {
    if (!this.controlSocket || this.controlSocket.destroyed) return false;
    const buffer = Buffer.alloc(28);
    for (let index = 0; index < 2; index += 1) {
      const offset = index * 14;
      buffer.writeUInt8(0, offset); // SC_CONTROL_MSG_TYPE_INJECT_KEYCODE
      buffer.writeUInt8(index === 0 ? 0 : 1, offset + 1); // DOWN / UP
      buffer.writeUInt32BE(keycode >>> 0, offset + 2);
      buffer.writeUInt32BE(0, offset + 6); // repeat
      buffer.writeUInt32BE(0, offset + 10); // metastate
    }
    this.#writeControl(buffer);
    return true;
  }

  /**
   * Client -> Host live pointer path over the existing WebSocket. Touch moves
   * are injected at arrival instead of synthesizing a swipe after pointerup.
   */
  handleClientControl(opcode, payload) {
    if ((opcode !== 0x1 && opcode !== 0x2) || this.state !== 'streaming' || payload.length > 1024) return;
    let message;
    try {
      message = JSON.parse(payload.toString('utf8'));
    } catch {
      return;
    }
    if (!message || message.type !== 'touch') return;
    const action = Number(message.action);
    if (action !== 0 && action !== 1 && action !== 2) return;
    const nx = Number(message.x);
    const ny = Number(message.y);
    if (!Number.isFinite(nx) || !Number.isFinite(ny)) return;
    if (action === 0) this.livePointerDown = true;
    else if (action === 1) this.livePointerDown = false;
    else if (this.livePointerDown !== true) return;
    this.lastTouch = { x: clamp(nx, 0, 1), y: clamp(ny, 0, 1) };
    try {
      this.#touch(action, clamp(nx, 0, 1) * this.width, clamp(ny, 0, 1) * this.height, this.width, this.height);
      if (action === 0) this.emit('input', { at: Date.now() });
    } catch (error) {
      this._fail(error);
    }
  }

  /** A viewer that disappears mid-drag must not leave the phone's finger down. */
  releasePointer() {
    if (!this.livePointerDown) return;
    this.livePointerDown = false;
    const last = this.lastTouch || { x: 0.5, y: 0.5 };
    try {
      if (this.state === 'streaming') {
        this.#touch(1, last.x * this.width, last.y * this.height, this.width, this.height);
      }
    } catch { /* a closed stream has already torn down the device server */ }
  }

  injectText(text) {
    if (!this.controlSocket || this.controlSocket.destroyed) return false;
    const bytes = Buffer.from(text, 'utf8');
    const truncated = bytes.subarray(0, 300);
    const message = Buffer.alloc(5 + truncated.length);
    message.writeUInt8(1, 0); // SC_CONTROL_MSG_TYPE_INJECT_TEXT
    message.writeUInt32BE(truncated.length, 1);
    truncated.copy(message, 5);
    this.#writeControl(message);
    return true;
  }

  /**
   * Put Unicode text on the device clipboard and ask scrcpy-server to inject
   * Android's PASTE key event. Needed because INJECT_TEXT goes through
   * KeyCharacterMap, which drops non-ASCII characters on Android 10.
   */
  pasteText(text) {
    if (!this.controlSocket || this.controlSocket.destroyed) return false;
    const bytes = Buffer.from(text, 'utf8');
    const message = Buffer.alloc(14 + bytes.length);
    message.writeUInt8(9, 0); // SC_CONTROL_MSG_TYPE_SET_CLIPBOARD
    message.writeBigUInt64BE(0n, 1); // sequence 0 = no acknowledgement requested
    message.writeUInt8(1, 9); // paste
    message.writeUInt32BE(bytes.length, 10);
    bytes.copy(message, 14);
    this.#writeControl(message);
    return true;
  }

  async tapNormalized(nx, ny) {
    if (this.state !== 'streaming') throw new AndroidDeviceError('NO_ACTIVE_STREAM', '当前没有活动的投屏流');
    const width = this.width;
    const height = this.height;
    const x = clamp(nx, 0, 1) * width;
    const y = clamp(ny, 0, 1) * height;
    this.#touch(0, x, y, width, height);
    await sleep(35, this.lifecycle.signal);
    this.#touch(1, x, y, width, height);
  }

  async swipeNormalized(from, to, durationMs) {
    if (this.state !== 'streaming') throw new AndroidDeviceError('NO_ACTIVE_STREAM', '当前没有活动的投屏流');
    const width = this.width;
    const height = this.height;
    const x1 = clamp(from[0], 0, 1) * width;
    const y1 = clamp(from[1], 0, 1) * height;
    const x2 = clamp(to[0], 0, 1) * width;
    const y2 = clamp(to[1], 0, 1) * height;
    const duration = clamp(durationMs, 80, 1500);
    const steps = Math.max(2, Math.min(60, Math.floor(duration / 16)));
    const interval = duration / steps;
    this.#touch(0, x1, y1, width, height);
    for (let index = 1; index <= steps; index += 1) {
      await sleep(interval, this.lifecycle.signal);
      const ratio = index / steps;
      this.#touch(2, x1 + (x2 - x1) * ratio, y1 + (y2 - y1) * ratio, width, height);
    }
    this.#touch(1, x2, y2, width, height);
  }

  async _cleanup() {
    if (this.cleanupDone) return;
    this.cleanupDone = true;
    this._stopStats();
    try { this.lifecycle.abort(); } catch { /* ignore */ }
    for (const socket of [this.videoSocket, this.controlSocket]) {
      try { socket?.destroy(); } catch { /* ignore */ }
    }
    if (this.tcpServer) {
      try { this.tcpServer.close(); } catch { /* ignore */ }
    }
    if (this.proc) {
      try { this.proc.terminate(); } catch { /* ignore */ }
      await Promise.race([this.proc.done.catch(() => {}), sleep(1600).catch(() => {})]);
    }
    if (this.reverseName) {
      try {
        await this.service.adb.run(['reverse', '--remove', `localabstract:${this.reverseName}`], {
          serial: this.device.serial,
          timeoutMs: 3000,
        });
      } catch (error) {
        this.logger?.warn?.('[dsh-android-device] remove reverse failed:', error instanceof Error ? error.message : String(error));
      }
    }
  }
}

function readExactly(socket, count, signal) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let done = false;
    const cleanup = () => {
      socket.off('data', onData);
      socket.off('error', onError);
      socket.off('close', onClose);
      signal?.removeEventListener('abort', onAbort);
    };
    const fail = (error) => {
      if (done) return;
      done = true;
      cleanup();
      reject(error);
    };
    const onData = (chunk) => {
      chunks.push(chunk);
      total += chunk.length;
      if (total < count) return;
      if (done) return;
      done = true;
      cleanup();
      const all = Buffer.concat(chunks);
      resolve({ head: all.subarray(0, count), rest: all.subarray(count) });
    };
    const onError = (error) => fail(new AndroidDeviceError('STREAM_PROTOCOL_ERROR', `读取 scrcpy 首帧失败：${error.message}`, { cause: error }));
    const onClose = () => fail(new AndroidDeviceError('STREAM_CLOSED', 'scrcpy 在发送初始视频信息前关闭了连接'));
    const onAbort = () => fail(signalError(signal));
    signal?.addEventListener('abort', onAbort, { once: true });
    if (signal?.aborted) {
      onAbort();
      return;
    }
    socket.on('data', onData);
    socket.once('error', onError);
    socket.once('close', onClose);
  });
}

/** Low-frequency PNG polling. Explicitly labelled as a compatibility fallback. */
export class ScreencapStream extends BaseStream {
  constructor(manager, device, fallbackReason) {
    super(manager, device, 'screencap');
    this.fallbackReason = fallbackReason;
    this.consecutiveFailures = 0;
  }

  async start(externalSignal) {
    const signal = externalSignal
      ? AbortSignal.any([externalSignal, this.lifecycle.signal])
      : this.lifecycle.signal;
    try {
      const first = await this.service.captureRawScreenshot(this.device.serial, signal);
      this._emitImage({ width: first.width, height: first.height, data: first.png });
      this.markStreaming();
      void this.#loop();
    } catch (error) {
      this.state = 'error';
      this.lastError = serializeError(error);
      await this._cleanup();
      throw toAndroidError(error);
    }
  }

  async #loop() {
    const interval = this.config.screenshotIntervalMs ?? 500;
    try {
      while (this.state === 'streaming') {
        await sleep(interval, this.lifecycle.signal);
        try {
          const shot = await this.service.captureRawScreenshot(this.device.serial, this.lifecycle.signal);
          this.consecutiveFailures = 0;
          this._emitImage({ width: shot.width, height: shot.height, data: shot.png });
        } catch (error) {
          if (error?.code === 'ABORTED') return;
          this.consecutiveFailures += 1;
          if (this.consecutiveFailures >= 3) throw error;
        }
      }
    } catch (error) {
      if (!isStoppingState(this.state)) this._fail(error);
    }
  }

  async tapNormalized(nx, ny) {
    if (this.state !== 'streaming' || !this.latestImage) throw new AndroidDeviceError('NO_ACTIVE_STREAM', '当前没有活动的投屏流');
    await this.service.adbTapAt(this.device.serial, Math.round(clamp(nx, 0, 1) * this.width), Math.round(clamp(ny, 0, 1) * this.height));
  }

  async swipeNormalized(from, to, durationMs) {
    if (this.state !== 'streaming' || !this.latestImage) throw new AndroidDeviceError('NO_ACTIVE_STREAM', '当前没有活动的投屏流');
    const width = this.width;
    const height = this.height;
    await this.service.adbSwipeAt(
      this.device.serial,
      Math.round(clamp(from[0], 0, 1) * width),
      Math.round(clamp(from[1], 0, 1) * height),
      Math.round(clamp(to[0], 0, 1) * width),
      Math.round(clamp(to[1], 0, 1) * height),
      clamp(durationMs, 80, 1500),
    );
  }

  async _cleanup() {
    if (this.cleanupDone) return;
    this.cleanupDone = true;
    this._stopStats();
    try { this.lifecycle.abort(); } catch { /* ignore */ }
  }
}

export class StreamManager {
  constructor(service) {
    this.service = service;
    this.logger = service.logger;
    /** @type {BaseStream | null} */
    this.current = null;
  }

  /** Find a usable scrcpy-server without hardcoding one machine path. */
  async findScrcpyServer() {
    const config = this.service.config;
    /** @type {string[]} */
    const candidates = [];
    const push = (value) => {
      if (typeof value === 'string' && value.trim()) candidates.push(value.trim());
    };
    const fromCli = (value) => {
      if (!value) return;
      try {
        if (fs.statSync(value).isDirectory()) {
          push(path.join(value, 'scrcpy-server'));
          push(path.join(value, 'scrcpy-server.jar'));
        } else {
          const dir = path.dirname(value);
          push(path.join(dir, 'scrcpy-server'));
          push(path.join(dir, 'scrcpy-server.jar'));
        }
      } catch { /* missing config path */ }
    };
    push(config.scrcpyServerPath);
    fromCli(config.scrcpyPath);
    push(process.env.SCRCPY_SERVER_PATH);
    for (const rootName of ['QTSCRCPY_HOME', 'QTSCRCPY_DIR', 'SCRCPY_HOME']) {
      const root = process.env[rootName];
      if (root) {
        push(path.join(root, 'scrcpy-server'));
        push(path.join(root, 'scrcpy-server.jar'));
      }
    }
    try {
      const { path: adbPath } = await this.service.adb.resolveAdbPath();
      push(path.join(path.dirname(adbPath), 'scrcpy-server'));
      push(path.join(path.dirname(adbPath), 'scrcpy-server.jar'));
    } catch { /* adb error is reported elsewhere */ }
    try {
      const server = await this.service.ctx.subprocess.resolveExecutable('scrcpy-server');
      push(server);
    } catch { /* not on PATH */ }
    try {
      const cli = await this.service.ctx.subprocess.resolveExecutable('scrcpy');
      fromCli(cli);
    } catch { /* original CLI is not installed */ }

    for (const candidate of candidates) {
      try {
        const stat = fs.statSync(candidate);
        if (stat.isFile() && stat.size > 64 * 1024) return candidate;
      } catch { /* try next */ }
    }
    throw new AndroidDeviceError('SCRCPY_SERVER_NOT_FOUND', '找不到可用的 scrcpy-server', {
      hint: '在插件配置 config.scrcpyServerPath 中填写 scrcpy-server 文件的绝对路径（QtScrcpy 安装目录自带），或设置 config.scrcpyPath 指向其所在目录。',
      details: { tried: [...new Set(candidates)].slice(0, 20) },
    });
  }

  /**
   * @param {{serial: string}} device
   * @param {'auto'|'scrcpy'|'screencap'|undefined} requestedMode
   */
  async start(device, requestedMode, signal, overrides = {}) {
    if (this.current) {
      await this.stop('replaced');
    }
    const configured = this.service.config.streamMode ?? 'auto';
    let mode = requestedMode && requestedMode !== 'auto' ? requestedMode : configured;
    if (requestedMode === 'auto') mode = configured;
    if (!['auto', 'scrcpy', 'screencap'].includes(mode)) {
      throw new AndroidDeviceError('INVALID_ARGUMENT', `未知的投屏模式：${mode}`);
    }
    if (mode === 'screencap') {
      return this.#startScreencap(device, undefined, signal);
    }
    try {
      const stream = new ScrcpyStream(this, device, overrides);
      this.current = stream;
      await stream.start(signal);
      return stream;
    } catch (error) {
      if (this.current) this.current = null;
      if (mode === 'scrcpy') throw error;
      const fallbackReason = error instanceof Error ? error.message : String(error);
      this.logger?.warn?.(`[dsh-android-device] scrcpy failed, trying screencap fallback: ${fallbackReason}`);
      return this.#startScreencap(device, fallbackReason, signal);
    }
  }

  async #startScreencap(device, fallbackReason, signal) {
    const stream = new ScreencapStream(this, device, fallbackReason);
    this.current = stream;
    try {
      await stream.start(signal);
      return stream;
    } catch (error) {
      if (this.current === stream) this.current = null;
      if (fallbackReason) {
        throw new AndroidDeviceError('STREAM_FAILED', '实时投屏和兼容截图模式都无法启动', {
          hint: `${fallbackReason}；截图回退：${error instanceof Error ? error.message : String(error)}`,
          details: { scrcpy: fallbackReason, screencap: serializeError(error) },
        });
      }
      throw error;
    }
  }

  attach(streamId, ws) {
    const stream = this.current;
    if (!stream || stream.id !== streamId) {
      throw new AndroidDeviceError('STREAM_NOT_FOUND', '投屏会话不存在或已断开，请重新连接');
    }
    stream.attach(ws);
  }

  async stop(reason = 'stopped') {
    const stream = this.current;
    this.current = null;
    if (stream && !isStoppingState(stream.state)) {
      await stream.stop(reason);
    }
  }

  _ended(stream, error) {
    if (this.current === stream) this.current = null;
    if (error) {
      this.logger?.warn?.(`[dsh-android-device] stream ${stream.id} ended: ${error.message}`);
    }
  }
}
