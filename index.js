import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
// Self-contained zod runtime (v4.4.3 subset) so a directory-linked local bundle
// works without relying on profile-level dependency hoisting.
import { z } from './vendor/zod/index.js';
import { AndroidDeviceError, serializeError } from './src/errors.js';
import { AndroidDeviceService, buildActivityDetail, summarizeAndroidTool } from './src/service.js';
import { acceptWebSocket } from './src/ws.js';

/** Stable Loader identity. */
export const name = 'dsh-android-device';

/** Host services required by the implementation and its Agent tools. */
export const inject = ['tools', 'subprocess', 'webServer'];

/**
 * All tunables are configuration, never hardcoded absolute paths. The bundle
 * patch supplies local detected values for this machine; the defaults below
 * probe PATH/environment and allow moving adb/scrcpy without editing code.
 */
export const Config = z.object({
  adbPath: z.string().default('adb'),
  scrcpyServerPath: z.string().default(''),
  scrcpyPath: z.string().default(''),
  defaultDevice: z.string().default(''),
  commandTimeoutMs: z.number().int().min(1000).max(600000).default(30000),
  maxOutputBytes: z.number().int().min(1024).max(4194304).default(65536),
  logcatDefaultLines: z.number().int().min(1).max(5000).default(200),
  // 0 omits max_fps/max_size so scrcpy uses the device display's native
  // refresh rate and resolution (matching QtScrcpy's MaxFps=0 baseline).
  maxFps: z.number().int().min(0).max(120).default(0),
  maxSize: z.number().int().min(0).max(4096).default(0),
  bitrate: z.number().int().min(500000).max(50000000).default(8000000),
  streamMode: z.enum(['auto', 'scrcpy', 'screencap']).default('auto'),
  streamStartupTimeoutMs: z.number().int().min(2000).max(60000).default(12000),
  screenshotIntervalMs: z.number().int().min(200).max(5000).default(500),
  artifactDir: z.string().default(''),
}).default({});

const API_PREFIX = '/api/android-device';
const RPC_PATH = `${API_PREFIX}/rpc`;
const STREAM_PATH = `${API_PREFIX}/stream`;
// DSH's prefix route matcher compares `pathname === prefix` or
// `pathname.startsWith(`${prefix}/`)`; a trailing slash here would turn the
// delimiter into `//` and never match.
const ARTIFACT_PREFIX = `${API_PREFIX}/artifact`;
const MAX_RPC_BODY = 1024 * 1024;

export function apply(ctx, rawConfig = {}) {
  const config = Config.parse(rawConfig ?? {});
  const logger = ctx.logger ?? console;
  const service = new AndroidDeviceService(ctx, config, logger);
  ctx.effect(() => {
    const disposers = [];
    disposers.push(...registerTools(ctx, service));
    disposers.push(...registerRoutes(ctx, service, logger));
    disposers.push(registerToolObserver(ctx, service, logger));
    return () => {
      for (const dispose of disposers.reverse()) {
        try { dispose(); } catch (error) { logger.warn?.('[dsh-android-device] cleanup failed:', error); }
      }
      void service.dispose();
    };
  }, 'dsh-android-device: tools and routes');
}

/**
 * Observe every android_* tool outcome for the panel's read-only activity
 * feed. Observation is strictly read-only and fully guarded: it must never
 * alter or break tool dispatch.
 */
function registerToolObserver(ctx, service, logger) {
  return ctx.on('tools/result', (execution, result) => {
    try {
      if (!execution || typeof execution.name !== 'string' || !execution.name.startsWith('android_')) return;
      const ok = !(result && result.isError);
      const value = ok ? result.value : undefined;
      const error = ok ? undefined : (result.error || undefined);
      const agentId = execution.agent && execution.agent.id !== undefined ? String(execution.agent.id) : undefined;
      const entry = service.recordActivity({
        kind: 'tool',
        name: execution.name,
        agentId,
        ok,
        summary: summarizeAndroidTool(execution.name, value, error),
        detail: ok ? buildActivityDetail(execution.name, value) : undefined,
        url: ok && execution.name === 'android_screenshot' && value && typeof value.url === 'string' ? value.url : undefined,
      });
      logger.debug?.(`[dsh-android-device] activity #${entry.seq}: ${execution.name}${ok ? '' : ' (failed)'}`);
    } catch {
      // Swallow everything: feed failures are never tool failures.
    }
  });
}

// -------------------------------------------------------------------- HTTP routes

