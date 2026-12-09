# The envelope: design

Status: **design, for approval.** Nothing in the app changes yet. A clickable prototype (pure CSS and one inline SVG, the same techniques the real build would use) lives outside the repository in `design-references/envelope-prototype/index.html`.

## What it is

An optional way to send a message. Instead of a plain link, the sender "seals an envelope": they pick paper, a wax colour and a seal design, and watch a stamp press the seal. The recipient receives a **sealed envelope**: they break the seal, enter the password, the flap opens and the note unfolds with the message. The simple create flow stays the default; the envelope is an extra.

It is the same security model underneath. The message is still encrypted in the browser, still opens once, still burns. The envelope only changes how the screen looks around that.

## The two sides

**Sender (create page).** A collapsed section "Make it an envelope" (off by default). Open, it shows the choices (paper, wax, seal design, or the sender's own seal, see below) with a live preview. Pressing the normal create button then plays the **stamping**, about 3.6 s and skippable, and shows the link as today:

1. wax drips onto the envelope and pools;
2. a gloved hand brings the stamp in from the side and hovers over the wax;
3. it presses (the wax squeezes out around the brass base, the envelope gives a small thump), twists slightly, and lifts away;
4. the pressed, embossed seal is left.

**Recipient (view page).** If the message has an envelope, the recipient sees the sealed envelope instead of the current "unlock" screen. The seal is a real button ("Break the seal"). Clicking it opens the existing password dialog. A right password: the seal wobbles and cracks in two and the halves fall away; the flap hinges open (shaded as it turns); the folded letter slides out; it floats forward, unfolds in thirds, and the envelope settles back behind it (about 3.7 s in all). A wrong password: the dialog shows the existing "n attempts left" message; the envelope stays sealed. Messages without an envelope keep today's screen.

## Choices (stored as plain ids)

| Choice | Values (first version) |
|---|---|
| Paper | `kraft`, `cream`, `blush`, `midnight` |
| Wax | `red`, `gold`, `green`, `blue`, `black` |
| Seal | `flame` (NoteBurner's own), `key`, `flower`, `star`, `initial` (one letter A to Z) |

Seasonal extras (a diya seal for Diwali, a snowflake for Christmas) can be added later by adding ids; they reuse the same festive-season dates.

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
- **Abuse:** a monochrome 256 px trace cannot carry a photograph or text of any size, and the account is verified and rate limited (3 uploads a day). A report link on the seal is a later step.
- **Cost:** a few KB of text in D1. No R2, no new request on the recipient's side beyond `/meta`.

## Data and API

- **One new nullable column**, `messages.envelope` (migration `0018`, with a rollback file): a short text such as `kraft.red.flame`, `cream.gold.initial:M` or `kraft.black.custom:<seal id>`. The custom seals live in their own small table, `user_seals`, in the same migration. No default, so every existing and every plain message is untouched.
- **Validated on the server against the allow-lists above**, never trusted as free text: wrong ids are a `400`. Maximum 32 characters.
- **Not inside the encrypted message.** The recipient sees the envelope *before* typing the password, so the choices are plain ids. They say nothing about the content.
- `POST /api/messages` (and `/api/v1/messages`) accept an optional `envelope` field. `GET /api/messages/:id/meta` returns it, together with the attachment count and, for a custom seal, its path (it already returns the other pre-password facts, so no new request). New endpoints, all for the logged-in owner: `POST /api/seals` (upload the traced path), `GET /api/seals/mine`, `DELETE /api/seals/mine`. Group messages carry the same envelope on every link (second stage).
- No extra D1 write: it is one more column in the insert that already happens.

## Cost and performance rule (we are on Cloudflare free plans)

- CSS and inline SVG only, inside the existing bundle. No images, nothing in R2, no new requests, no paid add-ons.
- The envelope code is a **lazy chunk**: someone who never opens an envelope downloads none of it. Budget: at most 6 KB gzipped for the scene, picker and stamp together; compare bundle size and request counts before and after.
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

0. **Your own seal:** may a user replace theirs (delete and upload another, as proposed), or is it truly once only? And is login plus verified email enough, or should it also need a paid plan?

1. **Version number.** The roadmap says this is v1.19 (releases stay 1.x until 25 Dec 2026, then v2.0.0). You called it 2.0: is the envelope the headline of v2.0.0?
2. **Seal set.** Are `flame`, `key`, `flower`, `star` and `initial` the right first five, and should black wax be included?
3. **Where the picker sits.** Collapsed on the create page (proposed), or its own step?
4. **Homepage highlight** in the same release or after (proposed: after).
5. **The prototype look** (kraft envelope, dark stage): keep, or change the paper and background?

## Decisions of 9 Dec 2026 (override anything above that disagrees)

- **Headline.** The envelope is the headline feature of v2.0. It stays optional; the plain create flow remains the default.
- **Custom seal.** Needs a verified login, not a paid plan. One seal per user at a time: the user can delete it and upload another (replace). Only the traced path is stored (`user_seals`, <= 8 KB), never the picture.
- **Seal designs.** Flame, lock, key, flower, star, initial, plus the user's own. Wax is always red; there is no wax colour choice, so the wax-colour column is dropped from the data model.
- **Paper.** Many paper colours and patterns (plain, linen, dots, stripes, sheen, holo), stored as plain ids, validated server-side.
- **Letter typeface.** Six system-font choices (classic, typewriter, handwritten, modern, elegant, bold slab), stored as an id. Nothing is downloaded.
- **Stage theme.** The stage follows NoteBurner's own theme: system, light or dark.
- **Designer app.** The designer is a separate front-end app ("Envelope Studio", in the style of Supabase launch-week: a hero fan of envelopes, then a step tray: Paper, Pattern, Seal, Letter, Files). It shares the scene code with the recipient view and hands the chosen ids to the create page. Deployment shape (separate Pages project or workspace package) is still open.
- Working prototype: `design-references/envelope-studio/index.html`.
- **Paper colours (added 9 Dec).** About 28 named colours plus a custom colour chosen on an RGB gamut wheel (hue and saturation on the wheel, brightness slider, hex box). A custom colour is stored as a validated `#rrggbb` string next to the paper id; patterns grew to 18.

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
