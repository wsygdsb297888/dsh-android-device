# 安卓真机观察台（dsh-android-device）

面向 DSH 0.4.0-rc.1 的安卓真机调试观察台：**AI 通过 Agent 工具操作真机，人负责观察**。插件把 `adb` 自动化能力（16 个 `android_*` Agent 工具）与原生实时投屏、只读观察面板放在同一个包里，面板和 Agent 工具调用同一套 Host 执行核心；不会修改已有 profile 文件或其他插件配置。

实机面板为「左聊天 + 右安卓真机」并排的只读观察台，使用说明与界面概览见仓库根目录 `README.md`。

## 1. 打开与使用

1. 连接真机：使用支持数据传输的 USB 线，在手机上开启「开发者选项 → USB 调试」，解锁并允许本机调试授权。
2. 在对话头部工具栏点击仅显示手机图标的按钮（无文字；悬停提示与 `aria-label` 为「在右侧打开安卓真机」），或在右侧边栏的指南页选择带图标的「安卓真机」。它会在**当前会话的原生右侧边栏**中打开一个标签页：左侧仍是完整的对话与输入框，右侧是手机画面和观察信息，不需要跳到全局面板；右侧栏宽度可以拖动调整。
3. 在顶部选择设备，点击 **连接 / Connect**。首次启动会把 `scrcpy-server` 推送到 `/data/local/tmp/dsh-scrcpy-server.jar`（约 0.7 MB），并在本机建立 WebSocket 视频通道。
4. 连接成功后画面为**只读**：面板不响应点击/拖拽，也不提供任何手动操作按钮——操作设备请直接让 AI 调用 `android_*` 工具（或直接用手操作手机）。右侧观察面板实时显示：连接状态、设备信息（型号/Android 版本/API/ABI/屏幕）、当前前台应用与 Activity、**测试活动流**（AI 每一次设备操作的摘要、错误高亮、截图缩略图与可展开的 UI 树/logcat/shell 详情）。画面顶部提供帧率选择、缩放和**隐藏面板**开关；需要整屏观察时点击「隐藏面板」，侧栏整体收起，投屏画面扩展为整个右侧栏；随时可点「显示面板」恢复。
5. 点击 **断开 / Disconnect** 结束投屏并清理 `adb reverse` 隧道与 server 进程。切换到另一台设备时，选择新设备会断开旧流并尝试连接新设备。

未连接时，标签页主体会显示引导占位：无设备时给出三步排查；设备离线/未授权时给出对应提示；在线设备显示「连接这台设备」。该标签页按自身宽度（容器查询）排版：半屏宽度收窄边距、调整侧栏宽度；更窄时观察侧栏改为两列，不压住画面。隐藏面板后只保留画面、顶部控件和底部状态栏，恢复入口始终在画面顶部。

## 2. 面板功能清单（只读观察台）

### 已实现

面板注册为会话右侧边栏标签类型 `androidDevice`，不再占用 `main` 全局面板，也不再从左侧全局 `sidebar.panellist` 打开。

| 区域 | 控件/能力 | 行为 |
| --- | --- | --- |
| 顶部工具栏 | 设备下拉框 | 列出 `adb devices -l` 的设备、型号与状态；离线/未授权设备禁选 |
| 顶部工具栏 | 刷新 | 重新运行 `adb devices -l` 并更新选择 |
| 顶部工具栏 | 连接 / 断开 | 启动/停止 scrcpy 实时流；连接中显示进度态 |
| 顶部工具栏 | 状态胶囊 | 显示未连接 / 连接中 / 已连接，仅作状态指示；完整数据在右侧「连接状态」卡片 |
| 主画面 | 手机外框 + 实时画面 | 完整观察侧栏展开时，画面为面板主体；scrcpy H.264 流经 WebCodecs 解码到 `<canvas>`；隐藏侧栏后画面扩展为整个右侧栏；回退时显示带明确警告的截图轮询画面。画布**只读**，不响应指针 |
| 主画面 | 适应窗口 / 原始大小 | 基于舞台真实尺寸计算缩放；原始大小可滚动查看 1:1 像素 |
| 画面顶部 | 帧率下拉 | 自动（不传 `max_fps`，由屏幕决定）/ 30 / 60 / 90 / 120 fps；选择后立即按新目标重启当前流，选择记在 localStorage；实际帧率不能超过手机屏幕与系统刷新率设置 |
| 画面顶部 | 实时指标 | 侧栏展开时仅显示分辨率；隐藏侧栏时补一行 `显示 fps · 发送→解码 ms` |
| 侧栏 · 连接状态 | 通道、分辨率、显示帧率、主机帧率、发送→解码延迟、设备名、回退原因、延迟说明 | 数据来自 Host stats 与浏览器解码回调；延迟定义见下文 |
| 侧栏 · 设备信息 | 型号、Android 版本（API 级别）、ABI、屏幕尺寸与密度 | 连接后经 `device_info` RPC 用 `getprop`/`wm size`/`wm density` 采集，按序列号缓存；兼容性判断的基线数据 |
| 侧栏 · 当前前台 | 前台应用、当前页面（Activity）、方向 | 流连接期间每 ~3s 经 `current_focus` RPC 解析 `dumpsys window` 的 `mCurrentFocus`（回退 `mResumedActivity`）；方向由画面宽高推断。确认"现在测的是哪个 App 的哪个页面" |
| 侧栏 · 测试活动流 | AI 操作记录（ newest first） | Host 挂 `tools/result` 观察者捕获所有 `android_*` 工具结果：摘要（点击/滑动坐标、安装/启动目标、截图文件名、UI 树字节、logcat 行数、shell 命令与 exit code）、失败条目红色高亮、截图条目直接渲染缩略图；UI 树/logcat/shell/安装/启动条目可懒加载展开完整输出（经 `activity_detail`，≤16 KB）。另含连接/断开投屏事件。缓冲上限 300 条，面板每 ~2s 增量拉取，按会话过滤（组件未收到 sessionId 时不过滤）；页面不可见时暂停轮询 |
| 画面顶部 · 隐藏/显示面板 | 隐藏面板 / 显示面板（可点击） | 一键收起或展开右侧观察面板，选择记在 localStorage；展开时侧栏完全恢复，投屏流不重连、不中断 |
| 提示条 | 警告 / 错误，可关闭 | **绝对定位浮层，不参与布局**（不会挤动/缩放画面） |
| 底部状态栏 | 通道/分辨率/帧率/延迟摘要、定位说明、版本 | 轻量状态总览，展开与隐藏模式均保留 |

