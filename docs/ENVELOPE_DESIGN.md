# The envelope: design

Status: **design, for approval.** Nothing in the app changes yet. A clickable prototype (pure CSS and one inline SVG, the same techniques the real build would use) lives outside the repository in `design-references/envelope-prototype/index.html`.

## What it is

An optional way to send a message. Instead of a plain link, the sender "seals an envelope": they pick paper, a wax colour and a seal design, and watch a stamp press the seal. The recipient receives a **sealed envelope**: they break the seal, enter the password, the flap opens and the note unfolds with the message. The simple create flow stays the default; the envelope is an extra.

It is the same security model underneath. The message is still encrypted in the browser, still opens once, still burns. The envelope only changes how the screen looks around that.

## The two sides

**Sender (create page).** A collapsed section "Make it an envelope" (off by default). Open, it shows the three choices with live preview. Pressing the normal create button then plays the stamping moment (about 2.6 s, skippable) and shows the link as today.

**Recipient (view page).** If the message has an envelope, the recipient sees the sealed envelope instead of the current "unlock" screen. The seal is a real button ("Break the seal"). Clicking it opens the existing password dialog. A right password: the seal breaks in two, the flap opens, the note rises and unfolds with the text. A wrong password: the dialog shows the existing "n attempts left" message; the envelope stays sealed. Messages without an envelope keep today's screen.

## Choices (stored as plain ids)

| Choice | Values (first version) |
|---|---|
| Paper | `kraft`, `cream`, `blush`, `midnight` |
| Wax | `red`, `gold`, `green`, `blue`, `black` |
| Seal | `flame` (NoteBurner's own), `key`, `flower`, `star`, `initial` (one letter A to Z) |

Seasonal extras (a diya seal for Diwali, a snowflake for Christmas) can be added later by adding ids; they reuse the same festive-season dates.

## Data and API

- **One new nullable column**, `messages.envelope` (migration `0018`, with a rollback file): a short text such as `kraft.red.flame` or `cream.gold.initial:M`. No default, so every existing and every plain message is untouched.
- **Validated on the server against the allow-lists above**, never trusted as free text: wrong ids are a `400`. Maximum 32 characters.
- **Not inside the encrypted message.** The recipient sees the envelope *before* typing the password, so the choices are plain ids. They say nothing about the content.
- `POST /api/messages` (and `/api/v1/messages`) accept an optional `envelope` field. `GET /api/messages/:id/meta` returns it (it already returns the other pre-password facts, so no new request). Group messages carry the same envelope on every link (second stage).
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
2. **Stage 2: the stamp.** The 3D stamping moment on create, with a skip button.
3. **Stage 3: homepage highlight** for the feature (a small card showing the sealed envelope).
4. **Stage 4: reach.** Group messages, the programmatic API field, then (optionally) the extension.
5. **Later:** seasonal seals (Diwali diya, Holi colours, Christmas snowflake).

## Test plan

- Unit: the allow-list validator (valid, unknown id, too long, wrong letter, non-string).
- API e2e: create with and without an envelope, `/meta` returns it, a bad value is refused, old messages return `null`.
- UI e2e: pick a design and create; open as the recipient (wrong password stays sealed, right password opens); reduced motion shows the final states with no waiting; keyboard-only path; axe scan of the sealed and open states in light and dark; mobile viewport.
- Animations are driven by CSS classes, so e2e runs with reduced motion on and does not wait for them.

## Decisions needed before building

1. **Version number.** The roadmap says this is v1.19 (releases stay 1.x until 25 Dec 2026, then v2.0.0). You called it 2.0: is the envelope the headline of v2.0.0?
2. **Seal set.** Are `flame`, `key`, `flower`, `star` and `initial` the right first five, and should black wax be included?
3. **Where the picker sits.** Collapsed on the create page (proposed), or its own step?
4. **Homepage highlight** in the same release or after (proposed: after).
5. **The prototype look** (kraft envelope, dark stage): keep, or change the paper and background?
