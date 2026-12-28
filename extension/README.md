# NoteBurner Browser Extension

🔥 Send self-destructing, end-to-end encrypted messages from any webpage. Version v2.0.1 (Manifest V3) for Chrome, Edge, Brave and Firefox.

## Features

- **Right-click menu**: select text, right-click, **Send via NoteBurner**; the website opens with your text prefilled
- **Quick popup**: click the toolbar icon, type or paste a message (selected text is prefilled), set a password, choose an expiry and get a one-time link
- **Send in an envelope**: tick it, pick the paper, pattern, seal and typeface, and your recipient opens a sealed envelope (more choices, such as your own seal, in [Envelope Studio](https://noteburner.work/studio/))
- **Festive look**: a Santa hat on the logo and the toolbar icon, and snow in the popup, during the festive season (the dates come from the website and stay in step with it)
- **Password generator**, and a popup that follows your system light or dark setting (or pin it with the theme button)
- **Private by design**: encryption happens in your browser (AES-256-GCM); only ciphertext and a password-derived proof are sent; no tracking, analytics or data collection
- **Only runs when you use it**: there is no content script and nothing is injected into pages

## Install

- **Firefox (142 or newer)**: [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/noteburner/)
- **Chrome / Edge / Brave**: Chrome Web Store (version 2.0.1)
- **From source**: [README-chrome.md](./README-chrome.md) (Chromium browsers, load the folder unpacked) or [README-firefox.md](./README-firefox.md) (build first: Firefox needs its own manifest)

## Using it

1. **Context menu**: select text, right-click, choose **Send via NoteBurner**.
2. **Popup**: click the icon, enter the message and a password (or generate one), pick an expiry (1 hour to 7 days, or none), click **Encrypt & Create Link**, then copy the link.
3. If the server asks for a human check (Cloudflare Turnstile), the popup opens noteburner.work/create because the check cannot run inside an extension. Your text is passed through the new tab's session storage, so it never appears in an address; the envelope you chose, which is no secret, is in the URL fragment (`#envelope=...`). The site fills in the message and offers the same envelope. The password is not passed on: you type it again on the site.

## Permissions

| Permission | Why |
|---|---|
| `activeTab` + `scripting` | Read the text you selected on the current tab, only when you open the popup |
| `contextMenus` | The right-click item |
| `storage` | Remember your theme choice (System, Light or Dark) |
| Hosts `noteburner.work`, `api.noteburner.work` | Talk to the NoteBurner API; no other site is contacted |

Privacy policy: [PRIVACY.md](./PRIVACY.md).

## Files

- `manifest.json` (Chrome) and `manifest.firefox.json` (Firefox; shipped as `manifest.json` in its package)
- `background.js` (context menu, festive toolbar icon), `popup.html`, `popup.js`, `popup.css`, `crypto.js` (the same crypto as the web app, with a parity test), `envelope.js` (the envelope lists, kept equal to the website's by a test), `festive.js` and `festive.css` (the festive look), `theme.js`, `icons/`
- `build.sh` builds `noteburner-extension.zip` (Chrome) and `noteburner-firefox.zip` from an allowlist of runtime files, runs the tests first and checks the result; an optional signed `.crx` is built when `NOTEBURNER_KEY` points to your signing key
- [PUBLISHING.md](./PUBLISHING.md): store listing text, permission justifications and the submission checklist

## Develop and test

```bash
npm run test:extension     # from the repository root: crypto parity with the web app, the request contract against a mock API, manifest and source checks
./extension/build.sh       # builds the store packages into the repository root
```

## Changelog

See the repository [CHANGELOG.md](../CHANGELOG.md). Extension 1.17.2 has the same features as 1.15.1; its version number was raised to follow the web app, and the popup's header and button red was darkened to meet the 4.5:1 text contrast (the code was also tidied: optional chaining, `codePointAt`). Extension changes in 1.15.1: the popup follows the system light or dark setting (System, Light, Dark button) and the Firefox manifest declares the data it sends. In 1.15.0: standard `scrollbar-color` and `scrollbar-width` in the popup (with a dark variant); versions aligned with the web app; packages built from an allowlist (the Firefox package previously had no `manifest.json`); the unused `notifications` permission dropped. 1.14.0 removed the all-sites content script and added the signed app token. Extension 1.18.0 shows the password next to the link, shows its version in the popup footer, opens the changelog after an update, and only ever opens noteburner.work addresses (messages from anything but the extension itself are ignored).

## License

MIT