### 已删除的手动操作（设计决定）

面板上**没有**任何手动设备操作控件：快捷按键（返回/主页/最近任务/旋转/音量/电源）、截图/安装 APK 按钮、启动应用输入、鼠标快捷操作（右键返回/中键主页/画布点击拖拽）全部删除。原因：真机就在手边，人不需要遥控器；操作由 AI 通过 `android_*` Agent 工具完成（工具与操作记录在活动流可见），面板上的按钮既重复又比直接操作慢。对应的面板 RPC（`press_key`/`adjust_volume`/`rotate`/`screenshot`/`launch_app`/`input_text`/`tap_normalized`/`swipe_normalized`）与 APK 上传路由已移除；Agent 工具与 scrcpy 控制通道保留。

### 明确不做

按需求约定不做：iOS、云真机/设备农场、多机编排、root、按键映射脚本、群控/批量多设备、无线连接、音频转发、窗口置顶、剪贴板同步、相机/虚拟显示；也不做兼容性开关（字体缩放/深色/语言切换）、多设备并排与定时自动截图（如需要再评估）。

## 3. Agent 工具

统一前缀 `android_`。工具输出遵守有界原则；较大的 `ui tree`、`logcat`、`shell`、`install` 输出均包含 `truncated` 与 `total`（字节）。

| 工具 | 参数要点 | 返回/说明 |
| --- | --- | --- |
| `android_list_devices` | 无 | `devices[{serial,state,online,model?,product?}]`、`onlineCount`、解析到的 `adbPath` |
| `android_install_apk` | `path`（相对路径基于会话工作目录）、`device?` | `adb install -r`；返回 `installed/path/output/truncated/total` |
| `android_launch_app` | `packageName`、`device?` | `monkey -p <pkg> -c android.intent.category.LAUNCHER 1` |
| `android_tap` | `x,y`（设备像素）、`device?` | `adb shell input tap` |
| `android_swipe` | `x1,y1,x2,y2`（设备像素）、`durationMs?` 默认 300、`device?` | `adb shell input swipe` |
| `android_input_text` | `text`、`device?` | 有活跃 scrcpy 流时：纯 ASCII 走 `INJECT_TEXT`（单条约 300 字节）；含非 ASCII 时走 scrcpy `SET_CLIPBOARD` + `PASTE`（需接受粘贴的输入框，会覆盖设备剪贴板）。未连接时回退 `adb input text`，仅 ASCII，非 ASCII 返回 `NON_ASCII_INPUT_UNSUPPORTED` |
| `android_press_key` | `key`（键名或 keycode 字符串）、`device?` | `adb shell input keyevent`；接受 `BACK/HOME/APP_SWITCH/POWER/VOLUME_UP/VOLUME_DOWN/ENTER/DEL…`，别名 `RECENTS/APPSWITCH/VOLUP/VOLDOWN` |
| `android_rotate` | `device?` | 活跃 scrcpy 流优先控制通道旋转；否则 `wm set-user-rotation lock N` + `wm set-fix-to-user-rotation enabled`，再兼容旧 `wm user-rotation lock`，最后回退 `settings put` |
| `android_screenshot` | `device?` | 保存 PNG 到 `artifactDir`，返回绝对路径、宽高、字节数、`url` |
| `android_get_ui_tree` | `device?`、`maxBytes?` | `uiautomator dump` 后 `adb exec-out cat`；XML 按字节上限截断并返回 `truncated/total/returnedBytes` |
| `android_logcat` | `lines?` 默认使用 `logcatDefaultLines`、`device?` | `adb logcat -d -v threadtime -t N`；超限保留末尾并附 `truncated/total/totalLines` |
| `android_run_shell` | `command`、`device?`、`timeoutMs?` | 在设备侧执行 `adb shell <command>`；返回 `exitCode/stdout/stderr/truncated/total`；默认 30 秒超时 |
| `android_push_file` | `path`（相对路径基于会话工作目录）、`remotePath?`（默认 `/sdcard/Download/<文件名>`）、`device?` | `adb push`；返回 `pushed/path/remotePath/bytes` |
| `android_pull_file` | `remotePath`、`path?`（默认存入 `artifactDir` 并自动命名）、`device?` | `adb pull`；返回 `pulled/remotePath/path/bytes` |
| `android_compat_set` | `dark?`（yes/no/auto）、`fontScale?`（0.5–2）、`density?`（120–800 dpi）、`device?`；至少一项 | 深色模式同时写 `cmd uimode night` + MIUI 双键（`system dark_mode_enable` + `secure ui_night_mode`）、字体缩放走 `settings put system font_scale`、显示密度走 `wm density`；**修改前自动记录原值**（按序列号保存），返回 `applied` 列表。深色模式应用后读回 `dumpsys uimode` 验证，未生效时返回 `darkEffective: false` 并在 hint 中提示 ROM 限制 |
| `android_compat_reset` | `device?` | 把 `android_compat_set` 改过的设置恢复到修改前（密度无覆盖时用 `wm density reset` 回到物理默认）；返回 `changed/restored`；无修改记录时 `changed=false` |

**设备选择规则**：显式 `device` ＞ `config.defaultDevice` ＞ 唯一在线设备。多台在线且未指定时返回 `MULTIPLE_DEVICES` 并列出序列号。无设备、离线、未授权、找不到 adb、命令超时等都有稳定错误码与中文修复提示。

**坐标约定**：Agent 的 `tap/swipe` 接受设备当前屏幕像素坐标；面板手势使用 0..1 归一化坐标，由 Host 根据**实际视频帧宽高**（或回退截图的真实宽高）换算，而归一化本身由 `canvas.getBoundingClientRect()` 计算，因此 CSS 缩放、宽高比、手机外框偏移均不会引入错误。scrcpy 控制通道的触摸消息同时携带帧宽高，由 server 按视频帧映射到设备坐标。

