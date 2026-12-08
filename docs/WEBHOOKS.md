# Webhooks: setup guide

Webhooks let your server react when a message you created through the API is **created**, **viewed** or **burned**, without polling. This guide takes you from nothing to a verified, working endpoint. The endpoint-by-endpoint reference is in [API.md](./API.md#webhooks), and the whole API is importable as OpenAPI 3.1 from <https://noteburner.work/openapi.json>. NoteBurner is open source: the sender is `backend/src/utils/webhooks.js` in [the repository](https://github.com/chorariagarvit/noteburner).

## What you need

- A NoteBurner account and an **API key** (in the app: account menu, API keys; shown once, store it like a password).
- A public **HTTPS** endpoint you control. `http://`, `localhost`, private network addresses and internal host names are refused.
- Messages created **through the API** (`POST /api/v1/messages`). Messages created on the website have no owner, so they send no events.

## 1. Subscribe

```bash
curl -X POST https://noteburner.work/api/integrations/webhooks/subscribe \
  -H "X-API-Key: $NOTEBURNER_API_KEY" -H "Content-Type: application/json" \
  -d '{ "webhook_url": "https://example.com/hooks/noteburner",
        "events": ["message.created", "message.viewed", "message.burned"] }'
```

```json
{ "success": true, "webhook_id": "k3J9...", "subscribed_events": ["message.created", "message.viewed", "message.burned"],
  "secret": "whsec_4f1c...e9" }
```

**Save the `secret` now.** It is shown only once and is not returned by the list call. Without `events` you get `message.burned` only. You can have up to 10 webhooks, and each URL can be subscribed once.

## 2. Receive and verify

Every delivery is a `POST` with a JSON body and these headers:

| Header | Meaning |
|---|---|
| `X-NoteBurner-Event` | `message.created`, `message.viewed` or `message.burned` |
| `X-NoteBurner-Delivery` | Unique id, **the same on every retry**: use it to ignore duplicates |
| `X-NoteBurner-Timestamp` | Unix seconds when this attempt was signed |
| `X-NoteBurner-Signature` | `sha256=` and the hex HMAC-SHA256 of `<timestamp>.<raw body>` with your secret |

Verify three things: the signature (computed over the **raw bytes** of the body, before any JSON parsing), that the timestamp is less than 5 minutes old, and (optionally) that you have not seen the delivery id before. Answer with any `2xx` within 5 seconds; do the real work afterwards.

**Node.js (Express)**

```js
import express from 'express';
import crypto from 'node:crypto';

const SECRET = process.env.NOTEBURNER_WEBHOOK_SECRET; // whsec_...
const seen = new Set(); // use Redis or a database in production

const app = express();
app.post('/hooks/noteburner', express.raw({ type: 'application/json' }), (req, res) => {
  const timestamp = req.get('X-NoteBurner-Timestamp');
  const expected = 'sha256=' + crypto.createHmac('sha256', SECRET).update(`${timestamp}.${req.body}`).digest('hex');
  const given = Buffer.from(req.get('X-NoteBurner-Signature') ?? '');
  const ok = given.length === expected.length && crypto.timingSafeEqual(given, Buffer.from(expected));
  if (!ok || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return res.sendStatus(401);

  const event = JSON.parse(req.body);
  if (seen.has(event.id)) return res.sendStatus(200); // a retry we already handled
  seen.add(event.id);

  console.log(event.event, event.data);
  res.sendStatus(200);
});
app.listen(3000);
```

**Python (Flask)**

```python
import hashlib, hmac, os, time
from flask import Flask, request, abort

SECRET = os.environ["NOTEBURNER_WEBHOOK_SECRET"].encode()
app = Flask(__name__)

@app.post("/hooks/noteburner")
def noteburner():
    timestamp = request.headers.get("X-NoteBurner-Timestamp", "")
    expected = "sha256=" + hmac.new(SECRET, timestamp.encode() + b"." + request.get_data(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, request.headers.get("X-NoteBurner-Signature", "")):
        abort(401)
    if abs(time.time() - int(timestamp)) > 300:
        abort(401)
    event = request.get_json()
    print(event["event"], event["data"])
    return "", 200
```

## 3. Try it locally

Your endpoint must be reachable over public HTTPS, so expose a local server with a tunnel (for example `cloudflared tunnel --url http://localhost:3000`) and subscribe the tunnel's `https://` URL. Then create a message with your API key and watch the events arrive: `message.created` immediately, `message.viewed` when someone opens the link, `message.burned` when it is destroyed.

## Events

Bodies look like `{ "id": "...", "event": "message.burned", "created_at": "2026-12-01T10:00:00.000Z", "data": { ... } }`.

| Event | `data` |
|---|---|
| `message.created` | `message_id`, `expires_at`, `created_via` |
| `message.viewed` | `message_id`, `view_count`, `views_remaining` (`null` is unlimited) |
| `message.burned` | `message_id`, `reason`: `deleted` (the link's recipient or creator), `api`, `password_attempts`, `totp_attempts`, `views_exhausted` (a link opened after its last view) or `suspicious` |

Messages are never included, only identifiers and counters. **`message_id` is the SHA-256 (hex) of the message token, not the token itself**: the token is a bearer secret (anyone holding it can burn a message that has no password), so it is never sent to your endpoint. To match an event to a message, use the `message_id` that `POST /api/v1/messages` and the list and get calls return, or hash the token you got at creation: `crypto.createHash('sha256').update(token).digest('hex')` (Node), `hashlib.sha256(token.encode()).hexdigest()` (Python). Expiry does not send an event.

## Delivery, retries and limits

- A failed delivery (non-2xx, timeout, network error or a redirect) is retried by the hourly job, **5 attempts** in total, so a retry can arrive up to an hour late.
- A webhook whose deliveries fail **20** times in a row is switched off (`"active": false`). Fix the endpoint, delete the webhook and subscribe again.
- Each webhook receives at most 60 events a minute and keeps at most 100 undelivered ones; events beyond that are dropped, not queued.
- Delivery records are kept for 7 days. Events are delivered **at least once**, so make your handler idempotent (use `X-NoteBurner-Delivery`). Order is not guaranteed.

## Manage webhooks

```bash
# list (never shows the secret; shows active and failure_count)
curl https://noteburner.work/api/integrations/webhooks -H "X-API-Key: $NOTEBURNER_API_KEY"
# delete
curl -X DELETE https://noteburner.work/api/integrations/webhooks/<webhook_id> -H "X-API-Key: $NOTEBURNER_API_KEY"
```

To rotate a secret, subscribe the same URL again after deleting the old webhook.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| `400 Valid public HTTPS webhook URL required` | The URL is `http://`, has credentials, or points at a private or internal host |
| `409 WEBHOOK_EXISTS` | That URL is already subscribed: delete the old one first |
| `400 WEBHOOK_LIMIT` | You already have 10 active webhooks: delete one you no longer use |
| No events at all | The message was created on the website (no owner) or you did not subscribe to that event; check the list call |
| Signature never matches | You parsed the body before hashing, used the wrong secret, or trimmed the body: hash the raw bytes |
| `"active": false` | 20 failed deliveries in a row, or the webhook predates 1.17 and has no secret: delete and subscribe again. Webhooks are also switched off when the account's last API key is revoked, and by a password reset or "log out everywhere" (together with the keys), and they are deleted with the account: subscribe again with a new key |
| Events stopped after an outage | Retries give up after 5 attempts; list shows `failure_count`. Events are not replayed, so reconcile with `GET /api/v1/messages` |

Zapier and similar "catch hook" tools cannot verify the signature; use a URL with an unguessable path and treat the payload as untrusted.
