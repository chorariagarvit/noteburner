# Changelog

All notable changes to NoteBurner will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [2.0.1] - 2026-12-28

### Security - Security fixes
- **Guessing is rationed.** Wrong passwords no longer destroy a message with a custom link; the person guessing is locked out for an hour. Lookups of links that do not exist, 2FA codes and account sign-ins are limited, and an account lock grows with repeated failures (up to 24 hours).
- **Group messages follow the burn rule as soon as a link is opened.**
- **Limits on what can be stored or sent:** storage per day, request sizes, API keys, teams, invitations and account emails.
- **A link no longer reveals the sender's country.** A country-restricted message warns every visitor, and refuses a visitor from elsewhere after the password.
- **Stronger password key derivation** for new messages (600,000 iterations). Older messages open as before.
- **Fewer traces:** analytics run only on public pages and set no cookies, secret pages are not cached, and the password-reset token leaves the address bar.
- **The extension passes your text to the website without putting it in an address,** and generating a password no longer copies it to the clipboard.
- **Accounts, API, webhooks, files, teams and premium:** tighter session handling and access checks, fairer webhook retries, and premium ends when its period does.

### Added
- **Independence Day (India) joins the festive seasons,** and it and Christmas now return every year without anyone adding dates.

### Fixed
- Envelope Studio's sample letter no longer drops into the footer under the create form.

### Technical
- **Seven new migrations, apply all of them to production before deploying the Worker:** `0021_festival_independence.sql` to `0027_message_kdf.sql`. All have rollback files.
- **API:** messages accept `kdf` and `/meta` returns it; `/meta` no longer returns `geoAllowed`; `GET /api/health/deep` needs a signed-in session.
- **Deploy the site before releasing the extension.**

---

## [2.0.0] - 2026-12-14

### Added - Envelopes
- **Send a message in a sealed envelope.** Choose the paper (28 colours or your own), a pattern, a wax seal and the typeface of the letter in **Envelope Studio** (`/studio/`), and the recipient gets a sealed envelope: they break the seal, enter the password, and the letter unfolds. Everything is drawn with CSS and SVG: no pictures are downloaded, and it respects "reduce motion".
- **Stamping on your side.** After you create the message, the wax is stamped on the envelope (with a Skip button).
- **Burn it now.** The recipient can destroy the letter on the spot, with a lighter, fire and ash. It uses the same delete as before.
- **Attachments as pages.** The closed envelope shows a paper clip and how many files there are (never their names). Inside, each file is a page behind the letter, turned with Back and Next. Downloading a file tears its page into strips; burning the letter takes every page. File names travel inside the encrypted letter.
- **Your own seal.** A signed-in user with a confirmed email can press their own mark into the wax: choose a picture (PNG, JPG, WebP or SVG, up to 1 MB), your browser turns it into a one-colour outline with a live preview, and only the outline is saved, never the picture. One seal per account, 3 saves a day; deleting or replacing it shows the flame on letters already sealed with it.
- **Group messages and the API can use envelopes too.** Every link of a group arrives in the same envelope, and the API's `envelope` field is in the OpenAPI document.
- **The extension keeps your envelope when it hands over to the website** (the human check cannot run in a popup): the text and the envelope you chose travel in the address fragment, never to a server, and the password never does.
- **Studio's Initial seal button** looks like the other seal buttons, with its letter box right beside it.
- **The browser extension can send envelopes and has the festive look** (extension 2.0.0): a "Send in an envelope" switch in the popup (paper, pattern, seal and typeface, with a link to Envelope Studio for more), and during the festive season a Santa hat on the popup's logo and the toolbar icon and snow in the popup. No new permission; the popup now also asks the site, at most every 12 hours, for the festive dates.
- **The create form shows your envelope** (a small picture of the paper, pattern and seal you chose) instead of an empty space beside the buttons.
- **Report a seal.** A recipient can report someone's own seal; when three different people have, it is switched off (letters show the flame, it cannot be used again, and the owner is told in Studio).
- **A "New" section on the home page** with a small stamping envelope (it loads only when you scroll near it, and stands still with reduced motion) and a button that opens the create page with an envelope already chosen.
- **A Files tab in Envelope Studio** previews attachments (0 to 3 sample files): the paper clip when sealed, a page per file when opened, and tearing a page on Download.
- **Envelope Studio shows the envelope opened, with the letter on top,** as your recipient will see it (with a switch to see it sealed), and the stamping hand is now a realistic drawing.
- **Six languages** for all of it (English, Spanish, French, German, Hindi, Chinese).

### Technical
- **Three new migrations, apply all three to production before deploying the Worker:** `0018_envelope.sql` (a nullable `messages.envelope` column), `0019_user_seals.sql` (`user_seals`, one row per account) and `0020_seal_reports.sql` (`seal_reports` and `user_seals.hidden`). All have rollback files.
- **API:** `POST /api/messages` accepts an optional `envelope` design code (checked against allow-lists, at most 64 characters); `GET /api/messages/:id/meta` returns `envelope`, `attachments` (envelope messages only) and `sealPath` (own seals only); new `GET/POST/DELETE /api/seals`. `POST /api/messages/group` and `POST /api/v1/messages` take the same optional `envelope` (a group puts it on every link; `GET /api/v1/messages/:id` returns it), with the same checks, and a seal of your own only for its owner (`403 SEAL_NOT_YOURS`).
- **Envelope Studio is a second page of the same build**, loaded only when opened. The envelope code is a lazy chunk: a message with no envelope costs no extra request, no extra database write and no extra download. A recipient's first view of a sealed envelope is about 9 KB gzipped (the 6 KB planned is out of reach because the burn is part of the feature): the burning loads once the envelope is opened, and the page stack and pager only for a message with files.
- A seal outline is only drawing commands inside a 100 by 100 box (at most 600 commands and 8 KB), checked by the server and the browser with the same rules; it is drawn by our own SVG template, so it can never carry a script, a link or an image.