## 4. 投屏实现与实测

> 实测状态：**已在真机通过首选 scrcpy 实时流验证**（Xiaomi MIX 2S，Android 10，序列号 `e89b2e05`，1080×2160）。以下帧率和延迟为面板实际读数；截图轮询没有被当作实时投屏。

实现优先级与当前代码路径：

1. **首选（已实现）**：复用 QtScrcpy 4.2.1 自带 `scrcpy-server`（协议版本 **4.1**）＋ 配置的 `adb`。Host 将 server 推送到 `/data/local/tmp/dsh-scrcpy-server.jar`，建立 `adb reverse localabstract:scrcpy_<scid> tcp:<port>`；server 回连两个 LocalSocket：视频通道与控制通道。
2. 视频协议按 scrcpy 4.x：首包 64 字节设备名 + 4 字节 codec id（`h264`）+ 12 字节 session 元数据；随后每个包为 12 字节头（flags/PTS/size）+ H.264 数据。session 包（最高位=1）在旋转时再次出现，Host 通知浏览器重置解码器。
3. Host 经 `ctx.webServer.registerUpgrade('/api/android-device/stream')` 提供原生 WebSocket，将 session、配置包、帧（含 Host 时间戳）和统计以自定义紧凑二进制消息发给浏览器；不为面板创建 iframe 或独立 HTML 页面。
4. 浏览器用 `VideoDecoder`（WebCodecs）解码。配置包（SPS/PPS）转成 `avcC`，每帧 Annex B 转长度前缀格式后投入解码器，输出 `VideoFrame` 画到 canvas。session 变化会重置解码器；缺 keyframe 时丢弃 delta 帧，附加快照会回放最近 GOP，GOP 超过 12 MB 时等待下一个关键帧。
5. 控制：触摸与按键注入由 Agent 工具完成——`android_tap/swipe` 走 `adb shell input`；`android_press_key` 在有活跃 scrcpy 流时优先经控制 socket 的 `TYPE_INJECT_KEYCODE=0`（无流回退 adb keyevent）；`android_input_text` 纯 ASCII 走 `TYPE_INJECT_TEXT=1`，含中文等非 ASCII 时走 `TYPE_SET_CLIPBOARD=9`（`paste=true`，由 server 注入 Android 的 PASTE 键），因为实测 Android 10 上 `INJECT_TEXT` 的 `KeyCharacterMap` 会丢弃中文；`android_rotate` 有流时走 `TYPE_ROTATE_DEVICE=11`。音量 +/− 走 `adb shell media volume --stream 3 --adj raise|lower`（不带 `--show`）；截图、安装、启动、UI 树、logcat、shell 走 `adb`。面板画布为纯显示，不发送任何输入。
6. **兼容回退（已实现，明确标识）**：仅在 `streamMode=auto` 且 scrcpy 启动失败时，Host 每 `screenshotIntervalMs` 抓取一次 `screencap -p` PNG 经 WebSocket 发送，客户端用 `createImageBitmap` 画到 canvas；UI 标注「兼容截图（非实时投屏）」并展示回退原因。`streamMode=scrcpy` 时不允许静默回退。**未实现** `adb exec-out screenrecord` H.264 备选通道。

### 真机实测结果（2026-12-20）

- **实际采用方案**：scrcpy-server 4.1 → `adb reverse` 视频/控制 socket → Host `webServer.registerUpgrade` WebSocket → 浏览器 WebCodecs `VideoDecoder` → `<canvas>`。面板显示「scrcpy H.264 实时流」。
- **视频尺寸**：最终默认 `maxFps=0`、`maxSize=0`（不向 scrcpy-server 传 `max_fps`/`max_size`），竖屏视频帧为设备原生 **1080×2160**。优化前默认 `maxFps=30`、`maxSize=1280` 时为 640×1280，旋转后 1280×640 的 session 更新已验证；改回原生尺寸后未复测旋转后的 2160×1080。
- **帧率**：最终在持续滚动（Settings 列表）期间，Host 帧率 **57.5–60.8 fps**，客户端实际解码显示 **58–60 帧/秒**；优化前 30/1280 配置下约 29–31 fps。静止画面为 0–1 fps，这是 scrcpy 只编码变化帧的行为，不是断流。
- **代理延迟**：最终滚动期间客户端「发送→解码」典型 **5–10 ms**（优化前 8–12 ms）。此值为 Host 发帧时间戳到浏览器解码输出回调，**不含**设备采集/编码、USB/adb 传输到 Host、显示合成；不是高速相机测得的端到端时延。
- **Agent 工具**：`android_list_devices` 发现 MIX 2S 在线；`android_install_apk` 安装 121 MB `app-debug.apk` 返回 Success（重新安装后 `lastUpdateTime` 更新）；`android_launch_app` 启动 `app.box`；`android_tap/swipe` 打开应用/切换桌面页；`android_input_text` 用 `adb input text` 在 Box 终端输入 `echo adb-input-ok` 并回车回显，连接实时流后用 `scrcpy-clipboard-paste` 输入 `你好 scrcpy 中文` 并在输入框显示；`android_press_key` ENTER/HOME；`android_rotate` 无流时 `adb-wm-user-rotation` 生效（SurfaceOrientation 0→1→2），有流时 `scrcpy-control` 生效（SurfaceOrientation 1→0）；`android_screenshot` 返回 1080×2160 PNG 路径；`android_get_ui_tree` 取到 55,111 字节 XML（`maxBytes=5000` 正确返回 truncated/total）；`android_logcat` 返回最近 15 行；`android_run_shell` 返回设备侧 exitCode/stdout。
- **面板验证（分屏改版前）**：旧全局面板中，左键点击画布上的 F-Droid 图标成功打开 `org.fdroid.fdroid/MainActivity`；按住左键左右拖拽、右键 BACK、中键 HOME、鼠标快捷操作开关、旋转、缩放切换、截图与 blob 缩略图、文件选择器上传 121 MB APK、启动应用均已真机验证。
- **面板验证（分屏与流畅度改版后，2026-12-20 下午）**：在会话头部点击「安卓真机」后，右侧边栏出现 Android 标签，左侧对话仍在；实时流连接中在左侧输入框粘贴 `并排输入验证（不发送）` 成功显示，随后清空且未发送；左键拖拽从画面顶部下拉成功打开了手机「控制中心」，说明 DOWN/MOVE/UP 实时注入生效；工具栏「返回」关闭控制中心并回到设置界面，没有出现「已发送 BACK」等提示，画面矩形在操作前后均为 `[1173,262,321,641]`；点击「音量 +」没有成功提示、没有弹层、画面矩形仍为 `[1173,262,321,641]`，`media volume --stream 3 --get` 从 8 变为 9（静默媒体音量）；控制中心、设置专注/控制等 UI 均正常呈现。
- **回退通道验证边界**：`auto` 模式在 scrcpy-server 缺失时回退并带原因，在假协议/假 adb 单元测试中验证；真机本次首选流一直可用，**未在真机触发截图回退**。`screenrecord` H.264 备选未实现。
- **真机验证时发现的限制**：手机锁屏后，`HOME/BACK` 等键事件不会绕过安全锁屏，需要用户先解锁；设备自动息屏也会使画面停在锁屏。`INJECT_TEXT` 在 Android 10 上会丢非 ASCII，改用剪贴板粘贴解决；剪贴板粘贴依赖当前输入框支持 Android PASTE，且会覆盖手机剪贴板。

