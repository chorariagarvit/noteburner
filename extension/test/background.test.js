import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read } from './helpers.js';

/** Run background.js against a fake `chrome` and hand back the listeners it registered. */
function loadBackground(version = '2.0.0') {
  const listeners = {};
  const created = { tabs: [], menus: [] };
  const on = (name) => ({ addListener: (fn) => { listeners[name] = fn; } });
  const chrome = {
    runtime: { onInstalled: on('installed'), onMessage: on('message'), getManifest: () => ({ version }) },
    contextMenus: { create: (item) => created.menus.push(item), onClicked: on('menu') },
    action: { onClicked: on('action') },
    tabs: { create: (tab) => created.tabs.push(tab) },
  };
  vm.compileFunction(read('background.js'), ['chrome'])(chrome);
  return { listeners, created };
}

test('an update of the extension opens the changelog once', () => {
  const { listeners, created } = loadBackground('2.0.0');
  listeners.installed({ reason: 'update', previousVersion: '1.9.0' });
  assert.deepEqual(created.tabs, [{ url: 'https://noteburner.work/changelog' }]);
});

test('a first install does not open the changelog, and still creates the menu', () => {
  const { listeners, created } = loadBackground();
  listeners.installed({ reason: 'install' });
  assert.deepEqual(created.tabs, []);
  assert.equal(created.menus.length, 1);
});

test('a browser update, or a reload at the same version, does not open the changelog', () => {
  const { listeners, created } = loadBackground('2.0.0');
  listeners.installed({ reason: 'chrome_update' });
  listeners.installed({ reason: 'update', previousVersion: '2.0.0' });
  assert.deepEqual(created.tabs, []);
});
