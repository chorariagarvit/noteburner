import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read } from './helpers.js';
import { loadCrypto } from './helpers.js';

/** Run background.js against a fake `chrome` and return what it registered and which tabs it opened. */
function loadBackground() {
  const tabs = [];
  let onMessage;
  const chrome = {
    runtime: { id: 'the-extension', onInstalled: { addListener() {} }, onMessage: { addListener: (fn) => { onMessage = fn; } } },
    contextMenus: { create() {}, onClicked: { addListener() {} } },
    tabs: { create: (opts) => tabs.push(opts.url) },
    action: { onClicked: { addListener() {} } },
  };
  vm.runInNewContext(read('background.js'), { chrome, URL, encodeURIComponent });
  return { tabs, send: (request, sender) => onMessage(request, sender, () => {}) };
}

test('the popup can ask to open NoteBurner, and only on noteburner.work', () => {
  const { tabs, send } = loadBackground();
  send({ action: 'openNoteBurner', url: 'https://noteburner.work/m/abc' }, { id: 'the-extension' });
  send({ action: 'openNoteBurner' }, { id: 'the-extension' });
  for (const evil of ['https://evil.example/m/abc', 'http://noteburner.work/m/abc', 'https://noteburner.work.evil.example/', 'javascript:alert(1)',
    'https://user:pw@noteburner.work/', 'https://noteburner.work:8443/x']) send({ action: 'openNoteBurner', url: evil }, { id: 'the-extension' });
  assert.deepEqual(tabs, ['https://noteburner.work/m/abc', 'https://noteburner.work/create', ...Array(6).fill('https://noteburner.work/create')]);
});

test('a message from anything but the extension itself is ignored', () => {
  const { tabs, send } = loadBackground();
  send({ action: 'openNoteBurner', url: 'https://noteburner.work/m/abc' }, { id: 'some-other-extension' });
  send({ action: 'openNoteBurner', url: 'https://noteburner.work/m/abc' }, {});
  send({ action: 'openNoteBurner', url: 'https://noteburner.work/m/abc' }, undefined);
  assert.deepEqual(tabs, []);
});

test('isNoteBurnerUrl in the popup code accepts only https://noteburner.work', () => {
  const { isNoteBurnerUrl } = loadCrypto();
  assert.equal(isNoteBurnerUrl('https://noteburner.work/m/x#key'), true);
  for (const bad of ['', null, undefined, 'noteburner.work', 'http://noteburner.work/', 'https://www.noteburner.work/', 'https://noteburner.work.evil.example/',
    'https://evil.example/https://noteburner.work/', 'ftp://noteburner.work/', 'https://noteburner.work@evil.example/']) {
    assert.equal(isNoteBurnerUrl(bad), false, String(bad));
  }
});
