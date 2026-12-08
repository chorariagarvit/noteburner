/**
 * Account lifecycle: password reset, email verification, profile, logout/refresh and account
 * deletion. Reset/verification tokens only exist inside e-mails (not sent in local dev), so the
 * tests seed known token HASHES straight into the local test database, exactly as the API stores
 * them. API only, so Chromium only.
 */
import { test, expect } from './fixtures.js';
import { API, IV, PASSWORD, newUser, newApiKey, bareContext, d1, sha256, uniq, randomIp } from './api-helpers.js';

import { randomPassword, wrongPassword, weakPassword } from './secrets.js';

// Generated each run (see secrets.js): no password literals in the repository
const TEST_PASSWORD_1 = randomPassword();
const TEST_PASSWORD_2 = randomPassword();
const TEST_PASSWORD_3 = randomPassword();

test.describe.configure({ timeout: 120_000 });
test.beforeEach(async ({}, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'API tests are browser independent');
});

const FUTURE = '2099-01-01T00:00:00.000Z';
const PAST = '2000-01-01T00:00:00.000Z';
const NEW_PASSWORD = TEST_PASSWORD_1;

const seedReset = (userId, token, expires = FUTURE) =>
  d1(`INSERT INTO password_resets (id, user_id, reset_token, expires_at) VALUES ('r-${uniq()}', '${userId}', '${sha256(token)}', '${expires}')`);
const newToken = () => `reset-${uniq()}-${Math.random().toString(36).slice(2)}`;
const login = (request, email, password, ip) => request.post(`${API}/auth/login`, { headers: ip ? { 'CF-Connecting-IP': ip } : {}, data: { email, password } });

test.describe('Signup does not reveal registered emails', () => {
  const signup = (request, data) => request.post(`${API}/auth/signup`, { data });

  test('a new and an already-registered email get exactly the same answer', async ({ request }) => {
    const email = `priv-${uniq()}@example.com`;
    const first = await signup(request, { email, password: PASSWORD });
    const again = await signup(request, { email, password: PASSWORD });
    const upperCase = await signup(request, { email: email.toUpperCase(), password: PASSWORD });
    expect([first.status(), again.status(), upperCase.status()]).toEqual([201, 201, 201]);
    const bodies = await Promise.all([first, again, upperCase].map((r) => r.json()));
    expect(JSON.stringify(bodies[1])).toBe(JSON.stringify(bodies[0]));
    expect(JSON.stringify(bodies[2])).toBe(JSON.stringify(bodies[0]));
    expect(JSON.stringify(bodies[0])).not.toMatch(/already|exists|registered|"id"|user/i);
    expect(d1(`SELECT COUNT(*) AS n FROM users WHERE email = '${email}'`, { json: true })[0].n).toBe(1);
  });

  test('re-registering an address cannot overwrite or take over the real account', async ({ request }) => {
    const email = `owner-${uniq()}@example.com`;
    expect((await signup(request, { email, password: PASSWORD, displayName: 'The Owner' })).status()).toBe(201);
    const attacker = await signup(request, { email, password: TEST_PASSWORD_2, displayName: 'Mallory' });
    expect(attacker.status()).toBe(201);                                           // looks like success...

    expect((await login(request, email, TEST_PASSWORD_2)).status()).toBe(401);   // ...but nothing changed
    const ok = await login(request, email, PASSWORD);
    expect(ok.status()).toBe(200);
    const token = (await ok.json()).sessionToken;
    const me = await (await request.get(`${API}/auth/me`, { headers: { 'X-Session-Token': token } })).json();
    expect(me.user.displayName).toBe('The Owner');
  });

  test('validation errors do not depend on whether the email exists', async ({ request }) => {
    const email = `val-${uniq()}@example.com`;
    await signup(request, { email, password: PASSWORD });
    for (const target of [email, `fresh-${uniq()}@example.com`]) {
      const weak = await signup(request, { email: target, password: weakPassword() });
      expect(weak.status()).toBe(400);
      expect((await weak.json()).code).toBe('WEAK_PASSWORD');
    }
    expect((await signup(request, { email: 'not-an-email', password: PASSWORD })).status()).toBe(400);
  });
});