### Changed
- The countdown on a message uses a darker orange so it passes the colour contrast check.

### Fixed
- The envelope's password dialog sat in the top-left corner of the screen instead of the middle (a global dialog rule also hit modal dialogs); modal dialogs are centred again.
- The hand-off from Envelope Studio to the create page no longer loses the chosen envelope when the page reloads or mounts twice.

---

## [1.18.0] - 2026-12-08

### Added - Team invitations and a safer sharing model
- **Joining a team is now by invitation.** Inviting someone emails them a one-time link (valid 7 days); they join only when they accept it while logged in with that address. Admins see pending invitations and can withdraw them. Needs migration `0017_team_invites.sql`.
- **Festive seasons are dates in the database.** Which days Christmas (and later Holi and Diwali) are on is a row in a new table (migration `0016_festival_seasons.sql`), read by the site through a small read-only `GET /api/seasons`, so a date can change with one SQL statement and no release.
- **Turnstile is ready to switch on:** the site key and the allowed hostnames are in the Worker configuration; the human check turns on when the secret is set.
- **The browser extension shows the password next to the link, the version in its footer, and opens the changelog after an update.**
- **The footer shows the version** you are on, under the browser-extension buttons, and the console prints it once in bold.
- **Custom URLs are at least 6 characters and always come with a password.** Group messages carry the same password check as single messages.

