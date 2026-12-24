# The envelope: design

Status: **design final (10 Dec 2026). Stages 1, 2, 2b, 2c, 3 and 4 built on 14 and 15 Dec 2026** (branch `envelope-v2-stage1`; see "Build status" at the end). The browser extension (the optional part of stage 4) is built too, as extension 2.0.0, but not yet uploaded to the stores. The final build of the designer, **Envelope Studio**, is a single-file prototype (pure CSS, inline SVG and one inline script, no downloads) kept outside the repository in `design-references/envelope-studio/index.html`. **Where this document and that file disagree, the file wins.** The older `envelope-prototype/` is superseded. The section "Final build (10 Dec 2026)" below is the current spec; older sections are kept for the reasoning and are corrected where they conflict.

## What it is

An optional way to send a message. Instead of a plain link, the sender "seals an envelope": they pick paper, a pattern, a seal design and a letter typeface, and watch a stamp press the red wax seal. The recipient receives a **sealed envelope**: they break the seal, enter the password, the flap opens and the note unfolds with the message. The simple create flow stays the default; the envelope is an extra.

It is the same security model underneath. The message is still encrypted in the browser, still opens once, still burns. The envelope only changes how the screen looks around that.

## The two sides

**Sender (create page).** A collapsed section "Make it an envelope" (off by default). Open, it links to Envelope Studio at `/studio/` (see the final build below), which shows the choices (paper, pattern, seal design or the sender's own seal, typeface) with a live preview and hands back a design code. Pressing the normal create button then plays the **stamping**, about 3.6 s and skippable, and shows the link as today:

1. wax drips onto the envelope and pools;
2. a gloved hand brings the stamp in from the side and hovers over the wax;
3. it presses (the wax squeezes out around the brass base, the envelope gives a small thump), twists slightly, and lifts away;
4. the pressed, embossed seal is left.

**Recipient (view page).** If the message has an envelope, the recipient sees the sealed envelope instead of the current "unlock" screen. The seal is a real button ("Break the seal"). Clicking it opens the existing password dialog. A right password: the seal wobbles and cracks in two and the halves fall away; the flap hinges open (shaded as it turns); the folded letter slides out; it floats forward, unfolds in thirds, and the envelope settles back behind it (about 3.7 s in all). A wrong password: the dialog shows the existing "n attempts left" message; the envelope stays sealed. Messages without an envelope keep today's screen.

## Choices (stored as plain ids)

Superseded by the allow-lists in "Final build (10 Dec 2026)" below. Wax is always red and is not a choice.

## Burning it by hand

When a message was sent with an envelope, the opened letter has a **"Burn it now"** button (a real button, keyboard reachable, focus moves to it when the letter is open). Pressing it plays the burn: a lighter comes in from the side and lights the bottom edge of the letter, a jagged glowing char line climbs the page, embers drift up, grey flakes of ash fall and settle into a visible pile in front of the envelope, which keeps growing until the letter is gone; the status line below the pile then says it is gone and the link no longer works. The same in the light and dark theme.

- It calls the **existing burn** (`DELETE /api/messages/:id` with the proof the page already holds), sent when the flame starts, so closing the tab mid-animation still burns the message. No new endpoint.
- For a one-view message the server has already marked it read; the button then simply makes the destruction visible and immediate. For a message with views left (or a group link) it destroys it for everyone at once.
- With `prefers-reduced-motion` there is no animation: the button burns and the final "burned" state appears.
- It appears only for envelope messages. Plain messages keep today's screen.

## Attachments

If the message has files:

- **On the outside (before the password):** a paper clip and a tag, "3 attachments", sit on the closed envelope. This is the only attachment fact shown before the password: **the count**. `GET /api/messages/:id/meta` returns it (`attachments: n`, derived from the file list the server already holds; no new request and no extra write). File names and sizes are never shown before the password.
- **On the inside:** the letter becomes a **stack of pages**: page 1 is the message, then one page per file with a file icon, its name, type and size, and a Download button (the existing download, with the same password proof). Pages sit stacked behind the letter; "Back" and "Next" controls turn them like a book: the turned page swings over, stays resting on the **left** (its blank back showing) and the spread re-centres, with a live "Page 2 of 4" label.
- **Burning burns every page.** On Burn, turned pages swing back, the pager hides and the whole bundle is fanned out (each page slightly tilted) so every page is seen burning together; the fire line is wider than the stack so no page escapes it. Afterwards no page and no "attachments" tag remains.
- Without files nothing changes: one page, no clip.

Open point: file names and sizes are currently kept by the server as plain text next to each stored file. To show them on the pages we should move them **into the encrypted message body** (the browser encrypts them with the text), which is also a privacy gain; the pages would read them from there.

## Your own seal (upload)

Besides the built-in designs, a **logged-in user** can use **one custom seal** of their own.

- **Rules:** a verified email and a login are needed to upload. **One custom seal per account.** A sender picks either a built-in design or their own seal for a given envelope; the upload is not a message attachment and is not stored as an image.
- **Conversion (in the browser, before anything is sent):** the picture (PNG, JPG, WebP, or SVG; at most 1 MB) is drawn to a 256 by 256 canvas, turned into a one-colour shape (alpha, or a brightness threshold the user can adjust in a live preview), traced into outlines and simplified. The result is a single **path** in a 100 by 100 box.
- **What we store (the format I chose):** only that path data, as text, in a small new table `user_seals` (`id` random, `user_id` unique, `path_d` at most 8 KB, `created_at`). **Never the uploaded file and never raw SVG markup.** The path is rendered by our own SVG template as the embossed mark, exactly like the built-in glyphs, so an upload can never carry a script, a link, an image or a style.
- **The server re-checks it:** the string must match a strict path grammar (move, line, curve, close commands and numbers only), at most 8 KB and 600 commands, all coordinates within the box. Anything else is a `400`.
- **How a message points at it:** the envelope value is `custom:<seal id>` (a random id, not the user id). `/meta` returns the path for that id with the other envelope facts (one extra small read, only for custom seals). If the owner later deletes their seal, such messages fall back to the flame seal.
- **Replacing and deleting:** the user can delete their seal and upload another; there is never more than one stored.
- **Abuse:** a monochrome 256 px trace cannot carry a photograph or text of any size, and the account is verified and rate limited (3 uploads a day). A report link on the seal is built (see Build status).
- **Cost:** a few KB of text in D1. No R2, no new request on the recipient's side beyond `/meta`.

## Data and API

- **One new nullable column**, `messages.envelope` (migration `0018`, with a rollback file): a short text, the design code described in "Final build" below (for example `kraft.linen.flame.classic` or `custom-c9a27a.holo.initial-M.slab`). The custom seals live in their own small table, `user_seals`, added with stage 2c as migration `0019` (0018 is the column only, so stage 1 ships without it). No default, so every existing and every plain message is untouched.
- **Validated on the server against the allow-lists above**, never trusted as free text: wrong ids are a `400`. Maximum 64 characters.
- **Not inside the encrypted message.** The recipient sees the envelope *before* typing the password, so the choices are plain ids. They say nothing about the content.
- `POST /api/messages` (and `/api/v1/messages`) accept an optional `envelope` field. `GET /api/messages/:id/meta` returns it, together with the attachment count and, for a custom seal, its path (it already returns the other pre-password facts, so no new request). New endpoints, all for the logged-in owner: `POST /api/seals` (upload the traced path), `GET /api/seals/mine`, `DELETE /api/seals/mine`. Group messages carry the same envelope on every link (second stage).
- No extra D1 write: it is one more column in the insert that already happens.

## Cost and performance rule (we are on Cloudflare free plans)

- CSS and inline SVG only, inside the existing bundle. No images, nothing in R2, no new requests, no paid add-ons.
- The envelope code is a **lazy chunk**: someone who never opens an envelope downloads none of it. The 6 KB gzipped budget set before the build is **still exceeded** after the bundle was split (measured, see "Build status": about 9.3 KB for the first view): burn, ash, stamping and Studio were added to the scope. Compare bundle size and request counts before and after each later stage.
- Animation uses `transform` and `opacity` only (no layout work), so it stays smooth on phones.

## Accessibility

- The picture is decoration (`aria-hidden`); the interactive parts are real controls: the seal is a `<button>` with the label "Break the seal to open the envelope", the picker is radio groups with visible focus, the password step is the existing native `<dialog>`.
- A polite live region says what is happening ("The seal is broken. Your message is open.").
- `prefers-reduced-motion`: no animation at all. The same states appear instantly (sealed, then open), and the seal does not pulse.
- Contrast and focus rings pass the same axe scan as every other page, in both colour schemes.
- Touch targets at least 44 px; the whole scene scales down to a 320 px screen.

## Languages

About a dozen short strings (button, hints, picker labels, status messages) in all six languages, covered by the existing key-parity test.

## Security notes

- No change to what the server stores about the message or to any limit, attempt count or burn rule. The envelope screen calls the same unlock path as today.
- A message that is expired, already read, country-blocked or needs 2FA shows its existing state; the envelope never reveals anything the current screen does not.
- The "initial" seal takes one letter, validated as `A-Z`; it is rendered as text in an SVG, never as markup.
- Costs nothing in abuse terms: the extra input is a short allow-listed id.

## Stages

1. **Stage 1: recipient and picker.** Migration, validation, `/meta` field, the envelope scene on the view page, the picker on the create page, six languages, tests (unit for the validator, e2e for create and open with reduced motion, axe in both schemes, a phone size). Ships as one release.
2. **Stage 2: the stamp and the burn.** The stamping on create (with a skip button), and the "Burn it now" button with the lighter animation.
2b. **Stage 2b: attachments.** The paper clip and count on the envelope and the page stack inside (with the file names moved into the encrypted body).
2c. **Stage 2c: your own seal.** The upload, trace and storage described above.
3. **Stage 3: homepage highlight** for the feature (a small card showing the sealed envelope).
4. **Stage 4: reach.** Group messages, the programmatic API field, then (optionally) the extension.
5. **Later:** seasonal seals (Diwali diya, Holi colours, Christmas snowflake).

## Test plan

- Unit: the allow-list validator (valid, unknown id, too long, wrong letter, non-string).
- API e2e: create with and without an envelope, `/meta` returns it, a bad value is refused, old messages return `null`.
- UI e2e: pick a design and create; with files (the count tag, the page turns, a download); the burn button; the custom seal (upload, trace preview, one per account, delete); open as the recipient (wrong password stays sealed, right password opens); reduced motion shows the final states with no waiting; keyboard-only path; axe scan of the sealed and open states in light and dark; mobile viewport.
- Animations are driven by CSS classes, so e2e runs with reduced motion on and does not wait for them.

## Decisions needed before building

All settled by the 9 Dec decisions below and the final build (10 Dec): custom seal replace allowed with a verified login and no paid plan; the envelope is the v2.0 headline; seal set is flame, lock, key, flower, star, initial plus the user's own; the picker lives in Envelope Studio; the prototype look (kraft paper, stage following the app theme) is kept. **Still open:** whether the homepage highlight (Stage 3) ships in the same release (proposed: after).

## Decisions of 9 Dec 2026 (override anything above that disagrees)

- **Headline.** The envelope is the headline feature of v2.0. It stays optional; the plain create flow remains the default.
- **Custom seal.** Needs a verified login, not a paid plan. One seal per user at a time: the user can delete it and upload another (replace). Only the traced path is stored (`user_seals`, <= 8 KB), never the picture.
- **Seal designs.** Flame, lock, key, flower, star, initial, plus the user's own. Wax is always red; there is no wax colour choice, so the wax-colour column is dropped from the data model.
- **Paper.** Many paper colours and patterns (plain, linen, dots, stripes, sheen, holo), stored as plain ids, validated server-side.
- **Letter typeface.** Six system-font choices (classic, typewriter, handwritten, modern, elegant, bold slab), stored as an id. Nothing is downloaded.
- **Stage theme.** The stage follows NoteBurner's own theme: system, light or dark.
- **Designer app.** The designer is a separate front-end app ("Envelope Studio", in the style of Supabase launch-week: a hero fan of envelopes, then a step tray: Paper, Pattern, Seal, Letter, Files). It shares the scene code with the recipient view and hands the chosen ids to the create page. Deployment shape (separate Pages project or workspace package) is still open.
- Working prototype: `design-references/envelope-studio/index.html`.
- **Paper colours (added 9 Dec).** About 28 named colours plus a custom colour chosen on an RGB gamut wheel (hue and saturation on the wheel, brightness slider, hex box). A custom colour is stored as a validated `#rrggbb` string next to the paper id; patterns grew to 17 in the final build.

## Prototype notes (9 Dec 2026)

Behaviours verified in the browser prototype (`design-references/envelope-studio/index.html`, light and dark): stamp comes down and presses the seal; seal breaks, letter slides out and unfolds; the designer shows the letter beside the envelope in the chosen typeface (the sample is not repeated in the Letter tab); turned pages rest on the left; Burn takes every page; ash falls and builds a pile; the broken seal and animated layers never block the Back/Next buttons (they ignore pointer events once spent).

Build notes: the custom colour picker is a canvas hue/saturation wheel with a brightness slider and a hex box (3 or 6 digits, validated); the wheel is pointer-only, so the hex box is the keyboard route. Handwritten falls back to the first installed script font and then to a generic cursive; bundling one font would be a download, so it would need an exception to the system-fonts rule.

## Decisions of 9 Dec 2026, part 2

- **File names:** the browser also puts each file's name (and type and size) **inside the encrypted letter body**, and the attachment pages read them from there. The names and sizes the server already keeps as plain text stay as they are for now (user's call). Note for later: while the plain copy stays, the privacy gain of the encrypted copy is not realised; revisit if we want to drop the plain copy.
- **Colour picker:** the picker stays where the prototype puts it (the Paper tab, with the Custom swatch opening the gamut modal).
- **Studio deployment (final):** Studio is its own app in its own folder (`studio/`, its own build) but is published **under the main domain at `/studio/`, in the same Pages project**. Reasons: the login is a session token the browser keeps for the main site's address, not a cookie, so a separate subdomain could not see it; keeping one address means Studio is already logged in for the seal upload, replace and delete, with **no CORS change, no second sign-in and no token passed in a URL**. The scene code (envelope, seal, burn, pages) lives in a shared folder both apps import (no publishing). The main bundle stays small because Studio loads only when opened. The hand-off to the create page is a plain design code (ids and the `#rrggbb`), so no new server request. A subdomain was considered and rejected for the reasons above.
- **Build start:** 14 Dec 2026, not before. Until then only design and the prototype change.

