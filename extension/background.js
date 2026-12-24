// Background service worker for NoteBurner extension

// The festive toolbar icon (festive.js). Chrome's service worker loads the script here; Firefox lists festive.js before this
// file in its manifest, so the same functions are already defined.
if (typeof importScripts === 'function') importScripts('festive.js');

// Put the festive icon on (or the usual one back) according to today's date. The popup does the same when it opens; this covers
// a browser restart, which brings back the icon from the manifest.
async function updateFestiveIcon() {
  if (typeof applyFestiveIcon !== 'function') return;
  await applyFestiveIcon(festiveActiveSeason(new Date(), await readFestiveSeasons()));
}
chrome.runtime.onStartup.addListener(() => { void updateFestiveIcon(); });

// Context menu setup
chrome.runtime.onInstalled.addListener((details) => {
  void updateFestiveIcon();
  chrome.contextMenus.create({
    id: 'noteburner-encrypt',
    title: 'Send via NoteBurner',
    contexts: ['selection']
  });

  // After the extension itself was updated (not on a first install, and not when only the browser
  // updated), show what changed. Chrome updates extensions in the background, so this is the one time
  // the user is told about it.
  if (details?.reason === 'update' && details.previousVersion !== chrome.runtime.getManifest().version) {
    chrome.tabs.create({ url: 'https://noteburner.work/changelog' });
  }
});

// Handle context menu clicks
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'noteburner-encrypt') {
    const selectedText = info.selectionText;

    if (selectedText) void handOffToSite(selectedText, null);
  }
});

// Put the draft where the site's create page picks it up. Runs inside the noteburner.work tab, so it must not use anything
// from this file.
function leaveDraftForSite(text) {
  globalThis.sessionStorage.setItem('noteburner_handoff', text);
  globalThis.dispatchEvent(new CustomEvent('noteburner-handoff'));
}

// Open the create page and pass it the text to be sent. The text is secret, so it never goes in the address (which the
// browser keeps in its history and may sync): it is written into the new tab's session storage once the page has loaded.
// The envelope design is no secret and travels in the fragment.
async function handOffToSite(text, envelope) {
  const loaded = new Set();
  let tabId = null;
  let done = () => {};
  const ready = new Promise((resolve) => { done = resolve; });
  const onUpdated = (id, info, tab) => {
    if (info.status !== 'complete' || !isNoteBurnerUrl(tab?.url)) return;
    loaded.add(id);
    if (id === tabId) done(true);
  };
  chrome.tabs.onUpdated.addListener(onUpdated);   // before the tab exists, so a fast load is not missed
  const timer = setTimeout(() => done(false), 30000);
  try {
    const fragment = envelope ? `#envelope=${encodeURIComponent(envelope)}` : '';
    ({ id: tabId } = await chrome.tabs.create({ url: `https://noteburner.work/create${fragment}` }));
    if (loaded.has(tabId)) done(true);
    if (await ready) await chrome.scripting.executeScript({ target: { tabId }, func: leaveDraftForSite, args: [text] });
  } catch (error) {
    console.warn('Could not pass the text to noteburner.work:', error?.message);
  } finally {
    clearTimeout(timer);
    chrome.tabs.onUpdated.removeListener(onUpdated);
  }
}

// Only addresses on noteburner.work are ever opened by this extension
function isNoteBurnerUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'noteburner.work' && !url.username && !url.password && !url.port;
  } catch {
    return false;
  }
}

// Handle messages from the popup. Only the extension's own pages may ask: a web page cannot send this message
// (no externally_connectable), and the sender is checked anyway so that stays true if that ever changes.
chrome.runtime.onMessage.addListener((request, sender) => {
  if (sender?.id !== chrome.runtime.id) return;
  if (request?.action === 'openNoteBurner') {
    // Open NoteBurner in new tab with encrypted message
    const url = isNoteBurnerUrl(request.url) ? request.url : 'https://noteburner.work/create';
    chrome.tabs.create({ url });
  }
  if (request?.action === 'handOff' && typeof request.text === 'string') {
    void handOffToSite(request.text, typeof request.envelope === 'string' ? request.envelope : null);
  }
});

// Listen for extension icon clicks
chrome.action.onClicked.addListener((tab) => {
  // Open popup (handled automatically by action.default_popup)
});