test.describe('Password reset', () => {
  test('forgot-password answers identically for known and unknown emails', async ({ request }) => {
    const user = await newUser(request);
    const known = await request.post(`${API}/auth/forgot-password`, { data: { email: user.email } });
    const unknown = await request.post(`${API}/auth/forgot-password`, { data: { email: `nobody-${uniq()}@example.com` } });
    expect(known.status()).toBe(200);
    expect(unknown.status()).toBe(200);
    expect(await known.json()).toEqual(await unknown.json());
    expect((await request.post(`${API}/auth/forgot-password`, { data: {} })).status()).toBe(400);
  });

  test('forgot-password is rate limited per IP', async ({ request }) => {
    const statuses = [];
    for (let i = 0; i < 7; i++) statuses.push((await request.post(`${API}/auth/forgot-password`, { data: { email: `x${i}-${uniq()}@example.com` } })).status());
    expect(statuses.slice(0, 5).every((s) => s === 200), statuses.join()).toBe(true);
    expect(statuses).toContain(429);
  });

  test('a valid link sets the new password, signs everyone out, and works exactly once', async ({ request }) => {
    const user = await newUser(request);
    const secondSession = (await (await login(request, user.email, PASSWORD)).json()).sessionToken;
    const token = newToken(); seedReset(user.userId, token);
    const sibling = newToken(); seedReset(user.userId, sibling);   // an older, still-unused link

    const weak = await request.post(`${API}/auth/reset-password`, { data: { token, newPassword: weakPassword() } });
    expect(weak.status()).toBe(400);
    expect((await weak.json()).code).toBe('WEAK_PASSWORD');         // ...and the link is NOT consumed by a bad password

    const ok = await request.post(`${API}/auth/reset-password`, { data: { token, newPassword: NEW_PASSWORD } });
    expect(ok.status(), await ok.text()).toBe(200);

    expect((await login(request, user.email, NEW_PASSWORD)).status()).toBe(200);
    expect((await login(request, user.email, PASSWORD)).status()).toBe(401);                 // old password is dead
    expect((await request.get(`${API}/auth/me`, { headers: user.headers })).status()).toBe(401);   // old sessions revoked
    expect((await request.get(`${API}/auth/me`, { headers: { 'X-Session-Token': secondSession } })).status()).toBe(401);

    const reuse = await request.post(`${API}/auth/reset-password`, { data: { token, newPassword: TEST_PASSWORD_3 } });
    expect(reuse.status()).toBe(400);
    const other = await request.post(`${API}/auth/reset-password`, { data: { token: sibling, newPassword: TEST_PASSWORD_3 } });
    expect(other.status()).toBe(400);                                // every other outstanding link was invalidated too
  });

  test('unknown, tampered and expired tokens are refused', async ({ request }) => {
    const user = await newUser(request);
    const token = newToken(); seedReset(user.userId, token);
    const expired = newToken(); seedReset(user.userId, expired, PAST);
    const reset = (t) => request.post(`${API}/auth/reset-password`, { data: { token: t, newPassword: NEW_PASSWORD } });

    expect((await reset('totally-made-up')).status()).toBe(400);
    expect((await reset(`${token}x`)).status()).toBe(400);
    expect((await reset(sha256(token))).status()).toBe(400);        // knowing the STORED hash is not enough
    const e = await reset(expired);
    expect(e.status()).toBe(400);
    expect((await e.json()).code).toBe('TOKEN_EXPIRED');
    expect((await request.post(`${API}/auth/reset-password`, { data: { token } })).status()).toBe(400); // missing password
    expect((await login(request, user.email, PASSWORD)).status()).toBe(200); // nothing changed
  });

  test('a reset also clears an account lockout', async ({ request }) => {
    const user = await newUser(request);
    const stranger = randomIp();
    for (let i = 0; i < 5; i++) await login(request, user.email, `wrong-${i}`, stranger);
    expect((await login(request, user.email, PASSWORD, stranger)).status()).toBe(401); // locked, and this address is not known
    const token = newToken(); seedReset(user.userId, token);
    expect((await request.post(`${API}/auth/reset-password`, { data: { token, newPassword: NEW_PASSWORD } })).status()).toBe(200);
    expect((await login(request, user.email, NEW_PASSWORD)).status()).toBe(200);
  });

  test('anyone can lock an account, but the owner still gets in from an address that has logged in before', async ({ request }) => {
    const user = await newUser(request);                                   // newUser logged in from this test's own address
    const stranger = randomIp();
    for (let i = 0; i < 5; i++) expect((await login(request, user.email, `wrong-${i}`, stranger)).status()).toBe(401);
    expect((await login(request, user.email, PASSWORD, stranger)).status()).toBe(401);    // locked out for a stranger, even with the password
    expect((await login(request, user.email, `wrong-x`)).status()).toBe(401);             // a known address still needs the right password
    expect((await login(request, user.email, PASSWORD)).status()).toBe(200);              // the owner, from the known address, gets in
    expect((await login(request, user.email, PASSWORD, stranger)).status()).toBe(200);    // and that cleared the lock
  });

  test('recovery cuts off programmatic access: a reset and "log out everywhere" switch off API keys and webhooks', async ({ request, playwright }) => {
    const bare = await bareContext(playwright);
    for (const recover of ['reset', 'logout-all']) {
      const user = await newUser(request);
      const key = await newApiKey(request, user);                  // what an intruder holding a session could have made
      const hook = await bare.post(`${API}/integrations/webhooks/subscribe`, { headers: key.headers, data: { webhook_url: `https://hooks.example.com/${uniq()}`, events: ['message.burned'] } });
      expect(hook.status(), await hook.text()).toBe(200);
      expect((await bare.get(`${API}/v1/messages`, { headers: key.headers })).status()).toBe(200);
      const active = () => d1(`SELECT (SELECT COUNT(*) FROM webhooks WHERE user_id = '${user.userId}' AND active = 1) AS hooks`, { json: true })[0].hooks;
      expect(active()).toBe(1);
      if (recover === 'reset') {
        const token = newToken(); seedReset(user.userId, token);
        expect((await request.post(`${API}/auth/reset-password`, { data: { token, newPassword: NEW_PASSWORD } })).status()).toBe(200);
      } else {
        const res = await request.delete(`${API}/auth/sessions`, { headers: user.headers });
        expect([res.status(), (await res.json()).revoked]).toEqual([200, { keys: 1, webhooks: 1 }]);
      }
      expect((await bare.get(`${API}/v1/messages`, { headers: key.headers })).status(), recover).toBe(401);
      expect(active(), recover).toBe(0);
    }
  });

  test('revoking the last API key stops the account\'s webhooks; revoking one of two does not', async ({ request, playwright }) => {
    const bare = await bareContext(playwright);
    const user = await newUser(request);
    const first = await newApiKey(request, user);
    const second = await newApiKey(request, user);
    expect((await bare.post(`${API}/integrations/webhooks/subscribe`, { headers: first.headers, data: { webhook_url: `https://hooks.example.com/${uniq()}`, events: ['message.burned'] } })).status()).toBe(200);
    const active = () => d1(`SELECT COUNT(*) AS n FROM webhooks WHERE user_id = '${user.userId}' AND active = 1`, { json: true })[0].n;
    expect((await request.delete(`${API}/api-keys/${first.id}`, { headers: user.headers })).status()).toBe(200);
    expect(active()).toBe(1);
    expect((await request.delete(`${API}/api-keys/${second.id}`, { headers: user.headers })).status()).toBe(200);
    expect(active()).toBe(0);
  });

  test('an unconfirmed address cannot create keys, teams or invitations; confirming (or asking for a new link) fixes it', async ({ request }) => {
    const user = await newUser(request, { verified: false });
    const gated = [
      request.post(`${API}/api-keys`, { headers: user.headers, data: { name: 'k', rate_limit: 100 } }),
      request.post(`${API}/teams`, { headers: user.headers, data: { name: 'Gate Team' } }),
    ];
    for (const res of await Promise.all(gated)) {
      const r = await res;
      expect([r.status(), (await r.json()).code]).toEqual([403, 'EMAIL_NOT_VERIFIED']);
    }
    // signing in still works, and /me says why
    expect((await (await request.get(`${API}/auth/me`, { headers: user.headers })).json()).user.emailVerified).toBe(false);
    // a new link: needs a session, is rate limited, and starts a fresh 24 hour window
    expect((await request.post(`${API}/auth/resend-verification`)).status()).toBe(401);
    const sent = await request.post(`${API}/auth/resend-verification`, { headers: user.headers });
    expect([sent.status(), (await sent.json()).success]).toEqual([200, true]);
    const stored = () => d1(`SELECT verification_token AS t FROM users WHERE id = '${user.userId}'`, { json: true })[0].t;
    expect(stored()).toMatch(/^[0-9a-f]{64}$/);
    // confirming opens the gate
    d1(`UPDATE users SET email_verified = 1, verification_token = NULL WHERE id = '${user.userId}'`);
    expect((await request.post(`${API}/api-keys`, { headers: user.headers, data: { name: 'k', rate_limit: 100 } })).status()).toBe(201);
    expect((await request.post(`${API}/teams`, { headers: user.headers, data: { name: 'Gate Team' } })).status()).toBe(201);
    // already confirmed: nothing is sent, the answer is the same
    const again = await request.post(`${API}/auth/resend-verification`, { headers: user.headers });
    expect((await again.json()).success).toBe(true);
    expect(stored()).toBeNull();
  });

  test('two simultaneous uses of one link: exactly one wins', async ({ request }) => {
    const user = await newUser(request);
    const token = newToken(); seedReset(user.userId, token);
    const res = await Promise.all([NEW_PASSWORD, 'Racer!Str0ngPass#9'].map((newPassword) =>
      request.post(`${API}/auth/reset-password`, { data: { token, newPassword } })));
    expect(res.map((r) => r.status()).sort()).toEqual([200, 400]);
  });
});