### 三个使用问题的复现、根因与修复

1. **布局/输入冲突（已复现）**：旧实现把 Android 面板注册到 `main` key `android-device`，点击侧栏入口时 `layout.selectPanel('android-device')` 会让中央 `main` 槽从 conversation 切换成 Android 面板，左侧会话/输入框根本不是同屏显示（实测打开后 `发消息或创建任务` 输入框从可访问树中消失；右侧栏同时被隐藏）。修复：删除 `main` 与 `sidebar.panellist` 注册，改为 `ctx.sidebarRightTabs.register` 的页面类型 + `sidebar.right.pane.tab` body，并在 `conversation.session.header.utilities` 加「安卓真机」按钮调用 `ctx.sidebarRight.openTab('androidDevice')`。验证：收起左导航后左对话/右面板约各 960/936 px（1920 窗口）；流运行时左输入框可粘贴、显示并清除文本。
2. **按键弹通知/画面缩放（已复现并定位）**：绿底「已发送 BACK」/「已发送 VOLUME_UP」成功提示属于面板自己的 `.ad-banner`，旧 CSS 把它放在 header 与 body 的普通 flex 流中；每按一次键，banner 占 ~90px 高度，fit-to-window 重新计算 canvas 显示尺寸，图像矩形从 `336×671` 缩至 `304×609`，banner 2.5 秒消失后跳回 `336×671`。音量键还额外让 Android 画出系统音量面板。修复：`.ad-banner` 改为绝对定位底部浮层（不参与布局），移除所有快速键/旋转的成功提示；返回/主页/最近任务/电源改为 scrcpy `INJECT_KEYCODE`，音量 +/− 改为 `adb shell media volume --stream 3 --adj raise/lower`（不带 `--show`，静默改媒体音量）。验证：BACK 和 VOLUME_UP 前后 canvas 矩形完全一致 `[1173,262,321,641]`，无「已发送」文本、无系统音量面板，媒体音量 8→9。
3. **卡顿（已量化定位）**：
   - **采集/编码配置**：旧 patch 默认 `maxFps: 30`、`maxSize: 1280`，server 实际以 `max_fps=30 max_size=1280` 启动，只产出 640×1280@30fps；本机 QtScrcpy `config.ini` 的 `MaxFps=0`（不限帧率），这是最直接的流畅度差距。改为默认 0/0 并仅在 >0 时下发参数后，原生 1080×2160，Host 帧率 57.5–60.8 fps。
   - **传输**：持久 scroll 期间 Host 收帧平均间隔 16.2–16.8 ms，码率 1.6–2.6 Mbps，WebSocket 写缓冲最大值 0；Host 发帧→浏览器解码输出 5–10 ms。传输不是瓶颈。
   - **解码/渲染**：WebCodecs `decodeQueueSize` 最大值 0，`drawImage` 平均 0.2 ms、最大 0.3–1.2 ms；客户端每窗口 58–60 帧，与 Host 一致，没有解码积压或 canvas 掉链子。刷新/统计定时器只有 1 秒显示更新，不对视频帧限速；截图的 500 ms 间隔只用于明确的回退通道。
   - **交互链路（此前同样造成“卡”）**：旧拖拽直到 pointerup 后才发一个 RPC 合成 swipe，拖动时手机不跟手；旧快捷按键每次都要新起 `adb shell input keyevent` 进程，且 `pressKey` 先执行 `adb devices -l`，实测点击后约 0.8 s 才出现完成提示；此时面板所有键位被禁用。现改为 WebSocket 实时 `DOWN/MOVE/UP` 注入、在活跃流存在时直接用 `scrcpy` 控制通道发送键码并跳过 `adb devices`（无流时才回退 adb）；音量走静默 `media` helper。
   - **结论**：这次卡顿主要是实现选择造成的（30fps/1280 默认上限、非实时手势、逐键起 adb 进程以及布局级提示条），不是手机编码器或 WebCodecs 解码能力不够；硬件解码/绘制实测有充足余量。

### 第三轮反馈修复（图标、英文入口、可调帧率、低延迟与大画面重排）

