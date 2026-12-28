# Android device lab (dsh-android-device)

A DeepSeek Harness 0.4.0-rc.1 plugin that turns a real Android phone into an AI-operated debugging console: **the AI drives the device through `android_*` Agent tools, you watch**. The panel is a read-only observation console — live mirror, device/app state, and a feed of every AI device operation. The panel and Agent tools share one Host execution core. Validated on a Xiaomi MIX 2S (Android 10).

The panel opens as a read-only right-sidebar console beside the chat; usage and feature overview are in the repository `README.md`.

## Usage

1. Connect a phone with a data-capable USB cable; enable **Developer options → USB debugging**; unlock it and allow this computer's debugging authorization.
2. Click the **icon-only** phone button in the conversation header (no visible text; hover tooltip and `aria-label` say "Open Android device lab on the right"), or choose the illustrated Android devices card in the right-sidebar guide. It opens as a native right-sidebar tab: the chat and composer stay usable on the left while the phone stream and observation info live on the right.
3. Select a device and click **Connect**. The first launch pushes `scrcpy-server` to `/data/local/tmp/dsh-scrcpy-server.jar` and opens a WebSocket video channel.
4. Once connected, the picture is **read-only** — the canvas ignores pointer input and there are no manual device controls. Operate the device by asking the AI (it calls the `android_*` tools) or by using the phone directly. The sidebar shows: connection status, device info (model/Android version/API/ABI/screen), the foreground app and activity, and the **testing activity feed** (every AI device operation with a summary, error highlighting, screenshot thumbnails, and expandable UI-tree/logcat/shell details). Frame-rate target, zoom, and a **Hide panel / Show panel** toggle sit above the stage; hiding collapses the sidebar without interrupting the stream.
5. Click **Disconnect** to stop the stream and clean up the adb reverse tunnel and server process.

## Panel features

Implemented (read-only observation): device selector and refresh, connect/disconnect, a native live phone canvas (display only), fit/actual-size zoom, a target frame-rate selector (Auto/30/60/90/120 fps), display/host FPS and proxy latency in the connection-status card, explicit readable fallback/error banners, one-click **Hide panel / Show panel**, a device-info card (`getprop` + `wm size`/`wm density`, cached per serial), a foreground card (`dumpsys window` `mCurrentFocus` with an `mResumedActivity` fallback, orientation inferred from the frame), and a testing activity feed fed by a host-side `tools/result` observer that records every `android_*` tool outcome (bounded ring buffer of 300 entries, incremental polling, per-session filtering when the tab provides its session id, lazy detail fetching for UI-tree/logcat/shell/install/launch outputs ≤16 KB, screenshot thumbnails via the artifact route).

Removed by design: all manual device controls — quick keys, screenshot/install buttons, launch-app input, mouse shortcuts (right-click Back / middle-click Home / canvas taps and drags), the header rotate button, and their panel-only RPCs (`press_key`, `adjust_volume`, `rotate`, `screenshot`, `launch_app`, `input_text`, `tap_normalized`, `swipe_normalized`) plus the APK upload route. The Agent tools and the scrcpy control channel are unchanged; the phone is right there, so the panel does not duplicate a remote control.

Agent tools: `android_list_devices`, `android_install_apk`, `android_launch_app`, `android_tap`, `android_swipe`, `android_input_text`, `android_press_key`, `android_rotate`, `android_screenshot`, `android_get_ui_tree`, `android_logcat`, `android_run_shell`, plus `android_push_file` / `android_pull_file` (adb push/pull file transfer) and `android_compat_set` / `android_compat_reset` (dark mode / font scale / display density toggles whose previous values are recorded and restorable with one call).

`tap`/`swipe` tool coordinates are device screen pixels. UI tree, logcat, shell, and install outputs are bounded and report `truncated` and `total` bytes. `input_text` with a live stream sends printable ASCII via scrcpy `INJECT_TEXT` (~300 bytes per injection); text containing non-ASCII uses scrcpy `SET_CLIPBOARD` + `PASTE` (the focused field must accept paste; this replaces the device clipboard). Without a live stream it falls back to `adb shell input text` for printable ASCII only and returns a clear error for non-ASCII text. Chinese input was verified on the MIX 2S after Android 10 `INJECT_TEXT` dropped non-ASCII characters.

`android_compat_set` verifies dark mode by reading back `dumpsys uimode` and reports `darkEffective: false` with a hint when the framework did not switch. On MIUI 12 the dark mode is driven by the vendor skin service (`mNightModeLocked=true`), so shell writes (AOSP `cmd uimode night` plus the MIUI keys `system dark_mode_enable` and `secure ui_night_mode`) never reskin apps — verified on the MIX 2S; font scale and display density work fine. File push/pull round-trips were verified byte-identical on the real device.

## Device results

Verified on the real device: all sixteen `android_*` tools; native 1080×2160 mirror at 57.5–60.8 fps Host / 58–60 fps client during continuous scrolling; 5–10 ms proxy latency (Host frame handoff → decode callback, not end-to-end). The frame-rate picker was exercised at 60, 120 and Auto, producing scrcpy commands `max_fps=60`, `max_fps=120` and no `max_fps` respectively; the MIX 2S reports only one display mode (1080×2160 @ 60.000004 Hz), so 120 cannot be reached on this phone. Switching away from the tab and back replays the cached GOP decode-only and only presents the last frame (capped at 180 frames / 2 MB, otherwise a fresh IDR is requested via `RESET_VIDEO`).