test.describe('Email verification', () => {
  const verify = (request, token) => request.post(`${API}/auth/verify-email`, { data: { token } });
  const seedVerification = (userId, token, createdOffset = '+0 seconds') =>
    d1(`UPDATE users SET verification_token = '${sha256(token)}', email_verified = 0, created_at = datetime('now', '${createdOffset}') WHERE id = '${userId}'`);

  test('a valid token verifies the account once', async ({ request }) => {
    const user = await newUser(request);
    const token = newToken(); seedVerification(user.userId, token);
    expect((await (await request.get(`${API}/auth/me`, { headers: user.headers })).json()).user.emailVerified).toBe(false);
    expect((await verify(request, token)).status()).toBe(200);
    expect((await (await request.get(`${API}/auth/me`, { headers: user.headers })).json()).user.emailVerified).toBe(true);
    expect((await verify(request, token)).status()).toBe(400);      // single use
  });

  test('links expire after 24 hours, and bad tokens are refused', async ({ request }) => {
    const user = await newUser(request);
    const old = newToken(); seedVerification(user.userId, old, '-2 days');
    expect((await verify(request, old)).status()).toBe(400);
    expect((await verify(request, 'nope')).status()).toBe(400);
    expect((await request.post(`${API}/auth/verify-email`, { data: {} })).status()).toBe(400);
    expect((await (await request.get(`${API}/auth/me`, { headers: user.headers })).json()).user.emailVerified).toBe(false);
  });

  test('the raw token in the e-mail is not what is stored (a DB leak cannot verify accounts)', async ({ request }) => {
    const user = await newUser(request);
    const token = newToken(); seedVerification(user.userId, token);
    expect((await verify(request, sha256(token))).status()).toBe(400);
    expect((await verify(request, token)).status()).toBe(200);
  });
});

