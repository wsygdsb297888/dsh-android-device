import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { AdbClient } from './adb.js';
import { AndroidDeviceError, serializeError, toAndroidError } from './errors.js';
import { parseRomProfile, ROM_PROPS } from './rom.js';
import { StreamManager } from './stream.js';
import {
  clamp,
  normalizeTextOutput,
  parseInteger,
  parseNumber,
  requireString,
  truncateUtf8,
} from './util.js';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_MAX_BYTES = 64 * 1024 * 1024;

const KEY_ALIASES = Object.freeze({
  APPSWITCH: 'APP_SWITCH',
  RECENTS: 'APP_SWITCH',
  RECENT: 'APP_SWITCH',
  VOLUP: 'VOLUME_UP',
  VOLDOWN: 'VOLUME_DOWN',
  DELETE: 'DEL',
  BACKSPACE: 'DEL',
});

/** Android KeyEvent keycodes used by the low-latency panel quick keys. */
const ANDROID_KEYCODES = Object.freeze({
  BACK: 4,
  HOME: 3,
  APP_SWITCH: 187,
  VOLUME_UP: 24,
  VOLUME_DOWN: 25,
  POWER: 26,
  MENU: 82,
  ENTER: 66,
  DEL: 67,
  FORWARD_DEL: 112,
  TAB: 61,
  SPACE: 62,
  ESCAPE: 111,
  DPAD_UP: 19,
  DPAD_DOWN: 20,
  DPAD_LEFT: 21,
  DPAD_RIGHT: 22,
  DPAD_CENTER: 23,
});

function isPng(buffer) {
  return buffer.length >= 24 && buffer.subarray(0, 8).equals(PNG_SIGNATURE);
}

function parsePngSize(buffer) {
  if (!isPng(buffer)) return undefined;
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (width <= 0 || height <= 0) return undefined;
  return { width, height };
}

function fileStamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function safeName(value) {
  return String(value).replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 80) || 'device';
}

