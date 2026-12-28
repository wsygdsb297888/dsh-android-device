import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const source = fs.readFileSync(path.join(here, '..', 'src', 'client.jsx'), 'utf8');

test('panel is a read-only observation console', () => {
  // The live mirror, connection status and hide/show stay.
  assert.match(source, /className="ad-side"/);
  assert.match(source, /t\('stats\.title'\)/);
  assert.match(source, /sideCollapsed/);
  assert.match(source, /toggleSidePanel/);
  assert.match(source, /SIDE_STORAGE_KEY/);
  assert.match(source, /readSavedSideCollapsed/);
  assert.match(source, /'side\.hide'/);
  assert.match(source, /'side\.show'/);
  assert.match(source, /aria-expanded=\{!sideCollapsed\}/);
  assert.match(source, /aria-controls="ad-device-side-panel"/);

  // Observation cards: device info / foreground app / AI activity feed.
  assert.match(source, /t\('info\.title'\)/);
  assert.match(source, /t\('focus\.title'\)/);
  assert.match(source, /t\('feed\.title'\)/);
  assert.match(source, /rpc\('device_info'/);
  assert.match(source, /rpc\('current_focus'/);
  assert.match(source, /rpc\('activity', params\)/);
  assert.match(source, /rpc\('activity_detail'/);

  // The panel renders the device; it never sends input itself.
  assert.doesNotMatch(source, /onPointerDown=|onPointerMove=|onPointerUp=|onPointerCancel=|onAuxClick=/);
  assert.doesNotMatch(source, /function (sendKey|rotateDevice|takeScreenshot|launchApp|onApkPicked|runAction|runGesture|sendLiveTouch|normalizedPoint|onCanvasPointer\w+)/);
  assert.doesNotMatch(source, /rpc\('(?:press_key|adjust_volume|rotate|screenshot|launch_app|input_text|tap_normalized|swipe_normalized)'/);
  assert.doesNotMatch(source, /install-apk\?device=/);

  // Operator cards and their leftover dictionaries are gone.
  assert.doesNotMatch(source, /t\('keys\.title'\)/);
  assert.doesNotMatch(source, /t\('tools\.title'\)/);
  assert.doesNotMatch(source, /t\('launch\.title'\)/);
  assert.doesNotMatch(source, /t\('shortcuts\.title'\)/);
  assert.doesNotMatch(source, /'key\.back'|'action\.installApk'|'launch\.placeholder'|'shortcuts\.toggle'/);
  assert.doesNotMatch(source, /className="ad-keyGrid"|className="ad-toolRow"|className="ad-switchRow"|className="ad-helpList"|className="ad-inputRow"/);
  assert.doesNotMatch(source, /headerLabel/);
});

test('hide/show labels are localized in both dictionaries', () => {
  assert.match(source, /'side\.hide': '隐藏面板'/);
  assert.match(source, /'side\.show': '显示面板'/);
  assert.match(source, /'side\.hide': 'Hide panel'/);
  assert.match(source, /'side\.show': 'Show panel'/);
});

test('observation labels are localized in both dictionaries', () => {
  for (const key of ['info.title', 'info.rom', 'focus.title', 'feed.title', 'feed.empty', 'feed.detail', 'orientation.portrait']) {
    assert.match(source, new RegExp(`'${key.replace(/\./g, '\\.')}'\\s*:`));
  }
  assert.match(source, /'info\.title': '设备信息'/);
  assert.match(source, /'feed\.title': '测试活动流'/);
  assert.match(source, /'info\.title': 'Device info'/);
  assert.match(source, /'feed\.title': 'Testing activity'/);
  // The device-info card surfaces the auto-detected ROM so a new phone shows
  // which vendor profile the compatibility layer negotiated.
  assert.match(source, /t\('info\.rom'\)/);
});

test('stream lifecycle rows keep their localized labels', () => {
  // The memoized row must map connect/disconnect to the dictionary instead of
  // printing the raw Host event name.
  const row = source.slice(source.indexOf('const ActivityFeedRow'), source.indexOf('function AndroidDevicePanel'));
  assert.match(row, /t\('feed\.connect'\)/);
  assert.match(row, /t\('feed\.disconnect'\)/);
  assert.match(row, /React\.memo/);
});

test('conversation header entry is icon-only with an accessible name', () => {
  const button = source.slice(source.indexOf('function AndroidHeaderButton'), source.indexOf('function Spinner'));
  assert.match(button, /aria-label=\{tr\('openHeader'\)\}/);
  assert.match(button, /<DeviceGlyph size=\{16\} \/>/);
  assert.doesNotMatch(button, /<span>\{tr\('headerLabel'\)\}<\/span>/);
  assert.match(source, /\.ad-open-button \{[^}]*width: 28px;/);
});

test('stage hint row and compact shortcut toggle are removed', () => {
  assert.doesNotMatch(source, /className="ad-stageHint"/);
  assert.doesNotMatch(source, /className="ad-miniToggle"/);
  assert.doesNotMatch(source, /'stage\.hint'/);
  assert.doesNotMatch(source, /'stage\.shortcutsOff'/);
  assert.doesNotMatch(source, /'shortcuts\.toggleShortOn'/);
  assert.doesNotMatch(source, /'shortcuts\.toggleShortOff'/);
  assert.doesNotMatch(source, /\.ad-stageHint\b/);
  assert.doesNotMatch(source, /\.ad-miniToggle\b/);
});
