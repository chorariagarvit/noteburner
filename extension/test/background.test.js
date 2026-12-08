import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read, loadCrypto } from './helpers.js';

/** Run background.js against a fake `chrome` and hand back the listeners it registered and the tabs it opened. */
function loadBackground(version = '2.0.0') {
  const listeners = {};
  const created = { tabs: [], menus: [] };
  const on = (name) => ({ addListener: (fn) => { listeners[name] = fn; } });
  const chrome = {
    runtime: { id: 'the-extension', onInstalled: on('installed'), onMessage: on('message'), getManifest: () => ({ version }) },
    contextMenus: { create: (item) => created.menus.push(item), onClicked: on('menu') },
    action: { onClicked: on('action') },
    tabs: { create: (tab) => created.tabs.push(tab) },
  };
  vm.compileFunction(read('background.js'), ['chrome'])(chrome);   // same realm as the test, so results compare equal
  const send = (request, sender) => listeners.message(request, sender, () => {});
  return { listeners, created, send };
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

test('the popup can ask to open NoteBurner, and only on noteburner.work', () => {
  const { created, send } = loadBackground();
  send({ action: 'openNoteBurner', url: 'https://noteburner.work/m/abc' }, { id: 'the-extension' });
  send({ action: 'openNoteBurner' }, { id: 'the-extension' });
  for (const evil of ['https://evil.example/m/abc', 'http://noteburner.work/m/abc', 'https://noteburner.work.evil.example/', 'javascript:alert(1)',
    'https://user:pw@noteburner.work/', 'https://noteburner.work:8443/x']) send({ action: 'openNoteBurner', url: evil }, { id: 'the-extension' });
  assert.deepEqual(created.tabs.map((t) => t.url), ['https://noteburner.work/m/abc', 'https://noteburner.work/create', ...Array(6).fill('https://noteburner.work/create')]);
});

test('a message from anything but the extension itself is ignored', () => {
  const { created, send } = loadBackground();
  send({ action: 'openNoteBurner', url: 'https://noteburner.work/m/abc' }, { id: 'some-other-extension' });
  send({ action: 'openNoteBurner', url: 'https://noteburner.work/m/abc' }, {});
  send({ action: 'openNoteBurner', url: 'https://noteburner.work/m/abc' }, undefined);
  assert.deepEqual(created.tabs, []);
});

test('isNoteBurnerUrl in the popup code accepts only https://noteburner.work', () => {
  const { isNoteBurnerUrl } = loadCrypto();
  assert.equal(isNoteBurnerUrl('https://noteburner.work/m/x#key'), true);
  for (const bad of ['', null, undefined, 'noteburner.work', 'http://noteburner.work/', 'https://www.noteburner.work/', 'https://noteburner.work.evil.example/',
    'https://evil.example/https://noteburner.work/', 'ftp://noteburner.work/', 'https://noteburner.work@evil.example/']) {
    assert.equal(isNoteBurnerUrl(bad), false, String(bad));
  }
});
