"use strict";
/* Browser half of dsh-android-device. Compiled to client.js by tsc. */
window.__ModuleLoader__.load({
    id: 'dsh-android-device',
    factory(require) {
        const React = require('react');
        const { useCallback, useEffect, useMemo, useRef, useState } = React;
        const TAB_ID = 'dsh-android-device/panel';
        const TAB_KIND = 'androidDevice';
        const GUIDE_ENTRY_ID = 'android-device';
        const FPS_STORAGE_KEY = 'dsh-android-device:maxFps';
        const FPS_OPTIONS = [0, 30, 60, 90, 120];
        const SIDE_STORAGE_KEY = 'dsh-android-device:sideCollapsed';
        const NS = 'androidDevice';
        const API = '/api/android-device';
        const ZH = {
            panelName: '安卓真机',
            openHeader: '在右侧打开安卓真机',
            panelGuideDesc: '与聊天并排的真机实时画面与观察信息',
            title: '安卓真机观察台',
            subtitle: 'AI 操作真机 · 实时画面与信息流',
            'device.label': '设备',
            'device.none': '未发现设备',
            'device.loadingOption': '正在扫描设备…',
            'device.selectLabel': '选择安卓设备',
            'device.refresh': '刷新设备',
            'device.refreshShort': '刷新',
            'device.connect': '连接',
            'device.disconnect': '断开',
            'device.connecting': '连接中…',
            'device.disconnecting': '断开中…',
            'state.online': '在线',
            'state.unauthorized': '未授权',
            'state.offline': '离线',
            'state.unavailable': '不可用',
            'state.connected': '已连接',
            'state.disconnected': '未连接',
            'state.connecting': '连接中',
            'empty.noDeviceTitle': '未发现安卓设备',
            'empty.loadFailedTitle': '设备列表加载失败',
            'empty.noDeviceBody': '请用支持数据传输的 USB 线连接手机，并在开发者选项中开启 USB 调试。',
            'empty.step1': '用数据线连接电脑与手机',
            'empty.step2': '在手机上开启「开发者选项 → USB 调试」',
            'empty.step3': '解锁手机，并允许这台电脑的调试授权',
            'empty.notOnlineTitle': '设备暂不可用',
            'empty.notOnlineBody': '请先在手机上完成 USB 调试授权，或重新插拔数据线；完成后点击刷新。',
            'empty.readyTitle': '准备连接真机',
            'empty.readyBody': '点击「连接」后，手机画面会出现在手机外框中，并实时传输到此处。',
            'empty.connectNow': '连接这台设备',
            'empty.connectingTitle': '正在连接真机…',
            'empty.connectingBody': '正在推送 scrcpy-server 并建立视频通道，首次启动可能需要数秒。',
            'stage.live': '实时画面',
            'stage.fallback': '兼容截图（非实时投屏）',
            'stage.zoomFit': '适应窗口',
            'stage.zoomActual': '原始大小',
            'stage.zoomLabel': '缩放',
            'stage.fps': '帧率',
            'stage.fpsAuto': '自动',
            'stage.fpsAria': '目标帧率',
            'stage.fpsHint': '目标帧率；实际帧率受手机屏幕与系统刷新率设置上限约束',
            'stage.aria': '真机实时画面（只读观察）',
            'stage.waitingFrame': '已连接，正在等待首帧画面…',
            'info.title': '设备信息',
            'info.model': '型号',
            'info.rom': '系统',
            'info.android': 'Android 版本',
            'info.api': 'API 级别',
            'info.abi': 'ABI',
            'info.screen': '屏幕',
            'info.loading': '读取中…',
            'info.failed': '读取失败',
            'focus.title': '当前前台',
            'focus.app': '前台应用',
            'focus.page': '当前页面',
            'focus.orientation': '方向',
            'orientation.portrait': '竖屏',
            'orientation.landscape': '横屏',
            'focus.unknown': '未知',
            'feed.title': '测试活动流',
            'feed.hint': 'AI 通过 android_* 工具操作设备，操作记录实时显示在这里',
            'feed.empty': '暂无操作记录；AI 操作设备后会显示在这里',
            'feed.detail': '详情',
            'feed.detailHide': '收起',
            'feed.detailLoading': '加载详情…',
            'feed.connect': '连接投屏',
            'feed.disconnect': '断开投屏',
            'action.dismiss': '关闭提示',
            'stats.title': '连接状态',
            'stats.toggle': '显示连接详情',
            'side.hide': '隐藏面板',
            'side.show': '显示面板',
            'side.hideHint': '收起右侧观察面板，把空间让给投屏画面',
            'side.showHint': '展开右侧观察面板',
            'stats.channel': '通道',
            'stats.channelScrcpy': 'scrcpy H.264 实时流',
            'stats.channelScreencap': '截图轮询（兼容回退）',
            'stats.resolution': '画面分辨率',
            'stats.fps': '显示帧率',
            'stats.hostFps': '主机帧率',
            'stats.latency': '发送 → 解码',
            'stats.device': '设备名称',
            'stats.noStream': '未连接',
            'stats.none': '—',
            'stats.valueFps': '{fps} fps',
            'stats.valueLatency': '{ms} ms',
            'stats.note': '延迟为帧离开主机后，经 WebSocket 到浏览器解码输出的代理值；不包含设备采集、编码和显示合成。',
            'stats.fallback': 'scrcpy 实时流启动失败，已回退到约 {fps} fps 截图轮询（不是实时投屏）。原因：{reason}',
            'stats.fallbackNoFps': '已回退到截图轮询（不是实时投屏）。原因：{reason}',
            'feedback.fallback': 'scrcpy 实时投屏不可用，当前使用兼容截图模式（非实时投屏）。',
            'notice.connected': '已连接 {device}',
            'notice.disconnected': '已断开投屏。',
            'notice.refreshed': '设备列表已刷新。',
            'footer.toolsHint': '设备由 AI 通过 android_* 工具操作；本面板只用于观察',
            'footer.version': 'Android device lab · scrcpy-server 4.1 · v1.0.2',
            'error.ws': '投屏 WebSocket 连接失败。',
            'error.noWebCodecs': '当前浏览器不支持 WebCodecs，无法解码实时 H.264。',
            'error.noWebCodecsHint': '请使用最新版 DSH 桌面端或 Chromium 内核浏览器。',
            'error.decode': '视频解码失败：{detail}',
            'error.wsClosed': '投屏连接已意外关闭。',
            'error.generic': '操作失败。',
            'error.noDeviceSelected': '请先选择一台在线设备。',
            'errorCode.ANDROID_ADB_NOT_FOUND': '未找到 adb，请检查插件配置 config.adbPath。',
            'errorCode.NO_DEVICE': '没有发现安卓设备。',
            'errorCode.MULTIPLE_DEVICES': '检测到多台在线设备，请先选择一台，或在 config.defaultDevice 中固定默认设备。',
            'errorCode.DEVICE_UNAUTHORIZED': '手机尚未允许 USB 调试授权。',
            'errorCode.DEVICE_OFFLINE': '设备离线，请重新连接数据线或重新授权。',
            'errorCode.DEVICE_NOT_FOUND': '找不到所选设备，请刷新设备列表。',
            'errorCode.DEVICE_UNAVAILABLE': '设备当前不可用，请检查连接与授权。',
            'errorCode.APK_NOT_FOUND': '找不到 APK 文件。',
            'errorCode.APK_INSTALL_FAILED': 'APK 安装失败。',
            'errorCode.APP_LAUNCH_FAILED': '应用启动失败，请检查包名与应用是否已安装。',
            'errorCode.NON_ASCII_INPUT_UNSUPPORTED': '非 ASCII 文本需要已连接的 scrcpy 投屏控制通道。',
            'errorCode.SCREENSHOT_FAILED': '截图失败。',
            'errorCode.INPUT_FAILED': '输入操作失败。',
            'errorCode.KEY_EVENT_FAILED': '按键发送失败。',
            'errorCode.ROTATE_FAILED': '旋转失败。',
            'errorCode.SCRCPY_SERVER_NOT_FOUND': '找不到 scrcpy-server，请检查 config.scrcpyServerPath。',
            'errorCode.STREAM_FAILED': '实时投屏启动失败，兼容截图回退也失败。',
            'errorCode.STREAM_START_TIMEOUT': '投屏启动超时，请确认手机已解锁并允许 USB 调试。',
            'errorCode.STREAM_NOT_FOUND': '投屏会话不存在或已过期，请重新连接。',
            'errorCode.NO_ACTIVE_STREAM': '尚未连接投屏，请先点击「连接」。',
            'errorCode.STREAM_PROTOCOL_ERROR': 'scrcpy 协议数据异常。',
            'errorCode.ARTIFACT_WRITE_FAILED': '写入产物文件失败，请检查 config.artifactDir。',
            'errorCode.APK_TOO_LARGE': 'APK 太大（上限 512 MB）。',
            'errorCode.STREAM_SERVER_EXITED': 'scrcpy-server 提前退出。',
            'errorCode.STREAM_TUNNEL_FAILED': '无法建立 adb reverse 隧道。',
            'errorCode.STREAM_CONTROL_CLOSED': '投屏控制通道已断开。',
            'errorCode.STREAM_VIDEO_CLOSED': '视频流连接已断开。',
            'errorCode.STREAM_UNSUPPORTED_CODEC': '设备返回了不支持的视频编码。',
            'errorCode.COMMAND_TIMEOUT': '设备命令超时。',
            'errorCode.INVALID_ARGUMENT': '参数无效。',
            'errorCode.NETWORK': '无法连接到 DSH 服务。',
            'errorCode.BAD_RESPONSE': 'DSH 服务返回了无法解析的响应。',
            'errorCode.OUTPUT_TOO_LARGE': '命令输出过大，请减少输出量后重试。',
            'errorHint.MULTIPLE_DEVICES': '可在 config.defaultDevice 中固定一台设备。',
            'errorHint.NO_DEVICE': '用数据线连接手机，开启 USB 调试并允许这台电脑的调试授权，然后刷新设备。',
            'errorHint.DEVICE_UNAUTHORIZED': '请在手机上解锁并允许 USB 调试授权，然后刷新。',
            'errorHint.DEVICE_OFFLINE': '重新插拔 USB 或重新开关无线调试后，再刷新设备。',
            'errorHint.SCRCPY_SERVER_NOT_FOUND': '在 config.scrcpyServerPath 中填写 scrcpy-server 的绝对路径。',
            'errorHint.NETWORK': '请确认 DSH 仍在运行，然后重试。',
            'errorHint.BAD_RESPONSE': '请确认 DSH 仍在运行，然后重试。',
        };
        const EN = {
            panelName: 'Android devices',
            openHeader: 'Open Android device lab on the right',
            panelGuideDesc: 'Live device mirror and observation info alongside the chat',
            title: 'Android device lab',
            subtitle: 'AI-operated device · live mirror and feed',
            'device.label': 'Device',
            'device.none': 'No devices found',
            'device.loadingOption': 'Scanning devices…',
            'device.selectLabel': 'Select an Android device',
            'device.refresh': 'Refresh devices',
            'device.refreshShort': 'Refresh',
            'device.connect': 'Connect',
            'device.disconnect': 'Disconnect',
            'device.connecting': 'Connecting…',
            'device.disconnecting': 'Disconnecting…',
            'state.online': 'Online',
            'state.unauthorized': 'Unauthorized',
            'state.offline': 'Offline',
            'state.unavailable': 'Unavailable',
            'state.connected': 'Connected',
            'state.disconnected': 'Disconnected',
            'state.connecting': 'Connecting',
            'empty.noDeviceTitle': 'No Android device found',
            'empty.loadFailedTitle': 'Could not load devices',
            'empty.noDeviceBody': 'Connect a phone with a data-capable USB cable, enable USB debugging in Developer options, and authorize this computer.',
            'empty.step1': 'Connect the phone to this computer with a USB data cable',
            'empty.step2': 'Enable Developer options → USB debugging on the phone',
            'empty.step3': 'Unlock the phone and allow this computer’s debugging authorization',
            'empty.notOnlineTitle': 'Device unavailable',
            'empty.notOnlineBody': 'Authorize USB debugging on the phone or reconnect the USB cable, then refresh the list.',
            'empty.readyTitle': 'Ready to connect',
            'empty.readyBody': 'Click Connect and the phone screen will appear inside the phone frame, streamed live to this panel.',
            'empty.connectNow': 'Connect this device',
            'empty.connectingTitle': 'Connecting to the device…',
            'empty.connectingBody': 'Pushing scrcpy-server and opening the video channel. The first launch can take a few seconds.',
            'stage.live': 'Live screen',
            'stage.fallback': 'Compatibility screenshots (not live mirror)',
            'stage.zoomFit': 'Fit to window',
            'stage.zoomActual': 'Actual size',
            'stage.zoomLabel': 'Zoom',
            'stage.fps': 'Frame rate',
            'stage.fpsAuto': 'Auto',
            'stage.fpsAria': 'Target frame rate',
            'stage.fpsHint': 'Target frame rate; actual fps is limited by the phone display and its refresh-rate setting',
            'stage.aria': 'Live device screen (read-only observation)',
            'stage.waitingFrame': 'Connected. Waiting for the first frame…',
            'info.title': 'Device info',
            'info.model': 'Model',
            'info.rom': 'ROM',
            'info.android': 'Android version',
            'info.api': 'API level',
            'info.abi': 'ABI',
            'info.screen': 'Screen',
            'info.loading': 'Loading…',
            'info.failed': 'Failed to load',
            'focus.title': 'Foreground',
            'focus.app': 'Foreground app',
            'focus.page': 'Current page',
            'focus.orientation': 'Orientation',
            'orientation.portrait': 'Portrait',
            'orientation.landscape': 'Landscape',
            'focus.unknown': 'Unknown',
            'feed.title': 'Testing activity',
            'feed.hint': 'The AI operates the device through android_* tools; every operation shows up here',
            'feed.empty': 'No operations yet; AI device actions will appear here',
            'feed.detail': 'Detail',
            'feed.detailHide': 'Collapse',
            'feed.detailLoading': 'Loading detail…',
            'feed.connect': 'Mirror connected',
            'feed.disconnect': 'Mirror disconnected',
            'action.dismiss': 'Dismiss message',
            'stats.title': 'Connection status',
            'stats.toggle': 'Show connection details',
            'side.hide': 'Hide panel',
            'side.show': 'Show panel',
            'side.hideHint': 'Collapse the observation column to give the mirror more room',
            'side.showHint': 'Expand the observation column',
            'stats.channel': 'Channel',
            'stats.channelScrcpy': 'scrcpy H.264 live stream',
            'stats.channelScreencap': 'Screenshot polling (fallback)',
            'stats.resolution': 'Frame size',
            'stats.fps': 'Display FPS',
            'stats.hostFps': 'Host FPS',
            'stats.latency': 'Send → decoded',
            'stats.device': 'Device name',
            'stats.noStream': 'Not connected',
            'stats.none': '—',
            'stats.valueFps': '{fps} fps',
            'stats.valueLatency': '{ms} ms',
            'stats.note': 'Latency is a proxy from host frame handoff through WebSocket and decoder output; it excludes device capture, encoding, and display composition.',
            'stats.fallback': 'scrcpy live stream failed to start; fell back to ~{fps} fps screenshot polling (not live mirror). Reason: {reason}',
            'stats.fallbackNoFps': 'Fell back to screenshot polling (not live mirror). Reason: {reason}',
            'feedback.fallback': 'The scrcpy live mirror is unavailable. Compatibility screenshots are being used instead (not a live mirror).',
            'notice.connected': 'Connected to {device}',
            'notice.disconnected': 'Mirror disconnected.',
            'notice.refreshed': 'Device list refreshed.',
            'footer.toolsHint': 'The AI operates the device via android_* tools; this panel is for observation only',
            'footer.version': 'Android device lab · scrcpy-server 4.1 · v1.0.2',
            'error.ws': 'Could not open the mirror WebSocket.',
            'error.noWebCodecs': 'This browser lacks WebCodecs and cannot decode live H.264.',
            'error.noWebCodecsHint': 'Use the latest DSH desktop app or a Chromium-based browser.',
            'error.decode': 'Video decode failed: {detail}',
            'error.wsClosed': 'The mirror connection closed unexpectedly.',
            'error.generic': 'Operation failed.',
            'error.noDeviceSelected': 'Select an online device first.',
            'errorCode.ANDROID_ADB_NOT_FOUND': 'adb was not found. Check config.adbPath.',
            'errorCode.NO_DEVICE': 'No Android device found.',
            'errorCode.MULTIPLE_DEVICES': 'Multiple online devices were found. Select one here or set config.defaultDevice.',
            'errorCode.DEVICE_UNAUTHORIZED': 'USB debugging is not authorized on the phone.',
            'errorCode.DEVICE_OFFLINE': 'The device is offline. Reconnect USB and authorize again.',
            'errorCode.DEVICE_NOT_FOUND': 'The selected device was not found. Refresh the list.',
            'errorCode.DEVICE_UNAVAILABLE': 'The device is currently unavailable. Check the cable and authorization.',
            'errorCode.APK_NOT_FOUND': 'APK file not found.',
            'errorCode.APK_INSTALL_FAILED': 'APK installation failed.',
            'errorCode.APP_LAUNCH_FAILED': 'The app failed to launch. Check the package name and installation.',
            'errorCode.NON_ASCII_INPUT_UNSUPPORTED': 'Non-ASCII text needs an active scrcpy control channel.',
            'errorCode.SCREENSHOT_FAILED': 'Screenshot failed.',
            'errorCode.INPUT_FAILED': 'Input injection failed.',
            'errorCode.KEY_EVENT_FAILED': 'Key event failed.',
            'errorCode.ROTATE_FAILED': 'Rotation failed.',
            'errorCode.SCRCPY_SERVER_NOT_FOUND': 'scrcpy-server was not found. Check config.scrcpyServerPath.',
            'errorCode.STREAM_FAILED': 'Live mirror startup failed, and the screenshot fallback also failed.',
            'errorCode.STREAM_START_TIMEOUT': 'Mirror startup timed out. Make sure the phone is unlocked and USB debugging is allowed.',
            'errorCode.STREAM_NOT_FOUND': 'The mirror session is missing or expired. Reconnect.',
            'errorCode.NO_ACTIVE_STREAM': 'The mirror is not connected. Click Connect first.',
            'errorCode.STREAM_PROTOCOL_ERROR': 'Invalid scrcpy protocol data.',
            'errorCode.ARTIFACT_WRITE_FAILED': 'Could not write an artifact file. Check config.artifactDir.',
            'errorCode.APK_TOO_LARGE': 'The APK is too large (512 MB maximum).',
            'errorCode.STREAM_SERVER_EXITED': 'scrcpy-server exited unexpectedly.',
            'errorCode.STREAM_TUNNEL_FAILED': 'Could not establish the adb reverse tunnel.',
            'errorCode.STREAM_CONTROL_CLOSED': 'The mirror control channel closed.',
            'errorCode.STREAM_VIDEO_CLOSED': 'The video stream closed.',
            'errorCode.STREAM_UNSUPPORTED_CODEC': 'The device returned an unsupported video codec.',
            'errorCode.COMMAND_TIMEOUT': 'The device command timed out.',
            'errorCode.INVALID_ARGUMENT': 'Invalid argument.',
            'errorCode.NETWORK': 'Could not reach the DSH service.',
            'errorCode.BAD_RESPONSE': 'The DSH service returned an unreadable response.',
            'errorCode.OUTPUT_TOO_LARGE': 'Command output was too large. Reduce it and try again.',
            'errorHint.MULTIPLE_DEVICES': 'Set config.defaultDevice to pin one device.',
            'errorHint.NO_DEVICE': 'Connect a phone with a USB data cable, enable USB debugging, allow this computer’s authorization, then refresh.',
            'errorHint.DEVICE_UNAUTHORIZED': 'Unlock the phone and allow USB debugging authorization, then refresh.',
            'errorHint.DEVICE_OFFLINE': 'Reconnect USB or toggle wireless debugging, then refresh devices.',
            'errorHint.SCRCPY_SERVER_NOT_FOUND': 'Set config.scrcpyServerPath to the absolute path of scrcpy-server.',
            'errorHint.NETWORK': 'Check that DSH is still running and try again.',
            'errorHint.BAD_RESPONSE': 'Check that DSH is still running and try again.',
        };
        const INITIAL_STATS = { fps: 0, hostFps: 0, latencyMs: 0, width: 0, height: 0 };
        function readSavedFps() {
            try {
                const raw = window.localStorage.getItem(FPS_STORAGE_KEY);
                if (raw === null)
                    return undefined;
                const value = Number(raw);
                return Number.isInteger(value) && value >= 0 && value <= 120 ? value : undefined;
            }
            catch {
                return undefined;
            }
        }
        function readSavedSideCollapsed() {
            try {
                const raw = window.localStorage.getItem(SIDE_STORAGE_KEY);
                return raw === null ? undefined : raw === 'true';
            }
            catch {
                return undefined;
            }
        }
        async function rpc(action, params, signal) {
            let response;
            try {
                response = await fetch(`${API}/rpc`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    credentials: 'same-origin',
                    body: JSON.stringify({ action, params: params || {} }),
                    signal,
                });
            }
            catch (error) {
                if (error && error.name === 'AbortError')
                    throw error;
                throw { code: 'NETWORK', message: error && error.message ? error.message : String(error) };
            }
            let payload;
            try {
                payload = await response.json();
            }
            catch {
                throw { code: 'BAD_RESPONSE', message: `HTTP ${response.status}` };
            }
            if (!payload || payload.ok !== true) {
                const error = payload && payload.error ? payload.error : { code: 'UNKNOWN', message: `HTTP ${response.status}` };
                throw error;
            }
            return payload.value;
        }
        function findStartCode(bytes, from) {
            for (let i = from; i + 2 < bytes.length; i += 1) {
                if (bytes[i] === 0 && bytes[i + 1] === 0) {
                    if (bytes[i + 2] === 1)
                        return { pos: i, len: 3 };
                    if (i + 3 < bytes.length && bytes[i + 2] === 0 && bytes[i + 3] === 1)
                        return { pos: i, len: 4 };
                }
            }
            return null;
        }
        function splitAnnexB(input) {
            const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
            const first = findStartCode(bytes, 0);
            if (!first)
                return null;
            const nals = [];
            let start = first.pos + first.len;
            for (;;) {
                const next = findStartCode(bytes, start);
                let end = next ? next.pos : bytes.length;
                while (end > start && bytes[end - 1] === 0)
                    end -= 1;
                if (end > start)
                    nals.push(bytes.subarray(start, end));
                if (!next)
                    break;
                start = next.pos + next.len;
            }
            return nals;
        }
        function splitLengthPrefixed(bytes) {
            const nals = [];
            let offset = 0;
            while (offset + 4 <= bytes.length) {
                const length = ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
                offset += 4;
                if (length <= 0 || offset + length > bytes.length)
                    return null;
                nals.push(bytes.subarray(offset, offset + length));
                offset += length;
            }
            return offset === bytes.length ? nals : null;
        }
        function extractNals(bytes) {
            return splitAnnexB(bytes) || splitLengthPrefixed(bytes) || [];
        }
        function hasSpsPps(bytes) {
            return extractNals(bytes).some((nal) => (nal[0] & 0x1f) === 7 || (nal[0] & 0x1f) === 8);
        }
        function hexByte(value) {
            return (value & 0xff).toString(16).padStart(2, '0').toUpperCase();
        }
        function buildAvcC(configBytes) {
            const nals = extractNals(configBytes);
            const sps = nals.filter((nal) => (nal[0] & 0x1f) === 7);
            const pps = nals.filter((nal) => (nal[0] & 0x1f) === 8);
            if (sps.length === 0 || pps.length === 0 || sps[0].length < 4)
                return null;
            const first = sps[0];
            const parts = [
                1, first[1], first[2], first[3], 0xff, 0xe0 | Math.min(31, sps.length),
            ];
            for (const nal of sps.slice(0, 31)) {
                parts.push((nal.length >>> 8) & 0xff, nal.length & 0xff, ...nal);
            }
            parts.push(pps.length & 0xff);
            for (const nal of pps.slice(0, 255)) {
                parts.push((nal.length >>> 8) & 0xff, nal.length & 0xff, ...nal);
            }
            return {
                description: new Uint8Array(parts),
                codec: `avc1.${hexByte(first[1])}${hexByte(first[2])}${hexByte(first[3])}`,
            };
        }
        function annexbToAvcc(bytes) {
            const nals = splitAnnexB(bytes);
            if (!nals || nals.length === 0)
                return bytes;
            const total = nals.reduce((sum, nal) => sum + 4 + nal.length, 0);
            const output = new Uint8Array(total);
            let offset = 0;
            for (const nal of nals) {
                output[offset] = (nal.length >>> 24) & 0xff;
                output[offset + 1] = (nal.length >>> 16) & 0xff;
                output[offset + 2] = (nal.length >>> 8) & 0xff;
                output[offset + 3] = nal.length & 0xff;
                offset += 4;
                output.set(nal, offset);
                offset += nal.length;
            }
            return output;
        }
        function DeviceGlyph({ size = 18 }) {
            return (React.createElement("svg", { width: size, height: size, viewBox: "0 0 36 36", fill: "none", "aria-hidden": "true", style: { display: 'block', flex: 'none' } },
                React.createElement("rect", { x: "9", y: "3.5", width: "18", height: "29", rx: "4.5", stroke: "currentColor", strokeWidth: "2.2" }),
                React.createElement("path", { d: "M15.4 13.2L23.2 18L15.4 22.8V13.2Z", fill: "currentColor" }),
                React.createElement("path", { d: "M15.5 28.2H20.5", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round" })));
        }
        function GuideArtworkAndroid({ size = 26 }) {
            return (React.createElement("svg", { width: size, height: size, viewBox: "0 0 36 36", fill: "none", "aria-hidden": "true", style: { display: 'block' } },
                React.createElement("rect", { x: "9.75", y: "3.75", width: "16.5", height: "28.5", rx: "4.25", stroke: "#2D6CDF", strokeWidth: "2.2" }),
                React.createElement("path", { d: "M15.4 13.5L23 18L15.4 22.5V13.5Z", fill: "#2D6CDF" }),
                React.createElement("rect", { x: "15", y: "27.6", width: "6", height: "1.6", rx: "0.8", fill: "#E59A2F" }),
                React.createElement("path", { d: "M25.5 8.5C28.5 10.2 30 13 30 16", stroke: "#2D6CDF", strokeOpacity: "0.45", strokeWidth: "2", strokeLinecap: "round" })));
        }
        const HEADER_STYLES = `
.ad-open-button { display: inline-flex; align-items: center; justify-content: center; height: 28px; width: 28px; padding: 0; border: 0; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; line-height: 18px; cursor: pointer; white-space: nowrap; flex: none; }
.ad-open-button:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); }
.ad-open-button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
`;
        function AndroidHeaderButton({ openPanel, t: tProp }) {
            const tr = typeof tProp === 'function' ? tProp : (key) => key;
            return (React.createElement(React.Fragment, null,
                React.createElement("style", null, HEADER_STYLES),
                React.createElement("button", { type: "button", className: "ad-open-button", onClick: openPanel, title: tr('openHeader'), "aria-label": tr('openHeader') },
                    React.createElement(DeviceGlyph, { size: 16 }))));
        }
        function Spinner({ size = 14 }) {
            return React.createElement("span", { className: "ad-spinner", style: { width: size, height: size }, "aria-hidden": "true" });
        }
        function Card({ title, children, extra }) {
            return (React.createElement("section", { className: "ad-card" },
                React.createElement("div", { className: "ad-cardHeader" },
                    React.createElement("h2", null, title),
                    extra),
                children));
        }
        function StatRow({ label, value }) {
            return (React.createElement("div", { className: "ad-statRow" },
                React.createElement("span", { className: "ad-statLabel" }, label),
                React.createElement("span", { className: "ad-statValue" }, value)));
        }
        /**
         * One activity-feed row. Memoized so the once-per-second stats/latency
         * re-render does not rebuild the whole feed list (up to 200 rows) every
         * tick; only genuinely new or expanded entries re-render.
         */
        const ActivityFeedRow = React.memo(function ActivityFeedRow({ entry, expanded, expandedText, onToggle, t }) {
            // Stream lifecycle rows are named `connect`/`disconnect` on the Host;
            // render them with the localized label instead of the raw name.
            const rawName = String(entry.name || '');
            const shortName = rawName === 'connect'
                ? t('feed.connect')
                : rawName === 'disconnect'
                    ? t('feed.disconnect')
                    : rawName.startsWith('android_')
                        ? rawName.slice('android_'.length)
                        : rawName;
            const date = new Date(Number(entry.ts) || Date.now());
            const pad = (value) => String(value).padStart(2, '0');
            const time = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
            return (React.createElement("li", { className: `ad-feedRow ${entry.ok ? '' : 'isError'}` },
                React.createElement("span", { className: "ad-feedTime" }, time),
                React.createElement("span", { className: "ad-feedBody" },
                    React.createElement("span", { className: "ad-feedSummary" },
                        React.createElement("span", { className: "ad-feedName" }, shortName),
                        entry.summary ? React.createElement("span", { className: "ad-feedText" }, entry.summary) : null),
                    entry.url ? (React.createElement("a", { className: "ad-feedThumb", href: entry.url, target: "_blank", rel: "noreferrer" },
                        React.createElement("img", { src: entry.url, alt: entry.summary || shortName, loading: "lazy" }))) : null,
                    entry.hasDetail ? (React.createElement("button", { type: "button", className: "ad-feedDetailToggle", onClick: () => onToggle(entry) }, expanded ? t('feed.detailHide') : t('feed.detail'))) : null,
                    expanded ? (React.createElement("pre", { className: "ad-feedDetail" }, expandedText || t('feed.detailLoading'))) : null)));
        });
        function AndroidDevicePanel({ t: tProp, sessionId }) {
            const t = typeof tProp === 'function' ? tProp : (key) => key;
            const tRef = useRef(t);
            tRef.current = t;
            const [devices, setDevices] = useState([]);
            const [selected, setSelected] = useState('');
            const [loadingDevices, setLoadingDevices] = useState(true);
            const [loadError, setLoadError] = useState('');
            const [stream, setStream] = useState(null);
            const [transport, setTransport] = useState(null);
            const [connecting, setConnecting] = useState(false);
            const [disconnecting, setDisconnecting] = useState(false);
            const [feedback, setFeedback] = useState(null);
            const [zoom, setZoom] = useState('fit');
            const [stats, setStats] = useState(INITIAL_STATS);
            const [viewport, setViewport] = useState({ width: 0, height: 0 });
            const [sideCollapsed, setSideCollapsed] = useState(() => readSavedSideCollapsed() ?? false);
            const [fpsChoice, setFpsChoice] = useState(() => readSavedFps() ?? 0);
            const [deviceInfo, setDeviceInfo] = useState(null);
            const [deviceInfoError, setDeviceInfoError] = useState(false);
            const [focus, setFocus] = useState(null);
            const [activityEvents, setActivityEvents] = useState([]);
            const [expandedDetail, setExpandedDetail] = useState(null);
            const canvasRef = useRef(null);
            const stageScrollRef = useRef(null);
            const wsRef = useRef(null);
            const decoderRef = useRef(null);
            const wsLastErrorRef = useRef(null);
            const statsCountRef = useRef(0);
            const latencyRef = useRef({ value: 0, has: false });
            const feedbackTimerRef = useRef(null);
            const activitySeqRef = useRef(0);
            const sessionIdRef = useRef('');
            sessionIdRef.current = sessionId || '';
            const selectedDevice = useMemo(() => devices.find((device) => device.serial === selected), [devices, selected]);
            const isStreaming = Boolean(stream && stream.state === 'streaming');
            const frameWidth = (stream && stream.width) || stats.width || 0;
            const frameHeight = (stream && stream.height) || stats.height || 0;
            const controlsReady = Boolean((selectedDevice && selectedDevice.online) || isStreaming) && !disconnecting;
            const streamId = stream && stream.id;
            const streamState = stream && stream.state;
            const streamTransport = stream && stream.transport;
            const streamDevice = stream && stream.device;
            const showFeedback = useCallback((next, options = {}) => {
                if (feedbackTimerRef.current)
                    clearTimeout(feedbackTimerRef.current);
                feedbackTimerRef.current = null;
                setFeedback(next);
                if (next && (next.tone === 'success' || next.tone === 'info')) {
                    feedbackTimerRef.current = setTimeout(() => {
                        setFeedback((current) => (current === next ? null : current));
                    }, options.ms || 6000);
                }
            }, []);
            const describeError = useCallback((error) => {
                const tr = tRef.current;
                const code = error && error.code;
                if (code) {
                    const key = `errorCode.${code}`;
                    const translated = tr(key);
                    if (translated !== key) {
                        const hintKey = `errorHint.${code}`;
                        const translatedHint = tr(hintKey);
                        return {
                            code,
                            message: translated,
                            // Known codes carry localized actionable hints. Prefer those over
                            // the server's Chinese-only hint when the UI is in English.
                            hint: (translatedHint !== hintKey ? translatedHint : '') || (error.hint || ''),
                        };
                    }
                }
                return {
                    code: code || 'UNKNOWN',
                    message: (error && error.message) || tr('error.generic'),
                    hint: (error && error.hint) || '',
                };
            }, []);
            const showError = useCallback((error) => {
                const described = describeError(error);
                showFeedback({ tone: 'error', message: described.message, hint: described.hint });
            }, [describeError, showFeedback]);
            useEffect(() => () => {
                if (feedbackTimerRef.current)
                    clearTimeout(feedbackTimerRef.current);
            }, []);
            // Initial load: pick the stream's device, the configured default, or the only online device.
            useEffect(() => {
                let cancelled = false;
                (async () => {
                    try {
                        const state = await rpc('state');
                        if (cancelled)
                            return;
                        const list = Array.isArray(state.devices) ? state.devices : [];
                        setDevices(list);
                        setLoadError('');
                        const savedFps = readSavedFps();
                        const initialFps = state.stream && typeof state.stream.maxFps === 'number'
                            ? state.stream.maxFps
                            : (savedFps !== undefined
                                ? savedFps
                                : (state.streamDefaults && typeof state.streamDefaults.maxFps === 'number' ? state.streamDefaults.maxFps : 0));
                        setFpsChoice(initialFps);
                        let pick = '';
                        if (state.stream && state.stream.state === 'streaming')
                            pick = state.stream.device;
                        if (!pick) {
                            if (state.defaultDevice && list.some((device) => device.serial === state.defaultDevice))
                                pick = state.defaultDevice;
                            else {
                                const online = list.filter((device) => device.online);
                                if (online.length > 0)
                                    pick = online[0].serial;
                                else if (list.length > 0)
                                    pick = list[0].serial;
                            }
                        }
                        setSelected(pick);
                        if (state.stream && state.stream.state === 'streaming') {
                            setStream(state.stream);
                            setTransport(state.stream.transport);
                            if (state.stream.fallbackReason) {
                                showFeedback({ tone: 'warning', message: t('feedback.fallback'), hint: state.stream.fallbackReason });
                            }
                        }
                    }
                    catch (error) {
                        if (!cancelled) {
                            const described = describeError(error);
                            setLoadError(described.message);
                            showFeedback({ tone: 'error', message: described.message, hint: described.hint });
                        }
                    }
                    finally {
                        if (!cancelled)
                            setLoadingDevices(false);
                    }
                })();
                return () => { cancelled = true; };
            }, []);
            // Keep the fitting math in sync with the stage's real box, not a guessed vh.
            useEffect(() => {
                const element = stageScrollRef.current;
                if (!element)
                    return undefined;
                const measure = () => {
                    const rect = element.getBoundingClientRect();
                    setViewport({ width: rect.width, height: rect.height });
                };
                measure();
                if (typeof ResizeObserver !== 'undefined') {
                    const observer = new ResizeObserver(measure);
                    observer.observe(element);
                    return () => observer.disconnect();
                }
                window.addEventListener('resize', measure);
                return () => window.removeEventListener('resize', measure);
            }, [isStreaming]);
            // Publish a once-per-second FPS / decode-latency snapshot without re-rendering per frame.
            useEffect(() => {
                if (!streamId)
                    return undefined;
                statsCountRef.current = 0;
                let last = performance.now();
                const timer = setInterval(() => {
                    const now = performance.now();
                    const elapsed = Math.max(0.25, (now - last) / 1000);
                    last = now;
                    const frames = statsCountRef.current;
                    statsCountRef.current = 0;
                    setStats((previous) => ({
                        ...previous,
                        fps: Math.round((frames / elapsed) * 10) / 10,
                        latencyMs: latencyRef.current.has ? Math.round(latencyRef.current.value) : 0,
                    }));
                }, 1000);
                return () => clearInterval(timer);
            }, [streamId]);
            // WebSocket mirror transport: parses the binary relay and drives WebCodecs or PNG drawing.
            useEffect(() => {
                if (!streamId || streamState !== 'streaming')
                    return undefined;
                const tr = tRef.current;
                const id = streamId;
                const mode = streamTransport;
                wsLastErrorRef.current = null;
                let disposed = false;
                let lastChunkTs = 0;
                // A blocked page or a back-pressured WebSocket lets the decoder queue
                // grow past a few frames. Decoding frames the viewer can never catch
                // up with just builds memory, discards the reference frames and freezes
                // the picture; delta frames are dropped while the queue is deep, key
                // frames still pass (they are the recovery point that lets the
                // picture resume when the consumer catches up).
                const QUEUE_DROP_THRESHOLD = 4;
                let lastKeyframeTs = 0;
                let imageBusy = false;
                let pendingImage = null;
                let decoder = null;
                const history = { configBytes: null, configured: false, needKey: true };
                // Timestamp -> shouldPresent for cached-GOP frames. Replayed frames
                // still decode (so later P-frames have their references) but skipped
                // outputs never flood the canvas or the FPS/latency statistics.
                const replayMeta = new Map();
                const utf8Decoder = new TextDecoder();
                // Cache the 2D context instead of calling getContext for every frame.
                let cachedCanvas = null;
                let cachedCanvasContext = null;
                const drawContextFor = (canvas) => {
                    if (canvas !== cachedCanvas) {
                        cachedCanvas = canvas;
                        cachedCanvasContext = canvas.getContext('2d', { alpha: false, desynchronized: true });
                    }
                    return cachedCanvasContext;
                };
                statsCountRef.current = 0;
                latencyRef.current = { value: 0, has: false };
                const closeDecoder = () => {
                    if (decoder) {
                        try {
                            if (decoder.state !== 'closed')
                                decoder.close();
                        }
                        catch { /* ignore */ }
                    }
                    decoder = null;
                    decoderRef.current = null;
                    history.configured = false;
                    replayMeta.clear();
                };
                const createDecoder = () => {
                    if (decoder && decoder.state !== 'closed')
                        return true;
                    if (typeof VideoDecoder === 'undefined') {
                        showFeedback({ tone: 'error', message: tr('error.noWebCodecs'), hint: tr('error.noWebCodecsHint') });
                        return false;
                    }
                    decoder = new VideoDecoder({
                        output: (frame) => {
                            try {
                                if (!disposed) {
                                    const isReplay = replayMeta.has(frame.timestamp);
                                    if (isReplay) {
                                        const shouldPresent = replayMeta.get(frame.timestamp);
                                        replayMeta.delete(frame.timestamp);
                                        if (!shouldPresent)
                                            return;
                                    }
                                    const canvas = canvasRef.current;
                                    if (canvas) {
                                        const width = frame.displayWidth || frame.codedWidth || canvas.width;
                                        const height = frame.displayHeight || frame.codedHeight || canvas.height;
                                        if (canvas.width !== width || canvas.height !== height) {
                                            canvas.width = width;
                                            canvas.height = height;
                                        }
                                        const context = drawContextFor(canvas);
                                        if (context)
                                            context.drawImage(frame, 0, 0, width, height);
                                        if (!isReplay) {
                                            statsCountRef.current += 1;
                                            const latency = Math.max(0, Date.now() - Math.round(frame.timestamp / 1000));
                                            const previous = latencyRef.current;
                                            latencyRef.current = {
                                                value: previous.has ? previous.value * 0.8 + latency : latency,
                                                has: true,
                                            };
                                        }
                                    }
                                }
                            }
                            catch (error) {
                                if (!disposed)
                                    showFeedback({ tone: 'error', message: tr('error.decode', { detail: error?.message || String(error) }) });
                            }
                            finally {
                                frame.close();
                            }
                        },
                        error: (error) => {
                            if (disposed)
                                return;
                            showFeedback({ tone: 'error', message: tr('error.decode', { detail: error?.message || String(error) }) });
                            history.configured = false;
                            history.needKey = true;
                            replayMeta.clear();
                            try {
                                decoder?.close();
                            }
                            catch { /* ignore */ }
                            decoder = null;
                            decoderRef.current = null;
                        },
                    });
                    decoderRef.current = decoder;
                    return true;
                };
                const configureDecoder = (bytes) => {
                    const built = buildAvcC(bytes);
                    if (!built)
                        return false;
                    if (!createDecoder())
                        return false;
                    if (decoder.state === 'configured')
                        decoder.reset();
                    replayMeta.clear();
                    try {
                        // Prefer the GPU decoder and low-latency mode. If a browser/driver
                        // rejects the hardware hint, retry the standard configuration.
                        decoder.configure({
                            codec: built.codec,
                            description: built.description,
                            optimizeForLatency: true,
                            hardwareAcceleration: 'prefer-hardware',
                        });
                    }
                    catch (hardwareError) {
                        try {
                            decoder.configure({
                                codec: built.codec,
                                description: built.description,
                                optimizeForLatency: true,
                            });
                        }
                        catch (error) {
                            showFeedback({ tone: 'error', message: tr('error.decode', { detail: error?.message || String(error) }) });
                            history.configured = false;
                            return false;
                        }
                    }
                    history.configured = true;
                    history.needKey = true;
                    return true;
                };
                const handlePacket = (bytes, view) => {
                    if (bytes.length < 22)
                        return;
                    const flags = bytes[1];
                    const hostTs = view.getFloat64(10);
                    const length = view.getUint32(18);
                    if (length <= 0 || 22 + length > bytes.length)
                        return;
                    const data = bytes.subarray(22, 22 + length);
                    if (flags & 2) {
                        history.configBytes = data.slice();
                        configureDecoder(history.configBytes);
                        return;
                    }
                    if (!history.configured) {
                        if (history.configBytes)
                            configureDecoder(history.configBytes);
                        if (!history.configured && hasSpsPps(data)) {
                            history.configBytes = data.slice();
                            configureDecoder(history.configBytes);
                        }
                    }
                    if (!history.configured || !decoder)
                        return;
                    const key = Boolean(flags & 1);
                    const replay = Boolean(flags & 4);
                    const replayPresent = Boolean(flags & 8);
                    if (history.needKey && !key)
                        return;
                    if (key)
                        history.needKey = false;
                    let adjustedTs = Math.round(hostTs * 1000);
                    if (!Number.isFinite(adjustedTs) || adjustedTs <= lastChunkTs)
                        adjustedTs = lastChunkTs + 1;
                    lastChunkTs = adjustedTs;
                    // Decode backpressure: when the viewer has stalled, a growing
                    // decode queue only wastes memory and discards reference frames.
                    // Drop delta frames once the queue is deep; keyframes always pass
                    // so the picture can recover when the viewer catches up.
                    if (!key && typeof decoder.decodeQueueSize === 'number' && decoder.decodeQueueSize > QUEUE_DROP_THRESHOLD) {
                        if (lastKeyframeTs && adjustedTs - lastKeyframeTs > 2000)
                            lastKeyframeTs = adjustedTs;
                        return;
                    }
                    try {
                        if (replay)
                            replayMeta.set(adjustedTs, replayPresent);
                        decoder.decode(new EncodedVideoChunk({
                            type: key ? 'key' : 'delta',
                            timestamp: adjustedTs,
                            data: annexbToAvcc(data),
                        }));
                        if (key)
                            lastKeyframeTs = adjustedTs;
                    }
                    catch (error) {
                        showFeedback({ tone: 'error', message: tr('error.decode', { detail: error?.message || String(error) }) });
                        history.configured = false;
                        history.needKey = true;
                    }
                };
                const handleImage = (bytes, view) => {
                    if (bytes.length < 29)
                        return;
                    const width = view.getUint32(1);
                    const height = view.getUint32(5);
                    const hostTs = view.getFloat64(17);
                    const length = view.getUint32(25);
                    if (length <= 0 || 29 + length > bytes.length)
                        return;
                    const next = { width, height, hostTs, data: bytes.subarray(29, 29 + length) };
                    if (imageBusy) {
                        pendingImage = next;
                        return;
                    }
                    imageBusy = true;
                    void (async () => {
                        let current = next;
                        while (current) {
                            try {
                                const bitmap = await createImageBitmap(new Blob([current.data], { type: 'image/png' }));
                                if (disposed) {
                                    bitmap.close();
                                    break;
                                }
                                const canvas = canvasRef.current;
                                if (canvas) {
                                    if (canvas.width !== current.width || canvas.height !== current.height) {
                                        canvas.width = current.width;
                                        canvas.height = current.height;
                                    }
                                    const context = drawContextFor(canvas);
                                    if (context)
                                        context.drawImage(bitmap, 0, 0, current.width, current.height);
                                    statsCountRef.current += 1;
                                    const latency = Math.max(0, Date.now() - current.hostTs);
                                    const previous = latencyRef.current;
                                    latencyRef.current = {
                                        value: previous.has ? previous.value * 0.8 + latency : latency,
                                        has: true,
                                    };
                                }
                                bitmap.close();
                            }
                            catch (error) {
                                if (!disposed)
                                    showFeedback({ tone: 'error', message: tr('error.decode', { detail: error?.message || String(error) }) });
                            }
                            current = pendingImage;
                            pendingImage = null;
                        }
                        imageBusy = false;
                    })();
                };
                let ws;
                let wsUrl = '';
                try {
                    // Desktop's page origin is a custom app scheme (dsh-app://app) that
                    // cannot carry a WebSocket. DSH publishes the authenticated Host HTTP
                    // base as __DSH_TRANSPORT__.streamBaseUrl; in a normal served page it
                    // is absent and document.baseURI is the Host origin.
                    const transport = globalThis.__DSH_TRANSPORT__;
                    const wsBase = transport && typeof transport.streamBaseUrl === 'string' && transport.streamBaseUrl
                        ? transport.streamBaseUrl
                        : (document.baseURI || window.location.href);
                    const target = new URL(`${API}/stream?streamId=${encodeURIComponent(id)}`, wsBase);
                    target.protocol = target.protocol === 'https:' ? 'wss:' : 'ws:';
                    wsUrl = target.href;
                    ws = new WebSocket(wsUrl);
                }
                catch (error) {
                    showFeedback({ tone: 'error', message: tr('error.ws'), hint: `${wsUrl || document.baseURI || 'unknown'}${error?.message ? ` · ${error.message}` : ''}` });
                    return undefined;
                }
                ws.binaryType = 'arraybuffer';
                wsRef.current = ws;
                ws.onmessage = (event) => {
                    if (disposed || !(event.data instanceof ArrayBuffer))
                        return;
                    const bytes = new Uint8Array(event.data);
                    if (bytes.length < 1)
                        return;
                    const view = new DataView(event.data);
                    const type = bytes[0];
                    if (type === 1) {
                        if (bytes.length < 11)
                            return;
                        const width = view.getUint32(2);
                        const height = view.getUint32(6);
                        setStats((previous) => ({ ...previous, width, height }));
                        setStream((previous) => (previous && previous.id === id ? { ...previous, width, height } : previous));
                        history.configBytes = null;
                        history.needKey = true;
                        lastChunkTs = 0;
                        lastKeyframeTs = 0;
                        if (decoder) {
                            try {
                                decoder.reset();
                            }
                            catch { /* ignore */ }
                        }
                        history.configured = false;
                    }
                    else if (type === 2) {
                        handlePacket(bytes, view);
                    }
                    else if (type === 3) {
                        handleImage(bytes, view);
                    }
                    else if (type === 4) {
                        try {
                            const data = JSON.parse(utf8Decoder.decode(bytes.subarray(1)));
                            setStats((previous) => ({
                                ...previous,
                                hostFps: Number(data.fps) || 0,
                                width: Number(data.width) || previous.width,
                                height: Number(data.height) || previous.height,
                            }));
                            if (data.fallbackReason) {
                                setStream((previous) => (previous && previous.id === id && !previous.fallbackReason
                                    ? { ...previous, fallbackReason: data.fallbackReason }
                                    : previous));
                            }
                        }
                        catch { /* ignore malformed stats */ }
                    }
                    else if (type === 5) {
                        try {
                            const error = JSON.parse(utf8Decoder.decode(bytes.subarray(1)));
                            wsLastErrorRef.current = error;
                            showError(error);
                        }
                        catch {
                            wsLastErrorRef.current = { code: 'STREAM_ERROR', message: tr('error.generic') };
                            showError(wsLastErrorRef.current);
                        }
                    }
                };
                ws.onclose = (event) => {
                    if (disposed)
                        return;
                    closeDecoder();
                    if (pendingImage)
                        pendingImage = null;
                    if (wsRef.current === ws)
                        wsRef.current = null;
                    setStream(null);
                    setTransport(null);
                    setConnecting(false);
                    setStats(INITIAL_STATS);
                    if (!wsLastErrorRef.current && event.code !== 1000 && event.code !== 1001) {
                        showFeedback({ tone: 'error', message: tr('error.wsClosed'), hint: `${wsUrl} · WebSocket close code ${event.code}${event.reason ? `: ${event.reason}` : ''}` });
                    }
                };
                return () => {
                    disposed = true;
                    pendingImage = null;
                    if (wsRef.current === ws)
                        wsRef.current = null;
                    try {
                        ws.close();
                    }
                    catch { /* ignore */ }
                    closeDecoder();
                };
            }, [streamId, streamState, streamTransport, showError, showFeedback]);
            async function refreshDevices() {
                if (loadingDevices || connecting || disconnecting)
                    return;
                setLoadingDevices(true);
                try {
                    const listing = await rpc('list_devices');
                    const list = Array.isArray(listing.devices) ? listing.devices : [];
                    setDevices(list);
                    setLoadError('');
                    setSelected((previous) => {
                        if (streamDevice && list.some((device) => device.serial === streamDevice))
                            return streamDevice;
                        if (previous && list.some((device) => device.serial === previous && device.online))
                            return previous;
                        const online = list.filter((device) => device.online);
                        if (online.length > 0)
                            return online[0].serial;
                        return list.length > 0 ? list[0].serial : '';
                    });
                    showFeedback({ tone: 'info', message: t('notice.refreshed') });
                }
                catch (error) {
                    setLoadError(describeError(error).message);
                    showError(error);
                }
                finally {
                    setLoadingDevices(false);
                }
            }
            async function connectTo(serial, requestedFps = fpsChoice) {
                if (!serial) {
                    showFeedback({ tone: 'error', message: t('error.noDeviceSelected') });
                    return;
                }
                if (connecting || disconnecting)
                    return;
                setSelected(serial);
                setConnecting(true);
                setFeedback(null);
                setStream(null);
                setTransport(null);
                setStats(INITIAL_STATS);
                setZoom('fit');
                wsLastErrorRef.current = null;
                try {
                    const response = await rpc('start_stream', { device: serial, mode: 'auto', fps: requestedFps });
                    const next = response && response.stream;
                    if (!next || next.state !== 'streaming')
                        throw { code: 'STREAM_FAILED', message: t('error.generic') };
                    if (typeof next.maxFps === 'number')
                        setFpsChoice(next.maxFps);
                    setTransport(next.transport);
                    setStream(next);
                    if (next.fallbackReason) {
                        showFeedback({ tone: 'warning', message: t('feedback.fallback'), hint: next.fallbackReason });
                    }
                    else {
                        showFeedback({ tone: 'success', message: t('notice.connected', { device: serial }) });
                    }
                }
                catch (error) {
                    setStream(null);
                    setTransport(null);
                    showError(error);
                }
                finally {
                    setConnecting(false);
                }
            }
            async function disconnect() {
                if (connecting || disconnecting)
                    return;
                setDisconnecting(true);
                try {
                    await rpc('stop_stream', {});
                    setStream(null);
                    setTransport(null);
                    setStats(INITIAL_STATS);
                    showFeedback({ tone: 'info', message: t('notice.disconnected') });
                }
                catch (error) {
                    showError(error);
                }
                finally {
                    setDisconnecting(false);
                }
            }
            // ---- Read-only observation: poll the activity feed and device state ----
            const pollActivity = useCallback(async () => {
                if (typeof document !== 'undefined' && document.visibilityState !== 'visible')
                    return;
                try {
                    const params = { sinceSeq: activitySeqRef.current, limit: 50 };
                    if (sessionIdRef.current)
                        params.sessionId = sessionIdRef.current;
                    const result = await rpc('activity', params);
                    const events = Array.isArray(result && result.events) ? result.events : [];
                    activitySeqRef.current = Number(result && result.lastSeq) || activitySeqRef.current;
                    if (!events.length && !(result && result.truncatedHead))
                        return;
                    setActivityEvents((previous) => {
                        const base = result && result.truncatedHead ? [] : previous;
                        return [...base, ...events].slice(-200);
                    });
                }
                catch {
                    // Feed polling is best-effort; transient RPC errors are ignored.
                }
            }, []);
            useEffect(() => {
                const timer = setInterval(() => void pollActivity(), 2000);
                void pollActivity();
                return () => clearInterval(timer);
            }, [pollActivity]);
            // Device facts are static per serial; refetch when the target changes.
            const infoDevice = streamDevice || (selectedDevice && selectedDevice.online ? selected : '');
            useEffect(() => {
                if (!infoDevice) {
                    setDeviceInfo(null);
                    setDeviceInfoError(false);
                    return undefined;
                }
                let cancelled = false;
                setDeviceInfo(null);
                setDeviceInfoError(false);
                (async () => {
                    try {
                        const info = await rpc('device_info', { device: infoDevice });
                        if (!cancelled)
                            setDeviceInfo(info);
                    }
                    catch {
                        if (!cancelled)
                            setDeviceInfoError(true);
                    }
                })();
                return () => { cancelled = true; };
            }, [infoDevice]);
            // Foreground app/activity only makes sense while the mirror runs.
            useEffect(() => {
                if (!isStreaming || !streamDevice) {
                    setFocus(null);
                    return undefined;
                }
                let cancelled = false;
                const poll = async () => {
                    if (typeof document !== 'undefined' && document.visibilityState !== 'visible')
                        return;
                    try {
                        const result = await rpc('current_focus', { device: streamDevice });
                        if (!cancelled)
                            setFocus(result || null);
                    }
                    catch { /* keep the last known focus */ }
                };
                void poll();
                const timer = setInterval(poll, 3000);
                return () => { cancelled = true; clearInterval(timer); };
            }, [isStreaming, streamDevice]);
            async function toggleActivityDetail(entry) {
                if (expandedDetail && expandedDetail.seq === entry.seq) {
                    setExpandedDetail(null);
                    return;
                }
                if (entry.detailText !== undefined) {
                    setExpandedDetail({ seq: entry.seq, text: entry.detailText });
                    return;
                }
                setExpandedDetail({ seq: entry.seq, text: '' });
                try {
                    const result = await rpc('activity_detail', { seq: entry.seq });
                    const text = result && typeof result.detail === 'string' ? result.detail : '';
                    setActivityEvents((previous) => previous.map((item) => (item.seq === entry.seq ? { ...item, detailText: text } : item)));
                    setExpandedDetail({ seq: entry.seq, text });
                }
                catch (error) {
                    const described = describeError(error);
                    setExpandedDetail({ seq: entry.seq, text: described.message });
                }
            }
            const feedRows = useMemo(() => activityEvents.slice().reverse(), [activityEvents]);
            const toggleRef = useRef(toggleActivityDetail);
            toggleRef.current = toggleActivityDetail;
            const handleFeedToggle = useCallback((entry) => void toggleRef.current(entry), []);
            function onDeviceSelect(event) {
                if (connecting || disconnecting)
                    return;
                const next = event.target.value;
                setSelected(next);
                if (stream) {
                    setStream(null);
                    setTransport(null);
                    void connectTo(next);
                }
            }
            function onFpsSelect(event) {
                const next = Number(event.target.value);
                if (!Number.isInteger(next) || next < 0 || next > 120)
                    return;
                setFpsChoice(next);
                try {
                    window.localStorage.setItem(FPS_STORAGE_KEY, String(next));
                }
                catch { /* preference is optional */ }
                if (stream) {
                    setStream(null);
                    setTransport(null);
                    void connectTo(selected, next);
                }
            }
            function toggleSidePanel() {
                const next = !sideCollapsed;
                setSideCollapsed(next);
                try {
                    window.localStorage.setItem(SIDE_STORAGE_KEY, String(next));
                }
                catch { /* preference is optional */ }
            }
            function stateLabel(device) {
                if (!device)
                    return t('state.unavailable');
                if (device.online)
                    return t('state.online');
                if (device.state === 'unauthorized')
                    return t('state.unauthorized');
                if (device.state === 'offline')
                    return t('state.offline');
                return t('state.unavailable');
            }
            function deviceOptionLabel(device) {
                const model = device.model ? `${device.model} · ` : '';
                return `${model}${device.serial}${device.online ? '' : ` (${stateLabel(device)})`}`;
            }
            let displayWidth = 0;
            let displayHeight = 0;
            if (isStreaming && frameWidth > 0 && frameHeight > 0) {
                if (zoom === 'actual') {
                    displayWidth = frameWidth;
                    displayHeight = frameHeight;
                }
                else {
                    const availableWidth = viewport.width > 0 ? viewport.width - 60 : 360;
                    const availableHeight = viewport.height > 0 ? viewport.height - 60 : 520;
                    const scale = Math.min(availableWidth / frameWidth, availableHeight / frameHeight, 1);
                    displayWidth = Math.max(1, Math.floor(frameWidth * Math.max(0.05, scale)));
                    displayHeight = Math.max(1, Math.floor(frameHeight * Math.max(0.05, scale)));
                }
            }
            const devicePlaceholder = (() => {
                if (isStreaming)
                    return null;
                if (connecting) {
                    return (React.createElement("div", { className: "ad-placeholder", role: "status" },
                        React.createElement("div", { className: "ad-placeholderIcon" },
                            React.createElement(Spinner, { size: 26 })),
                        React.createElement("h2", null, t('empty.connectingTitle')),
                        React.createElement("p", null, t('empty.connectingBody'))));
                }
                if (loadingDevices && devices.length === 0) {
                    return (React.createElement("div", { className: "ad-placeholder", role: "status" },
                        React.createElement("div", { className: "ad-placeholderIcon" },
                            React.createElement(Spinner, { size: 26 })),
                        React.createElement("h2", null, t('device.loadingOption'))));
                }
                if (loadError && devices.length === 0) {
                    return (React.createElement("div", { className: "ad-placeholder", role: "alert" },
                        React.createElement("div", { className: "ad-placeholderIcon" },
                            React.createElement(DeviceGlyph, { size: 34 })),
                        React.createElement("h2", null, t('empty.loadFailedTitle')),
                        React.createElement("p", null, loadError),
                        React.createElement("button", { type: "button", className: "ad-btn ad-btnSecondary", onClick: refreshDevices, disabled: loadingDevices || disconnecting },
                            loadingDevices ? React.createElement(Spinner, null) : null,
                            t('device.refresh'))));
                }
                if (devices.length === 0) {
                    return (React.createElement("div", { className: "ad-placeholder" },
                        React.createElement("div", { className: "ad-placeholderIcon" },
                            React.createElement(DeviceGlyph, { size: 34 })),
                        React.createElement("h2", null, t('empty.noDeviceTitle')),
                        React.createElement("p", null, t('empty.noDeviceBody')),
                        React.createElement("ol", { className: "ad-steps" },
                            React.createElement("li", null,
                                React.createElement("span", null, "1"),
                                React.createElement("p", null, t('empty.step1'))),
                            React.createElement("li", null,
                                React.createElement("span", null, "2"),
                                React.createElement("p", null, t('empty.step2'))),
                            React.createElement("li", null,
                                React.createElement("span", null, "3"),
                                React.createElement("p", null, t('empty.step3')))),
                        React.createElement("button", { type: "button", className: "ad-btn ad-btnSecondary", onClick: refreshDevices, disabled: loadingDevices },
                            loadingDevices ? React.createElement(Spinner, null) : null,
                            t('device.refresh'))));
                }
                if (!selectedDevice || !selectedDevice.online) {
                    return (React.createElement("div", { className: "ad-placeholder" },
                        React.createElement("div", { className: "ad-placeholderIcon" },
                            React.createElement(DeviceGlyph, { size: 34 })),
                        React.createElement("h2", null, t('empty.notOnlineTitle')),
                        React.createElement("p", null, t('empty.notOnlineBody')),
                        selectedDevice ? React.createElement("code", { className: "ad-deviceCode" },
                            selectedDevice.serial,
                            " \u00B7 ",
                            stateLabel(selectedDevice)) : null,
                        React.createElement("button", { type: "button", className: "ad-btn ad-btnSecondary", onClick: refreshDevices, disabled: loadingDevices },
                            loadingDevices ? React.createElement(Spinner, null) : null,
                            t('device.refresh'))));
                }
                return (React.createElement("div", { className: "ad-placeholder" },
                    React.createElement("div", { className: "ad-placeholderIcon isAccent" },
                        React.createElement(DeviceGlyph, { size: 34 })),
                    React.createElement("h2", null, t('empty.readyTitle')),
                    React.createElement("p", null, t('empty.readyBody')),
                    React.createElement("button", { type: "button", className: "ad-btn ad-btnPrimary", onClick: () => void connectTo(selected), disabled: connecting }, t('empty.connectNow'))));
            })();
            const isScrcpy = transport === 'scrcpy';
            const statusText = connecting
                ? t('device.connecting')
                : disconnecting
                    ? t('device.disconnecting')
                    : isStreaming
                        ? (isScrcpy ? t('stage.live') : t('stage.fallback'))
                        : t('state.disconnected');
            const footerSummary = isStreaming
                ? `${isScrcpy ? t('stats.channelScrcpy') : t('stats.channelScreencap')} · ${frameWidth}×${frameHeight} · ${stats.fps.toFixed(0)} fps${stats.latencyMs > 0 ? ` · ${stats.latencyMs} ms` : ''}`
                : statusText;
            const fallbackFps = stats.hostFps > 0 ? stats.hostFps.toFixed(0) : '?';
            const focusRaw = focus && typeof focus.focus === 'string' ? focus.focus : '';
            const focusSlash = focusRaw.indexOf('/');
            const focusApp = focusRaw ? (focusSlash > 0 ? focusRaw.slice(0, focusSlash) : focusRaw) : t('stats.none');
            const focusPage = focusSlash > 0 ? focusRaw.slice(focusSlash + 1) : t('stats.none');
            const orientationLabel = !isStreaming
                ? t('focus.unknown')
                : (frameWidth > frameHeight ? t('orientation.landscape') : t('orientation.portrait'));
            const fpsOptions = [...new Set([...FPS_OPTIONS, fpsChoice])].sort((a, b) => a - b);
            const sideToggleLabel = sideCollapsed ? t('side.show') : t('side.hide');
            const sideToggleHint = sideCollapsed ? t('side.showHint') : t('side.hideHint');
            return (React.createElement("div", { className: "ad-root", "aria-busy": connecting || disconnecting || loadingDevices },
                React.createElement("style", null, STYLES),
                React.createElement("header", { className: "ad-header" },
                    React.createElement("div", { className: "ad-toolbar" },
                        React.createElement("label", { className: "ad-devicePicker" },
                            React.createElement("span", null, t('device.label')),
                            React.createElement("select", { "aria-label": t('device.selectLabel'), value: selected, onChange: onDeviceSelect, disabled: connecting || disconnecting || loadingDevices },
                                devices.length === 0 ? React.createElement("option", { value: "" }, loadingDevices ? t('device.loadingOption') : t('device.none')) : null,
                                devices.length > 0 && !selectedDevice ? React.createElement("option", { value: "" }, t('device.selectLabel')) : null,
                                devices.map((device) => (React.createElement("option", { key: device.serial, value: device.serial, disabled: !device.online }, deviceOptionLabel(device)))))),
                        React.createElement("button", { type: "button", className: "ad-btn ad-btnGhost", onClick: refreshDevices, disabled: connecting || disconnecting || loadingDevices, title: t('device.refresh') },
                            loadingDevices ? React.createElement(Spinner, null) : null,
                            t('device.refreshShort')),
                        React.createElement("button", { type: "button", className: `ad-btn ${stream ? 'ad-btnSecondary' : 'ad-btnPrimary'}`, onClick: stream ? () => void disconnect() : () => void connectTo(selected), disabled: connecting || disconnecting || (!stream && !controlsReady) },
                            connecting || disconnecting ? React.createElement(Spinner, null) : null,
                            connecting ? t('device.connecting') : disconnecting ? t('device.disconnecting') : stream ? t('device.disconnect') : t('device.connect')),
                        React.createElement("span", { className: `ad-statePill ${isStreaming && !disconnecting ? 'isLive' : connecting || disconnecting ? 'isBusy' : ''}`, role: "status" },
                            React.createElement("span", { className: `ad-dot ${isStreaming ? 'isLive' : ''}` }),
                            statusText,
                            isStreaming && frameWidth > 0 ? React.createElement("span", { className: "ad-dim" },
                                frameWidth,
                                " \u00D7 ",
                                frameHeight) : null,
                            isStreaming && sideCollapsed ? (React.createElement("span", { className: "ad-stageMetrics" },
                                stats.fps.toFixed(0),
                                " fps",
                                stats.latencyMs > 0 ? ` · ${stats.latencyMs} ms` : '')) : null),
                        React.createElement("label", { className: "ad-fpsPicker", title: t('stage.fpsHint') },
                            React.createElement("span", null, t('stage.fps')),
                            React.createElement("select", { "aria-label": t('stage.fpsAria'), value: fpsChoice, onChange: onFpsSelect, disabled: connecting || disconnecting }, fpsOptions.map((value) => (React.createElement("option", { key: value, value: value }, value === 0 ? t('stage.fpsAuto') : `${value} fps`))))),
                        isStreaming ? (React.createElement("button", { type: "button", className: "ad-btn ad-btnGhost ad-btnSmall", onClick: () => setZoom((value) => (value === 'fit' ? 'actual' : 'fit')) }, zoom === 'fit' ? t('stage.zoomActual') : t('stage.zoomFit'))) : null,
                        React.createElement("button", { type: "button", className: `ad-btn ad-btnSmall ad-sideToggle ${sideCollapsed ? 'ad-btnSecondary' : 'ad-btnGhost'}`, onClick: toggleSidePanel, "aria-expanded": !sideCollapsed, "aria-controls": "ad-device-side-panel", title: sideToggleHint, "aria-label": sideToggleLabel }, sideToggleLabel))),
                feedback ? (React.createElement("div", { className: `ad-banner is-${feedback.tone}`, role: feedback.tone === 'error' ? 'alert' : 'status' },
                    React.createElement("div", { className: "ad-bannerBody" },
                        React.createElement("strong", null, feedback.message),
                        feedback.hint ? React.createElement("span", null, feedback.hint) : null,
                        feedback.link ? React.createElement("a", { href: feedback.link.href, download: feedback.link.download || undefined, target: "_blank", rel: "noreferrer" }, feedback.link.label) : null),
                    React.createElement("button", { type: "button", className: "ad-bannerClose", onClick: () => showFeedback(null), "aria-label": t('action.dismiss') }, "\u00D7"))) : null,
                React.createElement("div", { className: `ad-body ${sideCollapsed ? 'isSideHidden' : ''}` },
                    React.createElement("main", { className: "ad-main" },
                        React.createElement("div", { className: `ad-stageScroll ${zoom === 'actual' ? 'isActual' : ''} ${isStreaming ? 'isConnected' : ''}`, ref: stageScrollRef }, isStreaming ? (React.createElement("div", { className: "ad-phoneFrame" },
                            React.createElement("div", { className: "ad-phoneScreen" },
                                React.createElement("canvas", { ref: canvasRef, className: "ad-canvas", width: frameWidth || 360, height: frameHeight || 640, style: { width: `${displayWidth}px`, height: `${displayHeight}px` }, onContextMenu: (event) => event.preventDefault(), "aria-label": t('stage.aria') })))) : devicePlaceholder)),
                    !sideCollapsed ? (React.createElement("aside", { id: "ad-device-side-panel", className: "ad-side", "aria-label": t('panelName') },
                        React.createElement(Card, { title: t('stats.title') },
                            React.createElement(StatRow, { label: t('stats.channel'), value: isStreaming ? (isScrcpy ? t('stats.channelScrcpy') : t('stats.channelScreencap')) : t('stats.noStream') }),
                            React.createElement(StatRow, { label: t('stats.resolution'), value: frameWidth > 0 && frameHeight > 0 ? `${frameWidth} × ${frameHeight}` : t('stats.none') }),
                            React.createElement(StatRow, { label: t('stats.fps'), value: isStreaming ? t('stats.valueFps', { fps: stats.fps.toFixed(0) }) : t('stats.none') }),
                            React.createElement(StatRow, { label: t('stats.hostFps'), value: isStreaming ? t('stats.valueFps', { fps: stats.hostFps.toFixed(0) }) : t('stats.none') }),
                            React.createElement(StatRow, { label: t('stats.latency'), value: isStreaming && stats.latencyMs > 0 ? t('stats.valueLatency', { ms: stats.latencyMs }) : t('stats.none') }),
                            stream && stream.deviceName ? React.createElement(StatRow, { label: t('stats.device'), value: stream.deviceName }) : null,
                            isStreaming && transport === 'screencap' ? (React.createElement("div", { className: "ad-fallback" }, stats.hostFps > 0
                                ? t('stats.fallback', { fps: fallbackFps, reason: stream?.fallbackReason || '—' })
                                : t('stats.fallbackNoFps', { reason: stream?.fallbackReason || '—' }))) : null,
                            React.createElement("p", { className: "ad-note" }, t('stats.note'))),
                        React.createElement(Card, { title: t('info.title') }, deviceInfo ? (React.createElement(React.Fragment, null,
                            React.createElement(StatRow, { label: t('info.model'), value: deviceInfo.model || t('focus.unknown') }),
                            React.createElement(StatRow, { label: t('info.rom'), value: deviceInfo.rom || t('focus.unknown') }),
                            React.createElement(StatRow, { label: t('info.android'), value: deviceInfo.androidVersion ? `${deviceInfo.androidVersion}（API ${deviceInfo.apiLevel || '?'}）` : t('focus.unknown') }),
                            React.createElement(StatRow, { label: t('info.abi'), value: deviceInfo.abi || t('focus.unknown') }),
                            React.createElement(StatRow, { label: t('info.screen'), value: [deviceInfo.screenSize, deviceInfo.screenDensity ? `${deviceInfo.screenDensity} dpi` : ''].filter(Boolean).join(' · ') || t('focus.unknown') }))) : (React.createElement("p", { className: "ad-note" }, deviceInfoError ? t('info.failed') : t('info.loading')))),
                        React.createElement(Card, { title: t('focus.title') },
                            React.createElement(StatRow, { label: t('focus.app'), value: focusApp }),
                            React.createElement(StatRow, { label: t('focus.page'), value: focusPage }),
                            React.createElement(StatRow, { label: t('focus.orientation'), value: orientationLabel })),
                        React.createElement(Card, { title: t('feed.title') },
                            React.createElement("p", { className: "ad-note" }, t('feed.hint')),
                            activityEvents.length === 0 ? (React.createElement("p", { className: "ad-note" }, t('feed.empty'))) : (React.createElement("ul", { className: "ad-feed" }, feedRows.map((entry) => (React.createElement(ActivityFeedRow, { key: entry.seq, entry: entry, expanded: Boolean(expandedDetail && expandedDetail.seq === entry.seq), expandedText: expandedDetail && expandedDetail.seq === entry.seq ? expandedDetail.text : '', onToggle: handleFeedToggle, t: t })))))))) : null),
                React.createElement("footer", { className: "ad-footer" },
                    React.createElement("span", { className: "ad-footerSummary" },
                        React.createElement("span", { className: `ad-dot ${isStreaming ? 'isLive' : ''}` }),
                        footerSummary),
                    React.createElement("span", { className: "ad-footerTools" }, t('footer.toolsHint')),
                    React.createElement("span", { className: "ad-footerVersion" }, t('footer.version')))));
        }
        const STYLES = `
.ad-root {
  --ad-radius-sm: 8px;
  --ad-radius-md: 12px;
  --ad-radius-lg: 16px;
  display: flex;
  position: relative;
  container-type: inline-size;
  container-name: ad-panel;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  font-size: 13px;
  line-height: 1.5;
}
.ad-root *, .ad-root *::before, .ad-root *::after { box-sizing: border-box; }
.ad-root h1, .ad-root h2, .ad-root p { margin: 0; }
.ad-root :where(button, select, input) { font: inherit; color: inherit; }
.ad-root :focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.ad-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px 10px;
  padding: 8px 14px 7px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-base);
  flex: none;
}
.ad-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; flex: 1; min-width: 0; }
.ad-devicePicker { display: inline-flex; align-items: center; gap: 7px; min-width: 0; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.ad-devicePicker select {
  min-width: 190px; max-width: 310px; height: 32px; padding: 0 28px 0 10px;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--ad-radius-sm);
  color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1);
  text-overflow: ellipsis; cursor: pointer;
}
.ad-devicePicker select:disabled { opacity: 0.6; cursor: default; }
.ad-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  height: 32px; padding: 0 12px; border-radius: var(--ad-radius-sm);
  border: 1px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-layer-1);
  font-size: 12.5px; line-height: 20px; font-weight: 500; white-space: nowrap;
  cursor: pointer; user-select: none; transition: background-color 120ms ease, border-color 120ms ease, opacity 120ms ease;
}
.ad-btn:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); border-color: var(--dsw-alias-border-l2); }
.ad-btn:active:not(:disabled) { transform: translateY(0.5px); }
.ad-btn:disabled { opacity: 0.48; cursor: default; }
.ad-btnPrimary { color: var(--dsw-alias-bg-base); background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }
.ad-btnPrimary:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 86%, var(--dsw-alias-label-primary)); border-color: var(--dsw-alias-brand-primary); }
.ad-btnSecondary { background: var(--dsw-alias-bg-layer-1); }
.ad-btnGhost { background: transparent; border-color: transparent; color: var(--dsw-alias-label-secondary); }
.ad-btnGhost:hover:not(:disabled) { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1); border-color: var(--dsw-alias-border-l1); }
.ad-btnSmall { height: 26px; padding: 0 8px; font-size: 11.5px; }
.ad-statePill {
  display: inline-flex; align-items: center; gap: 6px; height: 26px; padding: 0 10px;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px;
  font-size: 11.5px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-1);
  white-space: nowrap;
}
.ad-chevron { font-size: 10px; line-height: 1; opacity: 0.65; margin-left: -2px; }
.ad-statePill.isLive { color: var(--dsw-alias-label-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 45%, var(--dsw-alias-border-l1)); }
.ad-statePill.isBusy { color: var(--dsw-alias-label-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 45%, var(--dsw-alias-border-l1)); }
.ad-dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); flex: none; }
.ad-dot.isLive { background: var(--dsw-alias-state-success-primary); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-success-primary) 18%, transparent); }
.ad-spinner {
  display: inline-block; flex: none; border-radius: 50%;
  border: 2px solid color-mix(in srgb, var(--dsw-alias-label-primary) 22%, transparent);
  border-top-color: currentColor;
  animation: ad-spin 0.8s linear infinite;
}
@keyframes ad-spin { to { transform: rotate(360deg); } }
.ad-banner {
  position: absolute; z-index: 40; left: 50%; bottom: 46px; transform: translateX(-50%);
  width: min(620px, calc(100% - 28px));
  display: flex; align-items: flex-start; justify-content: space-between; gap: 12px;
  padding: 9px 12px; flex: none;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--ad-radius-md);
  background: var(--dsw-alias-bg-overlay);
  box-shadow: 0 8px 24px color-mix(in srgb, var(--dsw-alias-label-primary) 16%, transparent);
  pointer-events: auto;
}
.ad-banner.is-error { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 55%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 9%, var(--dsw-alias-bg-layer-1)); }
.ad-banner.is-warning { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 60%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, var(--dsw-alias-bg-layer-1)); }
.ad-banner.is-success { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 55%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 8%, var(--dsw-alias-bg-layer-1)); }
.ad-bannerBody { display: flex; flex-direction: column; gap: 2px; min-width: 0; font-size: 12.5px; }
.ad-bannerBody strong { font-weight: 600; overflow-wrap: anywhere; }
.ad-bannerBody span { display: block; max-height: 72px; overflow: auto; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; white-space: pre-wrap; }
.ad-bannerBody a { align-self: flex-start; color: var(--dsw-alias-brand-primary); font-weight: 500; text-decoration: underline; text-underline-offset: 2px; }
.ad-bannerClose { border: 0; background: transparent; cursor: pointer; color: var(--dsw-alias-label-secondary); font-size: 18px; line-height: 18px; padding: 1px 4px; border-radius: 5px; flex: none; }
.ad-bannerClose:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); }
.ad-body { display: flex; gap: 16px; flex: 1; min-height: 0; min-width: 0; padding: 10px 20px 12px; }
.ad-main { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; }
.ad-fpsPicker { display: inline-flex; align-items: center; gap: 5px; color: var(--dsw-alias-label-secondary); font-size: 11.5px; white-space: nowrap; }
.ad-fpsPicker select { height: 28px; padding: 0 4px 0 7px; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--ad-radius-sm); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font-size: 11.5px; cursor: pointer; }
.ad-fpsPicker select:disabled { opacity: 0.55; cursor: default; }
.ad-dim { font-weight: 400; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; margin-left: 2px; }
.ad-stageScroll {
  position: relative; flex: 1; min-height: 0; min-width: 0; display: flex; overflow: auto;
  padding: 16px; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--ad-radius-lg);
  background-color: var(--dsw-alias-bg-layer-1);
  background-image: radial-gradient(circle, color-mix(in srgb, var(--dsw-alias-label-primary) 9%, transparent) 1px, transparent 1px);
  background-size: 18px 18px;
}
.ad-stageScroll.isConnected { background-color: var(--dsw-alias-bg-base); }
.ad-phoneFrame {
  margin: auto; flex: none; display: inline-flex; border-radius: 34px; padding: 8px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-2);
  box-shadow: 0 16px 38px color-mix(in srgb, var(--dsw-alias-label-primary) 16%, transparent), 0 2px 6px color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent);
}
.ad-phoneScreen { display: flex; border-radius: 26px; overflow: hidden; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-overlay); }
.ad-canvas {
  display: block; flex: none; background: var(--dsw-alias-bg-overlay);
  cursor: crosshair; touch-action: none; user-select: none; -webkit-user-select: none; outline: none;
}
.ad-canvas.isBusy { cursor: progress; }
.ad-canvas:focus-visible { outline-offset: -3px; }
.ad-warnText { color: var(--dsw-alias-state-warn-primary); font-weight: 500; }
.ad-placeholder { margin: auto; display: flex; flex-direction: column; align-items: center; gap: 9px; max-width: 440px; padding: 22px 18px; text-align: center; }
.ad-placeholderIcon { display: grid; place-items: center; width: 62px; height: 62px; border-radius: 18px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); }
.ad-placeholderIcon.isAccent { color: var(--dsw-alias-brand-primary); }
.ad-placeholder h2 { font-size: 16px; line-height: 22px; font-weight: 600; }
.ad-placeholder p { color: var(--dsw-alias-label-secondary); font-size: 12.5px; max-width: 350px; }
.ad-steps { list-style: none; padding: 0; margin: 5px 0 3px; display: flex; flex-direction: column; gap: 6px; text-align: left; }
.ad-steps li { display: flex; align-items: flex-start; gap: 8px; color: var(--dsw-alias-label-primary); font-size: 12px; }
.ad-steps li > span { display: grid; place-items: center; width: 18px; height: 18px; flex: none; border-radius: 50%; border: 1px solid var(--dsw-alias-border-l2); color: var(--dsw-alias-label-secondary); font-size: 10.5px; line-height: 1; }
.ad-steps p { color: var(--dsw-alias-label-secondary); font-size: 12px; }
.ad-deviceCode { font-size: 11.5px; padding: 3px 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; overflow-wrap: anywhere; }
.ad-side { width: 312px; flex: none; min-height: 0; display: flex; flex-direction: column; gap: 11px; overflow: auto; padding: 0 2px 2px 0; }
.ad-card { display: flex; flex-direction: column; gap: 9px; padding: 12px 13px; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--ad-radius-md); background: var(--dsw-alias-bg-layer-1); flex: none; }
.ad-cardHeader { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 22px; }
.ad-cardHeader h2 { font-size: 11.5px; line-height: 18px; font-weight: 600; letter-spacing: 0.045em; color: var(--dsw-alias-label-secondary); }
.ad-statRow { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; font-size: 12px; line-height: 18px; }
.ad-statLabel { color: var(--dsw-alias-label-secondary); flex: none; }
.ad-statValue { text-align: right; min-width: 0; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.ad-note { color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.5; }
.ad-fallback { padding: 8px 9px; border-radius: var(--ad-radius-sm); border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 55%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, var(--dsw-alias-bg-base)); font-size: 11.5px; line-height: 1.5; overflow-wrap: anywhere; }
.ad-feed { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; max-height: 320px; overflow-y: auto; }
.ad-feedRow { display: flex; gap: 8px; align-items: flex-start; font-size: 11.5px; line-height: 1.5; padding: 5px 6px; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--ad-radius-sm); background: var(--dsw-alias-bg-layer-2); }
.ad-feedRow.isError { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 55%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, var(--dsw-alias-bg-base)); }
.ad-feedTime { flex: none; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
.ad-feedBody { display: flex; flex-direction: column; gap: 4px; min-width: 0; flex: 1; }
.ad-feedSummary { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; min-width: 0; }
.ad-feedName { flex: none; font-weight: 600; color: var(--dsw-alias-label-primary); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; }
.ad-feedText { color: var(--dsw-alias-label-primary); min-width: 0; overflow-wrap: anywhere; }
.ad-feedRow.isError .ad-feedText { color: var(--dsw-alias-state-error-primary); }
.ad-feedThumb { display: inline-flex; flex: none; }
.ad-feedThumb img { width: 40px; height: 62px; object-fit: contain; border-radius: 5px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-overlay); }
.ad-feedDetailToggle { align-self: flex-start; padding: 1px 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px; background: transparent; color: var(--dsw-alias-label-secondary); font-size: 10.5px; line-height: 16px; cursor: pointer; }
.ad-feedDetailToggle:hover { color: var(--dsw-alias-label-primary); border-color: var(--dsw-alias-border-l2); }
.ad-feedDetail { margin: 0; padding: 7px 8px; max-height: 240px; overflow: auto; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--ad-radius-sm); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 10.5px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
.ad-footer {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 5px 16px; flex: none;
  padding: 7px 20px 8px; border-top: 1px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 16px;
  background: var(--dsw-alias-bg-base);
}
.ad-footerSummary { display: inline-flex; align-items: center; gap: 6px; color: var(--dsw-alias-label-primary); min-width: 0; }
.ad-footerTools { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 52%; }
.ad-footerVersion { white-space: nowrap; }
/* A right-sidebar tab is ~half the window; size by its own width, not by the
   viewport (the old viewport media queries never fired inside a wide window). */
@container ad-panel (max-width: 1000px) {
  .ad-header { padding: 7px 12px 6px; gap: 6px 9px; }
  .ad-toolbar { gap: 6px; }
  .ad-devicePicker select { min-width: 150px; max-width: 220px; height: 30px; }
  .ad-btn { height: 30px; padding: 0 10px; }
  .ad-statePill { height: 25px; padding: 0 9px; }
  .ad-body { gap: 11px; padding: 8px 14px 10px; }
  .ad-side { width: 224px; gap: 9px; padding-right: 1px; }
  .ad-card { padding: 10px 11px; gap: 8px; }
  .ad-statRow { font-size: 11.5px; gap: 8px; }
  .ad-note { font-size: 10.5px; }
  .ad-footer { padding: 6px 14px 7px; }
  .ad-footerTools { display: none; }
}
@container ad-panel (max-width: 600px) {
  .ad-header { padding: 7px 10px; gap: 6px; }
  .ad-toolbar { width: 100%; gap: 5px; }
  .ad-devicePicker { flex: 1 1 100%; }
  .ad-devicePicker select { min-width: 0; max-width: none; flex: 1; width: 100%; }
  .ad-body { flex-direction: column; overflow-y: auto; padding: 8px 10px 12px; }
  .ad-main { flex: none; height: clamp(340px, 58vh, 560px); }
  .ad-side { width: 100%; overflow: visible; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); padding: 0; align-items: start; }
  .ad-side > .ad-card:last-child { grid-column: 1 / -1; }
  .ad-footer { padding: 5px 10px 6px; }
  .ad-footerVersion { display: none; }
  .ad-stageScroll { padding: 8px; }
}
@media (prefers-reduced-motion: reduce) {
  .ad-spinner { animation-duration: 1.6s; }
  .ad-root * { transition-duration: 0.001ms !important; }
}
`;
        return {
            inject: ['slots', 'locale', 'sidebarRight', 'sidebarRightTabs'],
            apply(ctx) {
                ctx.effect(() => {
                    const removeZh = ctx.locale.register(NS, 'zh', ZH);
                    const removeEn = ctx.locale.register(NS, 'en', EN);
                    return () => {
                        try {
                            removeZh();
                        }
                        finally {
                            removeEn();
                        }
                    };
                }, 'android-device: locale dictionaries');
                const t = ctx.locale.bind(NS);
                // Register a real right-sidebar tab type instead of taking over the
                // conversation's main panel. Opening it keeps the chat and composer
                // usable on the left, exactly like the built-in Files/Terminal tabs.
                ctx.effect(() => ctx.sidebarRightTabs.register({
                    id: TAB_ID,
                    kind: TAB_KIND,
                    priority: 'extension',
                    title: () => t('panelName'),
                    guide: [{
                            id: GUIDE_ENTRY_ID,
                            order: 40,
                            title: () => t('panelName'),
                            description: () => t('panelGuideDesc'),
                            icon: GuideArtworkAndroid,
                        }],
                }), 'android-device: sidebar tab type');
                ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
                    name: 'sidebar.right.pane.tab',
                    key: TAB_ID,
                    locale: NS,
                }, AndroidDevicePanel));
                // A conversation-header entry replaces the old sidebar main-panel
                // switcher: it opens/focuses the right-side tab and never leaves chat.
                ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
                    name: 'conversation.session.header.utilities',
                    id: 'android-device-open',
                    order: -10,
                    locale: NS,
                    inject: () => ({ openPanel: () => ctx.sidebarRight.openTab(TAB_KIND) }),
                }, AndroidHeaderButton));
            },
        };
    },
});