function errorStatus(code) {
  switch (code) {
    case 'INVALID_ARGUMENT':
    case 'UNKNOWN_ACTION':
    case 'APK_NOT_FOUND':
      return 400;
    case 'STREAM_NOT_FOUND':
      return 404;
    case 'NO_DEVICE':
    case 'MULTIPLE_DEVICES':
    case 'DEVICE_NOT_FOUND':
    case 'DEVICE_OFFLINE':
    case 'DEVICE_UNAUTHORIZED':
    case 'DEVICE_UNAVAILABLE':
    case 'APK_TOO_LARGE':
      return 409;
    default:
      return 500;
  }
}

function sendJson(res, status, value) {
  if (res.writableEnded) return;
  const body = Buffer.from(JSON.stringify(value), 'utf8');
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Length', String(body.length));
  res.end(body);
}

function sendFailure(res, error) {
  const safe = serializeError(error);
  sendJson(res, errorStatus(safe.code), { ok: false, error: safe });
}

async function readJsonBody(req, maxBytes) {
  const chunks = [];
  let total = 0;
  return new Promise((resolve, reject) => {
    const fail = (error) => {
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('error', onError);
      req.off('aborted', onAborted);
      reject(error);
    };
    const onData = (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        fail(new AndroidDeviceError('INVALID_ARGUMENT', `请求体过大（上限 ${maxBytes} 字节）`));
        req.resume();
        return;
      }
      chunks.push(chunk);
    };
    const onEnd = () => {
      req.off('data', onData);
      req.off('error', onError);
      req.off('aborted', onAborted);
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch (error) {
        reject(new AndroidDeviceError('INVALID_ARGUMENT', '请求 JSON 格式无效', { cause: error }));
      }
    };
    const onError = (error) => fail(new AndroidDeviceError('INVALID_ARGUMENT', `读取请求失败：${error.message}`, { cause: error }));
    const onAborted = () => fail(new AndroidDeviceError('ABORTED', '请求已取消'));
    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
    req.on('aborted', onAborted);
  });
}

function registerRoutes(ctx, service, logger) {
  const disposers = [];
  disposers.push(ctx.webServer.register({
    kind: 'exact',
    path: RPC_PATH,
    handler: async (req, res) => {
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST' } });
        return;
      }
      const controller = new AbortController();
      const onClose = () => {
        if (!res.writableEnded) controller.abort();
      };
      res.on('close', onClose);
      try {
        const body = await readJsonBody(req, MAX_RPC_BODY);
        if (!body || typeof body.action !== 'string') {
          throw new AndroidDeviceError('INVALID_ARGUMENT', 'RPC 需要字符串字段 action');
        }
        const value = await service.handleRpc(body.action, body.params ?? {}, controller.signal);
        sendJson(res, 200, { ok: true, value });
      } catch (error) {
        if (!res.writableEnded) sendFailure(res, error);
      } finally {
        res.off('close', onClose);
      }
    },
  }));

  disposers.push(ctx.webServer.register({
    kind: 'prefix',
    path: ARTIFACT_PREFIX,
    handler: async (req, res) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.statusCode = 405;
        res.end();
        return;
      }
      try {
        const url = new URL(req.url || '/', 'http://localhost');
        if (!url.pathname.startsWith(`${ARTIFACT_PREFIX}/`)) {
          res.statusCode = 404;
          res.end('Not found');
          return;
        }
        const rawName = url.pathname.slice(ARTIFACT_PREFIX.length + 1);
        const filename = decodeURIComponent(rawName);
        if (path.basename(filename) !== filename || !/^screenshot-[A-Za-z0-9._-]+\.png$/.test(filename)) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.end('Not found');
          return;
        }
        const absolute = path.resolve(service.artifactDir, filename);
        const root = path.resolve(service.artifactDir) + path.sep;
        if (!absolute.startsWith(root)) {
          res.statusCode = 404;
          res.end('Not found');
          return;
        }
        const stat = await fsp.stat(absolute);
        if (!stat.isFile()) {
          res.statusCode = 404;
          res.end('Not found');
          return;
        }
        res.statusCode = 200;
        res.setHeader('Content-Type', 'image/png');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Length', String(stat.size));
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        const stream = fs.createReadStream(absolute);
        stream.on('error', () => {
          if (!res.headersSent) res.statusCode = 500;
          res.destroy();
        });
        stream.pipe(res);
      } catch {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end('Not found');
      }
    },
  }));

  disposers.push(ctx.webServer.registerUpgrade({
    path: STREAM_PATH,
    handler: (req, socket, head) => {
      let streamId;
      try {
        const url = new URL(req.url || '/', 'http://localhost');
        streamId = url.searchParams.get('streamId') || '';
        const current = service.streams.current;
        if (!streamId || !current || current.id !== streamId || current.state !== 'streaming') {
          throw new AndroidDeviceError('STREAM_NOT_FOUND', '投屏会话不存在或尚未就绪');
        }
      } catch (error) {
        try {
          const payload = Buffer.from(JSON.stringify(serializeError(error)), 'utf8');
          socket.write(`HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: ${payload.length}\r\n\r\n`);
          socket.end(payload);
        } catch { /* ignore */ }
        return;
      }
      const ws = acceptWebSocket(req, socket, head, { logger });
      if (!ws) return;
      try {
        service.streams.attach(streamId, ws);
      } catch (error) {
        logger.warn?.('[dsh-android-device] WebSocket attach failed:', error);
        ws.sendBinary(Buffer.from([5, ...Buffer.from(JSON.stringify(serializeError(error)), 'utf8')]));
        ws.close(4000, 'attach failed');
      }
    },
  }));
  return disposers;
}