## Download shredding (9 Dec 2026)

Backend (checked in `backend/src/routes/media.js`): the file is only deleted from R2 after the message has been burned and the reader confirms the download (`DELETE /api/media/:fileId`, allowed only for files of a burned message, which are listed in `media_cleanup`); otherwise the burn's cleanup removes it after a grace period. So "downloaded means gone" already holds on the server.

On screen: pressing **Download** on an attachment page tears that page into 10 vertical strips. They separate, fall and settle as a heap across the bottom of the envelope, and stay there. The torn page leaves the stack for good: the next page comes forward, the page count drops ("Page 2 of 3" becomes the next remaining page), and Back never brings it back. If it was the last page, the one before swings back into view. Pressing **Burn it now** sets the strips alight with the letter (they glow, char and fade as ash). Reduced motion: the strips appear in the heap without the fall. Pure CSS and Web Animations in the browser; no new request.

Implementation note: only the page in view takes clicks (the stacked pages and their containers ignore the pointer), because in a 3D stack the browser otherwise hands the click to the transparent container in front of a page.

## Final build (10 Dec 2026)

The current spec, taken from `design-references/envelope-studio/index.html`. Stage 1 (validator, migration 0018, `/meta`) is written from these lists.

### Allow-lists (server validates each id; anything else is a `400`)