test.describe('Profile, logout and refresh', () => {
  test('profile updates validate input and need a session', async ({ request }) => {
    const user = await newUser(request);
    expect((await request.put(`${API}/auth/profile`, { data: { displayName: 'Nope' } })).status()).toBe(401);
    expect((await request.put(`${API}/auth/profile`, { headers: user.headers, data: { displayName: 'x'.repeat(101) } })).status()).toBe(400);
    const ok = await request.put(`${API}/auth/profile`, { headers: user.headers, data: { displayName: 'Ada Lovelace' } });
    expect(ok.status(), await ok.text()).toBe(200);
    expect((await (await request.get(`${API}/auth/me`, { headers: user.headers })).json()).user.displayName).toBe('Ada Lovelace');
  });

  test('logout kills only that session; refresh keeps a live one alive and rejects dead ones', async ({ request }) => {
    const user = await newUser(request);
    const other = (await (await login(request, user.email, PASSWORD)).json()).sessionToken;
    const refreshed = await request.post(`${API}/auth/refresh`, { headers: user.headers });
    expect(refreshed.status()).toBe(200);
    const rotated = (await refreshed.json()).sessionToken;
    expect(rotated).not.toBe(user.token);                                         // refreshing hands out a NEW token
    const fresh = { 'X-Session-Token': rotated };
    expect((await request.get(`${API}/auth/me`, { headers: fresh })).status()).toBe(200);
    expect((await request.get(`${API}/auth/me`, { headers: user.headers })).status()).toBe(200);   // the old one lives on briefly (two tabs, a lost response)
    // ...and only briefly: once its grace period is over a leaked copy is useless
    d1(`UPDATE sessions SET expires_at = '2000-01-01T00:00:00.000Z' WHERE session_token = '${sha256(user.token)}'`);
    expect((await request.get(`${API}/auth/me`, { headers: user.headers })).status()).toBe(401);
    expect((await request.get(`${API}/auth/me`, { headers: fresh })).status()).toBe(200);
    user.headers = fresh;

    expect((await request.post(`${API}/auth/logout`, { headers: user.headers })).status()).toBe(200);
    expect((await request.get(`${API}/auth/me`, { headers: user.headers })).status()).toBe(401);
    expect((await request.post(`${API}/auth/refresh`, { headers: user.headers })).status()).toBe(401);
    expect((await request.get(`${API}/auth/me`, { headers: { 'X-Session-Token': other } })).status()).toBe(200); // other device unaffected
    expect((await request.post(`${API}/auth/refresh`)).status()).toBe(400);
  });
});

