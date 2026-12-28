# NoteBurner Roadmap 🔥

**Mission**: Make NoteBurner the go-to platform for secure, self-destructing messages.

**Current version**: v2.0.1 (Dec 28, 2026) · **Next**: v2.1.0, picked from section 2

> This file covers **status and what's next**. Details live elsewhere:
> - [CHANGELOG.md](CHANGELOG.md): what shipped in each version
> - [docs/E2E_TESTING.md](docs/E2E_TESTING.md): the test suites and how to run them
> - [docs/API.md](docs/API.md): the public API
> - [SETUP.md](SETUP.md): deploying and configuring (secrets, migrations, Cloudflare settings)

---

## 1. Where we are

### v1.17.0: webhook delivery, a Settings page and cleanup (Nov 30, 2026)

Makes webhooks real, moves the theme choice out of the header and finishes the safety net for the database.

- **Webhooks deliver:** signed `message.created`, `message.viewed` and `message.burned` events for API-created messages, with retries, automatic switch-off after repeated failures, and list and delete calls (see [docs/API.md](docs/API.md)).
- **Documented:** an OpenAPI 3.1 file at `/openapi.json` that describes every endpoint (kept honest by a test) and a webhook setup guide ([docs/WEBHOOKS.md](docs/WEBHOOKS.md)).
- **Settings page** with the System, Light and Dark choice; the header keeps a Settings link instead of the theme button.
- **Recoverable:** every migration (0001 to 0015) has a rollback file.
- **Cleaner:** a batch of SonarCloud items (optional chains, icon names, silent catch blocks).

### v1.16.0: reliability and accessibility (Nov 26, 2026)

Makes the site fail gracefully, recoverable and zoomable.

- **Fails gracefully:** an error screen instead of a blank page, and safe reads (link checks) are retried; opening, creating and uploading are never retried.
- **Recoverable:** a recovery guide (Cloudflare Time Travel is on) and rollback files and a script for migrations 0013 and 0014 (a test requires one for every new migration).
- **Accessible on phones:** pinch-zoom works, the header fits at 390 px, the camera overlay is a real dialog.
- The extension is unchanged (still 1.15.1, approved on the stores); the release test now lets it trail the website.

### v1.15.1: screen reader support, faster loading and safer links (Nov 26, 2026)

A follow-up that makes the site work with screen readers, loads much faster, and stops invalid links looking alive.

- **Screen readers:** skip link, landmarks, announced page changes, one heading per page, announced errors, labelled fields, focus-trapping dialogs.
- **Links are checked first:** unknown, expired and already-read links show "Message not found"; the lookup is rate limited.
- **Faster:** the main script shrank from 862 KB to about 340 KB (pages and languages load on demand).
- **Extension 1.15.1:** the popup follows the system light or dark setting; the Firefox manifest declares the data it sends.

### v1.15.0: security hardening, quality and a three-state theme (Nov 24, 2026)

The release that turns the app from "stores the settings" into "enforces them", and cleans up everything the audits and scanners found.

- **The server enforces the promises the UI makes.** One-time access, attempt and view limits, country restriction, auto-burn, data retention and "require password" are checked on the server, not just shown in the interface. Every API call needs a session, an API key or a signed app token; rate limits are exact (Durable Object); signup does not reveal which emails exist; creator tokens are hashed and 2FA secrets encrypted.
- **Teams have real data.** Message lists, stats, exports, the compliance report and GDPR delete work, using daily counters that survive burned messages.
- **A three-state theme (System, Light, Dark)** driven by the browser's colour scheme: it follows the OS live, applies before first paint, works without JavaScript and keeps native controls in step.
- **Accessible everywhere.** Every page passes an axe scan (WCAG 2.1 A and AA, contrast included) in both themes.
- **Cleaner and safer code.** SonarCloud and Snyk findings fixed (vulnerabilities, bugs, high-complexity functions), the dead `share.js` and an accidentally committed copy of the extension removed, CI installs without lifecycle scripts and with pinned tools, dependency scans at 0.
- **Safer tooling.** The extension no longer runs on every site; the deployed site's headers and CSP can be checked with `npm run check:live-csp`; Google's Modern Web Guidance scan runs in CI; a release test keeps the version numbers and the changelog in step; the in-app changelog is generated from `CHANGELOG.md`.
- **Tested on five browsers** (Chromium, Firefox, WebKit, Mobile Chrome, Mobile Safari), with unit tests, production-build CSP checks and the accessibility scan.