- **指南卡片图标**：之前 `sidebarRightTabs.register` 的 `guide[0]` 只填了 title/description，没有 `icon`，指南组件退回无图标占位；现在提供原创 `GuideArtworkAndroid`（26px 蓝色手机+播放三角形+橙色底条），指南中「安卓真机」卡片与其它工具一样有图标。截图与可访问树均确认。
- **头部入口仅图标**：会话头部按钮只显示手机图标、不显示文字（中英文界面均无标签；图标、tooltip/aria「在右侧打开安卓真机」与点击打开右侧标签的行为保留）。指南卡片和面板内部仍为中文界面。
- **可调目标刷新率**：画面右上新增帧率下拉：**自动（不传 `max_fps`）/ 30 / 60 / 90 / 120 fps**。选择会经 `start_stream.fps` 作为本次流的覆盖值重启当前投屏，server 实际收到如 `max_fps=60`、`max_fps=120`；选自动则 server 命令行中没有任何 `max_fps` 字段。选择保存在浏览器 localStorage。选择 60 后实测 `ps` 中 server 参数含 `max_fps=60`；选择 120 后含 `max_fps=120`，面板读数仍 1080×2160；再选自动后字段消失。**本机 MIX 2S 的面板只有 `{1080×2160, 60.000004 fps}` 一种显示模式**（`dumpsys display`），因此这台手机无论选 120 还是自动，实际都不可能超过 60Hz；120 目标只有换到屏幕和系统刷新率支持 120Hz 的设备才有意义（本次未在 120Hz 真机上验证）。帧率下拉的 tooltip 明确提示实际上限受设备屏幕与系统刷新率设置约束。
- **更低延迟的显示与解码提示**：WebCodecs 配置附带 `hardwareAcceleration: 'prefer-hardware'`（浏览器拒绝该提示时自动回退普通配置）和 `optimizeForLatency: true`；Canvas 2D 使用 `{ alpha: false, desynchronized: true }`。这些微调的毫秒收益本次没有单独量化，前一轮 5–10 ms 的代理延迟读数是在这些提示加入前测得的；不把可能收益写成已测结论。
- **重连/切换标签的追赶卡顿修复（新发现）**：切换右栏标签会让面板卸载、Host 流继续运行。旧实现重连时把最多 12 MB 的整段 GOP 同步回放给新订阅者，客户端对每个解码帧都 `drawImage` 并计入统计：实测曾出现 `405 fps · 1313 ms` 的瞬时显示；当缓存 GOP 很大（连续滑动后）同步写入超过 8 MB 阈值，Host 的下一个实时帧触发 WebSocket `close 1013 backpressure`，面板显示「投屏连接已意外关闭」。现修复为：
  - 缓存帧只在 `>0 且 ≤180 帧 且 ≤2 MB` 时回放；超出上限不发送旧 P 帧，只发 session/config 并通过控制消息 `17`（`RESET_VIDEO`）请求新的 IDR。
  - 小 GOP 回放使用二进制包 flags `4`（catch-up）/`8`（最后可呈现帧）：客户端仍解码全部缓存帧以建立 H.264 参考链，但只把最后帧画到 canvas；回放帧不计入显示 fps/延迟统计。实时帧不带这两个标志，照常绘制并统计。
  - 验证：连续 6–7 次滑动构建动态 GOP 后切到「开始」再切回 Android 标签，不再出现错误横幅或 405 fps 峰值，1.2 s 内显示当前画面；自动帧率下刚重连的小 GOP 也稳定显示。测试新增了 replay flags、180 帧/2MB 上限与 `RESET_VIDEO` 控制字节的断言。切到其他标签时 Host 流继续运行，返回会自动重连（这是原来行为，现在卡顿与断线问题已消除）。
- **面板重排（以投屏为主体）**：移除占据右侧约 224 px 的整列卡片与底部状态栏。画面现在占满面板宽度并居中；顶部只留一行阶段信息 + 帧率下拉 + 缩放/指标。画面下方是一条常驻紧凑控制条：
  - 左侧 **7 个快捷按键**（返回、主页、最近任务、旋转、音量 −、音量 +、电源）始终可见；
  - 右侧 **3 个开发工具**（截图、安装 APK、启动应用）始终可见；
  - **连接状态**收纳为头部状态胶囊：点开浮层显示通道、分辨率、显示/主机 fps、延迟、设备名、最近截图与回退原因；×/再次点击/Esc/点空白关闭；
  - **启动应用**收纳为底部按钮弹出的输入浮层，Enter 或启动按钮调用同一 `monkey` 逻辑，成功后自动收起（真机用 `app.box` 验证成功）；输入为空或 RPC 失败时也收起浮层并保留已输入的包名，错误横幅不会被遮罩挡住（实测空包名显示「请输入应用名。」）；
- **鼠标快捷操作**仅保留画面下方的紧凑开关，不再占卡片；
- 成功/错误提示仍为绝对定位浮层，不改变布局。
- **测试与真机回归**：`npm test` 三组通过；本轮真机验证了指南图标、头部 Android 英文标签、状态浮层、启动应用浮层、60/120/自动帧率切换与 server 参数、切换标签后的重连；也回归了连接、画面刷新、手机启动 App 与之前已修复的按键/缩放行为。

### 第四轮：恢复完整状态侧栏 + 一键隐藏/显示

用户反馈之前把状态信息收进胶囊/浮层后反而不如改版前好；本轮把完整的状态信息与操作面板恢复为默认右侧侧栏，并新增一键隐藏/显示：

- **恢复的面板内容**（不再是状态胶囊或浮层的替代实现）：
  - **连接状态**：通道、分辨率、显示帧率、主机帧率、发送→解码延迟、设备名称、回退原因与延迟口径说明；截图后直接在卡片内显示最近截图缩略图并可打开。
  - **快捷按键**：返回、主页、最近任务、旋转、音量 −、音量 +、电源，操作逻辑与低延迟通道保持不变（活跃 scrcpy 流走持久 `INJECT_KEYCODE` / `ROTATE_DEVICE`，音量静默调节，无流时回退 adb）。
  - **开发工具**：截图、安装 APK（本地文件选择器上传后 `adb install -r`）。
  - **启动应用**：包名输入框 + 启动按钮（`monkey -p <pkg>`）。
  - **鼠标快捷操作**：开关 + 左键/拖动/右键/中键说明。
  - **底部状态栏**：通道/分辨率/帧率/延迟摘要、Agent 工具提示、版本，展开与隐藏模式都保留。