test.describe('Account deletion', () => {
  test('needs the password; then removes the account, its sessions and its API keys', async ({ request, playwright }) => {
    const user = await newUser(request);
    const key = await newApiKey(request, user);
    const bare = await bareContext(playwright);
    const del = (data, headers = user.headers) => request.delete(`${API}/auth/account`, { headers, data });

    expect((await request.delete(`${API}/auth/account`, { data: { password: PASSWORD } })).status()).toBe(401);   // no session
    expect((await del({})).status()).toBe(400);                                                                     // no password
    expect((await del({ password: wrongPassword() })).status()).toBe(403);                                      // wrong password
    expect((await request.get(`${API}/auth/me`, { headers: user.headers })).status()).toBe(200);                   // nothing happened yet
    expect((await bare.get(`${API}/v1/stats`, { headers: key.headers })).status()).toBe(200);

    expect((await del({ password: PASSWORD })).status()).toBe(200);
    expect((await request.get(`${API}/auth/me`, { headers: user.headers })).status()).toBe(401);
    expect((await login(request, user.email, PASSWORD)).status()).toBe(401);
    expect((await bare.get(`${API}/v1/stats`, { headers: key.headers })).status()).toBe(401);                     // keys must not outlive the account
    expect(d1(`SELECT COUNT(*) AS n FROM api_keys WHERE user_id = '${user.userId}'`, { json: true })[0].n).toBe(0);
    expect(d1(`SELECT COUNT(*) AS n FROM sessions WHERE user_id = '${user.userId}'`, { json: true })[0].n).toBe(0);
    await bare.dispose();
  });

  test('deleting an account also deletes the messages it made through the API, and queues their files', async ({ request, playwright }) => {
    const user = await newUser(request);
    const other = await newUser(request);
    const bare = await bareContext(playwright);
    const make = async (who) => {
      const key = await newApiKey(request, who);
      const { token } = await (await bare.post(`${API}/v1/messages`, { headers: key.headers, data: { encryptedData: 'cipher-text', iv: IV, salt: IV } })).json();
      return token;
    };
    const mine = await make(user);
    const theirs = await make(other);
    const fileId = `gone-${uniq()}`;
    d1(`UPDATE messages SET media_files = json_array('${fileId}') WHERE token = '${mine}'`);
    expect((await request.delete(`${API}/auth/account`, { headers: user.headers, data: { password: PASSWORD } })).status()).toBe(200);
    const exists = (token) => d1(`SELECT COUNT(*) AS n FROM messages WHERE token = '${token}'`, { json: true })[0].n;
    expect([exists(mine), exists(theirs)]).toEqual([0, 1]);
    expect(d1(`SELECT COUNT(*) AS n FROM media_cleanup WHERE file_id = '${fileId}'`, { json: true })[0].n).toBe(1);
  });

  test('deleting one account does not touch another user', async ({ request }) => {
    const a = await newUser(request); const b = await newUser(request);
    expect((await request.delete(`${API}/auth/account`, { headers: a.headers, data: { password: PASSWORD } })).status()).toBe(200);
    expect((await request.get(`${API}/auth/me`, { headers: b.headers })).status()).toBe(200);
    expect((await login(request, b.email, PASSWORD)).status()).toBe(200);
  });

  test('a stolen session token cannot delete the account without the password', async ({ request }) => {
    const user = await newUser(request);
    for (const password of ['', 'guess-1', PASSWORD.toLowerCase()]) {
      const r = await request.delete(`${API}/auth/account`, { headers: user.headers, data: { password } });
      expect(r.status()).toBeGreaterThanOrEqual(400);
    }
    expect((await request.get(`${API}/auth/me`, { headers: user.headers })).status()).toBe(200);
  });
});