/** Keep actionable failure hints short while the full output stays in details. */
function conciseHint(output, fallback, maxChars = 420) {
  const lines = String(output || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const useful = lines.find((line) => /INSTALL_FAILED|INSTALL_PARSE_FAILED|No activities found|monkey aborted|Failure \[|Error:|Exception/i.test(line))
    || lines.slice(-1)[0]
    || fallback;
  return useful.length > maxChars ? `${useful.slice(0, maxChars)}…` : useful;
}

/** Escape text for `adb shell input text` (ASCII only; %s represents a space). */
export function escapeAdbInputText(text) {
  let result = '';
  for (const char of text) {
    if (char === ' ') result += '%s';
    else if (/[A-Za-z0-9_.,:@+\-]/.test(char)) result += char;
    else result += `\\${char}`;
  }
  return result;
}

/** Short display name for a tool in the activity feed ("android_tap" → "tap"). */
export function shortToolName(name) {
  return typeof name === 'string' && name.startsWith('android_') ? name.slice('android_'.length) : String(name || '');
}

/**
 * One-line Chinese summary of an android_* tool outcome, for the panel feed.
 * @param {string} name tool name
 * @param {any} value successful result value (undefined on failure)
 * @param {{ message?: string }} [error] failure info
 */
export function summarizeAndroidTool(name, value, error) {
  if (error) {
    const message = String(error?.message || '未知错误');
    return `失败：${message.length > 160 ? `${message.slice(0, 160)}…` : message}`;
  }
  const v = value && typeof value === 'object' ? value : {};
  switch (name) {
    case 'android_list_devices':
      return `扫描设备：${Number(v.onlineCount) || 0} 台在线`;
    case 'android_install_apk': {
      const file = typeof v.path === 'string' ? v.path.split(/[\\/]/).pop() : '';
      return `安装 APK：${file || '未知文件'}`;
    }
    case 'android_launch_app':
      return `启动应用 ${v.packageName || ''}`.trim();
    case 'android_tap':
      return `点击 (${v.x ?? '?'}, ${v.y ?? '?'})`;
    case 'android_swipe': {
      const from = Array.isArray(v.from) ? v.from.join(',') : '?';
      const to = Array.isArray(v.to) ? v.to.join(',') : '?';
      return `滑动 (${from}) → (${to})`;
    }
    case 'android_input_text':
      return `输入文本（${v.characters ?? '?'} 字符，${v.method || 'adb'}）`;
    case 'android_press_key':
      return `按键 ${v.pressed || '?'}`;
    case 'android_rotate':
      return '旋转设备';
    case 'android_screenshot':
      return `截图 ${v.filename || ''}（${v.width ?? '?'}×${v.height ?? '?'}）`.trim();
    case 'android_get_ui_tree': {
      const bytes = Number(v.returnedBytes) || 0;
      return `抓取 UI 树（${bytes} 字节${v.truncated ? '，已截断' : ''}）`;
    }
    case 'android_logcat':
      return `读取 logcat ${Number(v.totalLines) || Number(v.requestedLines) || 0} 行${v.truncated ? '（已截断）' : ''}`;
    case 'android_run_shell': {
      const command = String(v.command || '').length > 80 ? `${String(v.command).slice(0, 80)}…` : String(v.command || '');
      return `shell：${command}（exit ${v.exitCode ?? '?'}）`;
    }
    case 'android_push_file': {
      const file = typeof v.path === 'string' ? v.path.split(/[\\/]/).pop() : '';
      return `推送文件：${file || '?'} → ${v.remotePath || '?'}`;
    }
    case 'android_pull_file': {
      const bytes = Number(v.bytes);
      const size = bytes > 0 ? `（${Math.max(1, Math.round(bytes / 1024))} KB）` : '';
      return `拉取文件：${v.remotePath || '?'}${size}`;
    }
    case 'android_compat_set': {
      const list = Array.isArray(v.applied) && v.applied.length ? v.applied.join('，') : '无变更';
      return `兼容设置：${list}${v.darkEffective === false ? '（深色可能未生效，见提示）' : ''}`;
    }
    case 'android_compat_reset':
      return Array.isArray(v.restored) && v.restored.length
        ? `恢复兼容设置：${v.restored.join('，')}`
        : '兼容设置无需恢复（无修改记录）';
    default:
      return shortToolName(name);
  }
}

/**
 * Bounded long-form detail (XML / log tail / command output) for the feed's
 * lazy "detail" view. Returns undefined when the tool has no useful detail.
 */
export function buildActivityDetail(name, value) {
  const v = value && typeof value === 'object' ? value : {};
  switch (name) {
    case 'android_install_apk':
    case 'android_launch_app':
      return typeof v.output === 'string' && v.output.trim() ? v.output : undefined;
    case 'android_get_ui_tree':
      return typeof v.xml === 'string' && v.xml.trim() ? v.xml : undefined;
    case 'android_logcat':
      return typeof v.lines === 'string' && v.lines.trim() ? v.lines : undefined;
    case 'android_run_shell': {
      const stdout = typeof v.stdout === 'string' ? v.stdout : '';
      const stderr = typeof v.stderr === 'string' ? v.stderr : '';
      const text = [stdout ? `stdout:\n${stdout}` : '', stderr ? `stderr:\n${stderr}` : ''].filter(Boolean).join('\n\n');
      return text || undefined;
    }
    case 'android_screenshot':
      return typeof v.path === 'string' ? `已保存：${v.path}` : undefined;
    case 'android_push_file':
    case 'android_pull_file': {
      const lines = [];
      if (typeof v.path === 'string' && v.path) lines.push(`本地：${v.path}`);
      if (typeof v.remotePath === 'string' && v.remotePath) lines.push(`设备：${v.remotePath}`);
      if (Number(v.bytes) > 0) lines.push(`大小：${v.bytes} 字节`);
      return lines.length ? lines.join('\n') : undefined;
    }
    case 'android_compat_set':
    case 'android_compat_reset': {
      const list = Array.isArray(v.applied) ? v.applied : Array.isArray(v.restored) ? v.restored : [];
      return list.length ? list.join('\n') : undefined;
    }
    default:
      return undefined;
  }
}

/** Shared execution core for Agent tools, panel RPC, and HTTP upload/stream routes. */
export class AndroidDeviceService {
  constructor(ctx, config, logger = console) {
    this.ctx = ctx;
    this.config = config;
    this.logger = logger;
    this.adb = new AdbClient(ctx, config, logger);
    this.artifactDir = config.artifactDir?.trim()
      ? path.resolve(config.artifactDir.trim())
      : path.join(os.tmpdir(), 'dsh-android-device');
    this.rotationHints = new Map();
    this.streams = new StreamManager(this);
    // Read-only observation console: a bounded feed of AI device operations
    // (from the tools/result event) and stream lifecycle changes.
    this.activityBuffer = [];
    this.activitySeq = 0;
    // Static per-device facts (model/OS/ABI/screen) gathered once per serial.
    this.deviceInfoCache = new Map();
    // Capability negotiation state: which strategy actually works on which
    // device, so a vendor quirk is probed once instead of on every call.
    this.romCache = new Map();
    this.darkStrategyCache = new Map();
    this.darkUnavailable = new Set();
    // Compatibility toggles (dark mode / font scale / density) changed through
    // android_compat_set, remembered per serial so android_compat_reset can
    // restore exactly what we touched.
    this.compatHistory = new Map();
  }

  // ------------------------------------------------------------ Activity feed

  /**
   * Append one bounded entry to the observation feed. Never throws on bad
   * input: the caller (tool observer) must not break tool dispatch.
   */
  recordActivity({ kind = 'tool', name, agentId, ok = true, summary = '', detail, url } = {}) {
    this.activitySeq += 1;
    const entry = {
      seq: this.activitySeq,
      ts: Date.now(),
      kind,
      name: String(name || ''),
      ...(agentId ? { agentId: String(agentId) } : {}),
      ok: ok !== false,
      summary: String(summary || '').slice(0, 200),
    };
    if (typeof detail === 'string' && detail.trim()) entry.detail = detail.slice(0, 16384);
    if (typeof url === 'string' && url) entry.url = url;
    this.activityBuffer.push(entry);
    if (this.activityBuffer.length > 300) this.activityBuffer.splice(0, this.activityBuffer.length - 300);
    return entry;
  }

  /**
   * Feed window after a sequence number. `truncatedHead` tells the client the
   * buffer rotated past its last seen seq and it should reset its list.
   */
  listActivity({ sinceSeq, sessionId, limit } = {}) {
    const lim = clamp(parseInteger(limit, { name: 'limit', min: 1, max: 100, fallback: 50 }), 1, 100);
    const since = sinceSeq === undefined || sinceSeq === null || sinceSeq === ''
      ? 0
      : parseInteger(sinceSeq, { name: 'sinceSeq', min: 0 });
    let events = this.activityBuffer.filter((entry) => entry.seq > since);
    if (sessionId) {
      const wanted = String(sessionId);
      events = events.filter((entry) => entry.kind !== 'tool' || entry.agentId === wanted);
    }
    const oldest = this.activityBuffer[0];
    return {
      // Strip long-form detail from list responses; the panel fetches it
      // lazily per entry through `activity_detail`.
      events: events.slice(-lim).map((entry) => {
        const { detail, ...rest } = entry;
        return { ...rest, hasDetail: Boolean(detail) };
      }),
      lastSeq: this.activityBuffer.length ? this.activityBuffer[this.activityBuffer.length - 1].seq : since,
      truncatedHead: Boolean(since > 0 && oldest && oldest.seq > since + 1),
    };
  }

  /** Lazy long-form detail for one feed entry. */
  activityDetail(seq) {
    const wanted = parseInteger(seq, { name: 'seq', min: 1 });
    const entry = this.activityBuffer.find((item) => item.seq === wanted);
    if (!entry) {
      throw new AndroidDeviceError('ACTIVITY_NOT_FOUND', `活动记录 #${wanted} 不存在或已被清理`, {
        hint: '活动缓冲只保留最近 300 条；刷新后重新抓取。',
      });
    }
    return { seq: entry.seq, name: entry.name, ok: entry.ok, detail: entry.detail };
  }

  async listDevices({ signal } = {}) {
    return this.adb.listDevices(signal);
  }

  async resolveDevice(device, signal) {
    return this.adb.selectDevice(device, signal);
  }

  streamInfo(stream) {
    if (!stream) return null;
    return {
      id: stream.id,
      device: stream.device.serial,
      deviceName: stream.deviceName || undefined,
      transport: stream.transport,
      state: stream.state,
      width: stream.width,
      height: stream.height,
      maxFps: stream.maxFps,
      fallbackReason: stream.fallbackReason,
      startedAt: stream.startedAt || undefined,
      wsPath: `/api/android-device/stream?streamId=${encodeURIComponent(stream.id)}`,
    };
  }

  #checkAdbResult(result, code, message, hint) {
    const combined = normalizeTextOutput(`${result.stdout}\n${result.stderr}`);
    if (result.exitCode !== 0 || /^(?:Exception|Error|error:)/m.test(combined)) {
      throw new AndroidDeviceError(code, `${message}${combined ? `：${combined.slice(-700)}` : ''}`, {
        hint: hint || '确认设备在线、已解锁且 USB 调试授权有效。',
        details: { exitCode: result.exitCode, output: combined.slice(-1200) },
      });
    }
    return combined;
  }

  // ---------------------------------------------------------------- Agent tools

  async installApk({ path: apkPath, device, baseDir, signal } = {}) {
    requireString(apkPath, 'path', { max: 4096 });
    const absolute = path.resolve(baseDir || process.cwd(), apkPath);
    let stat;
    try {
      stat = await fsp.stat(absolute);
    } catch {
      throw new AndroidDeviceError('APK_NOT_FOUND', `找不到 APK 文件：${absolute}`, {
        hint: '确认路径正确，相对路径以当前会话工作目录为基准。',
      });
    }
    if (!stat.isFile()) throw new AndroidDeviceError('APK_NOT_FOUND', `不是文件：${absolute}`);
    if (path.extname(absolute).toLowerCase() !== '.apk') {
      throw new AndroidDeviceError('INVALID_ARGUMENT', 'install_apk 只接受 .apk 文件');
    }
    const serial = (await this.resolveDevice(device, signal)).serial;
    const result = await this.adb.run(['install', '-r', absolute], {
      serial,
      signal,
      timeoutMs: Math.max(this.config.commandTimeoutMs, 120000),
    });
    const output = normalizeTextOutput(`${result.stdout}\n${result.stderr}`);
    const failureCode = output.match(/INSTALL_[A-Z0-9_]+/)?.[0];
    if (result.exitCode !== 0 || failureCode || !/\bSuccess\b/i.test(output)) {
      const bounded = truncateUtf8(output, this.config.maxOutputBytes, 'tail');
      throw new AndroidDeviceError('APK_INSTALL_FAILED', `安装 APK 失败${failureCode ? `（${failureCode}）` : ''}`, {
        hint: conciseHint(output, '确认 APK 与设备兼容，手机已解锁且存储空间充足。'),
        details: { exitCode: result.exitCode, failureCode, output: bounded.text, truncated: bounded.truncated, total: bounded.total },
      });
    }
    const bounded = truncateUtf8(output, this.config.maxOutputBytes, 'tail');
    return {
      installed: true,
      device: serial,
      path: absolute,
      output: bounded.text,
      truncated: bounded.truncated,
      total: bounded.total,
    };
  }

  async launchApp({ packageName, device, signal } = {}) {
    requireString(packageName, 'packageName', { max: 256 });
    const pkg = packageName.trim();
    if (!/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(pkg)) {
      throw new AndroidDeviceError('INVALID_ARGUMENT', `packageName 格式无效：${pkg}`, {
        hint: '请传入应用包名，例如 com.example.app。',
      });
    }
    const serial = (await this.resolveDevice(device, signal)).serial;
    const result = await this.adb.run(
      ['shell', 'monkey', '-p', pkg, '-c', 'android.intent.category.LAUNCHER', '1'],
      { serial, signal },
    );
    const output = normalizeTextOutput(`${result.stdout}\n${result.stderr}`);
    if (result.exitCode !== 0 || /No activities found|monkey aborted|Exception|Error:/i.test(output)) {
      throw new AndroidDeviceError('APP_LAUNCH_FAILED', `无法启动应用 ${pkg}`, {
        hint: conciseHint(output, '确认应用已安装、包名正确，并且有 MAIN/LAUNCHER Activity。'),
        details: { exitCode: result.exitCode, output: output.slice(-1500) },
      });
    }
    const bounded = truncateUtf8(output, this.config.maxOutputBytes, 'tail');
    return {
      launched: true,
      device: serial,
      packageName: pkg,
      output: bounded.text,
      truncated: bounded.truncated,
      total: bounded.total,
    };
  }

  async adbTapAt(serial, x, y, signal) {
    const result = await this.adb.run(['shell', 'input', 'tap', String(x), String(y)], { serial, signal });
    this.#checkAdbResult(result, 'INPUT_FAILED', '点击失败');
  }

  async adbSwipeAt(serial, x1, y1, x2, y2, durationMs, signal) {
    const result = await this.adb.run(
      ['shell', 'input', 'swipe', String(x1), String(y1), String(x2), String(y2), String(durationMs)],
      { serial, signal, timeoutMs: Math.max(this.config.commandTimeoutMs, durationMs + 5000) },
    );
    this.#checkAdbResult(result, 'INPUT_FAILED', '滑动失败');
  }

  async tap({ x, y, device, signal } = {}) {
    const px = parseInteger(x, { name: 'x', min: 0, max: 100000 });
    const py = parseInteger(y, { name: 'y', min: 0, max: 100000 });
    const serial = (await this.resolveDevice(device, signal)).serial;
    await this.adbTapAt(serial, px, py, signal);
    return { tapped: true, device: serial, x: px, y: py };
  }

  async swipe({ x1, y1, x2, y2, durationMs = 300, device, signal } = {}) {
    const ax = parseInteger(x1, { name: 'x1', min: 0, max: 100000 });
    const ay = parseInteger(y1, { name: 'y1', min: 0, max: 100000 });
    const bx = parseInteger(x2, { name: 'x2', min: 0, max: 100000 });
    const by = parseInteger(y2, { name: 'y2', min: 0, max: 100000 });
    const duration = parseInteger(durationMs, { name: 'durationMs', min: 1, max: 10000 });
    const serial = (await this.resolveDevice(device, signal)).serial;
    await this.adbSwipeAt(serial, ax, ay, bx, by, duration, signal);
    return { swiped: true, device: serial, from: [ax, ay], to: [bx, by], durationMs: duration };
  }

  async inputText({ text, device, signal } = {}) {
    requireString(text, 'text', { max: 2000 });
    const serial = (await this.resolveDevice(device, signal)).serial;
    const active = this.streams.current;
    if (active && active.device.serial === serial && active.transport === 'scrcpy' && active.state === 'streaming') {
      try {
        const nonAscii = /[^\x20-\x7E]/.test(text);
        if (nonAscii && typeof active.pasteText === 'function') {
          if (active.pasteText(text)) {
            return {
              input: true,
              device: serial,
              method: 'scrcpy-clipboard-paste',
              characters: Array.from(text).length,
            };
          }
        } else if (active.injectText(text)) {
          return {
            input: true,
            device: serial,
            method: 'scrcpy-control',
            characters: Array.from(text).length,
            truncatedByProtocol: Buffer.byteLength(text, 'utf8') > 300,
          };
        }
      } catch (error) {
        this.logger?.warn?.('[dsh-android-device] scrcpy text injection failed, trying adb:', error instanceof Error ? error.message : String(error));
      }
    }
    if (!/^[\x20-\x7E]+$/.test(text)) {
      throw new AndroidDeviceError('NON_ASCII_INPUT_UNSUPPORTED', 'adb input text 不能可靠输入中文、Emoji 或其他非 ASCII 文本', {
        hint: '先打开“安卓真机”面板并连接实时投屏（scrcpy 控制通道），再重试；或手动在手机输入法中粘贴。ASCII 文本可直接用 adb 输入。',
      });
    }
    const escaped = escapeAdbInputText(text);
    const result = await this.adb.run(['shell', 'input', 'text', escaped], { serial, signal });
    this.#checkAdbResult(result, 'INPUT_TEXT_FAILED', '文本输入失败', '部分输入框需要先聚焦；包含特殊符号时可改用面板连接后的 scrcpy 控制通道。');
    return {
      input: true,
      device: serial,
      method: 'adb-input',
      characters: Array.from(text).length,
    };
  }

  normalizeKey(key) {
    if (typeof key === 'number') {
      if (!Number.isInteger(key) || key < 0) throw new AndroidDeviceError('INVALID_ARGUMENT', 'key 必须是非负整数键码或 Android 键名');
      return String(key);
    }
    if (typeof key !== 'string' || !key.trim()) throw new AndroidDeviceError('INVALID_ARGUMENT', 'key 必须是非空字符串');
    let name = key.trim().toUpperCase().replace(/^KEYCODE_/, '');
    name = KEY_ALIASES[name] || name;
    if (!/^[A-Z0-9_]+$/.test(name)) {
      throw new AndroidDeviceError('INVALID_ARGUMENT', `无效的按键名：${key}`, {
        hint: '示例：BACK、HOME、APP_SWITCH、POWER、VOLUME_UP、VOLUME_DOWN、ENTER、DEL、DPAD_UP，或整数 keycode。',
      });
    }
    return name;
  }

  async pressKey({ key, device, signal, preferScrcpy = false } = {}) {
    const normalized = this.normalizeKey(key);
    if (preferScrcpy) {
      const active = this.streams.current;
      // The panel already has a live stream. Do not spawn `adb devices -l`
      // before every key press: use the existing control socket immediately.
      if (active && active.transport === 'scrcpy' && active.state === 'streaming'
        && (!device || device === active.device.serial)) {
        const keycode = /^\d+$/.test(normalized) ? Number(normalized) : ANDROID_KEYCODES[normalized];
        if (Number.isInteger(keycode) && keycode >= 0 && keycode <= 0xffffffff) {
          try {
            if (active.injectKeycode(keycode)) {
              return { pressed: normalized, device: active.device.serial, method: 'scrcpy-control' };
            }
          } catch (error) {
            this.logger?.warn?.('[dsh-android-device] scrcpy key injection failed, trying adb:', error instanceof Error ? error.message : String(error));
          }
        }
      }
    }
    const serial = (await this.resolveDevice(device, signal)).serial;
    const result = await this.adb.run(['shell', 'input', 'keyevent', normalized], { serial, signal });
    this.#checkAdbResult(result, 'KEY_EVENT_FAILED', `按键 ${normalized} 发送失败`);
    return { pressed: normalized, device: serial };
  }

  /**
   * Adjust the media stream without asking Android to show its volume dialog.
   * The shell `media volume` helper (Android 10) changes AudioService directly;
   * it avoids both the full-screen volume pill and our own status banner.
   */
  async adjustVolume({ direction, device, signal } = {}) {
    if (direction !== 'up' && direction !== 'down') {
      throw new AndroidDeviceError('INVALID_ARGUMENT', 'direction 必须是 up 或 down');
    }
    const active = this.streams.current;
    const serial = active && active.state === 'streaming' && (!device || device === active.device.serial)
      ? active.device.serial
      : (await this.resolveDevice(device, signal)).serial;
    const result = await this.adb.run(
      ['shell', `media volume --stream 3 --adj ${direction === 'up' ? 'raise' : 'lower'}`],
      { serial, signal },
    );
    if (result.exitCode !== 0) {
      throw new AndroidDeviceError('VOLUME_ADJUST_FAILED', '调整媒体音量失败', {
        hint: result.stderr.slice(-500) || '确认设备仍在线且已授权。',
      });
    }
    return { adjusted: true, device: serial, direction, stream: 'music', silent: true };
  }

  async rotate({ device, signal } = {}) {
    const active = this.streams.current;
    if (active && active.transport === 'scrcpy' && active.state === 'streaming'
      && (!device || device === active.device.serial)) {
      try {
        if (active.rotateDevice()) {
          return { rotated: true, device: active.device.serial, method: 'scrcpy-control' };
        }
      } catch (error) {
        this.logger?.warn?.('[dsh-android-device] scrcpy rotate failed, trying adb:', error instanceof Error ? error.message : String(error));
      }
    }
    const serial = (await this.resolveDevice(device, signal)).serial;
    let current = this.rotationHints.get(serial);
    if (current === undefined) {
      try {
        const read = await this.adb.run(['shell', 'settings', 'get', 'system', 'user_rotation'], { serial, signal });
        const parsed = Number.parseInt(read.stdout.trim(), 10);
        if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 3) current = parsed;
      } catch { /* fall back to zero */ }
      current = current ?? 0;
    }
    const next = (current + 1) % 4;
    // Android 10/MIUI exposes `wm set-user-rotation` (newer builds also accept
    // `wm user-rotation`). Apply the user rotation and make the display follow it.
    let result = await this.adb.run(['shell', 'wm', 'set-user-rotation', 'lock', String(next)], { serial, signal });
    let method = 'adb-wm-user-rotation';
    const combined = `${result.stdout}\n${result.stderr}`;
    let wmApplied = result.exitCode === 0 && !/Exception|Unknown|Error:/i.test(combined);
    if (wmApplied) {
      const fix = await this.adb.run(['shell', 'wm', 'set-fix-to-user-rotation', 'enabled'], { serial, signal });
      const fixOutput = `${fix.stdout}\n${fix.stderr}`;
      wmApplied = fix.exitCode === 0 && !/Exception|Unknown|Error:/i.test(fixOutput);
    }
    if (!wmApplied) {
      result = await this.adb.run(['shell', `wm user-rotation lock ${next}`], { serial, signal });
      const legacyOutput = `${result.stdout}\n${result.stderr}`;
      const legacyApplied = result.exitCode === 0 && !/Exception|Unknown|Error:/i.test(legacyOutput);
      if (legacyApplied) {
        wmApplied = true;
      }
    }
    if (!wmApplied) {
      // Android 11+ accepts the same setting through the `cmd window` entry
      // point, which exists on builds that dropped the `wm` subcommand.
      result = await this.adb.run(['shell', `cmd window user-rotation lock ${next}`], { serial, signal });
      const cmdOutput = `${result.stdout}\n${result.stderr}`;
      wmApplied = result.exitCode === 0 && !/Exception|Unknown|Error:|not found/i.test(cmdOutput);
      if (wmApplied) method = 'adb-cmd-window-rotation';
    }
    if (!wmApplied) {
      await this.adb.run(['shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0'], { serial, signal });
      result = await this.adb.run(['shell', 'settings', 'put', 'system', 'user_rotation', String(next)], { serial, signal });
      method = 'adb-settings-user-rotation';
      this.#checkAdbResult(result, 'ROTATE_FAILED', '旋转设备失败', '设备可能不允许 shell 修改旋转设置；可先连接投屏（scrcpy 控制通道）后重试 android_rotate。');
    }
    this.rotationHints.set(serial, next);
    return { rotated: true, device: serial, method, rotation: next };
  }

  async captureRawScreenshot(serial, signal) {
    const result = await this.adb.run(['exec-out', 'screencap', '-p'], {
      serial,
      signal,
      binary: true,
      timeoutMs: Math.max(this.config.commandTimeoutMs, 15000),
      maxCaptureBytes: PNG_MAX_BYTES,
    });
    const buffer = result.stdoutBuffer;
    if (result.exitCode !== 0 || !isPng(buffer)) {
      throw new AndroidDeviceError('SCREENSHOT_FAILED', '截图失败：设备没有返回有效的 PNG', {
        hint: result.stderr || '确认手机已解锁且屏幕可访问；若设备刚断开，请刷新设备并重新连接。',
        details: { exitCode: result.exitCode, bytes: buffer.length, stderr: result.stderr?.slice(-1000) },
      });
    }
    const size = parsePngSize(buffer);
    if (!size) throw new AndroidDeviceError('SCREENSHOT_FAILED', '截图 PNG 尺寸无效');
    return { png: buffer, ...size };
  }

  async saveArtifact(kind, serial, extension, data) {
    try {
      await fsp.mkdir(this.artifactDir, { recursive: true });
      const filename = `${kind}-${safeName(serial)}-${fileStamp()}${extension}`;
      const absolute = path.join(this.artifactDir, filename);
      await fsp.writeFile(absolute, data);
      return { filename, path: absolute };
    } catch (error) {
      throw new AndroidDeviceError('ARTIFACT_WRITE_FAILED', `无法写入输出文件：${error instanceof Error ? error.message : String(error)}`, {
        hint: '检查插件配置 config.artifactDir 是否存在写权限。',
        cause: error,
      });
    }
  }

  async screenshot({ device, signal } = {}) {
    const serial = (await this.resolveDevice(device, signal)).serial;
    const shot = await this.captureRawScreenshot(serial, signal);
    const saved = await this.saveArtifact('screenshot', serial, '.png', shot.png);
    return {
      captured: true,
      device: serial,
      path: saved.path,
      filename: saved.filename,
      url: `/api/android-device/artifact/${encodeURIComponent(saved.filename)}`,
      width: shot.width,
      height: shot.height,
      bytes: shot.png.length,
    };
  }

  async getUiTree({ device, maxBytes, signal } = {}) {
    const serial = (await this.resolveDevice(device, signal)).serial;
    const remote = `/data/local/tmp/dsh-ui-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.xml`;
    const dump = await this.adb.run(['shell', 'uiautomator', 'dump', remote], {
      serial,
      signal,
      timeoutMs: Math.max(this.config.commandTimeoutMs, 20000),
    });
    const dumpOutput = normalizeTextOutput(`${dump.stdout}\n${dump.stderr}`);
    const dumped = /dumped to:/i.test(dump.stdout);
    // MIUI/HyperOS prints a harmless ThemeCompatibility FileNotFoundException
    // stack trace to stderr even when the hierarchy was written successfully.
    const dumpFailed = dump.exitCode !== 0
      || /^ERROR:/im.test(dumpOutput)
      || (!dumped && /Exception|could not|not found/i.test(dumpOutput));
    if (dumpFailed) {
      throw new AndroidDeviceError('UI_TREE_FAILED', '抓取界面控件树失败', {
        hint: dumpOutput || '保持手机解锁并停留在目标界面，等待界面动画稳定后重试；部分受保护页面可能禁止 uiautomator 转储。',
        details: { exitCode: dump.exitCode, output: dumpOutput.slice(-1200) },
      });
    }
    let xmlResult;
    try {
      xmlResult = await this.adb.run(['exec-out', 'cat', remote], { serial, signal });
    } finally {
      void this.adb.run(['shell', 'rm', '-f', remote], { serial, timeoutMs: 4000 }).catch(() => {});
    }
    const xml = normalizeTextOutput(xmlResult.stdout);
    if (xmlResult.exitCode !== 0 || !xml.trim()) {
      throw new AndroidDeviceError('UI_TREE_FAILED', '读取界面控件树失败', {
        hint: xmlResult.stderr || '设备可能在转储期间断开连接，请重试。',
      });
    }
    const limit = clamp(
      maxBytes === undefined ? this.config.maxOutputBytes : parseInteger(maxBytes, { name: 'maxBytes', min: 512, max: 4 * 1024 * 1024 }),
      512,
      4 * 1024 * 1024,
    );
    const bounded = truncateUtf8(xml, Math.min(limit, this.config.maxOutputBytes), 'head');
    return {
      device: serial,
      xml: bounded.text,
      truncated: bounded.truncated,
      total: bounded.total,
      returnedBytes: bounded.returnedBytes,
    };
  }

  async logcat({ lines, device, signal } = {}) {
    const count = parseInteger(lines, {
      name: 'lines',
      min: 1,
      max: 5000,
      fallback: this.config.logcatDefaultLines,
    });
    const serial = (await this.resolveDevice(device, signal)).serial;
    const result = await this.adb.run(['logcat', '-d', '-v', 'threadtime', '-t', String(count)], { serial, signal });
    if (result.exitCode !== 0) {
      throw new AndroidDeviceError('LOGCAT_FAILED', '读取 logcat 失败', {
        hint: result.stderr || '确认设备在线且 USB 调试授权仍然有效。',
        details: { exitCode: result.exitCode, stderr: result.stderr.slice(-1200) },
      });
    }
    const text = normalizeTextOutput(result.stdout);
    const bounded = truncateUtf8(text, this.config.maxOutputBytes, 'tail');
    return {
      device: serial,
      lines: bounded.text,
      requestedLines: count,
      truncated: bounded.truncated,
      total: bounded.total,
      returnedBytes: bounded.returnedBytes,
      totalLines: text ? text.split('\n').length : 0,
    };
  }

  async runShell({ command, device, timeoutMs, signal } = {}) {
    requireString(command, 'command', { max: 4000 });
    const serial = (await this.resolveDevice(device, signal)).serial;
    const timeout = timeoutMs === undefined
      ? this.config.commandTimeoutMs
      : parseInteger(timeoutMs, { name: 'timeoutMs', min: 100, max: 600000 });
    const result = await this.adb.run(['shell', command], { serial, signal, timeoutMs: timeout });
    const combinedForTransport = `${result.stderr}\n${result.stdout}`;
    if (/^error: (?:device .*not found|closed|device offline|device unauthorized)/im.test(combinedForTransport)) {
      throw new AndroidDeviceError('DEVICE_UNAVAILABLE', '执行 shell 命令时设备连接已断开或未授权', {
        hint: result.stderr || '重新连接并授权 USB 调试后重试。',
      });
    }
    const maxOut = this.config.maxOutputBytes;
    const stdoutNorm = normalizeTextOutput(result.stdout);
    const stderrNorm = normalizeTextOutput(result.stderr);
    const stdoutTotal = Buffer.byteLength(stdoutNorm, 'utf8');
    const stderrTotal = Buffer.byteLength(stderrNorm, 'utf8');
    const stdoutBounded = truncateUtf8(stdoutNorm, maxOut, 'head');
    const remaining = Math.max(0, maxOut - stdoutBounded.returnedBytes);
    const stderrBounded = truncateUtf8(stderrNorm, remaining, 'head');
    return {
      device: serial,
      command,
      exitCode: result.exitCode,
      stdout: stdoutBounded.text,
      stderr: stderrBounded.text,
      truncated: stdoutBounded.truncated || stderrBounded.truncated,
      total: stdoutTotal + stderrTotal,
      returnedBytes: stdoutBounded.returnedBytes + stderrBounded.returnedBytes,
    };
  }

  /** Push a local file onto the device (adb push). */
  async pushFile({ path: localPath, remotePath, device, baseDir, signal } = {}) {
    requireString(localPath, 'path', { max: 4096 });
    const absolute = path.resolve(baseDir || process.cwd(), localPath);
    let stat;
    try {
      stat = await fsp.stat(absolute);
    } catch {
      throw new AndroidDeviceError('FILE_NOT_FOUND', `找不到要推送的文件：${absolute}`, {
        hint: '确认路径正确，相对路径以当前会话工作目录为基准。',
      });
    }
    if (!stat.isFile()) throw new AndroidDeviceError('FILE_NOT_FOUND', `不是文件：${absolute}`);
    const serial = (await this.resolveDevice(device, signal)).serial;
    const name = path.basename(absolute);
    const remote = typeof remotePath === 'string' && remotePath.trim() ? remotePath.trim() : `/sdcard/Download/${name}`;
    const result = await this.adb.run(['push', absolute, remote], {
      serial,
      signal,
      timeoutMs: Math.max(this.config.commandTimeoutMs, 300000),
    });
    if (result.exitCode !== 0) {
      const output = normalizeTextOutput(`${result.stdout}\n${result.stderr}`);
      throw new AndroidDeviceError('FILE_TRANSFER_FAILED', '推送文件到设备失败', {
        hint: output.slice(-500) || '确认设备在线、存储可写且目标路径有效。',
        details: { exitCode: result.exitCode, output: output.slice(-1200) },
      });
    }
    return { pushed: true, device: serial, path: absolute, remotePath: remote, bytes: stat.size };
  }

  /** Pull a file from the device to this computer (adb pull). */
  async pullFile({ remotePath, localPath, device, signal } = {}) {
    requireString(remotePath, 'remotePath', { max: 4096 });
    const remote = remotePath.trim();
    const serial = (await this.resolveDevice(device, signal)).serial;
    const name = path.basename(remote.replace(/[/\\]+$/, '')) || 'file';
    let absolute;
    if (typeof localPath === 'string' && localPath.trim()) {
      absolute = path.resolve(localPath.trim());
      let localStat;
      try {
        localStat = await fsp.stat(absolute);
        if (localStat.isDirectory()) absolute = path.join(absolute, name);
      } catch { /* destination does not exist yet — adb pull creates it */ }
    } else {
      await fsp.mkdir(this.artifactDir, { recursive: true });
      absolute = path.join(this.artifactDir, `pull-${safeName(serial)}-${fileStamp()}-${name}`);
    }
    const result = await this.adb.run(['pull', remote, absolute], {
      serial,
      signal,
      timeoutMs: Math.max(this.config.commandTimeoutMs, 300000),
    });
    if (result.exitCode !== 0) {
      const output = normalizeTextOutput(`${result.stdout}\n${result.stderr}`);
      throw new AndroidDeviceError('FILE_TRANSFER_FAILED', '从设备拉取文件失败', {
        hint: output.slice(-500) || `确认设备上存在 ${remote} 且设备在线。`,
        details: { exitCode: result.exitCode, output: output.slice(-1200) },
      });
    }
    let stat;
    try {
      stat = await fsp.stat(absolute);
    } catch {
      throw new AndroidDeviceError('FILE_TRANSFER_FAILED', `拉取完成但本地文件缺失：${absolute}`, {
        hint: 'adb pull 报告成功但本地没有生成文件，请检查目标路径。',
      });
    }
    return { pulled: true, device: serial, remotePath: remote, path: absolute, bytes: stat.size };
  }

  /**
   * Apply device compatibility toggles (dark mode / font scale / display
   * density). Previous values are remembered per serial so
   * `android_compat_reset` can restore exactly what we touched.
   */
  async compatSet({ dark, fontScale, density, device, signal } = {}) {
    if (dark === undefined && fontScale === undefined && density === undefined) {
      throw new AndroidDeviceError('INVALID_ARGUMENT', 'dark / fontScale / density 至少提供一个', {
        hint: '例如 android_compat_set { dark: "yes" }；恢复用 android_compat_reset。',
      });
    }
    const serial = (await this.resolveDevice(device, signal)).serial;
    if (!this.compatHistory.has(serial)) this.compatHistory.set(serial, {});
    const history = this.compatHistory.get(serial);
    const applied = [];
    let darkEffective;
    let darkAttempt;
    let darkProfile;
    if (dark !== undefined) {
      if (dark !== 'yes' && dark !== 'no' && dark !== 'auto') {
        throw new AndroidDeviceError('INVALID_ARGUMENT', 'dark 必须是 yes、no 或 auto');
      }
      if (history.dark === undefined) {
        // Dark mode is ROM-specific: AOSP honors `cmd uimode night`, while
        // MIUI 12 writes `system dark_mode_enable` AND `secure ui_night_mode`
        // together and ignores `cmd uimode` entirely. Record every mechanism
        // we may touch so reset can restore the exact previous state. All
        // three reads ride one adb spawn (echo separators, same pattern as
        // deviceInfo) instead of three process spawns.
        const read = await this.adb.run(
          ['shell', 'cmd uimode night; echo ==CSEP==; settings get system dark_mode_enable; echo ==CSEP==; settings get secure ui_night_mode'],
          { serial, signal },
        );
        // Parse stdout only: MIUI prints harmless stack traces to stderr for
        // these calls, and appending stderr would corrupt the last segment
        // (the restored value) with extra lines. Each segment is then reduced
        // to its first line and validated, so a stray diagnostic line can
        // never become part of a shell command later in compatReset.
        const parts = normalizeTextOutput(read.stdout)
          .split('==CSEP==')
          .map((part) => (part.trim().split(/\r?\n/)[0] || '').trim());
        const uiModeMatch = (parts[0] || '').match(/Night mode:\s*(\w+)/i);
        // Distinguish three outcomes so reset never guesses:
        //   digits  → restore with `put <value>`
        //   'null'  → the key was absent, restore with `delete`
        //   undefined → unparseable diagnostic; leave the key untouched
        const readSetting = (value) => {
          const text = String(value || '').trim();
          if (text === 'null') return 'null';
          return /^\d+$/.test(text) ? text : undefined;
        };
        history.dark = {
          uiMode: uiModeMatch ? uiModeMatch[1].toLowerCase() : null,
          miuiDark: readSetting(parts[1]),
          uiNightMode: readSetting(parts[2]),
        };
      }
      // Probe strategies in ROM-aware order and keep the one that actually
      // moves the framework, so this device is negotiated once instead of on
      // every call. Verification reads `dumpsys uimode`; a vendor skin service
      // that owns dark mode (MIUI/HyperOS) simply fails every strategy and is
      // reported honestly instead of pretending success.
      const profile = await this.romProfile(serial, signal);
      darkProfile = profile;
      const targetNightMode = dark === 'yes' ? 2 : dark === 'no' ? 1 : null;
      darkAttempt = await this.#applyDarkMode({ serial, signal, mode: dark, targetNightMode, profile });
      applied.push(`深色=${dark}`);
      darkEffective = darkAttempt.effective;
      if (darkEffective === false) {
        this.logger?.warn?.(`[dsh-android-device] dark mode not effective on ${profile.romLabel} (${darkAttempt.strategy})`);
      }
    }
    if (fontScale !== undefined) {
      const scale = parseNumber(fontScale, { name: 'fontScale', min: 0.5, max: 2 });
      if (history.fontScale === undefined) {
        const read = await this.adb.run(['shell', 'settings get system font_scale'], { serial, signal });
        const value = normalizeTextOutput(read.stdout).trim();
        history.fontScale = value && value !== 'null' ? value : '1.0';
      }
      const result = await this.adb.run(['shell', `settings put system font_scale ${scale}`], { serial, signal });
      this.#checkAdbResult(result, 'COMPAT_FAILED', '设置字体缩放失败');
      applied.push(`字体缩放=${scale}`);
    }
    if (density !== undefined) {
      const dpi = parseInteger(density, { name: 'density', min: 120, max: 800 });
      if (history.density === undefined) {
        const read = await this.adb.run(['shell', 'wm density'], { serial, signal });
        const out = normalizeTextOutput(`${read.stdout}\n${read.stderr}`);
        const overrideMatch = out.match(/Override density:\s*(\d+)/i);
        history.density = overrideMatch ? Number(overrideMatch[1]) : 'reset';
      }
      const result = await this.adb.run(['shell', `wm density ${dpi}`], { serial, signal });
      this.#checkAdbResult(result, 'COMPAT_FAILED', '设置显示密度失败');
      applied.push(`密度=${dpi}`);
    }
    let romWarning = '';
    if (darkEffective === false && darkProfile) {
      romWarning = darkProfile.prefersVendorDarkKeys
        ? `检测到 ${darkProfile.romLabel}：深色模式由厂商皮肤服务控制，shell 切换后应用外观可能不变，请在观察画面确认实际效果。`
        : `已在 ${darkProfile.romLabel} 上依次尝试 AOSP 与厂商深色开关，框架夜间模式未切换；请在观察画面确认实际效果。`;
    }

    return {
      device: serial,
      applied,
      ...(darkEffective !== undefined ? { darkEffective } : {}),
      ...(darkAttempt && darkAttempt.strategy !== 'unavailable' ? { darkStrategy: darkAttempt.strategy } : {}),
      hint: `${romWarning ? `${romWarning} ` : ''}用 android_compat_reset 恢复修改前的状态。`,
    };
  }

  /**
   * Ordered dark-mode strategies for one ROM. MIUI/HyperOS only react to their
   * own keys, so those lead there; stock Android reacts to `cmd uimode night`,
   * so it leads everywhere else. The remaining strategies stay as fallbacks.
   */
  #darkStrategies(profile, mode) {
    const vendorKey = mode === 'yes' ? 1 : 0;
    const uiNightMode = mode === 'yes' ? 2 : mode === 'auto' ? 0 : 1;
    const aosp = { id: 'aosp', commands: [`cmd uimode night ${mode}`] };
    const secure = { id: 'secure', commands: [`settings put secure ui_night_mode ${uiNightMode}`] };
    const vendorKeys = {
      id: 'vendor-keys',
      commands: [
        `settings put system dark_mode_enable ${vendorKey}`,
        `settings put secure ui_night_mode ${uiNightMode}`,
      ],
    };
    return profile && profile.prefersVendorDarkKeys
      ? [vendorKeys, aosp, secure]
      : [aosp, secure, vendorKeys];
  }

  /** Run one strategy's commands; failures are recorded, never thrown. */
  async #runDarkStrategy(serial, signal, strategy) {
    let lastError;
    for (const command of strategy.commands) {
      try {
        const result = await this.adb.run(['shell', command], { serial, signal });
        if (result.exitCode !== 0) lastError = `exit ${result.exitCode}: ${command}`;
      } catch (error) {
        if (error instanceof AndroidDeviceError && error.code === 'ABORTED') throw error;
        lastError = error instanceof Error ? error.message : String(error);
      }
    }
    return lastError;
  }

  /** Framework night mode (2 = yes, 1 = no), or undefined when unreadable. */
  async #readNightMode(serial, signal) {
    try {
      const verify = await this.adb.run(['shell', 'dumpsys uimode'], { serial, signal });
      const match = normalizeTextOutput(`${verify.stdout}\n${verify.stderr}`).match(/mNightMode=(-?\d+)/);
      return match ? Number(match[1]) : undefined;
    } catch (error) {
      if (error instanceof AndroidDeviceError && error.code === 'ABORTED') throw error;
      return undefined;
    }
  }

  /**
   * Apply dark mode by probing strategies in ROM-aware order and verifying the
   * framework state after each. The winner is cached per serial so later calls
   * cost one write plus one verify; a device where nothing works is marked
   * unavailable (cleared by compatReset) and reported honestly.
   */
  async #applyDarkMode({ serial, signal, mode, targetNightMode, profile }) {
    const strategies = this.#darkStrategies(profile, mode);
    if (mode === 'auto' || targetNightMode === null) {
      // "Follow system" has no single target to verify; apply the ROM-preferred
      // strategy and the generic secure key, and report an unknown effect.
      await this.#runDarkStrategy(serial, signal, strategies[0]);
      await this.#runDarkStrategy(serial, signal, strategies[1]);
      return { strategy: strategies[0].id, effective: null };
    }
    if (this.darkUnavailable.has(serial)) {
      return { strategy: 'unavailable', effective: false };
    }
    const cached = this.darkStrategyCache.get(serial);
    if (cached) {
      const known = strategies.find((strategy) => strategy.id === cached);
      if (known) {
        await this.#runDarkStrategy(serial, signal, known);
        const observed = await this.#readNightMode(serial, signal);
        // An unreadable verification (undefined) must not invalidate a strategy
        // that worked before; only an observed mismatch does.
        if (observed === undefined || observed === targetNightMode) {
          return { strategy: known.id, effective: observed === undefined ? null : true };
        }
        this.darkStrategyCache.delete(serial);
      }
    }
    for (const strategy of strategies) {
      await this.#runDarkStrategy(serial, signal, strategy);
      const observed = await this.#readNightMode(serial, signal);
      if (observed === targetNightMode) {
        this.darkStrategyCache.set(serial, strategy.id);
        return { strategy: strategy.id, effective: true };
      }
    }
    this.darkUnavailable.add(serial);
    return { strategy: 'unavailable', effective: false };
  }

  /** Restore the compatibility toggles changed by `compatSet` for one device. */
  async compatReset({ device, signal } = {}) {
    const serial = (await this.resolveDevice(device, signal)).serial;
    const history = this.compatHistory.get(serial);
    const restored = [];
    if (history) {
      if (history.dark) {
        const prev = history.dark;
        const restoreCommands = [];
        if (prev.uiMode) restoreCommands.push(`cmd uimode night ${prev.uiMode}`);
        // `undefined` means the original read was unparseable; leaving the key
        // as it is now beats guessing (a delete could drop a value the device
        // genuinely had before this session).
        const settingCommand = (key, value) => {
          if (value === undefined) return undefined;
          return value === 'null' ? `settings delete ${key}` : `settings put ${key} ${value}`;
        };
        const darkRestore = settingCommand('system dark_mode_enable', prev.miuiDark);
        const nightRestore = settingCommand('secure ui_night_mode', prev.uiNightMode);
        if (darkRestore) restoreCommands.push(darkRestore);
        if (nightRestore) restoreCommands.push(nightRestore);
        for (const command of restoreCommands) {
          const result = await this.adb.run(['shell', command], { serial, signal });
          this.#checkAdbResult(result, 'COMPAT_FAILED', `恢复深色模式失败（${command}）`);
        }
        restored.push(`深色=${prev.uiMode || prev.uiNightMode || 'no'}`);
      }
      if (history.fontScale) {
        const result = await this.adb.run(['shell', `settings put system font_scale ${history.fontScale}`], { serial, signal });
        this.#checkAdbResult(result, 'COMPAT_FAILED', '恢复字体缩放失败');
        restored.push(`字体缩放=${history.fontScale}`);
      }
      if (history.density) {
        const command = history.density === 'reset' ? 'wm density reset' : `wm density ${history.density}`;
        const result = await this.adb.run(['shell', command], { serial, signal });
        this.#checkAdbResult(result, 'COMPAT_FAILED', '恢复显示密度失败');
        restored.push(history.density === 'reset' ? '密度=物理默认' : `密度=${history.density}`);
      }
      this.compatHistory.delete(serial);
    }
    // A reset is often the user fixing something by hand: drop the negotiated
    // strategy so the next compat call re-probes instead of trusting a stale
    // negative result.
    this.darkStrategyCache.delete(serial);
    this.darkUnavailable.delete(serial);
    return { device: serial, changed: restored.length > 0, restored };
  }

  /** Static per-device facts for the observation panel (cached per serial). */
  async deviceInfo({ device, signal } = {}) {
    const serial = (await this.resolveDevice(device, signal)).serial;
    const cached = this.deviceInfoCache.get(serial);
    if (cached) return { ...cached };
    // One spawn covers identity, OS, screen and every vendor property the ROM
    // profile needs, so the compatibility layer costs nothing extra.
    const baseQueries = [
      'getprop ro.product.model',
      'getprop ro.build.version.release',
      'getprop ro.build.version.sdk',
      'getprop ro.product.cpu.abi',
      'wm size',
      'wm density',
    ];
    const romQueries = ROM_PROPS.map((prop) => `getprop ${prop}`);
    const query = [...baseQueries, ...romQueries].join('; echo ==DSEP==; ');
    const result = await this.adb.run(['shell', query], { serial, signal });
    if (!normalizeTextOutput(result.stdout).trim()) {
      throw new AndroidDeviceError('DEVICE_INFO_FAILED', '读取设备信息失败', {
        hint: result.stderr || '确认设备在线且已授权 USB 调试。',
      });
    }
    const parts = normalizeTextOutput(result.stdout).split('==DSEP==').map((part) => part.trim());
    const wmPreference = (text, label) => {
      const override = text.match(new RegExp(`Override ${label}:\\s*(\\S+)`))?.[1];
      const physical = text.match(new RegExp(`Physical ${label}:\\s*(\\S+)`))?.[1];
      return override || physical || '';
    };
    const romProps = {};
    ROM_PROPS.forEach((prop, index) => {
      const value = parts[baseQueries.length + index] || '';
      // `getprop` prints an empty line for a missing property; keep values raw.
      if (value && value !== 'null') romProps[prop] = value;
    });
    const profile = parseRomProfile({
      manufacturer: romProps['ro.product.manufacturer'],
      brand: romProps['ro.product.brand'],
      miui: romProps['ro.miui.ui.version.name'],
      hyperos: romProps['ro.mi.os.version.name'],
      emui: romProps['ro.build.version.emui'],
      oplus: romProps['ro.oplus.version'],
      vivo: romProps['ro.vivo.os.version'],
      oneui: romProps['ro.build.version.oneui'],
    });
    const info = {
      device: serial,
      model: parts[0] || '',
      androidVersion: parts[1] || '',
      apiLevel: parts[2] || '',
      abi: parts[3] || '',
      screenSize: wmPreference(parts[4] || '', 'size'),
      screenDensity: wmPreference(parts[5] || '', 'density'),
      manufacturer: profile.manufacturer,
      brand: profile.brand,
      rom: profile.romLabel,
      romFamily: profile.family,
    };
    this.deviceInfoCache.set(serial, info);
    this.romCache.set(serial, profile);
    return { ...info };
  }

  /**
   * ROM capability profile for one device, reusing the device-info snapshot.
   * Falls back to a plain AOSP profile when detection fails, so callers never
   * need to special-case an unknown device.
   */
  async romProfile(serial, signal) {
    const cached = this.romCache.get(serial);
    if (cached) return cached;
    try {
      await this.deviceInfo({ device: serial, signal });
      return this.romCache.get(serial) || parseRomProfile({});
    } catch {
      return parseRomProfile({});
    }
  }

  /**
   * Foreground app / activity for the observation panel. Best-effort: returns
   * an empty focus instead of throwing when dumpsys yields nothing.
   *
   * Every Android generation names the focused window differently
   * (`mCurrentFocus`, `mFocusedApp`, `mResumedActivity`, `topResumedActivity`,
   * and Android 12+ prefers the last two), so all sources are read in ONE
   * spawn and the first one that yields a `pkg/activity` pair wins. Parsing
   * only looks for that pair, which survives the surrounding format changes.
   */
  async currentFocus({ device, signal } = {}) {
    const serial = (await this.resolveDevice(device, signal)).serial;
    const extractFocus = (result) => {
      const lines = normalizeTextOutput(`${result.stdout}\n${result.stderr}`).split(/\r?\n/);
      for (const line of lines) {
        // Accept any `Window{…}`, `ActivityRecord{…}` or `mFocusedApp=` wrapper:
        // the stable part is the `package/Activity` token inside it.
        const match = line.match(/([A-Za-z][\w.]*)\/([\w.$]+)/);
        if (!match) continue;
        const focus = `${match[1]}/${match[2]}`;
        if (focus.includes('/') && focus.length < 240) return focus;
      }
      return '';
    };
    // Fast path: `dumpsys window | grep -m1 mCurrentFocus` is the lightest
    // single dumpsys and works on most devices. Only probe `dumpsys activity`
    // when the window dump yields no usable focus (e.g. some newer ROMs).
    const run = (command) => this.adb.run(['shell', command], {
      serial,
      signal,
      timeoutMs: Math.min(this.config.commandTimeoutMs, 10000),
    });
    try {
      const fast = await run('dumpsys window | grep -m1 mCurrentFocus');
      let focus = extractFocus(fast);
      if (focus) return { device: serial, focus };
      const fallback = await run('dumpsys activity activities | grep -m1 -E "mResumedActivity|topResumedActivity|mFocusedApp"');
      focus = extractFocus(fallback);
      if (focus) return { device: serial, focus };
      return { device: serial, focus: '' };
    } catch (error) {
      if (error instanceof AndroidDeviceError && error.code === 'ABORTED') throw error;
      return { device: serial, focus: '' };
    }
  }

  // -------------------------------------------------------------- Panel stream/RPC

  async handleRpc(action, params = {}, signal) {
    const p = params && typeof params === 'object' ? params : {};
    switch (action) {
      case 'state': {
        const listing = await this.listDevices({ signal });
        return {
          ...listing,
          defaultDevice: this.config.defaultDevice?.trim() || undefined,
          streamDefaults: { maxFps: this.config.maxFps },
          stream: this.streamInfo(this.streams.current),
        };
      }
      case 'list_devices':
      case 'refresh_devices':
        return this.listDevices({ signal });
      case 'start_stream': {
        const device = await this.resolveDevice(p.device, signal);
        const maxFps = p.fps === undefined
          ? undefined
          : parseInteger(p.fps, { name: 'fps', min: 0, max: 120 });
        const stream = await this.streams.start(device, p.mode, signal, { maxFps });
        this.recordActivity({ kind: 'stream', name: 'connect', ok: true, summary: `连接投屏：${stream.device.serial}` });
        return { stream: this.streamInfo(stream) };
      }
      case 'stop_stream':
        await this.streams.stop('user');
        this.recordActivity({ kind: 'stream', name: 'disconnect', ok: true, summary: '断开投屏' });
        return { stopped: true };
      case 'stream_status':
        return { stream: this.streamInfo(this.streams.current) };
      case 'device_info':
        return this.deviceInfo({ device: p.device, signal });
      case 'current_focus':
        return this.currentFocus({ device: p.device, signal });
      case 'activity':
        return this.listActivity(p);
      case 'activity_detail':
        return this.activityDetail(p.seq);
      default:
        throw new AndroidDeviceError('UNKNOWN_ACTION', `未知的面板操作：${action}`);
    }
  }

  async dispose() {
    try {
      await this.streams.stop('plugin unload');
    } catch (error) {
      this.logger?.warn?.('[dsh-android-device] dispose failed:', error instanceof Error ? error.message : String(error));
    }
  }
}

export { serializeError, toAndroidError };