// ---------------------------------------------------------------------- Agent tools

const DEVICE_PROP = {
  type: 'string',
  description: 'Device serial from android_list_devices. Optional when only one device is online or config.defaultDevice is set.',
};

const JSON_OUTPUT = { type: 'object', additionalProperties: true };

function makeTool({ name, description, properties = {}, required = [], run, render }) {
  return {
    name,
    description,
    parameters: {
      type: 'object',
      properties,
      required,
      additionalProperties: false,
    },
    output: {
      schema: JSON_OUTPUT,
      render: (_args, value) => {
        const text = render ? render(value) : JSON.stringify(value, null, 2);
        return [{ type: 'text', text }];
      },
    },
    async execute(args, exec) {
      try {
        return await run(args && typeof args === 'object' ? args : {}, exec);
      } catch (error) {
        if (error instanceof AndroidDeviceError) {
          const wrapped = new Error(error.toToolMessage(), { cause: error });
          wrapped.code = error.code;
          wrapped.hint = error.hint;
          wrapped.details = error.details;
          throw wrapped;
        }
        throw error;
      }
    },
  };
}

async function sessionBaseDir(ctx, exec) {
  try {
    const wd = ctx.get?.('workingDirectory');
    if (wd && exec.agent) return await wd.ensure(exec.agent, exec.signal);
  } catch { /* fall back to process cwd */ }
  return process.cwd();
}

function truncationNote(value, unit = 'bytes') {
  return value.truncated ? `\n\n[truncated: returned ${value.returnedBytes} of ${value.total} ${unit}]` : '';
}

