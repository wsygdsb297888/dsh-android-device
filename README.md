# dsh-android-device · 安卓真机观察台

> 在 DeepSeek Harness 里让 AI 直接操作你的安卓手机做真机测试，你坐在电脑前实时看它操作。

`dsh-android-device` 是一个 DeepSeek Harness（DSH `^0.4.0-rc.1`）插件。装上后，AI 不只会在电脑上写代码，还能通过 USB 连接的真机完成安装 App、点按滑动、输入文字、截图、读取界面控件树、抓日志等操作；DSH 右侧边栏会同时显示实时手机画面和 AI 的每一步操作记录，方便你随时观察和确认。

**English:** A DeepSeek Harness plugin that lets the AI drive a USB-connected Android phone (install apps, launch, tap, swipe, type, screenshot, inspect the UI hierarchy and logcat) while you watch a live read-only mirror and every action in DSH's right sidebar.

## 它能帮你做什么

不用自己拿着手机点来点去，直接在对话里跟 AI 说就行，例如：

- “把 `app-debug.apk` 装到手机上并打开，点进设置页确认开关生效”
- “帮我跑一遍这个页面的真机冒烟测试：登录、进首页、截图，再把报错日志抓出来”
- “看看现在手机屏幕上有什么控件，为什么这个按钮点不动”
- “把手机上的这张截图/日志文件拉到电脑项目目录里”
- “临时把手机字体调大、切到深色模式看看有没有布局问题，测完恢复”

这些能力通过 **16 个 `android_*` Agent 工具**提供给 AI：

| 你想做的事 | AI 可调用的能力 |
| --- | --- |
| 看设备、装应用、开应用 | 列出在线设备、安装 APK、按包名启动 App |
| 像人一样操作手机 | 点击、滑动、输入文字（支持中文粘贴）、按返回/Home/电源等按键、旋转屏幕 |
| 看结果、查问题 | 截图、获取当前界面的 UI 控件树、读取 logcat 日志、执行 adb shell 命令 |
| 传文件、做界面兼容测试 | 电脑↔手机 push/pull 文件；临时切换深色模式、字体缩放、显示密度并一键恢复 |

完整参数见 [Agent 工具与 RPC 文档](docs/DETAIL.md)。

## 你在界面上能看到什么

- **右侧边栏原生面板**：点对话头部的手机图标（或右侧边栏指南页的「安卓真机」），在当前对话右侧打开观察台，左侧聊天和输入框照常使用。
- **实时只读投屏**：电脑上直接看手机当前画面。优先走 scrcpy H.264 低延迟视频流，设备不满足条件时自动回退截图轮询；面板支持调整目标帧率、缩放和隐藏/显示面板。
- **设备与前台信息**：型号、系统版本、Android 版本/API/ABI、屏幕分辨率，以及当前正在前台的应用和 Activity。
- **AI 操作信息流**：每次 `android_*` 调用做了什么、成功还是失败、对应截图缩略图，可展开查看 UI 树、logcat、shell 输出等详情。
- **只读观察设计**：面板不提供手动点按/滑动按钮，避免和 AI 或你本人操作打架；要操作手机就让 AI 调工具，或者直接用手点手机。

## 适合谁

- 用 AI 辅助开发安卓 App，想让它在**真机**上安装、打开、点一遍并验证改动的开发者；
- 想把重复的真机检查（安装→登录→点路径→截图→抓日志）交给 AI 自动跑的人；
- 手机通过 USB 连在电脑上，想一边看实时画面一边让 AI 帮忙排查界面或日志问题的人。

> 插件不修改你的安卓项目源码，也不需要 root。已实机验证机型：小米 MIX 2S（Android 10 / MIUI 12.5）；其他机型依赖自动探测，具体边界和已知限制见 [docs/DETAIL.md](docs/DETAIL.md)。零第三方运行时依赖（仅内置最小 `zod` 运行时）。

## 更多技术细节

- **投屏链路**：优先使用本机 QtScrcpy 4.2.1 自带的 `scrcpy-server`（协议 4.1）+ `adb`，Host 通过 DSH `webServer.registerUpgrade` 转发 H.264，Client 用 WebCodecs 解码到 canvas（`desynchronized`、优先硬件解码、`optimizeForLatency`）；失败时明确回退到截图轮询。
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