- **Paper (28 named + custom):** kraft, cream, blush, sky, mint, lilac, sun, aqua, midnight, charcoal, white, ivory, peach, coral, rose, iris, teal, sage, forest, olive, gold, rust, wine, navy, slate, stone, denim, plum; plus `custom`, which carries a `#rrggbb` (3-digit hex is expanded to 6; the custom colour is chosen on the canvas hue/saturation wheel with a brightness slider or typed in the hex box).
- **Pattern (17):** plain, linen, dots, stripes, sheen, holo, grid, diagonal, checks, waves, scales, stars, hearts, plaid, aurora, sunset, foil. The id `hearts` is shown to users as "Dotted rows"; keep storing `hearts`.
- **Seal design:** flame, lock, key, flower, star, initial (one letter A to Z, rendered as SVG text), and `custom` (the user's own traced seal). Wax is always red.
- **Letter typeface (6, system fonts only):** classic, typewriter, handwritten, modern, elegant, slab.
- **Defaults** in the build: kraft, linen, flame, classic.

### Design code (the hand-off and the stored value)

One dot-separated string: `paper.pattern.seal.typeface`.

- A custom paper colour is written `custom-rrggbb` (six lowercase hex digits, no `#`), for example `custom-c9a27a.holo.flame.classic`.
- The initial seal is written `initial-M` (one letter A to Z).
- A user's own seal is written `seal-<id>` (the random `user_seals` id).
- At most 64 characters. Studio hands it to the create page as plain text (no new request); the same string is stored in `messages.envelope` and returned by `/meta`.

### What the build shows (verified in the browser, light and dark)

- Stamp comes down, presses the red wax seal and lifts away; the seal is a real "Break the wax seal" button on the recipient side, with a password dialog (native `<dialog>`).
- Seal cracks, flap opens, the letter slides out and unfolds in thirds; the designer shows the letter beside the envelope in the chosen typeface.
- Attachments: paper clip and count outside; inside, a stack of pages turned with Back and Next, turned pages resting on the left.
- Download tears the page into 10 strips that fall into a heap; the page leaves the stack for good.
- **Burn it now:** a lighter lights the letter, a char line climbs, embers rise, ash falls and builds a pile, and every page and strip burns with it.
- Custom seal: upload, adjustable threshold preview, trace to a single path, delete and replace.
- Spent or animated layers ignore the pointer, so they never block the Back and Next buttons.
- The stage follows the theme (System, Light, Dark); the choice is kept in the browser's `localStorage` key `nb-studio-scheme` (falls back silently in private mode). `prefers-reduced-motion` shows the final states with no animation.
- No external requests: everything is inline in one file; the real build uses the same techniques and no new downloads.

## Build status (14 Dec 2026)

Built on branch `envelope-v2-stage1`. Stage 1 (recipient, picker, backend, six languages, tests), stage 2 (stamping on create, Burn it now) stage 2b (attachments: clip, page stack, shredding) stage 2c (your own seal: trace, `user_seals`, migration 0019) and stage 3 (home page highlight) are done. Not started: 4 reach (groups, `/api/v1`, extension). The build differs from the plan above in these ways:

- **Studio is a second page of the same Vite build**, not a separate package: `frontend/studio/` (its own `index.html`, React app and CSS) is a second Rollup input, so `vite build` writes `dist/studio/index.html` next to the app and one `wrangler pages deploy dist` publishes both at `/studio/`. It still loads only when opened, shares the scene code in `frontend/src/envelope/` and needs no CORS change, second sign-in or token in a URL.
- **The hand-off is browser storage, not the address.** Studio opens in its own tab (`window.open` with a fixed tab name). "Use this envelope" writes the design code to `localStorage` (`nb-envelope-design`, with a time stamp) and tries to close its tab; the create page takes it once (on load and on the `storage` event) and removes it. A code older than 30 minutes, or not valid, is ignored. "Change the design" opens Studio with the code after `#`, which never reaches a server. Studio itself writes no key of its own: it follows NoteBurner's theme (System, Light, Dark, key `color-scheme`) and language.
- **The letter shows an excerpt.** A real message can be any length, so the unfolding letter shows the first 150 characters (whitespace flattened) and the whole message is shown below it in the normal readable card once the letter has unfolded.
- **Burn it now** calls the existing `DELETE /api/messages/:id` with the proof the page already holds. After it the readable text and the file list leave the page. Files are still removed by the server's existing cleanup. Every page of the stack burns with the letter (stage 2b).
- **Migration 0018 is the column only.** `user_seals` is migration 0019 (stage 2c).
- **Attachments (stage 2b).** Before the password the closed envelope shows a paper clip and "N attachments"; `/meta` returns `attachments` (the count from the stored file list) **only for an envelope message** (0 otherwise), and never a name. Inside, the letter becomes a stack: page 1 is the letter, then one page per file, turned with Back and Next (a pager under the picture, a real `nav` with a live "Page 2 of 4"; the turned pages rest on the left). Pressing Download, on the page or in the file list below it, runs the existing download and then tears that page into ten strips that drop into a heap; the page leaves the stack for good and the count drops. Burn it now first swings every turned page back, then burns the whole stack and the strips.
- **File names live inside the encrypted letter.** For an envelope with files the browser encrypts `{"nbLetter":1,"text":…,"files":[{n,t,s}]}` instead of the bare text (`frontend/src/envelope/letter.js`); only an envelope page unpacks it, so a plain message is byte for byte what it was. Names are matched to the stored files by position (uploads are sequential). If the counts differ (an upload failed half way) the names are dropped and the files show as "File N". The server still keeps its own plain copy of each name next to the file, as decided on 9 Dec; this change does not remove it.
- **The buttons drawn on the sheets are for the mouse.** The scene stays `aria-hidden`, so those buttons are `tabindex=-1`; the file list under the picture and the Back/Next pager are the keyboard and screen reader route, and both reach the same download code. Axe flagged the first pager (the `aria-label` hid the visible text), so the buttons are labelled by their visible "Back" and "Next".
- **Group messages and `/api/v1` take an envelope (stage 4).** One shared check (`backend/src/utils/envelopeCheck.js`) is used by the public endpoint, `POST /api/messages/group` and `POST /api/v1/messages`: the design must be on the allow-lists (`400 INVALID_ENVELOPE`) and a seal of your own must belong to the asker (a signed-in sender, or the API key's owner; otherwise `403 SEAL_NOT_YOURS`). A group stores the same code on every link, so each recipient sees the same envelope before the password; `GET /api/v1/messages/:id` returns it; the OpenAPI document describes the field. On the create page the envelope option now stays when "Send to a group" is on and the sender sees the stamping above the links. Group messages have no attachments, so no page stack.
- **Studio's Files tab (attachments preview).** Choose 0 to 3 sample files (a PDF, a photo and a spreadsheet, fixed names, never sent) to see the paper clip and count on the sealed envelope and one page per file on the opened one, with the same Back and Next pager, Download tearing a page into strips, and Burn it now taking every page, in the design view and in "Preview as recipient". It is a preview only: the hand-off to the create page still carries just the design code. The Seal tab has the six built-in designs and, for a signed-in user, their own.

- **Your own seal (stage 2c).** Migration 0019 adds `user_seals` (`id` = nanoid(16), `user_id` unique with `ON DELETE CASCADE`, `path_d`, `created_at`). `GET /api/seals/mine`, `POST /api/seals { pathD }` (login and a confirmed email; 3 saves a day per account; saving replaces the old seal and gives a new id) and `DELETE /api/seals/mine`. Deleting the account deletes the seal. The server accepts only absolute `M L Q C Z` commands with at most two decimals, coordinates 0 to 100, at most 600 commands and 8,192 characters (`backend/src/utils/sealPath.js`; the browser has a copy and a test keeps them equal). The envelope code is `…seal-<16 character id>…`. A message with one is accepted only when the sender is signed in as the owner (the create page sends the login header for that case only; otherwise `403 SEAL_NOT_YOURS`). `/meta` returns `sealPath` for it; if the seal was deleted or replaced, `/meta` returns the code with the **flame** and no path, so old messages never break.
- **The trace happens in the browser** (`frontend/src/envelope/trace.js`, pure and unit tested): the picture (PNG, JPG, WebP or SVG up to 1 MB) is drawn through an `<img>` to a 256 px canvas (so an SVG cannot run anything), turned into a mask (see-through pixels if the picture has any, otherwise darker than an adjustable cut-off, with a swap switch), the pixel boundaries are followed into closed loops (holes stay holes, drawn with even-odd fill), specks are dropped, and each loop is simplified (Douglas-Peucker, coarser until it fits the limits) and scaled to fill a 52 unit square at the centre of the seal. The unit test draws the result back and compares it with the original shape, including an arrow that is not symmetric, so a mirrored or shifted trace fails. The picture is never uploaded.
- **Studio's "Your own seal" panel** sits under the Seal choices: signed out it links to the sign-in page (a new tab) and looks again when the tab comes back into view; signed in it takes a picture, shows the outline in a wax disc with the cut-off slider and the swap switch, then Save (chosen at once), Replace or Delete. The sender's success page gets the outline from the sender's own account (the code carries only the id); a recipient gets it from `/meta`.
- **The create form shows the chosen envelope.** The "Make it an envelope" box used to show a small colour square with empty space beside it; it now shows the envelope itself on the right (below the text on a phone): the real sealed scene with the chosen paper, pattern and seal (your own seal too, looked up from the sender's account), scaled down, still, and hidden from assistive technology (the text beside it names the design). It is a lazy chunk (`EnvelopePreview.jsx`), fetched only once an envelope is chosen; the box has a fixed size, so the page does not jump while it loads. Tests check the paper and seal, the layout on wide and narrow screens, that nothing is fetched without an envelope, and that Remove takes it away.
- **Reporting a seal.** A recipient whose envelope carries someone's own seal sees "Report this seal" (a lazy chunk, only for such messages): a dialog with an optional reason (at most 200 characters). `POST /api/seals/report { sealId, reason? }` is open to anyone, limited to 5 a minute per address, and keeps only a keyed hash of the reporter's address (`ipFingerprint`), so one person counts once. Migration `0020` adds `seal_reports` (`UNIQUE (seal_id, reporter)`) and `user_seals.hidden`. At **3 different reporters** the seal is switched off: `/meta` shows the flame for it, a new message with it is refused (`403 SEAL_HIDDEN`), and Studio tells the owner (`GET /api/seals/mine` returns `hidden`) so they can delete it and upload another (a new seal starts with no reports; 3 saves a day still apply). The answer never says how many reports there are. There is no admin screen: the reasons are in the table, read with SQL.
- **A bug found while building the report dialog (fixed):** a global CSS rule meant for the app's non-modal dialogs also matched dialogs opened with `showModal()`, which put the envelope's password dialog in the top-left corner since stage 1. The rule now applies to non-modal dialogs only, and modals are centred (`dialog:modal { margin: auto }`); e2e checks assert the password and report dialogs sit in the middle.
- **The browser extension (extension 2.0.0).** The popup has a "Send in an envelope" switch with lists for the paper (28), pattern (17), seal (the five built-in ones) and typeface (6), a small live preview of the paper and wax, and a link to Envelope Studio for the rest (a letter on the seal, your own colour, your own seal). The choice is kept in `chrome.storage.sync`; the code is sent as the `envelope` field, and the result view says "Sent in an envelope". The lists live in `extension/envelope.js`; a test keeps them equal to the server's and the site's colours, and checks that all 14,280 combinations the popup can make are accepted by the server. The extension also gets the **festive look** (see `frontend/src/festive/README.md`): `extension/festive.js` has the same season rules and default dates as the site (a test keeps them equal), asks `GET /api/seasons` at most every 12 hours and remembers the answer, puts a Santa hat on the popup's logo and snow in the popup (`festive.css`, loaded only in a season, off for reduced motion), and draws the hat onto the **toolbar icon** at run time (no extra picture) when the popup opens and at browser start. No new permission is needed. When the site asks for a human check (Turnstile), which the popup cannot solve (this is the case in production), the extension opens `noteburner.work/create#envelope=<design code>` and puts the text in that tab's session storage; the create page reads both (the design only if `parseCode` knows it), offers the envelope and strips the address; the password is never carried. The page still accepts `#text=`, which extension 2.0.0 uses. Extension 2.0.0 matches the web app's version; uploading it to the Chrome and Firefox stores is done separately (`./extension/build.sh`, then the store dashboards).
- **Studio's Initial seal button** is drawn like the other seals' buttons (a small red letter that follows the letter typed) and its letter box sits right beside it as one unit, instead of a black letter and a field at the bottom of the panel.
- **Not done:** an admin screen for reports. A seal can be used on the create page only while signed in.

- **Home page highlight (stage 3).** `frontend/src/components/home/EnvelopeSection.jsx`, between the first screen and the features: a "New" badge, a heading, three sentences and a "Make an envelope" button, with the stamping envelope beside it. The picture is a lazy chunk (`HomeEnvelope.jsx`) fetched only when the section is within 120 px of the screen (the first screen downloads nothing of it; a test checks the requests), the box reserves its height so nothing shifts, the stamping repeats every 6.5 seconds only while the section is on screen, and with reduced motion it shows the finished seal and never animates. The picture is `aria-hidden`; the text beside it is the real content. The button leaves the default design in the Studio hand-off and goes to `/create`, which then shows "Your envelope is ready" with Change and Remove. Costs 0.7 KB gzipped in the main bundle and a 0.3 KB lazy chunk. The text is in all six languages (`envelope.home*`).
- **The stamping hand** was redrawn as a realistic vector hand (shaded skin, finger joints and creases, nails, knuckles, a thumb, a shirt cuff and a folded sleeve), still pure SVG with no image; it adds about 1.4 KB gzipped to the scene chunk.
- **Studio's picture shows the opened envelope with its letter on top**, as a recipient sees it, instead of a closed envelope with the letter in a separate card. A small Opened / Sealed switch sits under the picture; the Seal tab and "Seal the envelope" switch to Sealed (to see the wax and the stamping), the other tabs to Opened. The scene has an `instant` prop for this (the opened state at once, no opening animation).

Where the code is: `backend/src/utils/envelope.js` (validator), `backend/src/utils/sealPath.js` and `backend/src/routes/seals.js` (own seals), `frontend/src/envelope/` (choices, design code, hand-off, letter packing, scene, attachment pages, shredding, recipient, stamped envelope, CSS in `envelope.css` and `stamp.css`), `frontend/studio/` (the designer), `frontend/src/components/create/EnvelopeOption.jsx` (the create form's option), `frontend/src/pages/ViewMessage.jsx` (lazy `EnvelopeRecipient`), strings under `envelope` in all six locale files.

Tests: `backend/test/envelope.test.js`, `frontend/test/envelope.test.js` (includes a check that the browser's lists equal the server's), `e2e/envelope-api.spec.js`, `e2e/envelope-seal-api.spec.js`, `e2e/envelope.spec.js` (recipient, burn, keyboard, the real timeline with motion, sender, attachments, your own seal, Studio, axe in light and dark and on the page stack and the seal panel).

Measured with `vite build` (gzipped, after the bundle was split into parts that load only when needed): a recipient's **sealed envelope** costs about **9.3 KB** (the scene 2.5 KB JS and 2.2 KB CSS, the recipient 1.9 KB, the shared design code 2.6 KB); once the envelope is **opened** the burning (lighter, ash, embers: 1.4 KB JS, 1.4 KB CSS) is fetched, since the Burn button appears seconds later; and only a message **with files** also fetches the page stack and clip (1.9 KB JS, 1.4 KB CSS) and the pager (0.7 KB). That is 15.7 KB before the split and about 9.3 KB for the first view now (the original 6 KB plan is still out of reach: the burn is a core part of the feature). The stamping hand and wax (2.0 KB JS, 1.1 KB CSS) are loaded only by the sender's success page, the home page picture and Studio, never by a recipient. Studio is its own page of about 8.5 KB JS, 0.6 KB CSS and 0.6 KB HTML. Nobody who never opens an envelope downloads any of it. A message with no envelope costs no extra request and no extra database write. A test (`e2e/envelope.spec.js`, "each part is downloaded only when it is needed") checks what is requested and when.

Found on the way: the countdown timer failed the contrast check in light mode once it was scanned on the opened page (orange 600 on light blue); fixed to orange 700.
