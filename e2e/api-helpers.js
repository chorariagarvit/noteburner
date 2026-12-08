/** Shared helpers for the API-level specs (security-api, concurrency, api-v1, account-lifecycle). */
import { expect } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { encryptMessage, deriveAuthTag } from '../frontend/src/utils/crypto.js';

export const API = 'http://localhost:8787/api';
export const IV = Buffer.alloc(16).toString('base64'); // 16 zero bytes (a valid, fixed test IV)
// Random per run: satisfies the password policy (upper, lower, digit, symbol, length) without a fixed credential in the repo.
export const PASSWORD = `Aa1!${crypto.randomBytes(12).toString('base64url')}`;

export const uniq = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

/** A fresh random address that can't collide with the per-test IPs from fixtures.js. */
export const randomIp = () => {
  const b = crypto.randomBytes(3);
  return `172.${16 + (b[0] % 16)}.${b[1]}.${(b[2] % 253) + 1}`;
};

export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

/**
 * The local test database: the SQLite file the dev Worker (wrangler dev --local) keeps in backend/.wrangler.
 * It is found by looking, because its name is a hash.
 */
function localDbFile() {
  const dir = path.resolve(process.cwd(), 'backend/.wrangler/state/v3/d1/miniflare-D1DatabaseObject');
  const file = fs.readdirSync(dir).find((f) => f.endsWith('.sqlite') && f !== 'metadata.sqlite');
  if (!file) throw new Error(`d1(): no local database in ${dir}; run "npm run test:e2e:setup" first`);
  return path.join(dir, file);
}

/**
 * Run SQL against the LOCAL test D1 (the same file the dev Worker uses), straight through Node's built-in SQLite.
 *
 * It used to start `wrangler d1 execute` for every statement: seconds per call, and each call opened the file
 * like a second Worker, which now and then collided with the real one ("database is locked"). Opening the file
 * directly takes milliseconds, and `busy_timeout` makes a statement wait for a lock instead of failing, so the
 * helper no longer causes the lock collisions it used to.
 * `json: true` returns the rows of the one SELECT as plain objects; otherwise the statements are just executed.
 */
let connection = null;
function localDb() {
  if (!connection) {
    connection = new DatabaseSync(localDbFile());
    connection.exec('PRAGMA busy_timeout = 15000');
  }
  return connection;
}

export function d1(sql, { json = false } = {}) {
  // One connection per test process, kept open: closing the last connection to a WAL database makes SQLite
  // checkpoint and take locks, which is exactly what the Worker must not run into.
  const db = localDb();
  if (!json) { db.exec(sql); return ''; }
  return db.prepare(sql).all().map((row) => ({ ...row }));
}

/**
 * Put an existing account on a team. Joining is by invitation (the invitee accepts a link that was emailed), and the
 * emailed token can't be read back, so specs that just need a member insert the membership row directly. The invitation
 * flow itself is covered in team-invites.spec.js.
 */
export function addMember(teamId, email, role = 'member') {
  const address = email.toLowerCase();
  d1(`INSERT INTO team_members (id, team_id, user_id, email, role) SELECT 'm-' || hex(randomblob(6)), '${teamId}', id, email, '${role}' FROM users WHERE email = '${address}'`);
}

export async function createMessage(request, { password = `Bb2#${crypto.randomBytes(9).toString('base64url')}`, text = 'top secret', body = {}, tag = true, headers = {} } = {}) {
  const enc = await encryptMessage(text, password);
  const authTag = tag ? await deriveAuthTag(password, enc.salt) : undefined;
  const res = await request.post(`${API}/messages`, { headers, data: { ...enc, expiresIn: 3600, authTag, ...body } });
  expect(res.status(), await res.text()).toBe(201);
  return { ...(await res.json()), enc, authTag, password, text };
}

/** `verified: false` leaves the account as signup made it (email not yet confirmed). */
export async function newUser(request, { verified = true } = {}) {
  const email = `t-${uniq()}@example.com`;
  const signup = await request.post(`${API}/auth/signup`, { data: { email, password: PASSWORD } });
  expect(signup.status(), await signup.text()).toBe(201);
  const login = await request.post(`${API}/auth/login`, { data: { email, password: PASSWORD } });
  expect(login.status()).toBe(200);
  const body = await login.json();
  if (verified) d1(`UPDATE users SET email_verified = 1, verification_token = NULL WHERE id = '${body.user.id}'`);
  return { email, userId: body.user.id, token: body.sessionToken, headers: { 'X-Session-Token': body.sessionToken } };
}

/** Create an API key for a user; returns { key, id, headers } where headers authenticate as that key. */
export async function newApiKey(request, user, rate_limit = 1000) {
  const res = await request.post(`${API}/api-keys`, { headers: user.headers, data: { name: 'e2e', rate_limit } });
  expect(res.status()).toBe(201);
  const { key, api_key } = await res.json();
  return { key, id: api_key.id, headers: { 'X-API-Key': key } };
}

export async function bareContext(playwright) {
  return playwright.request.newContext({ baseURL: 'http://localhost:8787', extraHTTPHeaders: { 'CF-Connecting-IP': randomIp() } });
}

/** Run the hourly cleanup job (needs the dev Worker's --test-scheduled) until `done()` holds; each run is bounded, so a backlog needs several. */
export async function runCleanupUntil(request, done, maxRuns = 40) {
  for (let i = 0; i < maxRuns; i++) {
    const res = await request.get('http://localhost:8787/__scheduled?cron=0+*+*+*+*');
    if (res.status() === 404) throw new Error('dev Worker was started without --test-scheduled');
    if (done()) return;
  }
  throw new Error(`cleanup did not reach the expected state after ${maxRuns} runs`);
}

/** Minimal RFC 4180 CSV parser (quoted fields, doubled quotes, newlines inside quotes). */
export function parseCsv(text) {
  const rows = []; let row = []; let field = ''; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(field); rows.push(row); row = []; field = ''; }
    else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}