- **一键隐藏/显示**：
  - 画面顶部保留 **隐藏面板 / 显示面板** 按钮（`aria-expanded`、`aria-controls` 指向侧栏），选择记在 localStorage；重新打开右侧标签/重载插件仍保持用户的选择，但「显示面板」始终在画面顶部。
  - 隐藏时右侧 `aside` 不渲染，投屏舞台扩展为整个右侧栏；恢复时侧栏完整返回。只切换面板，不重连 WebSocket、不重启 scrcpy、不改动实时控制路径；Host 流在侧栏隐藏期间持续运行。
  - 侧栏默认展开；隐藏后仍保留画面的实时指标，避免“信息不可访问”的错觉。
- **未回退的能力**：原生右侧边栏、原生 1080×2160、原生/可调帧率、实时 WebSocket `DOWN/MOVE/UP`、scrcpy 持久键控、静默音量、缓存 GOP 有界回放与重连保护、低延迟解码与 `desynchronized` canvas、头部英文 Android 入口和指南卡片图标均保持。
- **验证**：`npm test` 4 个测试文件、5 组全部通过，新增 `test/test-panel-toggle.mjs` 断言恢复后的侧栏卡片、隐藏/显示状态与本地化标签存在，且旧的仅弹层/底部控制条方案没有残留为首选 UI。DSH 中实际加载插件并走通：从对话头部「Android」按钮打开右侧标签 → 完整侧栏显示并连接 → 点击「隐藏面板」→ 侧栏消失、舞台扩大、实时画面继续 → 点击「显示面板」→ 侧栏完整恢复、快捷按键与启动应用等仍可用。隐藏状态下在放大的画布上右键发送 BACK，手机从设置页返回桌面；恢复后用快捷按键「返回」再次确认生效，用启动应用卡片输入 `app.box` 并点击启动，设备焦点进入 `app.box/app.box.MainActivity`；滚动侧栏可见并操作鼠标快捷操作开关，关闭/开启后画面提示同步变化。

### 第五轮：头部入口仅图标、移除画面下方提示条

- 会话头部入口改为**仅手机图标**按钮（无文字，`title`/`aria-label` 保留「在右侧打开安卓真机」），移除中英文词典中不再使用的 `headerLabel`。
- 移除投屏画面下方整行提示条（`ad-stageHint`：左侧「左键点击 / 拖拽 · 右键返回 · 中键主页」文字 + 右侧「快捷操作：开/关」紧凑开关）及其 `ad-miniToggle` 样式和对应本地化文案；画面底部直接接底部状态栏。
- `npm test` 6 个用例全部通过；新增断言头部入口无可见文字、仅保留可访问名称。DSH 中重载后确认头部为纯图标、点击可打开右侧面板，画面下方提示条已消失。

### 第六轮：重构为只读观察台（AI 操作、人观察）

重新明确定位：真机就在手边，人不需要在面板里遥控手机；操作由 AI 通过 `android_*` Agent 工具完成，人负责看画面与信息流，并完整覆盖真机测试流程（接入 → 部署 → 启动 → 交互 → UI 状态观察 → 兼容性 → 取证 → 稳定性）。

- **删除手动操作 UI**：快捷按键卡、开发工具卡（截图/安装按钮与文件选择器）、启动应用卡、鼠标快捷操作卡、头部旋转按钮、画布全部指针事件（点击/拖拽/右键/中键）及关联状态机（busy 锁、手势锁、APK 上传等）；对应面板 RPC（`press_key`/`adjust_volume`/`rotate`/`screenshot`/`launch_app`/`input_text`/`tap_normalized`/`swipe_normalized`）与 `install-apk` 上传路由从 Host 移除。**Agent 工具、scrcpy 控制通道、流媒体内核零改动**。
- **新增观察能力**：
  - Host 挂全局 `tools/result` 观察者（严格只读、全程 try/catch，绝不影响工具派发），捕获所有 `android_*` 工具结果写入活动环形缓冲（≤300 条，自增 seq）；
  - `device_info` RPC：`getprop`（型号/Android 版本/API/ABI）+ `wm size`/`wm density`，按序列号缓存；
  - `current_focus` RPC：`dumpsys window` 的 `mCurrentFocus`（回退 `mResumedActivity`），失败返回空值不抛错；
  - `activity`/`activity_detail` RPC：增量拉取（`sinceSeq`）+ 懒加载详情（UI 树 XML/logcat 尾部/shell 输出/安装输出，≤16 KB；列表响应不含详情正文，仅 `hasDetail` 标记）；
  - 面板侧：设备信息卡、当前前台卡（含画面宽高推断的横竖屏）、测试活动流卡（2s 轮询、会话过滤、错误高亮、截图缩略图、可展开详情、`truncatedHead` 时自动重置列表、页面不可见时暂停轮询）。
- **验证**：`npm test` 4 个文件 9 个用例全部通过（新增观察缓冲/摘要单元测试、移除 RPC 的 `UNKNOWN_ACTION` 断言、只读面板结构断言、WebSocket 分写帧断言）；真机回归见下文。

## 5. 配置

配置位于插件 `cordis.patch.yml` 的 `config`（zod 运行时校验与补默认值）；路径均为普通可配置项，源码不把某台机器的绝对路径当作唯一方案。修改配置后由 Plugin Manager 重载该插件或重启 DSH 生效。

