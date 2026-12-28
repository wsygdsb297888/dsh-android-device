# dsh-android-device

DeepSeek Harness（DSH）`^0.4.0-rc.1` 的安卓真机调试观察台插件：**AI 通过 `android_*` Agent 工具操作真机，人负责观察**。插件把 `adb` 自动化能力与原生 scrcpy 实时投屏、只读观察面板放在同一个包里，零第三方运行时依赖（内置最小 `zod` 运行时）。

- **定位**：只读观察台——实时画面 + 设备/应用状态 + AI 操作信息流；所有对设备的操作都由 AI 通过 `android_*` Agent 工具完成，面板上没有手动操作按钮。
- **入口**：对话头部工具栏的手机图标按钮（无文字，提示与 `aria-label` 为「在右侧打开安卓真机」），或右侧边栏指南页的「安卓真机」。面板以右侧边栏标签打开，左侧对话与输入框保持可用。
- **面板内容**：连接状态（通道、分辨率、显示/主机帧率、延迟、设备名、回退原因）、设备信息（型号/系统/Android/API/ABI/屏幕）、当前前台应用与 Activity、测试活动流（每次 `android_*` 调用的摘要、错误高亮、截图缩略图、懒加载详情）。画面顶部提供目标帧率（自动/30/60/90/120 fps）、缩放与隐藏/显示面板。
- **投屏**：优先使用本机 QtScrcpy 4.2.1 自带的 `scrcpy-server`（4.1 协议）+ `adb`，Host 通过 DSH `webServer.registerUpgrade` WebSocket 转发 H.264，Client 使用 WebCodecs 解码到 canvas（`desynchronized`、优先硬件解码、`optimizeForLatency`）；失败时明确回退到截图轮询。
- **Agent 工具**：`android_list_devices`、`android_install_apk`、`android_launch_app`、`android_tap`、`android_swipe`、`android_input_text`、`android_press_key`、`android_rotate`、`android_screenshot`、`android_get_ui_tree`、`android_logcat`、`android_run_shell`、`android_push_file` / `android_pull_file`、`android_compat_set` / `android_compat_reset`（深色模式 / 字体缩放 / 显示密度，可一键恢复）。
- **中文输入**：实时投屏已连接时经 scrcpy 写入设备剪贴板并触发粘贴（会覆盖手机剪贴板）；未连接时仅支持 ASCII `adb input text`。
- **兼容性**：自动探测 ROM（MIUI/HyperOS/EMUI/ColorOS/OriginOS/One UI/AOSP），深色模式、旋转、前台识别均采用多策略链并按设备缓存结果；全部无效时如实报告。
- **轻量低延迟**：视频帧不做多余整帧拷贝；无观看者时不累积 GOP 缓存也不编码协议包；WebSocket 头与负载分写；前景检测优先只跑最轻的 `dumpsys window`，失败才回退 `dumpsys activity`。

完整功能、用法、限制与配置见 [docs/DETAIL.md](docs/DETAIL.md)；英文说明见 [docs/DETAIL.en.md](docs/DETAIL.en.md)。

## 安装

### 前置条件

- DSH 版本满足 `^0.4.0-rc.1`。
- Android `adb`（platform-tools）可用：已加入 `PATH`，或在配置中指定 `adbPath`。
- `scrcpy-server`（**协议 4.1**，QtScrcpy 4.2.1 安装目录自带）。插件会按以下顺序自动探测：`config.scrcpyServerPath` → `config.scrcpyPath` 同目录 → 环境变量 `SCRCPY_SERVER_PATH` / `QTSCRCPY_HOME` / `QTSCRCPY_DIR` / `SCRCPY_HOME` → `adb` 同目录 → `PATH` 中的 `scrcpy-server` / `scrcpy`。探测不到时在配置里填写绝对路径即可。

### 方式一：通过 DSH 插件索引安装（推荐）

仓库根目录的 `index.json` 就是 DSH 自定义插件索引：

1. 打开 DSH **插件** 页，在**实验性插件**下开启**自定义插件索引**。
2. 进入**发现**标签页，点击**添加索引源**，填写：
   `https://raw.githubusercontent.com/wsygdsb297888/dsh-android-device/main/index.json`
3. 在索引中找到「安卓真机观察台 / Android device lab」，确认来源为 Git 仓库后点击**安装**。

> 每次发布新版本时，仓库会同步更新 `index.json` 中的 `version` 与 Git `commit`。如果索引刚更新但页面仍有缓存，可在**管理索引源…**中刷新该索引源。

### 方式二：从 Git 源安装（自定义 profile）

DSH 将 Git 版本安装为 `git+<repo>.git#<commit>`：

```sh
dsh plugin --profile <profile> add "git+https://github.com/wsygdsb297888/dsh-android-device.git#<commit>"
```

`desktop` profile 由桌面端管理，建议直接使用方式一的插件页安装。

## 配置

所有配置项都有默认值，无需手改源码。可在 profile 的 `cordis.patch.yml` 中追加覆盖项：

```yaml
- id: dsh-android-device
  name: dsh-android-device
  config:
    adbPath: 'adb'
    scrcpyServerPath: ''          # 例如 C:/Tools/QtScrcpy/scrcpy-server
    artifactDir: ''               # 空 = 系统临时目录下的 dsh-android-device
    maxFps: 0                     # 0 = 跟随设备刷新率，不下发 max_fps
    maxSize: 0                    # 0 = 原生分辨率，不下发 max_size
    bitrate: 8000000
    streamMode: auto              # auto | scrcpy | screencap
```

| 键 | 默认值 | 说明 |
| --- | --- | --- |
| `adbPath` | `"adb"` | adb 路径；默认还会探测 `DSH_ANDROID_ADB_PATH`、`ANDROID_HOME`/`ANDROID_SDK_ROOT`、`LOCALAPPDATA/Android/Sdk/platform-tools` 与 `PATH` |
| `scrcpyServerPath` | `""` | scrcpy-server 文件绝对路径 |
| `scrcpyPath` | `""` | scrcpy CLI 或安装目录，用于发现同目录的 `scrcpy-server` |
| `defaultDevice` | `""` | 多台设备在线时的默认序列号 |
| `commandTimeoutMs` | `30000` | adb 命令默认超时（APK 安装至少 120 秒） |
| `maxOutputBytes` | `65536` | UI 树/logcat/shell/安装输出的字节上限 |
| `logcatDefaultLines` | `200` | `android_logcat` 默认行数 |
| `maxFps` | `0` | 目标帧率上限；面板选择会按当前流覆盖 |
| `maxSize` | `0` | 画面尺寸上限 |
| `bitrate` | `8000000` | scrcpy 视频码率（bit/s） |
| `streamMode` | `"auto"` | 优先 scrcpy，失败回退截图；可选 `scrcpy` / `screencap` |
| `streamStartupTimeoutMs` | `12000` | 投屏启动超时 |
| `screenshotIntervalMs` | `500` | 截图回退间隔 |
| `artifactDir` | `""` | 截图/拉取文件输出目录，空则用系统临时目录 |

## 开发与测试

```sh
npm test                 # 4 个测试文件（单元 / 路由 / 模拟 scrcpy / 面板结构）
npm run build:client     # 由 src/client.jsx 重新编译 client.js（需要全局或本地 tsc）
```

浏览器端源码在 `src/client.jsx`，运行产物为根目录 `client.js`；修改 `src/client.jsx` 后必须重新编译。`vendor/zod` 为 MIT 许可的自包含子集（保留原许可证）。

## 许可

MIT