## Test command

`npm test` runs four files / nine suites: core (including device-list cache TTL, the dark-mode strategy chain, ROM profile parsing, window fast-path / activity-fallback foreground parsing, split WebSocket frame writing and the `cmd window` rotation fallback), HTTP routes (including `UNKNOWN_ACTION` assertions for the removed panel RPCs and activity-feed shapes), fake scrcpy protocol, and static panel assertions (read-only console, no operator UI, hide/show, icon-only header, localization).

## Config

The bundle patch ships portable defaults (`adbPath: adb`, empty auto-detected `scrcpyServerPath` / `artifactDir`); all values are ordinary config fields that can be overridden in the profile's `cordis.patch.yml` under the `dsh-android-device` entry. Other keys: `scrcpyPath`, `defaultDevice`, `commandTimeoutMs` (30000), `maxOutputBytes` (65536), `logcatDefaultLines` (200), `maxFps` (0; 0–120, 0 = omit `max_fps` = device display rate; the frame-rate picker overrides it per active stream), `maxSize` (0; 0–4096, 0 = omit `max_size` = native resolution), `bitrate` (8000000), `streamMode` (`auto`/`scrcpy`/`screencap`), `streamStartupTimeoutMs` (12000), `screenshotIntervalMs` (500). Config uses a vendored zod 4.4.3 runtime (MIT); DSH's `Config.listConfigs` marks the zod schema `unsupported`, which only means no settings-page form — edit the profile patch override and reload.

## Auto compatibility (capability probe + strategy chains)

The adb shell surface is nearly identical across Android devices; differences concentrate in a few vendor-specific features. Instead of per-brand branches, the plugin detects the ROM once, tries a ROM-ordered strategy chain, verifies the framework state, and caches the winner per device:

| Capability | Chain (order adapted to the ROM) | Verification |
| --- | --- | --- |
| Device profile | One batched `getprop` read (model/version/API/ABI + vendor props), cached per serial | Non-empty read |
| Dark mode | AOSP `cmd uimode night` / `settings put secure ui_night_mode` / MIUI+HyperOS dual keys (vendor keys lead on those ROMs) | `dumpsys uimode` `mNightMode` reaches the target; winner cached, total failure marked unavailable and cleared by `compat_reset` |
| Foreground | Prefer one light `dumpsys window \| grep -m1 mCurrentFocus`; fall back to `dumpsys activity activities` (`mResumedActivity`/`topResumedActivity`/`mFocusedApp`) only when empty | Loose `package/Activity` match on the first hit |
| Rotation | scrcpy control → `wm set-user-rotation` → `wm user-rotation` → `cmd window user-rotation` (Android 11+) → `settings put` | Exit code plus no `Error/Unknown/not found` in output |
| Font scale / density | Standard `settings put system font_scale` / `wm density` | Original values recorded and restored by `compat_reset` |

The detected ROM appears in the panel's device-info card (`MIUI V125`, `HyperOS …`, `samsung AOSP`, …). Verified on the MIX 2S: `Xiaomi / V125` → `MIUI V125`, dark mode honestly reports `darkEffective: false` (vendor skin service owns it), rotation succeeds through `wm` with `cmd window` only as a fallback.

## Limits

- H.264 live decoding needs WebCodecs (`VideoDecoder`). A secure lock screen cannot be unlocked by the tools.
- Reported latency is a proxy from the Host frame timestamp to the browser decode-output callback; it excludes device capture/encoding, the USB/adb transport to the Host, and display composition.
- Leaving the panel keeps the Host stream running so returning can reattach; stop it with Disconnect or by disabling/reloading the plugin.
- One active stream at a time; selecting another device replaces the previous stream.
- Only protocol 4.1 / the QtScrcpy 4.2.1 server is targeted.
- Only one physical device (Xiaomi MIX 2S, Android 10, MIUI 12.5) has been exercised. Other models rely on the automatic probing described above; vendor differences most likely surface in dark mode and foreground dumps, and both are reported honestly instead of failing silently.
- adb-based rotate uses `wm set-user-rotation` with `set-fix-to-user-rotation enabled` (or a legacy/settings fallback); with a live scrcpy stream the scrcpy rotate control message is used instead. Restore auto-rotate in Android settings if needed.
- Volume adjustments go through `adb shell media volume --stream 3 --adj raise|lower` (silent, media stream only). Raw keyevents through `android_press_key` may still show Android's own volume UI.
- The activity feed observes `tools/result` for `android_*` tools; if the tab cannot provide its session id the feed is not filtered by session. The ring buffer keeps 300 entries; older details expire.
- Foreground detection prefers the `dumpsys window` `mCurrentFocus` fast path and falls back to `dumpsys activity` (`mResumedActivity`/`topResumedActivity`/`mFocusedApp`) only when no usable focus appears; some system surfaces (notification shade, launcher recents) report window names without an app pair, which yields "unknown".
- FPS options are upper bounds only. On this MIX 2S the only supported mode is 60Hz, so 120 fps is not achievable regardless of the picker. Changing the target restarts the stream and can take a few seconds.
- Screen recording is not implemented; file push/pull are available as `android_push_file` / `android_pull_file`. Intentionally out of scope: iOS, device farms, multi-device orchestration, root, game keymaps, group control, wireless debugging, audio forwarding, clipboard sync, camera/virtual display, drag-and-drop APK install, language switching, and multi-device side-by-side.