| 键 | 默认值 | 说明 |
| --- | --- | --- |
| `adbPath` | `"adb"` | adb 可执行文件路径；找不到时还会探测 `DSH_ANDROID_ADB_PATH`、`ANDROID_HOME/ANDROID_SDK_ROOT/platform-tools`、`LOCALAPPDATA/Android/Sdk/platform-tools` 与 PATH。需要固定路径时在 profile 的 `cordis.patch.yml` 覆盖 |
| `scrcpyServerPath` | `""` | scrcpy-server 文件绝对路径；空值时按 `scrcpyPath` → 环境变量 → adb 同目录 → PATH 自动探测 |
| `scrcpyPath` | `""` | 可选：scrcpy CLI 或安装目录；用于发现同目录的 `scrcpy-server` |
| `defaultDevice` | `""` | 未显式传 `device` 且多台在线时使用的默认序列号 |
| `commandTimeoutMs` | `30000` | adb 命令默认超时；安装 APK 至少使用 120 秒 |
| `maxOutputBytes` | `65536` | UI 树/logcat/shell/安装输出的字节上限；范围 1024–4194304 |
| `logcatDefaultLines` | `200` | `android_logcat` 未指定 lines 时的行数；最多 5000 |
| `maxFps` | `0` | 0–120；0 时不向 server 传 `max_fps`，由设备显示器决定（与本机 QtScrcpy `MaxFps=0` 对齐）。旧默认 30 会造成半帧率观感。面板帧率下拉可在连接后按当前流覆盖为 30/60/90/120/自动（`start_stream.fps`），不修改配置文件 |
| `maxSize` | `0` | 0–4096；0 时不向 server 传 `max_size`，保留原生分辨率。旧默认 1280 会把 1080×2160 降到 640×1280 |
| `bitrate` | `8000000` | scrcpy `video_bit_rate`（bit/s） |
| `streamMode` | `"auto"` | `auto`：优先 scrcpy，失败回退截图；`scrcpy`：仅实时流；`screencap`：直接截图轮询 |
| `streamStartupTimeoutMs` | `12000` | scrcpy 首次推包/建隧道/首帧超时 |
| `screenshotIntervalMs` | `500` | 截图回退间隔（毫秒，200–5000） |
| `artifactDir` | `""`（系统临时目录下 `dsh-android-device`） | 截图/上传临时文件目录；需要固定位置时在 profile 的 `cordis.patch.yml` 覆盖 |

profile 覆盖示例（`~/.dsh/profiles/<name>/cordis.patch.yml`）：

```yaml
- id: dsh-android-device
  name: dsh-android-device
  config:
    adbPath: 'C:/Android/platform-tools/adb.exe'
    scrcpyServerPath: 'C:/Tools/QtScrcpy/scrcpy-server'
    artifactDir: 'C:/Temp/dsh-android-device-artifacts'
    maxFps: 0      # 0 = 不限制，省略 max_fps
    maxSize: 0     # 0 = 原生分辨率，省略 max_size
```

## 6. 架构与安全边界

- `index.js`：zod `Config`、Agent 工具注册、DSH `webServer` 路由与 WebSocket upgrade、清理 effect。
- `vendor/zod`：为本地目录链接的插件内置的 zod 4 运行时子集（4.4.3，MIT，保留许可证）；不额外安装 npm 依赖。`cordis_inspect` 的 `Config.listConfigs` 目前只投影原生 Schemastery 图，因此把本插件的 zod schema 标为 `unsupported`；这不影响插件激活或运行时 `Config.parse`，但设置页不会生成配置表单。
- `index.js` 另挂全局 `tools/result` 观察者（严格只读）捕获 `android_*` 工具结果写入活动缓冲，供面板活动流展示。
- `src/service.js`：唯一执行核心（Agent 工具/观察 RPC 共用，含活动环形缓冲、`device_info`/`current_focus`）。`src/adb.js`：通过 `ctx.subprocess` 管理 adb 子进程、超时、输出上限与结构化错误。`src/stream.js`：scrcpy/截图通道、GOP 缓存与有界快照、控制消息、状态统计、清理；`ScrcpyStream` 支持每流 `maxFps` 覆盖。`src/ws.js`/`src/protocol.js`：最小 RFC 6455 服务端与二进制协议；WebSocket 双向使用，客户端到 Host 的控制帧为小型 JSON 文本消息（`type:"touch"`，保留给未来宿主侧注入方）；PACKET flags `1`=关键帧、`2`=配置、`4`=缓存 GOP 追赶帧、`8`=追赶序列的最后可呈现帧。`client.js`/`src/client.jsx`：原生 React 面板：right sidebar tab type id `dsh-android-device/panel`，kind `androidDevice`，body 注册在 `sidebar.right.pane.tab` key `dsh-android-device/panel`（接收会话 `sessionId` 用于活动流过滤）；对话头部入口注册在 `conversation.session.header.utilities` id `android-device-open`（order -10，仅图标按钮，tooltip/aria-label「在右侧打开安卓真机」）；guide 入口 id `android-device`（icon `GuideArtworkAndroid`）。
- 所有 HTTP/WebSocket 路由使用 DSH `webServer` 默认的 `required` 鉴权（仅已认证的同源页面可用）；artifact 路由只允许匹配 `screenshot-*.png` 的 basename，拒绝路径穿越。
- 未调用/未依赖 Harness 私有 Client 包；样式颜色仅使用宿主 `--dsw-alias-*` token；`<style>` 随组件卸载移除。
- 子进程由 DSH `ctx.subprocess` 统一管理（构造时保留服务对象，插件卸载后才到的 cleanup 仍能执行 `adb reverse --remove`）；插件卸载/投屏停止时终止 scrcpy server、销毁 TCP/WebSocket 并 `adb reverse --remove`；`workflow`/profile 未改动。

## 7. 自动兼容：能力探测与策略链（换手机不需要改代码）

Android 的 adb shell 表面基本一致，差异集中在少数能力的实现与厂商私有开关。插件不做"按品牌写死 if-else"，而是**探测 + 多策略 + 验证 + 记住结果**：

| 能力 | 策略链（按 ROM 调整顺序） | 验证方式 |
| --- | --- | --- |
| 设备档案 | 一次 `getprop` 批量读取（model/版本/API/ABI + 厂商属性），按 serial 缓存 | 读回非空即生效 |
| 深色模式 | AOSP `cmd uimode night` ／ `settings put secure ui_night_mode` ／ MIUI·HyperOS 双键（`system dark_mode_enable` + `secure ui_night_mode`）；MIUI/HyperOS 把厂商键排在最前 | `dumpsys uimode` 的 `mNightMode` 是否达到目标；胜出策略按 serial 缓存，全失败时标记不可用并可被 `compat_reset` 清除 |
| 当前前台 | 优先单次 `dumpsys window \| grep -m1 mCurrentFocus`；为空时回退 `dumpsys activity activities` 取 `mResumedActivity`/`topResumedActivity`/`mFocusedApp` | 解析宽松匹配 `包名/Activity`，命中即返回 |
| 旋转 | scrcpy 控制通道 → `wm set-user-rotation` → `wm user-rotation` → `cmd window user-rotation`（Android 11+）→ `settings put` | 退出码 + 输出无 `Error/Unknown/not found` |
| 字体缩放/显示密度 | 标准 `settings put system font_scale` / `wm density` | 修改前记录原值，`compat_reset` 精确还原 |

