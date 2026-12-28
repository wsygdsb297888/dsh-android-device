import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AndroidDeviceError } from './errors.js';
import { abortError, normalizeTextOutput } from './util.js';

const DEFAULT_MAX_CAPTURE = 32 * 1024 * 1024;

/**
 * How long `selectDevice` may reuse a `adb devices -l` snapshot. Every tool
 * call resolves its device first, and each listing is a full adb process
 * spawn (~40–70 ms on Windows); hot repeated calls (AI tapping several times
 * in a row, the panel's focus poll) reuse this window instead. Explicit
 * `listDevices()` calls always run fresh and refresh the snapshot.
 */
export const DEVICE_LIST_CACHE_TTL_MS = 2000;

/**
 * Parse the stdout of `adb devices -l`.
 * @param {string} output
 */
export function parseAdbDevices(output) {
  const devices = [];
  for (const rawLine of String(output).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || /^List of devices attached/i.test(line) || line.startsWith('*')) continue;
    // Ignore daemon/adb informational lines. Real rows are `<serial> <state> [key:value…]`.
    const row = line.match(/^(\S+)\s+(no permissions|device|offline|unauthorized|recovery|sideload|bootloader|host|authorizing|connecting|unknown)(?:\s+(.*))?$/i);
    if (!row) continue;
    const serial = row[1];
    const state = row[2].toLowerCase();
    const tokens = row[3] ? row[3].split(/\s+/) : [];
    /** @type {Record<string, string>} */
    const attributes = {};
    for (const token of tokens) {
      const colon = token.indexOf(':');
      if (colon > 0) attributes[token.slice(0, colon)] = token.slice(colon + 1);
    }
    devices.push({
      serial,
      state,
      online: state === 'device',
      ...(attributes.model ? { model: attributes.model.replace(/_/g, ' ') } : {}),
      ...(attributes.product ? { product: attributes.product } : {}),
      ...(attributes.device ? { device: attributes.device } : {}),
      ...(attributes.transport_id ? { transportId: attributes.transport_id } : {}),
    });
  }
  return devices;
}

export function deviceStateProblem(device) {
  switch (device?.state) {
    case 'unauthorized':
      return {
        code: 'DEVICE_UNAUTHORIZED',
        message: `设备 ${device.serial} 尚未授权 USB 调试`,
        hint: '请在手机上解锁并点“允许 USB 调试”（可勾选始终允许），然后重试。',
      };
    case 'offline':
      return {
        code: 'DEVICE_OFFLINE',
        message: `设备 ${device.serial} 处于离线状态`,
        hint: '重新插拔 USB 数据线、切换数据口，或重新开关无线调试后重试。',
      };
    case 'no permissions':
    case 'authorizing':
    case 'connecting':
      return {
        code: 'DEVICE_UNAVAILABLE',
        message: `设备 ${device.serial} 当前不可用（${device.state}）`,
        hint: '检查 USB 驱动、数据线和手机上的调试授权弹窗。',
      };
    default:
      return {
        code: 'DEVICE_UNAVAILABLE',
        message: `设备 ${device.serial} 当前不可用（${device.state}）`,
        hint: '确认设备已解锁、已开启开发者选项和 USB 调试，然后刷新设备列表。',
      };
  }
}

/**
 * Thin wrapper over DSH's managed subprocess service for adb commands and
 * long-lived adb server processes.
 */
export class AdbClient {
  /**
   * @param {any} ctx
   * @param {any} config
   * @param {{ info?: Function, warn?: Function, error?: Function }} [logger]
   */
  constructor(ctx, config, logger) {
    this.ctx = ctx;
    this.config = config;
    this.logger = logger || console;
    // Keep the service object from construction: cleanup (reverse --remove,
    // terminating the server) can run after this plugin's context is inactive.
    // Reading ctx.subprocess at that time throws "inactive context".
    this.subprocess = ctx.subprocess;
    /** @type {Promise<{path: string, source: string}> | undefined} */
    this.adbPathPromise = undefined;
    /** @type {{at: number, listing: {adbPath: string, adbSource: string, devices: Array, onlineCount: number} | null}} */
    this.listCache = { at: 0, listing: null };
  }

  async resolveExecutable(command) {
    return this.subprocess.resolveExecutable(command);
  }

