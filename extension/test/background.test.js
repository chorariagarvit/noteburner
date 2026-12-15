import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read, loadCrypto, loadScripts } from './helpers.js';

/** Run background.js against a fake `chrome` and hand back the listeners it registered and the tabs it opened. */
function loadBackground(version = '2.0.0') {
  const listeners = {};
  const created = { tabs: [], menus: [] };
  const on = (name) => ({ addListener: (fn) => { listeners[name] = fn; } });
  const chrome = {
    runtime: { id: 'the-extension', onInstalled: on('installed'), onStartup: on('startup'), onMessage: on('message'), getManifest: () => ({ version }) },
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

/** background.js together with festive.js, the way Firefox runs them (festive.js is listed first), with a fake chrome and a given date. */
function loadBackgroundWithFestive({ today, stored = {} }) {
  const listeners = {};
  const icons = [];
  const data = { ...stored };
  const on = (name) => ({ addListener: (fn) => { listeners[name] = fn; } });
  const chrome = {
    runtime: { id: 'the-extension', onInstalled: on('installed'), onStartup: on('startup'), onMessage: on('message'), getManifest: () => ({ version: '2.0.0' }) },
    contextMenus: { create() {}, onClicked: on('menu') },
    action: { onClicked: on('action'), setIcon: async (arg) => { icons.push(arg); } },
    storage: { local: { get: async (key) => (key in data ? { [key]: data[key] } : {}), set: async (obj) => { Object.assign(data, obj); } } },
    tabs: { create() {} },
  };
  const RealDate = Date;
  const FakeDate = class extends RealDate { constructor(...args) { super(...(args.length ? args : [today])); } };
  // a canvas that only records what is drawn on it
  const drawn = [];
  const ctx = new Proxy({}, { get: (_t, name) => (name === 'getImageData' ? (x, y, w, h) => ({ width: w, height: h }) : (...args) => { drawn.push([name, ...args]); }), set: (_t, name, value) => { drawn.push(['set', name, value]); return true; } });
  chrome.runtime.getURL = (path) => `chrome-extension://the-extension/${path}`;
  const browser = {
    fetch: async () => ({ blob: async () => ({}) }),
    createImageBitmap: async () => ({}),
    OffscreenCanvas: class { constructor(w, h) { this.width = w; this.height = h; } getContext() { return ctx; } },
    Path2D: class { rect() {} arc() {} },
  };
  loadScripts(['festive.js', 'background.js'], [], { chrome, Date: FakeDate, ...browser });
  return { listeners, icons, data, drawn };
}
const flush = () => new Promise((resolve) => setImmediate(resolve));

test('at browser start in the festive season the toolbar icon is changed, and outside it nothing is touched', async () => {
  const inSeason = loadBackgroundWithFestive({ today: new Date(2026, 11, 25, 12) });
  inSeason.listeners.startup();
  await flush(); await flush();
  assert.equal(inSeason.icons.length, 1);
  assert.deepEqual(Object.keys(inSeason.icons[0].imageData).map(Number), [16, 32, 48, 128]);
  assert.ok(inSeason.drawn.some(([name]) => name === 'drawImage'), 'the usual icon is drawn first');
  assert.ok(inSeason.drawn.some(([name, prop, value]) => name === 'set' && prop === 'fillStyle' && value === '#dc2626'), 'then the red hat');

  const outside = loadBackgroundWithFestive({ today: new Date(2026, 5, 15, 12) });
  outside.listeners.startup();
  await flush(); await flush();
  assert.deepEqual(outside.icons, []);
});

test('when the season has ended the usual icon comes back, once', async () => {
  const later = loadBackgroundWithFestive({ today: new Date(2027, 2, 1, 12), stored: { 'nb-festive-icon-on': true } });
  later.listeners.startup();
  await flush(); await flush();
  assert.deepEqual(later.icons, [{ path: { 16: 'icons/icon16.png', 48: 'icons/icon48.png', 128: 'icons/icon128.png' } }]);
  assert.equal(later.data['nb-festive-icon-on'], false);
});

test('an install or update also sets the icon, and the background script works without festive.js loaded (the old behaviour)', async () => {
  const fresh = loadBackgroundWithFestive({ today: new Date(2026, 11, 25, 12) });
  fresh.listeners.installed({ reason: 'install' });
  await flush(); await flush();
  assert.equal(fresh.icons.length, 1);
  assert.doesNotThrow(() => loadBackground()); // the fake in loadBackground has no festive.js: the icon update is simply skipped
});
