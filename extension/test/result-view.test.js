import test from 'node:test';
import assert from 'node:assert/strict';
import { read } from './helpers.js';

// The password exists only in the popup. Closing the popup (which happens as soon as a new tab opens)
// would lose it for good, so the result view must show it, with a way to copy it, next to the link.
test('the result view shows the password and can copy it', () => {
  const html = read('popup.html');
  const result = html.slice(html.indexOf('id="resultSection"'), html.indexOf('id="loadingSection"'));
  for (const id of ['resultUrl', 'copyBtn', 'resultPassword', 'copyPasswordBtn', 'openBtn']) {
    assert.ok(result.includes(`id="${id}"`), `${id} is part of the result view`);
  }
  assert.ok(result.indexOf('id="resultPassword"') < result.indexOf('id="openBtn"'), 'the password comes before the button that closes the popup');
});

test('the password is put into the result view after the sections are reset, and cleared on reset', () => {
  const js = read('popup.js');
  const create = js.slice(js.indexOf('async function handleCreateMessage'), js.indexOf('// Copy link'));
  assert.ok(create.indexOf('hideAllSections();') < create.indexOf('resultPassword.textContent = password'),
    'hideAllSections() also clears the password, so it must run first');
  const hide = js.slice(js.indexOf('function hideAllSections'), js.indexOf('function showError'));
  assert.match(hide, /resultPassword\.textContent = ''/);
});

test('the stacked buttons of the result view have a gap, and the footer shows the manifest version', () => {
  assert.match(read('popup.css'), /#resultSection \.btn-primary,\s*#resultSection \.btn-secondary\s*\{\s*margin-bottom:/);
  assert.match(read('popup.html'), /id="versionLabel"/);
  assert.match(read('popup.js'), /chrome\.runtime\.getManifest\(\)\.version/);
});