### Release history

| Version | Released | Focus |
|---|---|---|
| v2.0.1 | Dec 28, 2026 | Security fixes (69 findings from a scan of the code), Christmas and Independence Day recurring every year, a Studio preview fix |
| v2.0.0 | Dec 14, 2026 | Envelopes: send a message in a sealed envelope (paper, pattern, seal, typeface), attachments as a stack of pages, Burn it now, your own seal; Envelope Studio at /studio/ |
| v1.18.0 | Dec 8, 2026 | Security review of the whole code (every finding fixed), team invitations, limits on everything anonymous callers can create, festive season dates in the database, version in the footer |
| v1.17.3 | Dec 4, 2026 | Festive season (Santa hat and snow) |
| v1.17.0 | Nov 30, 2026 | Webhook delivery (signed, retried), Settings page with the theme choice, rollback files for every migration, SonarCloud cleanup |
| v1.16.0 | Nov 26, 2026 | Error screen, safe-read retry, recovery guide, migration rollback, pinch-zoom and 390 px header |
| v1.15.1 | Nov 26, 2026 | Screen reader support, faster loading, "Message not found" for invalid links, extension follows the system theme |
| v1.15.0 | Nov 24, 2026 | Security hardening, server-enforced protections, team data, three-state theme, accessibility, code quality |
| v1.14.0 | Mar 13, 2026 | Premium (Premium $5/mo, Lifetime $49, pricing page, dashboard) |
| v1.13.0 | Mar 12, 2026 | Internationalization (EN/ES/FR/DE/ZH/HI, locale middleware) |
| v1.12.0 | Mar 4, 2026 | Scaling and performance (KV cache, DB indexes, health checks) |
| v1.10.0 | Feb 24, 2026 | User authentication (signup, sessions, reset, brute-force lockout) |
| v1.9.0 | Feb 20, 2026 | Enterprise (teams/RBAC, API keys, branding, GDPR dashboard) |
| v1.8.0 | Feb 9, 2026 | Security (password meter, self-destruct options, audit log, 2FA, headers) |
| v1.7.0 | Feb 9, 2026 | Platform integrations (Slack, Discord, Zapier, webhooks, REST API) |
| v1.6.0 | Jan 23, 2026 | Mobile and PWA (installable, offline, camera, share sheet) |
| v1.5.0 | Jan 14, 2026 | Network effects (group messages, referrals, browser extension, invite) |
| v1.4.0 | Jan 8, 2026 | Gamification (achievements, leaderboard, streaks, mystery mode) |
| v1.3.0 | Dec 28, 2025 | Custom URLs, QR codes, countdown timer, OG tags |
| v1.2.0 | Dec 23, 2025 | Viral mechanics (post-burn CTA, preview page, confetti) |
| v1.1.0 | Dec 17, 2025 | Analytics and social proof (stats counters, platform stats) |
| v1.0.0 | Dec 7, 2025 | Initial launch: AES-256-GCM client-side encryption, one-time access, file upload |

There is no v1.11; the release after v1.10 is v1.12.0. Version numbers follow the git tags and `package.json`.

---

## 2. What's next

**Version plan:** the envelope feature is the headline of **v2.0.0** (14 Dec 2026), earlier than the 25 Dec first planned, so the app is now on v2. Before that the version numbers followed the week count (v1.12 was week 12); from v2 they follow the features.

**v2.1.0** is picked from the open items below. In order of urgency:

### v2.0.0 (Dec 14, 2026): envelopes
- [x] Envelope Studio and the sealed envelope: recipient view, password dialog, unfolding letter, stamping on the sender's page (migration `0018_envelope.sql`)
- [x] Attachments as pages: paper clip and count, Back and Next, torn-up downloads, every page burns
- [x] Burn it now, with the lighter and the ash
- [x] Your own seal: traced in the browser, only the outline stored (migration `0019_user_seals.sql`: apply 0018, 0019 and 0020 to production **before** deploying the Worker)
- [x] Stage 3: a homepage highlight for the feature (a lazy, looping stamping animation and a button that opens the create page with an envelope chosen)
- [x] Stage 4: group messages and the `/api/v1` field, and the extension (envelope picker and festive look, extension 2.0.0: built and tested; the store uploads are still to do)
- [x] Upload extension 2.0.0 to the Chrome Web Store and Firefox Add-ons (`./extension/build.sh`): both stores serve 2.0.0 (Chrome published, Firefox listed)
- [x] A report link on a custom seal (migration `0020_seal_reports.sql`; three reporters switch it off)
- [x] Run the whole end-to-end suite on all five browsers before the release: all five passed (Chromium 740, Firefox 484, WebKit 481, Mobile Chrome 485 with one flaky ping timing test, Mobile Safari 481; the rest skipped as Chromium-only)

### v1.18.0 (Dec 8, 2026): security review, team invitations, festive season dates
- [x] A full security review of the code (Claude Security scan, a pen-test pass and an outside report) and a fix for every finding, each with a test; details are kept private until everyone has updated. See the Unreleased section of [CHANGELOG.md](CHANGELOG.md)
- [x] Team invitations: joining a team is by emailed link and the invitee accepts (migration `0017_team_invites.sql`: apply it to production **before** deploying the Worker)
- [x] Version in the footer and the console
- [x] Every item of the outside (BugHunter) report is closed, except two documented decisions: bcrypt stays at cost 10 (CPU on a Worker) and the analytics hosts stay in the CSP until the analytics IDs are known; and the old extension key in git history, which needs a check that the Web Store rejects it
- [ ] Follow-up scan of the 26 places the first scan flagged but could not look at (it hit a usage limit before following them up)
- [x] Run the whole end-to-end suite on all five browsers before the release: the same run as in v2.0.0 above
- [x] Turnstile: the `TURNSTILE_SECRET_KEY` secret is set and the human check is on in production (checked on 15 Dec 2026: `POST /api/app-token` answers `403 CHALLENGE_REQUIRED` with the site key); the site key and hostname list are in `backend/wrangler.toml`; see [SETUP.md](SETUP.md). Not checked: the widget solving in a real browser

### To finish the v1.15 rollout
- [ ] Ignore the remaining Snyk false positive in the Snyk app (Turnstile script without an integrity hash, which cannot be pinned)
- [x] Extension 1.15.1 is approved on the Chrome and Firefox stores (the Chrome key rotation is complete; keys live outside the repo)
- [x] Extension 1.17.2 (same features, version aligned with the web app, darker header colour) is live on the Chrome and Firefox stores (submitted and approved on Dec 1, 2026)
- [x] Cloudflare settings found by `npm run check:live-csp` are done (Browser Cache TTL, Rocket Loader, Web Analytics beacon, JavaScript Detections via `enable_js`); the live check passes (see [SETUP.md](SETUP.md))
- [x] Set the production secrets `APP_TOKEN_SECRET` and `TOTP_ENCRYPTION_KEY` and apply migrations `0013` and `0014` (checked on production: both secrets are set, and only migration `0021` is pending; repeat for any new environment)
- [x] Cloudflare Turnstile for the anonymous token endpoint: the real site key and the expected hostnames are set in `backend/wrangler.toml` (v1.18 branch); `verifyTurnstile` also checks the hostname siteverify reports. Still off until `wrangler secret put TURNSTILE_SECRET_KEY` runs against production (see [SETUP.md](SETUP.md)) — the one step left before the challenge actually turns on.

### Follow-ups from this release
- [ ] Optional off-account database backup (scheduled export, encrypted; either a GitHub Action or a Cloudflare scheduled Worker writing to R2). Shelved: Time Travel covers 30 days (see [docs/DISASTER_RECOVERY.md](docs/DISASTER_RECOVERY.md))
- [ ] Remaining SonarCloud items: `await` inside loops where order does not matter, role attributes that could be native elements (`<dialog>`, `<output>`), slow regular expressions, the duplicated crypto code between the web app and the extension
- [ ] Optional `light-dark()` tokens for more of the interface

### Launch checklist (still open)
- [ ] Set up custom domain
- [ ] Add analytics (GA4 / Clarity / Plausible; see [docs/ANALYTICS_SETUP.md](docs/ANALYTICS_SETUP.md))
- [ ] Product Hunt submission
- [ ] Social media accounts (Twitter/X, Reddit)
- [ ] Load testing