function registerTools(ctx, service) {
  const tools = [
    makeTool({
      name: 'android_list_devices',
      description: '列出 adb 可见的安卓设备及其状态。找不到 adb、无设备、离线或未授权时返回可操作的错误。',
      run: async (_args, exec) => service.listDevices({ signal: exec.signal }),
    }),
    makeTool({
      name: 'android_install_apk',
      description: '用 adb install -r 把本地 APK 安装到真机（替换已有版本，保留应用数据）。',
      properties: {
        path: { type: 'string', description: 'APK 文件路径；相对路径以当前会话工作目录为基准。' },
        device: DEVICE_PROP,
      },
      required: ['path'],
      run: async (args, exec) => service.installApk({
        path: args.path,
        device: args.device,
        baseDir: await sessionBaseDir(ctx, exec),
        signal: exec.signal,
      }),
    }),
    makeTool({
      name: 'android_launch_app',
      description: '用 Android monkey 启动指定包名的 LAUNCHER Activity。',
      properties: {
        packageName: { type: 'string', description: '应用包名，例如 com.example.app。' },
        device: DEVICE_PROP,
      },
      required: ['packageName'],
      run: async (args, exec) => service.launchApp({ packageName: args.packageName, device: args.device, signal: exec.signal }),
    }),
    makeTool({
      name: 'android_tap',
      description: '在设备当前屏幕坐标 (x, y) 执行一次点击（adb shell input tap）。',
      properties: {
        x: { type: 'integer', minimum: 0, maximum: 100000, description: '设备屏幕像素 X 坐标。' },
        y: { type: 'integer', minimum: 0, maximum: 100000, description: '设备屏幕像素 Y 坐标。' },
        device: DEVICE_PROP,
      },
      required: ['x', 'y'],
      run: async (args, exec) => service.tap({ x: args.x, y: args.y, device: args.device, signal: exec.signal }),
    }),
    makeTool({
      name: 'android_swipe',
      description: '在设备当前屏幕坐标从 (x1, y1) 滑动到 (x2, y2)（adb shell input swipe）。坐标全部为设备像素，不是面板显示像素。',
      properties: {
        x1: { type: 'integer', minimum: 0, maximum: 100000, description: '起点 X。' },
        y1: { type: 'integer', minimum: 0, maximum: 100000, description: '起点 Y。' },
        x2: { type: 'integer', minimum: 0, maximum: 100000, description: '终点 X。' },
        y2: { type: 'integer', minimum: 0, maximum: 100000, description: '终点 Y。' },
        durationMs: { type: 'integer', minimum: 1, maximum: 10000, default: 300, description: '滑动时长（毫秒），默认 300。' },
        device: DEVICE_PROP,
      },
      required: ['x1', 'y1', 'x2', 'y2'],
      run: async (args, exec) => service.swipe({
        x1: args.x1, y1: args.y1, x2: args.x2, y2: args.y2, durationMs: args.durationMs,
        device: args.device, signal: exec.signal,
      }),
    }),
    makeTool({
      name: 'android_input_text',
      description: '向当前焦点输入框输入文本。连接 scrcpy 实时投屏时：ASCII 走 INJECT_TEXT 控制消息；含中文/Emoji 等非 ASCII 时写入设备剪贴板并触发粘贴。未连接时回退 adb input text，仅支持可打印 ASCII，非 ASCII 返回明确错误。',
      properties: {
        text: { type: 'string', minLength: 1, maxLength: 2000, description: '要输入到当前焦点输入框的文本。输入前请先点按目标输入框使其获得焦点。' },
        device: DEVICE_PROP,
      },
      required: ['text'],
      run: async (args, exec) => service.inputText({ text: args.text, device: args.device, signal: exec.signal }),
    }),
    makeTool({
      name: 'android_press_key',
      description: '向设备发送 Android keyevent。常用键名：BACK、HOME、APP_SWITCH、POWER、VOLUME_UP、VOLUME_DOWN、ENTER、DEL、DPAD_UP。',
      properties: {
        key: { type: 'string', description: 'Android 键名（如 BACK、HOME、APP_SWITCH、POWER、VOLUME_UP、ENTER）或数字 keycode 字符串。' },
        device: DEVICE_PROP,
      },
      required: ['key'],
      run: async (args, exec) => service.pressKey({ key: args.key, device: args.device, signal: exec.signal }),
    }),
    makeTool({
      name: 'android_rotate',
      description: '旋转设备方向。实时投屏已连接时优先通过 scrcpy 控制通道旋转；否则用 adb user-rotation 设置。',
      properties: { device: DEVICE_PROP },
      run: async (args, exec) => service.rotate({ device: args.device, signal: exec.signal }),
    }),
    makeTool({
      name: 'android_screenshot',
      description: '抓取真机当前屏幕 PNG 并保存到插件 artifactDir，返回绝对路径、宽高和仅本机可访问的下载 URL。',
      properties: { device: DEVICE_PROP },
      run: async (args, exec) => service.screenshot({ device: args.device, signal: exec.signal }),
      render: (value) => `Screenshot captured on ${value.device}\nPath: ${value.path}\nSize: ${value.width}x${value.height} (${value.bytes} bytes)\nURL: ${value.url}`,
    }),
    makeTool({
      name: 'android_get_ui_tree',
      description: '用 uiautomator 转储当前界面的 XML 控件树。保持手机解锁、界面稳定；输出按 config.maxOutputBytes 截断并返回 truncated/total。',
      properties: {
        device: DEVICE_PROP,
        maxBytes: { type: 'integer', minimum: 512, maximum: 4194304, description: '本次 XML 字节上限；省略时使用 config.maxOutputBytes，实际不会超过配置上限。' },
      },
      run: async (args, exec) => service.getUiTree({ device: args.device, maxBytes: args.maxBytes, signal: exec.signal }),
      render: (value) => `${value.xml}${truncationNote(value)}`,
    }),
    makeTool({
      name: 'android_logcat',
      description: '用 adb logcat -d -v threadtime -t N 读取最近 N 行日志；大输出保留末尾并返回 truncated/total。',
      properties: {
        lines: { type: 'integer', minimum: 1, maximum: 5000, description: '读取的最近行数；省略时使用 config.logcatDefaultLines。' },
        device: DEVICE_PROP,
      },
      run: async (args, exec) => service.logcat({ lines: args.lines, device: args.device, signal: exec.signal }),
      render: (value) => `${value.lines || '(no log lines)'}${truncationNote(value)}`,
    }),
    makeTool({
      name: 'android_run_shell',
      description: '在设备上执行一条 adb shell 命令并返回 exitCode/stdout/stderr。这是设备侧 shell（不是本机 shell）；输出有上限并截断。默认 30 秒超时，长命令请加 -d 或过滤，不要运行交互式常驻命令。',
      properties: {
        command: { type: 'string', minLength: 1, maxLength: 4000, description: '要交给设备 shell 的完整命令字符串，例如 getprop ro.product.model。' },
        device: DEVICE_PROP,
        timeoutMs: { type: 'integer', minimum: 100, maximum: 600000, description: '可选超时（毫秒）；省略时使用 config.commandTimeoutMs。' },
      },
      required: ['command'],
      run: async (args, exec) => service.runShell({ command: args.command, device: args.device, timeoutMs: args.timeoutMs, signal: exec.signal }),
      render: (value) => [
        `exitCode: ${value.exitCode}`,
        value.stdout ? `stdout:\n${value.stdout}` : 'stdout: (empty)',
        value.stderr ? `stderr:\n${value.stderr}` : 'stderr: (empty)',
        truncationNote(value),
      ].join('\n'),
    }),
    makeTool({
      name: 'android_push_file',
      description: '把电脑上的本地文件推送到设备（adb push）。默认推到 /sdcard/Download/<文件名>。',
      properties: {
        path: { type: 'string', description: '本地文件路径；相对路径以当前会话工作目录为基准。' },
        remotePath: { type: 'string', description: '设备上的目标路径；省略时为 /sdcard/Download/<文件名>。' },
        device: DEVICE_PROP,
      },
      required: ['path'],
      run: async (args, exec) => service.pushFile({
        path: args.path,
        remotePath: args.remotePath,
        device: args.device,
        baseDir: await sessionBaseDir(ctx, exec),
        signal: exec.signal,
      }),
    }),
    makeTool({
      name: 'android_pull_file',
      description: '从设备拉取文件到电脑（adb pull）。省略本地路径时自动命名并存入插件产物目录，返回绝对路径和字节数。',
      properties: {
        remotePath: { type: 'string', description: '设备上的文件路径，例如 /sdcard/Download/app-debug.apk 或 /data/local/tmp/x.log。' },
        path: { type: 'string', description: '可选：保存到本地的目标文件路径（目录则存入其内）；省略时存入产物目录。' },
        device: DEVICE_PROP,
      },
      required: ['remotePath'],
      run: async (args, exec) => service.pullFile({ remotePath: args.remotePath, localPath: args.path, device: args.device, signal: exec.signal }),
    }),
    makeTool({
      name: 'android_compat_set',
      description: '设置设备兼容性开关（深色模式 / 字体缩放 / 显示密度），验证应用在不同系统显示设置下的表现。修改前的原值会被记录，用 android_compat_reset 一键恢复。',
      properties: {
        dark: { type: 'string', enum: ['yes', 'no', 'auto'], description: '深色模式：yes 开启、no 关闭、auto 跟随系统。' },
        fontScale: { type: 'number', minimum: 0.5, maximum: 2, description: '字体缩放倍数，1.0 为标准；部分应用需重启后才生效。' },
        density: { type: 'integer', minimum: 120, maximum: 800, description: '显示密度 dpi（wm density），数值越大界面元素越大。' },
        device: DEVICE_PROP,
      },
      run: async (args, exec) => service.compatSet({ dark: args.dark, fontScale: args.fontScale, density: args.density, device: args.device, signal: exec.signal }),
    }),
    makeTool({
      name: 'android_compat_reset',
      description: '恢复 android_compat_set 修改过的兼容性设置（深色模式/字体缩放/显示密度）到修改前的状态。',
      properties: { device: DEVICE_PROP },
      run: async (args, exec) => service.compatReset({ device: args.device, signal: exec.signal }),
    }),
  ];
  return tools.map((tool) => ctx.tools.register(tool));
}