ROM 档案显示在面板「设备信息 → 系统」一行（如 `MIUI V125`、`HyperOS …`、`samsung AOSP`），换任何设备都能直接看到自动识别到了什么。真机实测（MIX 2S）：`MIX 2S / API 29 / Xiaomi / V125` → 识别为 `MIUI V125`，深色按厂商键优先探测仍无效 → 如实返回 `darkEffective: false` 并说明厂商皮肤服务限制；旋转走 `wm` 成功、`cmd window` 仅在 `wm` 不可用时启用。

**验证新手机的操作**（无需额外设备依赖）：插上 USB → `android_list_devices` → 面板连接 → 看「系统」行 → `android_rotate` → `android_compat_set {dark:"yes"}` → 观察画面与活动流；任何一项降级都会在结果或 hint 中说明，不会静默失败。

## 8. 已知限制

- 实时 H.264 解码依赖 Chromium/Electron 的 WebCodecs；无 `VideoDecoder` 的浏览器会显示错误，不会冒充成功。
- 延迟为 **Host 发帧时间 → 浏览器解码输出回调时间** 的代理值，不含设备采集/编码、USB/adb 传输至 Host 的耗时与显示合成；不能当作高速相机测得的端到端时延。
- 输入文本在未连接 scrcpy 时仅支持可打印 ASCII；中文/Emoji 需要活跃 scrcpy 控制通道：ASCII 用 `INJECT_TEXT`，非 ASCII 用剪贴板+PASTE；不支持粘贴的输入框会无效果，且会覆盖设备剪贴板。
- 切换到其他右侧标签、折叠右栏或切走会话时，面板组件会卸载并关闭 WebSocket，但 Host 投屏流保持运行（若鼠标按下时会先补发 UP 释放手指）；再次打开 Android 标签会自动获取现有流并重连：GOP ≤180 帧且 ≤2 MB 时回放缓存帧但只呈现最后一帧；否则不重放旧帧，发 `RESET_VIDEO` 请求新的 IDR。需主动点「断开」或重启/卸载插件才停止；未做无订阅自动回收。
- 多设备一次只保留一个活动投屏流（切换设备会替换旧流）；满足切换，不做多机并发显示/群控。
- 仅验证 4.1 协议与随 QtScrcpy 4.2.1 分发的 `scrcpy-server`；替换不同版本 server 会导致启动失败。
- **真机实测只有 Xiaomi MIX 2S（Android 10 / MIUI 12.5）一台**：其余机型依赖第 7 节的自动探测与策略链，属于按 Android 标准命令推断的兼容范围，未逐台验证。厂商差异最可能出现在深色模式与前台 dump 格式，两者都会在结果或 hint 中如实报告，不会静默失败。
- 帧率目标可选 30/60/90/120/自动，但它是 **server 的 `max_fps` 上限**，不能超过手机屏幕的实际刷新率与系统设置。本机 MIX 2S 只报告 1080×2160@60Hz 一种显示模式，120 选项在本机最多仍是 60 fps；支持 120Hz 的手机未实测。选择目标帧率会重启当前 scrcpy 流（约数秒黑屏/等待），不会修改配置文件。
- 旋转在无 scrcpy 流时通过 `wm set-user-rotation` + `set-fix-to-user-rotation enabled` 实现，会改变手机的旋转锁定状态（直到用户重新开启自动旋转）；有 scrcpy 流时使用 scrcpy 控制消息。
- 手机安全锁屏时所有按键、UI 树、输入工具都不能解锁设备；请先人工解锁。
- **深色模式在 MIUI 上无法从 shell 切换**：MIUI 12 的深色由厂商皮肤服务控制（`dumpsys uimode` 显示 `mNightModeLocked=true`），`cmd uimode night` 与 MIUI 双键全部写入后应用外观仍不换肤（已实测）。工具会读回框架状态并在 `darkEffective: false` + hint 中如实标注；字体缩放与显示密度不受此限制，真机可用。
- 音量调节走 `adb shell media volume --stream 3 --adj raise|lower`（`STREAM_MUSIC`），静默不弹系统音量界面，但不改变铃声/闹钟；由 AI 通过 `android_press_key` 发送的 `VOLUME_UP/VOLUME_DOWN` 原始 keyevent 仍会让 Android 显示系统音量 UI（系统行为）。
- 画布为纯显示；所有触摸注入由 Agent 工具走 `adb input` 或 scrcpy 控制通道完成（与面板解耦）。
- 面板「隐藏面板 / 显示面板」只切换右侧侧栏渲染，不重连 WebSocket、不重启 scrcpy；选择记录在浏览器 localStorage，重新打开右侧标签时仍保留。隐藏后观察卡片不再直接可见，但画面顶部的「显示面板」和左侧聊天入口始终可恢复。
- 面板「连接」自动请求 `auto` 流；断开连接会清理 server；插件卸载/重载时也会终止流并删除 reverse 隧道。
- 测试：`npm test`（`node --test`）包含核心/路由/假 scrcpy 协议与面板结构四组测试（4 文件 9 用例）；覆盖原生参数省略（maxFps/maxSize=0）、每流 maxFps 覆盖参数下发、scrcpy INJECT_KEYCODE、缓存 GOP replay flags、超大 GOP 跳过回放并请求新 IDR、截图 artifact 路由、活动缓冲/摘要/会话过滤/环形上限、已移除操作 RPC 的 `UNKNOWN_ACTION`、设备列表缓存 TTL、深色策略链（AOSP 胜出 / MIUI 厂商键优先 / 全失败如实报告且不重复探测）、前台单命令多源解析、旋转 `cmd window` 回退、ROM 档案解析（MIUI/HyperOS/EMUI/ColorOS/OriginOS/One UI/AOSP），以及只读观察台结构、隐藏/显示状态与本地化标签。真机实测记录在上文 §4。
- 录屏未实现；不含音频转发、剪贴板同步、无线连接。文件推送/拉取已实现（`android_push_file` / `android_pull_file`）。