### Features not built yet (switched off or stubbed)
- [ ] Payments: there is no checkout flow, only the signature-verified Stripe webhook; plans change only through it. Set `STRIPE_WEBHOOK_SECRET` when billing goes live
- [ ] Slack message creator (`/slack/command`, `/slack/actions`): returns 501. The old version put plaintext and the password in the link, so it needs a redesign around client-side encryption
- [ ] Zapier message creator (`/zapier/create`): returns 501, same redesign needed
- [ ] Discord message creator (`/discord/create`): returns 501, same redesign needed

### Technical debt
- Festive seasons: Christmas (7 Dec to 10 Jan) and Independence Day (13 to 15 Aug) are rules in the code, every year, with no rows to add. Holi and Diwali are rows in `festival_seasons`: add the 2028 Holi and Diwali dates before their season (the 2027 ones are in; see `frontend/src/festive/README.md`)
- [ ] Snyk: replace the hard-coded test passwords in the end-to-end tests with random ones, and ignore the Turnstile false positive in the Snyk app

### Ideas (unscheduled)
- Native mobile apps (React Native?)
- Desktop app (Electron?)
- Self-hosted version for enterprises
- Open-source the entire stack
- IPFS-based storage option
- E2E encryption for group chats
- Voice/video messages
- **Holi and Diwali seasons (same method as the Christmas theme, parked):** turn `frontend/src/festive/` into a small list of seasons, each with its own dates and its own look loaded only in season (CSS only, no cost). Diwali: a diya (lamp) with a flickering flame on the logo, warm gold sparks rising (it suits a flame brand), a string of twinkling lights along the top of the header, a lamp-and-flame tab icon. Holi: soft puffs of colour powder (pink, yellow, green, blue, orange) drifting over the page at low opacity, a colour splash behind the logo, a multicolour tab icon. Both stay still with reduced motion, use few elements so older phones cope, ignore clicks, and carry no text, so nothing needs translating. Dates follow the lunar calendar, so they go in a small table per year, checked against a published panchang: 2027 is Holika Dahan on Sun 21 Mar and Holi (Dhuleti, the colour day) on Mon 22 Mar (some calendars say 23 Mar). The Holi season runs from one week before Holika Dahan until Dhuleti, so 14 Mar to 22 Mar 2027; the table needs the Holika Dahan date and the Dhuleti date for each year. and Diwali on Fri 29 Oct. The Diwali season runs from 15 days before Diwali until Labh Pancham, 5 days after (Wed 3 Nov 2027), so 14 Oct to 3 Nov 2027; the table needs only the Diwali date and the Labh Pancham date for each year. Christmas could become yearly with fixed month and day rules. Build after the envelope.
- **Season dates in the database (part of the Holi and Diwali build):** a table `festival_seasons` (season name from a fixed list in the code: christmas, holi, diwali; first day; last day; enabled; a note; updated-at; one row per occurrence, so several years can wait in it), seeded with Christmas 7 Dec 2026 to 10 Jan 2027, Holi 14 to 22 Mar 2027 and Diwali 14 Oct to 3 Nov 2027, with a rollback file as every migration has. A small read-only `GET /api/seasons` returns the rows around today; the Worker keeps the answer in memory for ten minutes (no database read per visit) and the browser asks at most once every 12 hours and keeps the answer, while the code keeps its own default dates so the site works with no request at all. The browser accepts only the three known season names and strict dates. Dates are changed with one SQL line in the D1 console or `wrangler d1 execute` (no write endpoint and no admin page, so no new attack surface), and `enabled` is an instant off switch. Cost: one tiny request per browser per 12 hours, nothing else. Apply the migration before the deploy, as for every migration.
- **Launch-week style page (parked for v1.19, week 19):** we liked the look of Supabase's launch week page, https://supabase.com/launch-week (reference only: nothing from Supabase goes into NoteBurner, not their artwork, logos, code or name, and we do not use their product) (screenshots are kept outside the repo, in `design-references/supabase-launch-week-16`). What it does: a nearly empty page with one big pixel-style monospace wordmark ("Launch Week 16"); behind it a single `<canvas>` draws a row of thin-outlined, rounded cards fanning and turning in 3D perspective across the screen; underneath, two short lines ("5 days of Supabase", "Starts 7th December, 2026") and one small pill button ("Claim your card"); a small round light/dark toggle sits bottom-left. Clicking a card pulls it out of the stack and shows it big (screenshot kept with the others): a personal ticket card with a bright cyan, tinted background, the person's name and ticket number as huge ghosted ASCII-style text, tech stickers in the corners (JS, TS, Python and similar), dashed orbit lines with small mono labels around a central star, and under it the handle (@name), "Launch Week 16 #ticket-number" and three buttons: "Post on X" (split button with a dropdown), "Flip" (turns the card over to its back, a 3D flip) and "Put back in stack". The back of the card ("Flip") is the same cyan with a large, spinning-looking wireframe globe in pink, magenta and white dots, with the product's bolt logo in dark teal in the middle and thin dotted orbit rings; the handle, ticket number and buttons stay the same under it. From the page's public JavaScript (the ticket creator itself needs a sign-in, so its screens were not seen): it is built with three.js (WebGL, physical materials with iridescence), and the creator is a ten-step wizard: pick a username, name, build, material (metal, stone, ceramic, plastic, glass and gel), colour, texture, print (finishes: matte, gloss, foil, holographic, glitter, glow), decorate (up to 12 stickers, 3 text lines of up to 40 characters, freehand strokes), review, share. Walking through it signed in, the steps are: material, colour options, engraving (most likely the bundle's "texture" step), print, decorate and a review tab. Their two public workers show how it is made (read for technique only, nothing copied): a "paint" worker with a catalogue of 27 materials in five families (11 metals such as chrome, brushed steel, copper and gold; 3 stones; 1 ceramic; 3 plastics; 9 transparent ones such as jelly, frosted glass, resin and ice), each one painted by code on an off-screen canvas into a colour map plus bump and roughness maps and then lit with real metalness and roughness values; and a "pattern" worker that draws seeded line, dot, hatch and stipple art (cartography, chromatic, dot grid, galaxy, petri, stacks, topo texture, wireframes) and compresses it to WebP in WebAssembly, all off the main thread. Because the patterns are seeded, a card can be saved as a few choices (material, colour, pattern, seed, text) and redrawn, not as an image. For an envelope that suggests paper materials (plain, kraft, parchment, linen) made from generated grain, possibly with SVG noise filters and no 3D at all for stage 1. The decorate step's markup (pasted by the user) shows the interface pattern: a floating toolbar over the card with "Shuffle the look" and a "Collector case" toggle; under the card a tab ("Stickers") that sits on top of an options tray with groups on the left and a sideways-scrolling grid of sticker tiles on the right; every tool is a real button with a pressed state and a name, drag-to-place is by pointer events, motion is switched off for reduced motion, and the colours are one ink colour mixed at 8% and 12% over the paper with CSS `color-mix`. Their sticker art (checked for the Languages tab; the other three tabs need a sign-in) is small flat vector files: 1 to 12 KB each, drawn in a 500 by 500 box, mostly 1 to 4 colours; a few use gradients and one has 39 colours. They are other companies' logos, so we would not copy them: NoteBurner stamps would be our own simple shapes (flame, key, lock, seal, stamp marks) at the same size and weight. The Frameworks tab (20 stickers: Next.js, TanStack, Vite, React, Vue, SvelteKit, Astro, Nuxt, Solid, Angular, React Router, Hono, Expo, Flutter, Android, Ionic, Laravel, Rails, Django, FastAPI) has the same kind of art: 0.7 to 4.6 KB each, 41 KB in total, always 500 units on the long side with the other side following the logo's shape, 16 of 20 with at most three colours. The tray lays tiles out in two rows (the grid width is set from the item count) and scrolls sideways. The Partners tab has 40 stickers (other companies' logos, with colour variants of the same sticker, for example four colours of one chat logo and five of one bot logo); the files total about 830 KB, 37 of 40 use at most three colours, but one variant is 246 KB, so a tray should cap the file size. A round "More stickers" arrow button sits over the right edge of the strip and scrolls it, and the faded edges only show on a side that has more to scroll to (two CSS values set by script from the scroll position). The Supabase tab has 23 stickers in two drawing styles, isometric (bolt, cube, key, ship, storage) and pixel art (globe, bug, disk, rocket, storage), plus four "Holo" versions of the same files. The holographic look is only CSS, no extra file: a rainbow conic gradient laid over the sticker and cut to its shape with a luminance mask, at 85% opacity. That trick would give NoteBurner a foil or holographic seal on our own stamps for almost nothing. The grid rule is the same on every tab: two rows, with the width set from the item count (for 23 items, 12 columns). The Print step has three sub-tabs, Pattern, Finish and Ink (the finish list from their code is matte, gloss, foil, holographic, glitter and glow; the ink is one hex colour). Pattern offers 16 choices: "No print" (shown as a checkerboard) plus 15 generated art styles such as chromatic regions, petri, helix, globes, dotted and squared grids, cartography, topographic and solar system, each shown as a small preview picture while the real pattern is drawn by the pattern worker. The chosen one has an outline and a small badge icon, so the selection is not shown by colour alone. The same buttons re-lay themselves as round swatches in a row, as wide tiles, or as a vertical list with names, depending on a data attribute on the tray (Tailwind v4 `in-data-*` variants, which our frontend can use too), and the tray's height animates to fit each tab (66 px here, 150 px for Decorate). The Engraving step is the logo on the back of the card: a two-way toggle for the texture style, Embossed (raised) or Debossed (pressed in), then one part, "Logo", whose tab shows a tiny thumbnail of the chosen logo; the options are a 2 by 3 set of six logo versions, solid or outline in three drawing styles (mark, isometric, pixel), previewed in grey tiles and laid out with the same adaptive tiles, wrap or rail layout. The Material step's markup we were given was only the card frame with the shuffle button; its options (27 materials) are not in it, and since the layout has a vertical list mode they are probably in a side panel, to be pasted if we want them. The main page markup (seen signed in, where the button reads "Finish your card") shows how they keep a canvas-drawn page accessible: the big title is painted in WebGL (three.js r180, one full-screen fixed canvas that is hidden from screen readers and ignores the pointer), while a real but visually hidden `h1` carries the same text; the button has `aria-busy` and sits next to an empty visually hidden `role="status"` element that announces the result of its action; the page is a full-height grid sized in `dvh` (so mobile address bars do not cut it); and the light/dark toggle is a pressed-state button that sits top right on narrow screens and bottom left on wide ones. The same pattern fits our stamping moment: decoration hidden from assistive technology, the real state in a status element, and the create button marked busy while it runs. Inspiration only: we would draw our own artwork. **Envelope for the secret message (decided: build starts 14 Dec 2026, nothing before):** the recipient would see a designed envelope; a click opens it, asks for the password, and the note then unfolds with the text. The recipient page (`ViewMessage.jsx`) already has a first screen before the password form (a lock icon and an unlock button, `showPreview`), so the envelope would replace that screen and the password step stays as it is; the server and the crypto do not change. The envelope carries a wax seal (reference photo kept outside the repo in `design-references/envelope-wax-seal-reference.png`: a gold seal with a pearly metallic sheen, an irregular hand-poured edge, a raised rim and an embossed leaf design, on speckled textured paper). The seal can come in several colours and several designs, chosen by the sender; opening the envelope means breaking the seal first, then the flap lifts. The envelope is an optional extra, not a replacement: the simple create flow stays the default, and a sender who adds an envelope sees it being stamped in 3D when they press create (reference photo `design-references/envelope-stamping-reference.png`: a kraft paper envelope, a red wax seal with a ring of text around a flower, and a brass stamp with a wooden handle beside it). The plan for that moment: the stamp comes down onto the seal, the wax spreads and the design presses in, the stamp lifts; it is decoration only, so the link and the password are on screen straight away and can be copied during it, a live region says "Envelope sealed", and with reduced motion it jumps to the final picture. The sender's choices (paper, seal colour, seal design, engraving) are stored as plain ids, validated against a fixed list on the server, because the recipient must see the envelope before entering the password, so they cannot sit inside the encrypted message. Cost rule (we are on Cloudflare's free plans, so stay inside the free limits): everything the envelope needs is drawn in CSS and SVG inside the existing frontend bundle, with no images in R2 and no 3D library; the recipient page gets the sender's choices in the response it already requests (`/meta`), so an envelope adds no request; creating one adds a column to the existing insert, not an extra write; and no paid add-ons (Images, Workers AI, Stream). Check the bundle size and the Worker and D1 request counts before and after. Homepage highlight (build with the feature, not before): a "New" section below the first screen with a small looping CSS animation of an envelope being sealed, a short line of text and a button that opens the create page with the envelope option already chosen. It must not slow the first paint: the animation starts only when the section scrolls into view, it is hidden from assistive technology while the text stays real, it stands still with reduced motion, it has text in all six languages, and the existing homepage accessibility scans cover it in both themes. It also gives the release its announcement for the changelog and the marketing plan. Plan: stage 1 is the recipient's envelope (CSS or SVG, a real button for keyboard and screen readers, no motion when the visitor asks for reduced motion, text in all six languages); stage 2 is the sender's customizer (material, colour, engraving, print, decorate, review), which needs a database migration to store the choices. Both sides are samples: for NoteBurner the front and back would be redesigned for our own data and brand. A headless render of the page showed only blank card outlines and a click did nothing, so the card contents and the flip need a signed-in ticket from "Claim your card". Light theme is warm off-white with near-black lines, dark theme is near-black with white lines; the interface text is Geist. Still to decide: what it would be for NoteBurner (a release or changelog page, for instance) before building anything.

---

## 3. Marketing plan (runs in parallel with features)

| When | Goal | Actions |
|---|---|---|
| Month 1 — Product Hunt | 300+ upvotes, #1 Product of the Day | Hunter outreach 2 weeks prior; build 100+ supporter email list; launch Tue–Thu; reply to every comment within 1 hour |
| Month 2 — Reddit / HN | HN front page, 1000+ Reddit upvotes | "Show HN" post; r/privacy, r/opensource, r/selfhosted; technical blog write-up; no spam |
| Month 3 — Press | TechCrunch, The Verge, Ars Technica | Exclusive pitches ("indie dev challenges Signal"); privacy advocates; YouTube reviewers |
| Month 4+ — SEO & content | 10k organic visits/month | Guides and tutorials, guest posts, podcasts |

## 4. Success metrics

*Months are counted from the public launch (not yet done), not from the v1.0 commit date.*

| Milestone | Messages | Daily users | GitHub stars | Other |
|---|---|---|---|---|
| Month 1 | 1,000 | 100 | 50+ | Product Hunt top 5 |
| Months 1–3 | 10,000 | 1,000 | 500+ | Press in 3+ outlets; viral coefficient > 0.5 |
| Months 4–6 | 100,000 | 10,000 | 2,000+ | 100+ premium subscribers ($500 MRR); viral coefficient > 1.0 |

---

## 5. Development guidelines

### Branches
`feature/<name>` · `bugfix/<description>` · `hotfix/<fix>` · `release/v<version>`

### Releases
1. Work on a branch from `main`; every change keeps the unit tests, the production-build CSP checks and the Playwright suites green.
2. Bump the version once with `npm version <x.y.z> --workspaces --include-workspace-root --no-git-tag-version`, and the two extension manifests to match; add the `CHANGELOG.md` entry. `npm run test:release` fails if the versions, the changelog, the README or this file disagree.
3. Apply new migrations, set any new secrets, deploy the backend, then the frontend; run `npm run check:live-csp` against the live site.
4. Publish the browser extension builds (`./extension/build.sh`).

### Testing
Unit tests for new functions · API and browser tests for every critical flow · the axe accessibility scan in light and dark mode for new pages (see [docs/E2E_TESTING.md](docs/E2E_TESTING.md)).

### Review checklist
- [ ] Linting passes (no warnings)
- [ ] Tests pass
- [ ] Performance impact assessed
- [ ] Security review completed
- [ ] Documentation updated
- [ ] CHANGELOG entry added and `npm run test:release` passes

## 6. Contributing

Solo project for now, open to collaboration in Q2:
1. Check the latest feature branch
2. Open an issue to discuss your idea
3. Fork and PR with tests
4. Follow the code style guidelines

---

**Last updated**: Dec 28, 2026 · **Current version**: v2.0.1 · **Next release**: v2.1.0