### Changed
- **Messages never stay forever.** Leaving out an expiry now means the 30-day maximum (the home page's "No expiration" is now "30 days (maximum)").
- **Limits, everywhere they were missing:** group message size and recipients, file uploads (chunk size, files per message, size actually stored), API keys per account and per plan, stored data per API account, and per-address limits on health checks, downloads and guessing.
- **API keys follow the plan:** a key's daily limit cannot exceed the plan's (free 1000, premium 10000, lifetime any), and an account can hold at most 10 active keys.
- **"Log out everywhere" and a password reset also switch off API keys and webhooks**, and deleting an account deletes its webhooks.
- **Team lists and exports no longer include message tokens or custom links**; the audit-log export names messages by the same SHA-256 id the API and webhooks use.
- **Session replay and tag managers run only on public pages**, and stop as soon as you leave one; anything that shows a password, link or key is masked.
- Sign-up, login and password-reset inputs have length limits, the forgot-password answer is as fast for unknown addresses as for known ones, and accounts that never confirmed their email or logged in are removed after 7 days.
- The cleanup job removes a bounded number of files per run and a message only after its files are confirmed gone.

- **Creating API keys, teams and invitations needs a confirmed email address**, and Settings can send a new confirmation link.
- **Sessions rotate when refreshed** (the old token works for 60 more seconds), and stored addresses are a keyed hash (login attempts) or coarsened (sessions) instead of raw.
- **Rate limits are one bucket per route**, and unused configuration variables were removed.
- **Webhook addresses are checked more strictly**, and again at every send.
- **A 2FA message's guess budget cannot be spent by a blocked country**; without its encryption key a production server refuses to store a 2FA secret instead of storing it in plaintext.
- **Passwords are limited to 72 bytes** (the part bcrypt reads); longer ones were silently cut before.
- **Deleting an account also deletes the messages it made through the API** and queues their files.
- **The extension only opens noteburner.work addresses** and ignores messages that do not come from the extension itself.
- **The privacy wording about backups now mentions the 30-day point-in-time recovery**, and CI tokens are read-only.

### Fixed
- The account lockout can no longer be used to keep the real owner out: the correct password still works from an address that logged in before.
- Several checks that guard one-time access, rate limits and team roles were tightened after a full security review of the code (details are kept private until everyone has updated).

## [1.17.3] - 2026-12-04

### Added - Festive season
- From 7 December 2026 until the end of 10 January 2027 (by the visitor's own date) the logo wears a Santa hat, the browser tab icon does too, and snow falls over the site: soft dots and a few slowly turning snowflakes. The snow ignores clicks, is hidden from screen readers, stays under dialogs, is switched off for visitors who ask for reduced motion, and is not printed. It costs nothing to run: plain CSS, no images and no extra requests, and its code is only downloaded during the season. `?festive=on` or `?festive=off` in the address forces it, to preview it or to hide it.
- Everything lives in `frontend/src/festive/` and plugs into the app with one line, so it can be deleted after the season (the folder's README says how).

## [1.17.2] - 2026-12-01

### Added - Cleaner logs, steadier code
- Sign-up no longer writes a visitor's email address to the server log when a verification email cannot be sent (SonarCloud flagged it as log injection, and an address in a log is personal data anyway).

### Fixed
- The compliance settings check always returns text (empty when all is well); the log helper prints numbers and booleans explicitly and names the type of anything else instead of converting it blindly.

## [1.17.1] - 2026-11-30

### Fixed - SonarCloud findings from the 1.17.0 analysis (106 code smells, 0 bugs, 0 vulnerabilities)
- **Dialogs are native `<dialog>` elements** (invite, API key, team invite, camera, bottom sheet, onboarding, shortcuts, templates), the "Loading" and result messages use `<output>`, and the clickable dimmed background behind the invite dialog, the reward popup and the account menu is a real (hidden) button instead of a `div` with a click handler. The onboarding progress is a real `<progress>` for screen readers. Checkbox labels in the self-destruct options have their text as direct children.
- **The password box on a message link is no longer focused automatically.** Tab or click to reach it.
- **Regular expressions that could take quadratic time on long input** (trailing slashes, `<...>` tags, email shape, base32 padding, slug trimming, changelog lines) are now linear-time code.
- **Code:** long functions split up (message view, branding, compliance settings, API v1 create, 2FA verify, changelog parser); loops that await run through one helper (`eachInOrder`) or become batches/recursion; the service worker uses `async`/`await`; `main.jsx` uses top-level `await` and registers the service worker after the first render; small items (`Set` lookups, `String.raw`, `dataset`, `codePointAt`, an optional chain, a nested template literal and ternary, a deprecated `substr`).
- `scripts/migrate-down.sh` uses `[[ ]]`; the extension popup's header and button colours meet the 4.5:1 text contrast.
- `sonar-project.properties` tells SonarCloud that applied migrations are history and are not rewritten to satisfy a "repeated literal" rule.

### Added
- Lint now also fails on cognitive complexity above 15 (`eslint-plugin-sonarjs`), the same measure SonarCloud uses.

## [1.17.0] - 2026-11-30

### Added - Webhook delivery and a Settings page
- **Webhooks now deliver.** `message.created`, `message.viewed` and `message.burned` are sent to the endpoints you subscribed, for messages created through the API. Every request is signed (`X-NoteBurner-Signature`, an HMAC-SHA256 with a per-webhook secret that is shown once when you subscribe), carries a delivery id that stays the same on retries, and never contains message content (its `message_id` is the SHA-256 of the message token, because the token itself lets anyone holding it burn a message that has no password). A failed delivery is retried by the hourly job (5 attempts, fairly shared between webhooks); a webhook that fails 20 deliveries in a row is switched off. Each webhook receives at most 60 events a minute and keeps at most 100 undelivered ones. `message.burned` also covers auto-burn protections. See [docs/API.md](docs/API.md).
- **List and delete webhooks:** `GET /api/integrations/webhooks` and `DELETE /api/integrations/webhooks/:id`. At most 10 per account.
- **Settings page** (`/settings`): the System, Light and Dark choice lives there, as three radio buttons, instead of cycling in the header. The header has a Settings link in its place, which also frees room on phones.
- **API documentation:** every endpoint of the API (about 80 operations) and the webhooks are published as an OpenAPI 3.1 file at `/openapi.json` (import it in Postman, Insomnia, Bruno or Swagger Editor; linked from the API page), and [docs/WEBHOOKS.md](docs/WEBHOOKS.md) is a step-by-step setup guide with receivers in Node.js and Python. A test fails if the file and the code disagree.
- Rollback files for migrations 0001 to 0012 (every migration now has one), and `scripts/migrate-down.sh` accepts a full name where two migrations share a number (0002).

### Changed
- **License:** the project is MIT licensed everywhere. The `LICENSE` file said GPLv3 while the README and package files said MIT; the file now carries the MIT text, and a test keeps all four places in step.
- The theme button is gone from the header (the Settings page replaces it).
- **Linting:** `npm run lint` (ESLint 10, bug-finding rules only: unused and undefined names, React hook rules) now covers the Worker, the app, the extension, the scripts and the tests, and runs in CI before the unit tests. It found and removed a dead helper, unused imports and variables, and one Playwright selector that never matched what it meant to (`/day`). The ten `useEffect` dependency warnings were fixed too (loader functions are now `useCallback`s, the password strength helpers moved out of the component), so a new warning fails CI.
- SonarCloud cleanup: optional chains, decorative icons hidden from screen readers, the success and failure icons in the audit log now have names ("Succeeded", "Failed"), and silent `catch` blocks explain themselves.

### Technical - Upgrading from 1.16.0
- Apply migration `0015_webhook_delivery.sql` **before** deploying the Worker (it adds a `secret` column to `webhooks` and a `webhook_deliveries` table): `npx wrangler d1 migrations apply noteburner-db --remote`.
- Webhooks created before this version have no signing secret: the migration switches them off (`active: false`). Delete them and subscribe again to get a secret.
- No new Worker secrets. Setting `TOTP_ENCRYPTION_KEY` (already recommended) also encrypts the webhook secrets of webhooks created after it is set. Losing that key breaks every webhook (they fail, then switch off), so keep it with the other secrets.
- Rollback: `scripts/migrate-down.sh 0015 --remote`, after rolling the Worker back.

---

## [1.16.0] - 2026-11-26

### Added - Reliability and accessibility
- **A page that crashes no longer leaves a blank screen.** An error screen explains what happened, offers "Reload page" and "Home page", and clears itself when the visitor moves to another page. This also covers a page whose code failed to download after a new release.
- **Safe reads are retried.** Looking up a message link and checking a custom link name are tried again (up to three attempts, with a growing pause) after a network failure or a 502, 503 or 504. Nothing that opens a message, creates one or uploads a file is ever retried, so a message cannot be burned or duplicated by a retry.
- **Recovery:** a guide ([docs/DISASTER_RECOVERY.md](docs/DISASTER_RECOVERY.md)) covering what is stored where, restoring with Cloudflare Time Travel (already on) and rolling back a migration, and `scripts/migrate-down.sh` with rollback files for migrations 0013 and 0014. A test fails if a new migration has no rollback file. An extra off-account backup was designed and shelved for later.
- The camera capture overlay is a proper dialog: it has a name, keeps focus inside, closes on Escape and returns focus.
- New tests: small-screen layout at 390 px (no sideways scrolling on eight pages), the error screen, and the retry rules.

### Changed
- **Pinch-zoom works on phones.** `user-scalable=no` is gone from the page, and an unused script that locked zoom while a field had focus was deleted. Fields use 16 px text on touch screens instead, which stops iOS zooming into them without taking zoom away.
- The header wraps on narrow screens, so every link stays on screen at 390 px, long file paths in the changelog page no longer push the page wider than the screen, and the tables on the team and API key pages scroll sideways inside their own box instead of widening the whole page.
- The extension keeps its own version number: it may trail the website (it does not change in 1.16.0, so the extension stays at 1.15.1), and the release test now checks that it is never ahead.
- A few SonarCloud findings fixed (nested template strings, a duplicate import, an unlabelled icon, object stringification in the log helper, reduced-motion in the extension popup and offline page); the theme script's storage name no longer looks like a secret to Snyk.
- The ping and stats latency tests allow 1 second instead of 0.5 s, because they flaked when five browsers shared one local server.

### Fixed
- Signing in could fail on a browser that blocks site data, because the session was saved without the safe storage wrapper.
- `extension/CHROME_WEB_STORE_SIGNING.md` described the old key layout; it now describes the rotated key and where the keys are kept.

### Technical - Upgrading from 1.15.1
- Nothing to do: no new secrets.
- No new migrations and no new Worker secrets.

---

## [1.15.1] - 2026-11-26

### Added - Screen reader support, faster loading and safer links
- **Screen reader support across the site:** a skip link and labelled landmarks; focus moves to the new page's heading and the page is announced after every navigation; one `<h1>` per page and a title for every page; errors and success messages are announced; unlabelled fields (including the authenticator code boxes) have names; modal dialogs keep focus inside them, close on Escape and return focus; `<html lang>` follows the chosen language; the header's icon links keep their names on phones.
- **Links are checked against the database before a message is shown.** An unknown, expired or already-read message (by ID or custom slug) shows one "Message not found" page that does not say which; a failed check shows a retry page. A message whose views are used up is now reported as destroyed by the lookup, and the lookup is limited to 60 per minute per client so identifiers cannot be probed quickly.
- **Browser extension 1.15.1:** the popup follows the system light or dark setting by default; its theme button cycles System, Light and Dark (an earlier "dark" choice is kept). The Firefox manifest now declares the data it sends (personal communications and website content) instead of "none".
- The footer links to the Chrome Web Store and Firefox Add-ons with their logos, and the home page shows six feature cards (new: password protection and files) with a clock icon for auto-expiry.

### Changed
- **Faster loading:** every page except the landing page is its own download, and the five non-English languages load only when used. The main script went from 862 KB to about 340 KB. The unused PostCSS, autoprefixer, Tailwind JS config, `nanoid` and `prop-types` are gone.
- The "new version available" prompt is a quiet banner shown once per session instead of a blocking pop-up; the other `confirm()` and `alert()` calls use a native `<dialog>`.
- The site name in the header is no longer a heading, and "Login" and "Sign up" are translated.

### Fixed
- Removing a team member or changing a role ignored server errors and failed silently.
- A browser with blocked site data no longer breaks the site (one safe storage wrapper replaces 17 direct uses of `localStorage`).
- The upload timeout uses `AbortSignal.timeout`, and errors keep their cause.

### Technical - Upgrading from 1.15.0
- Publish browser extension 1.15.1 to Chrome and Firefox (1.15.0 is replaced). Nothing else needs doing: no new secrets or migrations.

---

## [1.15.0] - 2026-11-24

### Added - Security hardening, quality and a three state theme
- **Three-state colour scheme (System, Light, Dark).** The header button cycles through them; "System" follows the OS, including live changes. The page is themed from `<meta name="color-scheme">`, so native controls, scrollbars and the `dark:` styles agree, it works before JavaScript loads, and a saved choice is applied before the first paint. The old on/off setting is migrated once.
- **One-time access is enforced by the server:** a password-derived proof (the auth tag) is checked, attempt and view limits are atomic, and burning needs the proof or the creator token.
- **Country restriction and auto-burn are enforced** (they were stored but ignored): restricted messages open only from the sender's country (Cloudflare geolocation, fails closed for unknown and Tor), and auto-burn destroys a message on access from a blocked country, on failed guesses from two or more countries within 10 minutes, or on Tor access. Only country codes are logged.
- **Every `/api/*` call is authenticated:** a session, an API key or a signed anonymous app token (`POST /api/app-token`). Webhooks are signature-verified.
- **Exact rate limits** through a Durable Object (`RateLimiter`); optional **Cloudflare Turnstile** on the app-token endpoint (off unless `TURNSTILE_SECRET_KEY` is set).
- **Team data works:** message lists, stats, exports, the compliance report and GDPR delete now use `messages.team_id`, daily `team_stats` counters (kept after a message is burned) and `audit_logs.team_id`. Data retention and "require password" are enforced instead of only stored.
- **Tooling:** `npm run check:live-csp` checks the deployed site against `_headers`; `npm run test:modern-web` runs Google's Modern Web Guidance scan (pinned); `npm run test:release` fails when the version numbers or the changelog disagree. The in-app changelog page is now generated from this file.

### Security
- Signup no longer reveals which emails are registered; creator tokens are stored hashed and TOTP secrets encrypted at rest (set `TOTP_ENCRYPTION_KEY`); sessions, API keys and tokens are hashed; file uploads are creator-only and a file id alone cannot delete a file; the Stripe webhook is signature-verified and `/subscribe` no longer grants plans; team plan and role checks hardened.
- Branding accepts only plain https logo and favicon URLs; exports are valid CSV and neutralise spreadsheet formulas; the invite page's email link is built only from fixed text (the typed-recipients field is removed); the unused `share.js` is removed.
- Static-analysis findings fixed: a hard-coded password hash and test credentials removed, user input kept out of logs, no dynamic code in test helpers, CI installs run without lifecycle scripts and with pinned tool versions. Dependency scans (Snyk and `npm audit`, dev dependencies included) report 0 vulnerabilities.
- The browser extension no longer runs on every site: the `<all_urls>` content script and floating button are gone; the popup reads the selection through `activeTab` and `scripting` when opened.
- The Content-Security-Policy is verified against the production build in CI; the confetti animation no longer needs a blocked blob worker.

### Changed
- Tailwind's `dark:` variant follows the browser's colour scheme instead of a JavaScript-set `.dark` class; shared styles (`body`, `.card`, `.input-field`, the secondary button, the scrollbar) use `light-dark()`. The primary button keeps one accessible blue in both themes.
- The API reports its version from `package.json`; `wrangler.toml` has a single production configuration (the unused `env.*` blocks that dropped bindings are gone) and sets `ENVIRONMENT=production`.
- Group messages share the single-message limits; the hourly cleanup also removes expired group records and applies each team's data retention.
- The API documentation example matches the real create-message request; the extension popup scrollbars use the standard `scrollbar-color` and `scrollbar-width`.

### Fixed
- Team exports and stats were empty; PWA icons and screenshots were missing; the service-worker cache version was hand-edited (now stamped per build); "unlimited" max views and attempts were clamped to 1; the TOTP QR code never rendered; non-JSON API errors showed "Unexpected token '<'"; the "Back online" popup appeared on every load.
- Concurrency bugs: simultaneous signups with one email returned 500s, redelivered payment webhooks left several active subscriptions, parallel wrong passwords reported the burn twice.
- `POST /api/v1/messages` skipped validation and let a key write into teams its owner does not belong to.
- Accessibility: every page passes axe (WCAG 2.1 A and AA, colour contrast included) in light and dark mode: the amber brand colour is darkened for text and buttons, icon-only buttons and links have names, form fields have labels.
- French, German, Hindi and Chinese were missing the whole compliance section; the in-app changelog stopped at v1.9.0 and is now generated from this file, so it always shows the released version first.
- The privacy policy and help text matched neither the app nor the extension: they now cover IP-based rate limiting, optional accounts, the extension's selected-text handling, the real expiry range (5 minutes to 7 days in the app, 30 days at most) and what is kept after deletion, and no longer claim there are no backups or that nothing is tracked. The pricing page no longer shows a leftover development badge.
- About 60 SonarCloud bugs (floating promises, clickable non-interactive elements, missing labels) and most code smells (13 high-complexity functions refactored).

### Technical - Upgrading from 1.14.0
- Before deploying: set the secrets `APP_TOKEN_SECRET` (required) and `TOTP_ENCRYPTION_KEY`; apply migrations through `0014` (`0012` was never applied to production before); then deploy. Everyone is logged out once, and existing API keys must be regenerated.
- Cloudflare dashboard (see `SETUP.md`): Browser Cache TTL "Respect Existing Headers", Rocket Loader off, and decide on Web Analytics auto-injection; `npm run check:live-csp` shows what the live site serves.
- Browser extension (Chrome and Firefox) must be republished: the old builds do not send the app token. Use 1.15.1 or newer.
- Tests: Playwright on five browsers (Chromium, Firefox, WebKit, Mobile Chrome, Mobile Safari), backend, frontend and extension unit tests, production-build CSP checks, an axe accessibility scan in both themes, and a Snyk and SonarCloud clean-up; CI runs all of them.

---

## [1.14.0] - 2026-03-13

### Added - Premium Features
- Premium plan ($5/month) and Lifetime plan ($49 one-time): 1GB uploads, unlimited custom URLs, 10,000 API calls/day
- Stripe-ready subscription backend (`/api/premium/plans|status|subscribe|cancel|usage`), migration `0012_premium_features.sql`
- `PricingPage` (3-tier comparison, FAQ) and `PremiumPage` (usage dashboard, cancel flow)
- `PremiumBadge` component and `premium.js` utilities
- 29 E2E tests (`e2e/premium.spec.js`)


---

## [1.13.0] - 2026-03-12

### Added - Internationalization
- 6 languages (EN/ES/FR/DE/ZH/HI) with browser auto-detect and `LanguageSwitcher`
- Locale-aware dates and numbers via `Intl`; RTL support ready
- Backend `detectLocale()` middleware (`Content-Language` header) and GDPR/CCPA compliance flags


---

## [1.12.0] - 2026-03-04

### Added - Scaling & Performance
- Cloudflare KV cache-aside layer
- 7 composite DB indexes (about 500ms down to 20-50ms)
- Health endpoints `/ping`, `/health`, `/health/deep`
- `Server-Timing` / `X-Response-Time` headers and a `PerformanceMonitor` class

### Notes
- There is no v1.11. The API version string was set to `1.11.0` in code during this work, but the release is v1.12.0.


---

## [1.10.1] - 2026-02-24

### Added - Enhanced Test Coverage
- **Expanded E2E Tests (35 new tests added)**:
  - Message Creation: 8 → 19 tests (+11 tests)
    - Multiple file type handling (images, PDFs, etc.)
    - File removal before submission
    - All expiration options (1h, 6h, 24h, 3d, 7d)
    - Empty message validation
    - Unicode and emoji message support
    - Special characters in passwords
    - Long message handling (5000+ characters)
    - Browser back button behavior
    - Unique password generation verification
    - Dark mode toggle persistence
    - File size limit information display
    - Form state management across navigation

  - Message Viewing: 10 → 19 tests (+9 tests)
    - Multiple failed password attempts
    - Invalid message token handling
    - Password case sensitivity
    - Browser navigation during decryption
    - Page refresh during password entry
    - Concurrent access attempt handling
    - Preview animation verification
    - Empty password submission validation
    - Decryption performance timing

  - Viral Mechanics: 8 → 17 tests (+9 tests)
    - Real-time stats updates
    - Stats number formatting
    - Different loading state variations
    - Homepage animations on load
    - Burn animation effects
    - Urgency messaging display
    - Mystery/intrigue elements on preview
    - Success state animations
    - Personality in error states
    - Social share button icon verification

- **Total Test Count**: 241 → **276 E2E tests** (before expansion: 241, after: 276)
- **Documentation Updates**: Updated the test documentation and README.md with new test counts

### Technical Improvements
- More comprehensive file upload testing
- Better edge case coverage for message creation
- Enhanced concurrent access testing
- Improved UI/UX state verification
- Stronger validation testing across all flows

---

## [1.10.0] - 2026-02-24

### Added - User Authentication System
- **User Registration & Login**:
  - Email/password signup with validation
  - Email verification system (token-based, ready for email integration)
  - Secure login with bcrypt password hashing (10 rounds)
  - Session-based authentication with 7-day (default) or 30-day (remember me) expiration
  - Multi-device session tracking and management

- **Password Management**:
  - Password reset flow with 1-hour token expiration
  - Password strength requirements (8+ chars, uppercase, lowercase, number)
  - Password confirmation validation
  - Brute force protection (5 failed attempts → 15 minute account lockout)

- **Session Management**:
  - View all active sessions across devices
  - Logout from specific session or all devices
  - Session refresh functionality
  - Automatic cleanup of expired sessions
  - Session format: `session_{userId}_{randomToken}` with 256-bit entropy

- **Security Features**:
  - Login attempt tracking with IP and timestamp
  - Account lockout with automatic unlock after 15 minutes
  - Creator token linking for API keys and messages
  - Form validation and error handling
  - Security best practices (no email disclosure on password reset)

- **Frontend Components**:
  - LoginPage.jsx (160 lines) - Email/password login with remember me
  - SignupPage.jsx (230 lines) - Registration with password strength meter
  - ForgotPasswordPage.jsx (120 lines) - Password reset request
  - ResetPasswordPage.jsx (180 lines) - Password reset completion
  - AuthContext.jsx (160 lines) - Global auth state management
  - Updated Header with login/signup buttons and user menu dropdown

- **Backend Implementation**:
  - backend/src/routes/auth.js (550+ lines) - 13 authentication endpoints
  - backend/src/utils/password.js (130 lines) - Password hashing and validation
  - backend/src/utils/session.js (200 lines) - Session lifecycle management
  - backend/src/middleware/requireAuth.js (70 lines) - Auth middleware
  - Migration 0010_user_authentication.sql - 4 new tables (users, sessions, password_resets, login_attempts)

- **Testing**:
  - e2e/authentication.spec.js (25 tests) - Comprehensive authentication flow testing
  - User signup (6 tests)
  - User login (5 tests)
  - User logout (1 test)
  - Password reset (3 tests)
  - Session persistence (2 tests)
  - Navigation & links (3 tests)
  - Form validation (3 tests)
  - Security features (2 tests)

### Security
- Implemented bcryptjs for password hashing with 10 rounds
- Session tokens with 32-character random component (256-bit entropy)
- Rate limiting on authentication endpoints
- HTTPS-only session cookies (when deployed)
- No plaintext password storage or transmission

---

## [1.9.0] - 2026-02-20

### Added - Enterprise Features
- **Team Workspaces**:
  - Role-based access control (Owner, Admin, Member, Viewer)
  - Team creation and management API
  - Team member invitation system
  - Member role updates and removal
  - Team dashboard UI with stats
  - Team message tracking and analytics
  - TeamDashboard component (210 lines)
  - TeamCreationPage component (185 lines)

- **API Key Management System**:
  - API key generation with custom rate limits
  - Usage tracking and statistics
  - Key revocation functionality
  - One-time key display (security best practice)
  - API key scoping by team
  - ApiKeyManager component (320 lines)
  - GET/POST/DELETE /api/keys endpoints

- **Custom Branding**:
  - Logo upload and display
  - Color customization (primary, background)
  - White-label mode toggle
  - Branding preview functionality
  - Team-specific branding settings
  - BrandingSettings component (195 lines)
  - POST /api/branding endpoint

- **GDPR Compliance Dashboard**:
  - Data retention policy configuration
  - GDPR compliance toggle
  - Audit log export functionality
  - Message export for data portability
  - Account deletion confirmation
  - Privacy-first data handling
  - ComplianceDashboard component (240 lines)
  - GET/POST /api/compliance endpoints

- **Backend Infrastructure**:
  - Migration 0009_enterprise_features.sql - 4 new tables (teams, team_members, branding_settings, compliance_settings)
  - Enhanced API versioning (/api/v1)
  - Team-aware message creation
  - Usage analytics tracking
  - Data export utilities

- **Testing**:
  - e2e/enterprise.spec.js (35 tests) - Comprehensive enterprise feature testing
  - API v1 endpoints (4 tests)
  - Team workspaces (7 tests)
  - Custom branding (5 tests)
  - Compliance dashboard (6 tests)
  - Data management (1 test)
  - API key manager (7 tests)
  - Integration tests (5 tests)

### Changed
- Version bumped from 1.8.0 to 1.9.0
- API structure enhanced with versioning
- Database schema extended for enterprise features

---

## [1.8.0] - 2026-02-09

### Added - Security Enhancements
- **Password Strength Meter**:
  - Real-time password analysis with 5-level strength score
  - Visual progress bar (color-coded: red → green)
  - Entropy calculation (randomness in bits)
  - Pattern detection (common passwords, sequences)
  - Character variety checks (uppercase, lowercase, numbers, special)
  - Inline suggestions for improvement
  - PasswordStrengthMeter component (175 lines)

- **Self-Destruct Options**:
  - Max views setting (1, 2, 3, 5, 10, unlimited)
  - Granular time limits (5 min to 7 days)
  - Max password attempts (1, 3, 5, 10, unlimited)
  - Geographic restrictions (same country only)
  - Auto-burn on suspicious activity
  - 2FA requirement (TOTP)
  - SelfDestructOptions component (188 lines)

- **Audit Log System**:
  - Privacy-first logging (country-level geo only, no IPs)
  - Event tracking (created, viewed, burned, password attempts)
  - Creator-only access via token
  - Suspicious activity detection
  - AuditLogViewer component (265 lines)
  - GET /api/audit/:messageId endpoint

- **Security Headers**:
  - Content Security Policy (CSP) with 12 directives
  - X-Frame-Options: DENY
  - Strict-Transport-Security (HSTS)
  - X-Content-Type-Options: nosniff
  - Referrer-Policy, Permissions-Policy
  - Cache-Control for sensitive endpoints

- **Enhanced Rate Limiting**:
  - Sliding window algorithm
  - Per-endpoint limits (50/min messages, 100/min integrations)
  - Rate limit headers (X-RateLimit-*)
  - Retry-After header on 429 responses

- **DDoS Protection**:
  - Automatic IP banning (1,000 req/min threshold)
  - 1-hour ban duration
  - Suspicious pattern detection

- **Database**:
  - audit_logs table (message_id, event_type, country, timestamp, success, metadata)
  - 10 new columns on messages table (max_views, view_count, password_attempts, etc.)
  - Indexes for performance

### Technical
- New components: 3 React components (628 lines)
- Backend: 2 new routes (audit.js, security.js middleware)
- Migration: 0008_security_enhancements.sql
- E2E tests: 40+ new tests (security-enhancements.spec.js)

---

## [1.7.0] - 2026-02-09

### Added - Platform Integrations
- **Slack Integration**:
  - /noteburner slash command
  - Interactive actions (Share in Channel)
  - Ephemeral responses
  - Auto-generated secure links

- **Zapier Integration**:
  - POST /api/integrations/zapier/create
  - API key authentication
  - Custom or auto-generated passwords
  - Configurable expiration (1h to 7 days)
  - GET /api/integrations/zapier/auth

- **Webhook System**:
  - POST /api/integrations/webhooks/subscribe
  - Supported events: message.created, message.viewed, message.burned
  - HTTPS requirement
  - Event filtering

- **Discord Bot Integration**:
  - POST /api/integrations/discord/create
  - Rich embed responses
  - Bot token validation

- **API Key Management**:
  - POST /api/integrations/keys/create
  - Key format: nb_<32-char-nanoid>
  - Named keys for organization
  - Rate limiting per key (1,000/min default)
  - Last-used tracking

- **API Documentation**:
  - Comprehensive API docs (370 lines)
  - Request/response examples
  - Platform setup guides
  - Security best practices

- **Database**:
  - api_keys table (id, user_id, key, name, active, rate_limit)
  - webhooks table (id, user_id, url, events, active, failure_count)
  - created_via column on messages (track source: web, slack, zapier, discord, api)
  - user_id column on messages (link to API key owner)

### Technical
- Backend: integrations.js route (348 lines)
- Migration: 0007_integrations.sql
- E2E tests: 30+ new tests (integrations.spec.js)
- Supported platforms: 4 (Slack, Zapier, Discord, Generic API)

---

## [1.6.0] - 2026-01-23

### Added - Mobile Optimization & PWA
- **Progressive Web App (PWA)**:
  - PWA manifest with app icons (8 sizes), shortcuts, and share target
  - Service worker with caching strategies (network-first for HTML, cache-first for assets)
  - Offline fallback page with auto-retry and cached message display
  - Install prompt handling for "Add to Home Screen"
  - Background sync for queued offline actions
  - Push notification infrastructure (optional user opt-in)
  - Update notifications when new service worker available

- **Mobile Components**:
  - `BottomSheet.jsx` - iOS/Android style modal with drag-to-close gesture
  - `SwipeableCard.jsx` - Swipe left/right gestures with visual feedback
  - `CameraCapture.jsx` - Photo/video capture with front/rear camera switching
  - `useSwipe` hook - Reusable swipe gesture detection

- **Share Sheet Integration**:
  - Web Share API integration for native mobile sharing
  - ShareSheet component with 8 popular apps (WhatsApp, Telegram, Signal, etc.)
  - Fallback URLs for all platforms
  - Clipboard API with textarea fallback
  - Share target in manifest for "Share to NoteBurner"

- **Mobile Utilities**:
  - `pwa.js` - PWA registration, install prompts, notifications, background sync
  - `share.js` - Native share, platform-specific URLs, clipboard utilities
  - `mobile.js` - Device detection, orientation, haptics, safe areas, network info

- **Integration Updates**:
  - PWA meta tags and Apple touch icons in index.html
  - Service worker registration and online/offline notifications in main.jsx
  - Viewport optimization with safe area support for notches

- **Testing**:
  - 26 new E2E tests for PWA and mobile features (mobile-pwa.spec.js)
  - 106 total E2E tests with 99.1% pass rate

### Changed
- Service worker versioning (v1.6.0 cache names)
- Improved mobile UX with touch-friendly button sizing (≥36px)
- Enhanced offline experience with graceful degradation

### Technical
- Service worker: 147 lines (caching, offline, sync, push)
- Components: 3 new React components (586 lines total)
- Utilities: 3 new utilities (611 lines total)
- PWA files: manifest.json, sw.js, offline.html, pwa.js
- Browser support: Chrome 90+, Edge 90+, Safari 14+, Firefox 93+

---

## [Unversioned] - 2026-01-20

### Added - UI/UX Polish
- **Onboarding Flow**:
  - 3-step tutorial for first-time users
  - Animated transitions with progress bar
  - Skip button and keyboard navigation
  - Full ARIA support for accessibility

- **Message Templates**:
  - 6 pre-written templates (Work, Personal, Events)
  - Quick-insert functionality
  - Category filtering

- **Keyboard Shortcuts**:
  - 12 shortcuts for power users
  - Help modal (Shift+?)
  - Custom hooks for shortcut handling

- **Loading States**:
  - 8 skeleton components for loading states
  - Rotating personality messages during encryption
  - Smooth animations and transitions

### Technical
- Components: OnboardingModal, MessageTemplates, KeyboardShortcutsModal, Skeletons
- 878 lines added (5 new components, 4 modified)
- Full accessibility with ARIA labels and keyboard navigation

---

## [1.5.0] - 2026-01-14

### Added - Network Effects
- **Group Messages**:
  - Create 1-100 unique recipient links from one message
  - Burn-on-first-view mode for group messages
  - Individual tracking per recipient
  - GroupMessageLinks component for link management

- **Referral System**:
  - Privacy-first client-side tracking (localStorage only)
  - 3 reward tiers: 5, 10, 25 messages
  - Rewards: 100MB file limit, custom expiration, priority badge
  - Unique 6-character referral codes
  - Progress tracking with visual progress bars

- **Browser Extension**:
  - Manifest V3 for Chrome/Edge, Firefox compatible
  - Right-click context menu encryption
  - Floating action button for selected text
  - Extension popup for quick access
  - Built-in password generator

- **Invite Friends**:
  - Dedicated /invite page with customization
  - Social media share buttons (Twitter, LinkedIn, WhatsApp, Facebook)
  - Email and SMS invitation templates
  - Web Share API integration
  - InviteModal component on message success

### Technical
- Backend: Migration 0006 (group_messages table)
- Frontend: 16 new files, 8 modified (2,696 lines)
- Testing: 28 new E2E tests (96 total)

---

## [1.4.0] - 2026-01-08

### Added - Gamification
- **Achievement System**:
  - 8 achievements (First Burn, Speed Demon, File Master, etc.)
  - Progress tracking with visual indicators
  - AchievementUnlocked component with confetti

- **Streak Tracking**:
  - Daily message creation streaks
  - Fire emoji indicator
  - Streak persistence across sessions

- **Leaderboard**:
  - Anonymous platform statistics
  - Total messages/files/users
  - Real-time updates

- **Mystery Mode**:
  - Completely anonymous messages
  - No sender information
  - Separate tracking from regular messages

### Technical
- Components: AchievementsPage, AchievementUnlocked
- Utilities: achievements.js (150 lines)
- LocalStorage-based tracking for privacy

---

## [1.3.0] - 2025-12-28

### Added - Custom URLs & Branding
- Custom short URLs (3-20 chars, real-time validation, profanity filter, reserved slugs)
- QR code generation (512x512 PNG, one-click download)
- Countdown timer with urgency states
- Open Graph tags for share previews


---

## [1.2.0] - 2025-12-23

### Added - Viral Mechanics
- **Post-Burn CTA**:
  - "Create Message" button after burn
  - Confetti animation on successful burn
  - Quick recreation workflow

- **Message Preview Page**:
  - Landing page before password entry
  - Animated lock icon
  - Mystery/anticipation building

- **Loading States**:
  - Rotating messages during encryption
  - Personality in upload progress
  - Countdown timer animation

### Changed
- Improved success page design
- Better CTAs throughout
- Enhanced urgency messaging

---

## [1.1.0] - 2025-12-17

### Added - Analytics & Social Proof
- **Message Counter**:
  - Real-time message burn statistics
  - Animated number counting
  - Display on homepage hero

- **Platform Statistics**:
  - Total messages created/burned
  - Total files encrypted
  - Anonymous aggregate stats

- **Analytics Integration**:
  - /api/stats endpoint
  - Daily/weekly/all-time tracking
  - Privacy-respecting (no PII)

### Technical
- Backend: /api/stats endpoint
- Frontend: AnimatedCounter component, useStats hook
- Database: Stats tracking in D1

---

## [1.0.0] - 2025-12-07

### Added - Initial Release
- **Core Security**:
  - Client-side AES-256-GCM encryption
  - One-time message access
  - PBKDF2 password protection (300k iterations)
  - Automatic deletion after first read
  - Optional expiration (1h to 7 days)

- **Media Support**:
  - File upload and encryption (up to 10MB)
  - On-demand file decryption
  - 24-hour grace period for downloads

- **Customization**:
  - Custom short URLs (3-50 characters)
  - QR code generation
  - Countdown timers
  - Open Graph meta tags

- **UI/UX**:
  - Dark mode with system preference
  - Responsive design (mobile + desktop)
  - React + Tailwind CSS
  - Cloudflare Workers backend

### Technical
- Backend: Cloudflare Workers, D1, R2
- Frontend: React, Vite, Tailwind
- Database: 5 migrations
- Encryption: Web Crypto API

---

[1.17.3]: https://github.com/noteburner/noteburner/releases/tag/v1.17.3
[1.17.2]: https://github.com/noteburner/noteburner/releases/tag/v1.17.2
[1.17.1]: https://github.com/noteburner/noteburner/releases/tag/v1.17.1
[1.17.0]: https://github.com/noteburner/noteburner/releases/tag/v1.17.0
[1.16.0]: https://github.com/noteburner/noteburner/releases/tag/v1.16.0
[1.15.1]: https://github.com/noteburner/noteburner/releases/tag/v1.15.1
[1.15.0]: https://github.com/noteburner/noteburner/releases/tag/v1.15.0
[1.14.0]: https://github.com/noteburner/noteburner/releases/tag/v1.14.0
[1.13.0]: https://github.com/noteburner/noteburner/releases/tag/v1.13.0
[1.12.0]: https://github.com/noteburner/noteburner/releases/tag/v1.12.0
[1.10.1]: https://github.com/noteburner/noteburner/releases/tag/v1.10.1
[1.10.0]: https://github.com/noteburner/noteburner/releases/tag/v1.10.0
[1.9.0]: https://github.com/noteburner/noteburner/releases/tag/v1.9.0
[1.8.0]: https://github.com/noteburner/noteburner/releases/tag/v1.8.0
[1.7.0]: https://github.com/noteburner/noteburner/releases/tag/v1.7.0
[1.6.0]: https://github.com/noteburner/noteburner/releases/tag/v1.6.0
[1.5.0]: https://github.com/noteburner/noteburner/releases/tag/v1.5.0
[1.4.0]: https://github.com/noteburner/noteburner/releases/tag/v1.4.0
[1.3.0]: https://github.com/noteburner/noteburner/releases/tag/v1.3.0
[1.2.0]: https://github.com/noteburner/noteburner/releases/tag/v1.2.0
[1.1.0]: https://github.com/noteburner/noteburner/releases/tag/v1.1.0
[1.0.0]: https://github.com/noteburner/noteburner/releases/tag/v1.0.0