  /** Locate adb: configured value first, then PATH and standard SDK locations. */
  async resolveAdbPath() {
    if (!this.adbPathPromise) {
      this.adbPathPromise = this.#resolveAdbPath().catch((error) => {
        this.adbPathPromise = undefined;
        throw error;
      });
    }
    return this.adbPathPromise;
  }

  async #resolveAdbPath() {
    const configured = this.config.adbPath || 'adb';
    const attempts = [];
    const tryResolve = async (candidate, source) => {
      if (!candidate) return undefined;
      try {
        const resolved = await this.resolveExecutable(candidate);
        return { path: resolved, source };
      } catch (error) {
        attempts.push(`${candidate}: ${error instanceof Error ? error.message : String(error)}`);
        if (path.isAbsolute(candidate) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return { path: candidate, source };
        }
        return undefined;
      }
    };

    const configuredResult = await tryResolve(configured, configured === 'adb' ? 'PATH' : 'config.adbPath');
    if (configuredResult) return configuredResult;

    const envCandidates = [];
    const push = (value, source) => {
      if (typeof value === 'string' && value.trim()) envCandidates.push([value.trim(), source]);
    };
    push(process.env.DSH_ANDROID_ADB_PATH, 'env.DSH_ANDROID_ADB_PATH');
    for (const rootName of ['ANDROID_HOME', 'ANDROID_SDK_ROOT']) {
      const root = process.env[rootName];
      if (root) {
        push(path.join(root, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb'), `env.${rootName}`);
      }
    }
    if (process.env.LOCALAPPDATA) {
      push(path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk', 'platform-tools', 'adb.exe'), 'LocalAppData Android SDK');
    }
    if (process.env.HOME) {
      push(path.join(process.env.HOME, 'Android', 'Sdk', 'platform-tools', 'adb'), 'HOME Android SDK');
    }
    for (const rootName of ['QTSCRCPY_HOME', 'SCRCPY_HOME']) {
      const root = process.env[rootName];
      if (root) push(path.join(root, process.platform === 'win32' ? 'adb.exe' : 'adb'), `env.${rootName}`);
    }

    for (const [candidate, source] of envCandidates) {
      const result = await tryResolve(candidate, source);
      if (result) return result;
    }
    // A custom/broken config should not prevent a usable PATH adb from working.
    const pathResult = await tryResolve('adb', 'PATH fallback');
    if (pathResult) return pathResult;

    throw new AndroidDeviceError('ANDROID_ADB_NOT_FOUND', `找不到 adb（配置值：${configured}）`, {
      hint: '安装 Android platform-tools，或在插件配置 config.adbPath 中填写 adb 可执行文件的绝对路径，然后重新加载插件。',
      details: { configured, attempts },
    });
  }

  /**
   * Spawn a managed adb process without a timeout. Callers own termination.
   * @param {string[]} args adb arguments (serial is inserted automatically).
   */
  async spawn(args, options = {}) {
    const { path: adbPath } = await this.resolveAdbPath();
    const argv = [...(options.serial ? ['-s', options.serial] : []), ...args];
    const cwd = options.cwd || os.tmpdir();
    const spec = {
      argv: [adbPath, ...argv],
      cwd,
      stdio: {
        stdin: 'ignore',
        stdout: 'pipe',
        stderr: 'pipe',
      },
      graceMs: options.graceMs ?? 1500,
    };
    return this.subprocess.spawn(spec);
  }

  /**
   * Run one bounded adb command and collect stdout/stderr.
   * @param {string[]} args
   * @param {{serial?: string, timeoutMs?: number, signal?: AbortSignal, binary?: boolean,
   *          maxCaptureBytes?: number, cwd?: string}} [options]
   */
  async run(args, options = {}) {
    const timeoutMs = options.timeoutMs ?? this.config.commandTimeoutMs;
    const maxCaptureBytes = options.maxCaptureBytes ?? Math.max(DEFAULT_MAX_CAPTURE, this.config.maxOutputBytes * 16);
    const handle = await this.spawn(args, { serial: options.serial, cwd: options.cwd });
    const stdoutChunks = [];
    const stderrChunks = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let overflow = false;
    const collect = (chunks, chunk, stream) => {
      if (overflow) return;
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (stream === 'stdout') stdoutBytes += buffer.length;
      else stderrBytes += buffer.length;
      if (stdoutBytes + stderrBytes > maxCaptureBytes) {
        overflow = true;
        handle.terminate();
        return;
      }
      chunks.push(buffer);
    };
    handle.stdout?.on('data', (chunk) => collect(stdoutChunks, chunk, 'stdout'));
    handle.stderr?.on('data', (chunk) => collect(stderrChunks, chunk, 'stderr'));

    let timedOut = false;
    let aborted = false;
    const timer = setTimeout(() => {
      timedOut = true;
      handle.terminate();
    }, Math.max(100, timeoutMs));
    const onAbort = () => {
      aborted = true;
      handle.terminate();
    };
    if (options.signal) {
      if (options.signal.aborted) {
        clearTimeout(timer);
        handle.terminate();
        throw abortError();
      }
      options.signal.addEventListener('abort', onAbort, { once: true });
    }

    let outcome;
    let spawnError;
    try {
      outcome = await handle.done;
    } catch (error) {
      spawnError = error;
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
    }

    if (timedOut) {
      throw new AndroidDeviceError('COMMAND_TIMEOUT', `adb 命令执行超时（${timeoutMs} ms）`, {
        hint: '确认设备在线且已解锁；必要时增大 config.commandTimeoutMs，或把耗时命令拆开执行。',
        details: { args: redactArgs(args), timeoutMs },
      });
    }
    if (aborted) throw abortError();
    if (spawnError) {
      throw new AndroidDeviceError('ADB_EXECUTION_FAILED', `无法启动 adb：${spawnError instanceof Error ? spawnError.message : String(spawnError)}`, {
        hint: '检查 config.adbPath 是否指向可执行文件，以及该进程是否有执行权限。',
        cause: spawnError,
      });
    }
    if (overflow) {
      throw new AndroidDeviceError('OUTPUT_TOO_LARGE', `adb 命令输出超过 ${maxCaptureBytes} 字节上限`, {
        hint: '减少输出量（例如缩小 logcat lines、给 shell 命令加 head/过滤条件）后重试。',
      });
    }

    const stdoutBuffer = Buffer.concat(stdoutChunks);
    const stderrBuffer = Buffer.concat(stderrChunks);
    const result = {
      stdoutBuffer,
      stderrBuffer,
      stdout: normalizeTextOutput(stdoutBuffer.toString('utf8')),
      stderr: normalizeTextOutput(stderrBuffer.toString('utf8')),
      exitCode: outcome.exitCode,
      signal: outcome.signal,
    };
    if (options.binary) return result;
    return result;
  }

  /** List devices and normalize common adb failure modes. */
  async listDevices(signal) {
    const adb = await this.resolveAdbPath();
    const result = await this.run(['devices', '-l'], { signal });
    if (result.exitCode !== 0) {
      throw new AndroidDeviceError('ADB_SERVER_ERROR', `adb devices 执行失败（退出码 ${result.exitCode}）`, {
        hint: result.stderr || '检查 adb server 是否被其他程序占用或终止，然后重试。',
        details: { exitCode: result.exitCode, stderr: result.stderr },
      });
    }
    // Some adb builds print daemon start notices on stdout. Only lines that
    // contain a tab-separated state are real device rows.
    const deviceLines = result.stdout
      .split(/\r?\n/)
      .filter((line) => line.trim() && !/^List of devices attached/i.test(line.trim()) && !line.trim().startsWith('*'))
      .join('\n');
    const devices = parseAdbDevices(deviceLines);
    const listing = {
      adbPath: adb.path,
      adbSource: adb.source,
      devices,
      onlineCount: devices.filter((device) => device.online).length,
    };
    this.listCache = { at: Date.now(), listing };
    return listing;
  }

  /** Listing snapshot with a short TTL, used by hot device-resolution paths. */
  async #cachedListing(signal) {
    const cached = this.listCache;
    // The snapshot (and the device objects inside it) is shared across callers
    // for its TTL: treat it as read-only. Every current consumer only reads
    // `serial`/`state`/`online`, and `listDevices()` always replaces the whole
    // snapshot, so a stale object can never be mutated in place.
    if (cached.listing && Date.now() - cached.at < DEVICE_LIST_CACHE_TTL_MS) {
      return cached.listing;
    }
    return this.listDevices(signal);
  }

  /**
   * Resolve the requested/default/only online device with actionable errors.
   * @param {string | undefined} requested
   */
  async selectDevice(requested, signal) {
    const listing = await this.#cachedListing(signal);
    const requestedSerial = (typeof requested === 'string' && requested.trim()) || undefined;
    const defaultSerial = this.config.defaultDevice?.trim() || undefined;
    const wanted = requestedSerial || defaultSerial;
    if (wanted) {
      const device = listing.devices.find((item) => item.serial === wanted);
      if (!device) {
        throw new AndroidDeviceError('DEVICE_NOT_FOUND', `未找到设备 ${wanted}`, {
          hint: listing.devices.length
            ? `当前连接：${listing.devices.map((item) => `${item.serial} (${item.state})`).join('、')}。`
            : '请连接真机并开启 USB 调试，然后重试。',
          details: { requested: wanted, devices: listing.devices },
        });
      }
      if (!device.online) {
        const problem = deviceStateProblem(device);
        throw new AndroidDeviceError(problem.code, problem.message, { hint: problem.hint, details: { device } });
      }
      return device;
    }
    const online = listing.devices.filter((device) => device.online);
    if (online.length === 1) return online[0];
    if (online.length > 1) {
      throw new AndroidDeviceError('MULTIPLE_DEVICES', `检测到 ${online.length} 台在线设备，请指定 device`, {
        hint: `在参数里传 device=<序列号>，或在 config.defaultDevice 中固定一台。在线设备：${online.map((item) => item.serial).join('、')}`,
        details: { devices: online },
      });
    }
    const problemDevice = listing.devices.find((item) => item.state === 'unauthorized')
      || listing.devices.find((item) => item.state === 'offline')
      || listing.devices[0];
    if (problemDevice) {
      const problem = deviceStateProblem(problemDevice);
      throw new AndroidDeviceError(problem.code, problem.message, { hint: problem.hint, details: { device: problemDevice } });
    }
    throw new AndroidDeviceError('NO_DEVICE', '没有发现安卓设备', {
      hint: '用支持数据传输的 USB 线连接手机，在开发者选项中开启 USB 调试，并在手机上允许本机调试授权；完成后刷新设备。',
    });
  }
}

/** Keep error details concise and avoid leaking huge paths. */
export function redactArgs(args) {
  return args.slice(0, 24).map((arg) => (arg.length > 240 ? `${arg.slice(0, 237)}...` : arg));
}
