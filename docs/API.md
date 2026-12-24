# NoteBurner API

**OpenAPI 3.1:** [`https://noteburner.work/openapi.json`](https://noteburner.work/openapi.json) describes **every endpoint** of the API (messages, files, accounts, teams, branding, compliance, premium, the programmatic `/api/v1` API and the webhooks); import it in Postman, Insomnia, Bruno or Swagger Editor, or feed it to a code generator.

Base URL: `https://noteburner.work/api` (the Worker is served under `/api/*` on the site's domain). Request and response bodies are JSON.

NoteBurner is zero-knowledge: **clients encrypt before sending**. The server stores ciphertext and never sees a plaintext message or a password. The reference implementations of the crypto are `frontend/src/utils/crypto.js` (web app) and `extension/crypto.js` (identical, with a parity test): AES-256-GCM with a key from PBKDF2-SHA256 (600,000 iterations; 300,000 for messages with `kdf` 1), plus a separate password-derived **auth tag** (`deriveAuthTag`) that proves knowledge of the password to the server without revealing it. `iv` and `salt` are 16 random bytes, base64.

## Authentication

Every `/api/*` call needs one of:

| Method | Header | For |
|---|---|---|
| Signed app token | `X-App-Token: <token>` | Anonymous clients (the web app, the extension): get one from `POST /api/app-token`; it lasts about an hour |
| User session | `X-Session-Token: <token>` or `Authorization: Bearer <token>` | Signed-in users (from `POST /api/auth/login`) |
| API key | `X-API-Key: nb_...` | Programs, with `/api/v1` (create keys in the app or with `POST /api/api-keys` from a session) |

Open without credentials: login, signup, verify-email, password reset, `/api/app-token` and `/api/health`.

```http
POST /api/app-token
→ 200 { "token": "...", "expiresAt": 1795000000000 }
```

If the operator enabled Cloudflare Turnstile, the call first answers `403 {"code":"CHALLENGE_REQUIRED","siteKey":"..."}`; send the solved widget as `{"turnstileToken":"..."}` and retry. `503 AUTH_NOT_CONFIGURED` means the server has no signing secret. Rate-limited calls answer `429` with `X-RateLimit-*` headers. Limits are per client address (an IPv6 client counts by its /64 prefix); a client-supplied `X-API-Key` header never changes which bucket you are in. Repeatedly opening ids that do not exist, or sending wrong password proofs, spends a separate guessing budget (30 misses and 20 wrong proofs per 10 minutes per address) and then answers `429 TOO_MANY_GUESSES` with `Retry-After`.

API keys and sessions are shown once at creation and stored hashed.

## Messages (browser and extension clients)

### Create: `POST /api/messages` (10 per minute per client)

```json
{
  "encryptedData": "<base64 ciphertext>", "iv": "<base64 16 bytes>", "salt": "<base64 16 bytes>",
  "authTag": "<password proof from deriveAuthTag(password, salt)>",
  "expiresIn": 86400,
  "maxViews": 1, "maxPasswordAttempts": 3,
  "requireGeoMatch": false, "autoBurnOnSuspicious": false, "require2FA": false,
  "customSlug": "my-link"
}
```

`kdf` says how the key was derived from the password (1, the default: PBKDF2-SHA256 with 300,000 iterations; 2: 600,000); `meta` returns it and the reader must use the same. `expiresIn` is seconds (1 second to 30 days; omit for the 30-day maximum). `maxViews` and `maxPasswordAttempts` are 1 to 10, or `-1` for unlimited. A message with a `customSlug` is never destroyed by wrong passwords or 2FA codes (anyone can find such a URL): the guessing address is locked out for an hour instead. `require2FA` adds a TOTP secret to the response.

`customSlug` is 6 to 20 characters (letters, numbers, hyphens, underscores) and **must come with an `authTag`**: a chosen URL is far easier to guess than a random token, so it cannot be the only secret (`400 SLUG_NEEDS_PASSWORD`). Slugs created before this rule keep working. The ciphertext is limited to about 1.4 MB.

```json
201 { "success": true, "token": "...", "creatorToken": "...", "slug": null,
      "url": "https://noteburner.work/m/<token>", "totp": { "secret": "...", "uri": "otpauth://..." } }
```

Keep `creatorToken`: it is shown once, is stored hashed, and is the only credential that can burn the message without the password, read its audit log or attach files.

### Create a group: `POST /api/messages/group` (5 per minute)

Same ciphertext fields plus `recipientCount` (1 to 100), optional `maxViews` (1 to 100, the number of links that can be opened, or burned unopened, before the whole group burns), `burnOnFirstView` (the first link opened destroys all the others) and `expiresIn`. Returns one link per recipient: `{ groupId, links: [{ recipientIndex, token, url }], expiresAt }`. Send `authTag` (as for a single message) and every recipient link needs the matching `X-Auth-Tag`; wrong guesses are counted and burn that link after 3. Without it the links release the ciphertext to anyone who holds them, so a weak password can be guessed offline. The web app always sends it. `expiresIn` is optional (default and maximum: 30 days), and the ciphertext size times `recipientCount` may not exceed 8 million characters.

### Read

- `GET /api/messages/:token/meta`: salt, expiry and the protections that apply, without the ciphertext: `{ salt, expiresAt, createdAt, totpRequired, authRequired, geoRestricted, autoBurn }`. Whether the visitor's country is accepted is only answered after the password (`403 GEO_RESTRICTED`), except for auto-burn messages, so a link alone does not reveal the sender's country.
- `POST /api/messages/:token/verify-totp` with `{ "code": "123456" }` returns `{ proof }` for 2FA messages; send it as `X-TOTP-Proof` below (valid 10 minutes; guesses are capped per message).
- `GET /api/messages/:token` with `X-Auth-Tag` (and `X-TOTP-Proof` for 2FA messages) returns `{ encryptedData, iv, salt, mediaFiles, viewsRemaining }` and counts one view. A wrong tag counts against `maxPasswordAttempts` and the message is destroyed at the limit.
- `DELETE /api/messages/:token` burns it, with `X-Creator-Token` or `X-Auth-Tag`.

Typical errors: `401 AUTH_TAG_REQUIRED` / `BAD_AUTH_TAG`, `403 TOTP_REQUIRED`, `403 GEO_RESTRICTED` (the visitor's country is not the sender's), `404` (gone), `410 ALREADY_VIEWED`, `410 BURNED_ATTEMPTS`, `410 AUTO_BURNED`, `429`.

## Programmatic API: `/api/v1` (API key)

| Method and path | Purpose |
|---|---|
| `POST /api/v1/messages` | Create a message |
| `GET /api/v1/messages` | List your messages (`limit`, `offset`, optional `team_id`) |
| `GET /api/v1/messages/:id` | One of your messages |
| `DELETE /api/v1/messages/:id` | Delete (burn) it |
| `GET /api/v1/stats` | `{ total_messages, ..., total_views }` for your messages |
| `GET /api/v1/api-keys`, `DELETE /api/v1/api-keys/:id` | Inspect and revoke keys |

Each account can hold at most 1000 stored messages and about 50 MB of ciphertext through the API, however many keys it has (`429 STORAGE_QUOTA_EXCEEDED`); `/api/v1` also has a per-address limit of 300 requests a minute.

`POST /api/v1/messages` takes the same encrypted fields as above, a custom slug needs an `authTag` here too, with `expiresInMinutes` (1 to 43200, default 1440) instead of `expiresIn`, and optionally `teamId` (you must be a member or admin; if the team's compliance settings require a password, `authTag` is mandatory: `400 PASSWORD_REQUIRED`):

```json
201 { "success": true, "token": "...", "creator_token": "...", "url": "https://noteburner.work/m/<token>", "expires_at": "2026-12-01T12:00:00.000Z" }
```

Create, list and read responses include `message_id` (the SHA-256 of the token): it is the id webhook events carry, so you can match an event to a message without storing tokens in your event handler. The list and read calls never return `creator_token`; a message can only be read through the one-time link. Errors carry a `code`: `INVALID_IV_OR_SALT`, `MESSAGE_TOO_LARGE` (413), `INVALID_EXPIRY`, `INVALID_SLUG`, `SLUG_TAKEN`, `TEAM_ACCESS_DENIED`.

## Webhooks

Step-by-step setup, with receivers in Node.js and Python, is in [WEBHOOKS.md](./WEBHOOKS.md). Webhooks tell your server when a message you created through the API is created, viewed or burned. Authenticate with an API key (`X-API-Key` header).

| Call | What it does |
|---|---|
| `POST /api/integrations/webhooks/subscribe` with `{ "webhook_url": "https://...", "events": ["message.created", "message.viewed", "message.burned"] }` | Subscribes a public HTTPS endpoint (private and local hosts are refused; the default event is `message.burned`; at most 10 per account). The answer contains `webhook_id` and a signing `secret`, **shown once**. |
| `GET /api/integrations/webhooks` | Lists your webhooks (never the secret), with `active` and `failure_count`. |
| `DELETE /api/integrations/webhooks/:id` | Removes one. |

**Events** are sent for messages created through the API (`POST /api/v1/messages`), never for messages created on the website. They carry the message identifier and counters, never its content. **`message_id` is the SHA-256 (hex) of the message token, not the token itself**: the token is a bearer secret (anyone holding it can burn a message that has no password), so it is never sent to your endpoint. To match an event to a message, use the `message_id` that `POST /api/v1/messages` and the list and get calls return, or hash the token you got at creation: `crypto.createHash('sha256').update(token).digest('hex')` (Node), `hashlib.sha256(token.encode()).hexdigest()` (Python).

| Event | When | `data` |
|---|---|---|
| `message.created` | The message was created | `message_id`, `expires_at`, `created_via` |
| `message.viewed` | The ciphertext was released to a reader | `message_id`, `view_count`, `views_remaining` (`null` = unlimited) |
| `message.burned` | The message was destroyed by a delete, by the API, by too many wrong passwords or by an auto-burn protection | `message_id`, `reason` (`deleted`, `api`, `password_attempts`, `totp_attempts`, `views_exhausted`, `suspicious`) |

Expiry is not an event. Every delivery is a `POST` with this JSON body: `{ "id": "...", "event": "message.burned", "created_at": "2026-12-01T10:00:00.000Z", "data": { ... } }`.

**Headers:** `X-NoteBurner-Event`, `X-NoteBurner-Delivery` (the `id`, the same on every retry: use it to ignore duplicates), `X-NoteBurner-Timestamp` (seconds) and `X-NoteBurner-Signature: sha256=<hex>`.

**Verify the signature** with the secret from subscribe time: it is the HMAC-SHA256 of `<timestamp>.<raw body>`. Compare in constant time and reject a timestamp more than 5 minutes old.

```js
import crypto from 'node:crypto';
const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
const a = Buffer.from(expected), b = Buffer.from(signatureHeader);
const ok = a.length === b.length && crypto.timingSafeEqual(a, b); // timingSafeEqual throws on different lengths
```

**Answer with a 2xx within 5 seconds.** Redirects are not followed and count as failures. A failed delivery is retried by the hourly job, 5 attempts in total (so a retry can arrive up to an hour after it is due). Limits: one URL can be subscribed once per account (`409 WEBHOOK_EXISTS`), at most 10 webhooks per account (`400 WEBHOOK_LIMIT`); each webhook receives at most 60 events a minute and keeps at most 100 undelivered ones (events beyond that are dropped, not queued). A webhook whose deliveries fail 20 times in a row is switched off (`active: false`); delete it and subscribe again after fixing the endpoint. Delivery records are kept for 7 days.

## Audit log: `GET /api/audit/:token`

With `X-Creator-Token`: the message's access history (events, country code only, timestamps). IP addresses are never stored; entries are deleted after 30 days.

## Accounts, teams and compliance (signed-in users)

- **Auth**: `POST /api/auth/signup | login | logout | refresh | verify-email | forgot-password | reset-password`, `GET /api/auth/me`, `PUT /api/auth/profile`, `DELETE /api/auth/account`, `GET | DELETE /api/auth/sessions`, `DELETE /api/auth/sessions/:id`. Signup and forgot-password answer the same way (and at the same speed) for registered and unknown emails. Emails are at most 254 characters and passwords 8 to 72 bytes (bcrypt ignores everything after the 72nd byte, so longer ones are refused instead of silently cut). Five wrong passwords lock an account for 15 minutes, but the owner's correct password still works from an address that has logged in to that account before, so a stranger cannot lock the owner out. Accounts that never confirmed their email and never logged in are removed after 7 days.
- **Email confirmation**: creating API keys, teams and invitations needs a confirmed email address (`403 EMAIL_NOT_VERIFIED`). `POST /api/auth/resend-verification` (session; 3 an hour) sends a new link and starts a new 24-hour window; the web app offers it in Settings.
- **Sessions**: `POST /api/auth/refresh` returns a NEW session token and the old one stops working after 60 seconds, so a leaked token does not outlive the next refresh. Sessions record only a coarsened address (the last part blanked), and login attempts only a keyed hash of it.
- **API keys**: `POST | GET /api/api-keys`, `DELETE /api/api-keys/:id` (session). At most 10 active keys per account, and a key's daily limit may not exceed the plan's (`403 UPGRADE_REQUIRED`: free 1000, premium 10000, lifetime any). Resetting the password, `DELETE /api/auth/sessions` (log out everywhere, which answers with the number of keys and webhooks it switched off) and deleting the account turn off every API key and webhook; revoking the last key stops the account's webhooks.
- **Teams**: `POST | GET /api/teams`, `GET | PUT | DELETE /api/teams/:id`, members under `/api/teams/:id/members` (listing; removing and changing roles), `GET /api/teams/:id/messages` (members; metadata only, with `has_custom_slug` and never a token or slug) and `GET /api/teams/:id/stats` (admins; `total_messages`, `viewed_messages`, `burned_messages`, `active_messages`, `member_count`, 30 days of daily counters).
- **Team invitations**: `POST /api/teams/:id/members` with `{ email, role }` (admins; only the owner can invite as `admin`) does **not** add anyone: it emails the address a one-time link (valid 7 days) and always answers `201` with the same body, whether or not the address has an account. The invitee, logged in with that verified account, accepts with `POST /api/teams/invites/accept` `{ token }`; a wrong, used, expired, withdrawn or someone else's token all give the same `404 INVITE_INVALID`. Admins see pending invitations with `GET /api/teams/:id/invites` (never the token) and withdraw one with `DELETE /api/teams/:id/invites/:inviteId`. Members plus pending invitations count against the team size, and at most 20 invitations can be pending. The web app's page for the emailed link is `/team-invite?token=...`.
- **Branding** (Team or Enterprise plan; admins): `GET | PUT /api/branding/:teamId`. Logo and favicon must be plain https URLs, the footer at most 500 characters, white label needs Enterprise.
- **Compliance** (admins): `GET | PUT /api/compliance/:teamId/settings` (`data_retention_days` 1 to 3650, `audit_log_retention` 1 to 30, `auto_delete_enabled`, `require_password`, ...), `GET .../export/audit-logs` and `.../export/messages` (JSON or `?format=csv`; messages are named by the SHA-256 of their token, the same `message_id` the API and webhooks use, and custom slugs are never exported), `GET .../report`, and the team owner's `POST .../gdpr/delete-all` with `{ "confirmation": "DELETE_ALL_DATA" }`.
- **Files**: `POST /api/media` (creator token; small files), `POST /api/media/init | chunk | complete` (large files, in chunks), `GET /api/media/:fileId` (while the message is still stored and password-protected it needs that message's `X-Auth-Tag`; after the message is burned the file id, which only the password-gated message revealed, is enough during the 24-hour grace period); `DELETE /api/media/:fileId` confirms a download and only works for files of an already-burned message. Limits: 2 GB per file, 50 MB per chunk (at most 41 chunks), 100 MB for the one-request upload, 10 files per message; the size R2 actually stored is what counts, not the size claimed at the start.
- **Billing**: `GET /api/premium/plans | status | usage`, `DELETE /api/premium/cancel`, and the signature-verified `POST /api/premium/webhook` (plans change only through it).
- **Other**: `GET /api/stats` (public counters), `GET /api/seasons` (when the site's festive looks are on: `{ seasons: [{ season, starts_on, ends_on }] }`, dates in the visitor's time zone, read only, may be ten minutes old), `GET /api/health`, `/api/health/deep` (needs a session; rate limited, and the figures are cached for a minute), `/api/health/ping`.

## Errors

Errors look like `{ "error": "message", "code": "MACHINE_READABLE" }`. `400` invalid input, `401` missing or wrong credentials, `403` not allowed (role, plan, country, 2FA), `404` not found or already gone, `409` conflict (for example a taken slug), `410` destroyed, `413` too large, `429` rate limited or over a quota, `503` the server is not configured (for example no signing secret) or a dependency is down.

## Not available

The Slack, Zapier and Discord message creators (`/api/integrations/slack/*`, `/zapier/create`, `/discord/create`) answer `501`: the earlier versions put plaintext and the password in the link, so they are switched off until they are rebuilt around client-side encryption. There is no checkout endpoint yet: payments arrive through the Stripe webhook only.
