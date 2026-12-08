/**
 * Team invitations: nobody is added to a team without accepting. The emailed token cannot be read back from the
 * API, so these specs seed an invitation row with a token they know (only its SHA-256 is stored, as in production).
 * API only, Chromium only.
 */
import { test, expect } from './fixtures.js';
import { API, newUser, d1, sha256, uniq, addMember } from './api-helpers.js';

test.describe.configure({ timeout: 120_000 });
test.beforeEach(async ({}, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'API tests are browser independent');
});

const DAY = 24 * 3600 * 1000;

async function teamWithOwner(request) {
  const owner = await newUser(request);
  const { team } = await (await request.post(`${API}/teams`, { headers: owner.headers, data: { name: 'Invite Flow' } })).json();
  return { owner, team };
}

/** An invitation as the invite endpoint stores it, but with a token the spec knows. */
function seedInvite(team, email, { role = 'member', expiresAt = Date.now() + DAY } = {}) {
  const token = `invite-${uniq()}-${Math.random().toString(36).slice(2)}`.padEnd(32, 'x');
  const id = `i-${uniq()}`;
  d1(`INSERT INTO team_invites (id, team_id, email, role, invited_by, token_hash, created_at, expires_at) VALUES ('${id}', '${team.id}', '${email.toLowerCase()}', '${role}', 'someone', '${sha256(token)}', ${Date.now()}, ${expiresAt})`);
  return { token, id };
}

const accept = (request, user, token) => request.post(`${API}/teams/invites/accept`, { headers: user.headers, data: { token } });
const members = async (request, headers, teamId) => (await (await request.get(`${API}/teams/${teamId}/members`, { headers })).json()).members;

test.describe('Accepting an invitation', () => {
  test('the invited, verified account joins with the role it was invited with, once', async ({ request }) => {
    const { owner, team } = await teamWithOwner(request);
    const invitee = await newUser(request);
    const { token } = seedInvite(team, invitee.email, { role: 'viewer' });
    const res = await accept(request, invitee, token);
    expect([res.status(), (await res.json()).role]).toEqual([200, 'viewer']);
    expect((await members(request, owner.headers, team.id)).find((m) => m.email === invitee.email)?.role).toBe('viewer');
    expect((await request.get(`${API}/teams/${team.id}`, { headers: invitee.headers })).status()).toBe(200);
    expect((await accept(request, invitee, token)).status()).toBe(404);                 // single use
  });

  test('anyone else gets the same refusal as for a made-up token: wrong account, unverified account, expired, revoked', async ({ request }) => {
    const { owner, team } = await teamWithOwner(request);
    const invitee = await newUser(request);
    const stranger = await newUser(request);
    const unverified = await newUser(request, { verified: false });
    const good = seedInvite(team, invitee.email);
    const forUnverified = seedInvite(team, unverified.email);
    const expired = seedInvite(team, invitee.email, { expiresAt: Date.now() - 1000 });
    const revoked = seedInvite(team, invitee.email);
    expect((await request.delete(`${API}/teams/${team.id}/invites/${revoked.id}`, { headers: owner.headers })).status()).toBe(200);

    const garbage = await accept(request, invitee, 'x'.repeat(40));
    const refusal = await garbage.json();
    expect([garbage.status(), refusal.code]).toEqual([404, 'INVITE_INVALID']);
    for (const [who, token, why] of [[stranger, good.token, 'someone else\'s invitation'], [unverified, forUnverified.token, 'unverified account'],
      [invitee, expired.token, 'expired'], [invitee, revoked.token, 'revoked']]) {
      const res = await accept(request, who, token);
      expect([res.status(), await res.json()], why).toEqual([404, refusal]);
    }
    expect((await members(request, owner.headers, team.id)).map((m) => m.email)).toEqual([owner.email]);
    // none of that used up the real invitation
    expect((await accept(request, invitee, good.token)).status()).toBe(200);
    expect((await request.post(`${API}/teams/invites/accept`, { data: { token: good.token } })).status()).toBe(401);   // login needed
  });

  test('two simultaneous accepts: one wins, the other is refused', async ({ request }) => {
    const { team } = await teamWithOwner(request);
    const invitee = await newUser(request);
    const { token } = seedInvite(team, invitee.email);
    const statuses = (await Promise.all([accept(request, invitee, token), accept(request, invitee, token)])).map((r) => r.status());
    expect(statuses.sort()).toEqual([200, 404]);
  });

  test('a full team refuses, and keeps the invitation', async ({ request }) => {
    const { team } = await teamWithOwner(request);
    d1(`UPDATE teams SET max_members = 1 WHERE id = '${team.id}'`);
    const invitee = await newUser(request);
    const { token } = seedInvite(team, invitee.email);
    const res = await accept(request, invitee, token);
    expect([res.status(), (await res.json()).code]).toEqual([409, 'MEMBER_LIMIT_REACHED']);
    d1(`UPDATE teams SET max_members = 5 WHERE id = '${team.id}'`);
    expect((await accept(request, invitee, token)).status()).toBe(200);
  });
});

test.describe('Managing invitations', () => {
  test('admins list and withdraw pending invitations; members and outsiders cannot', async ({ request }) => {
    const { owner, team } = await teamWithOwner(request);
    const member = await newUser(request); addMember(team.id, member.email);
    const outsider = await newUser(request);
    const invitee = `who-${uniq()}@example.com`;
    expect((await request.post(`${API}/teams/${team.id}/members`, { headers: owner.headers, data: { email: invitee, role: 'member' } })).status()).toBe(201);
    let pending;
    await expect.poll(async () => {
      pending = (await (await request.get(`${API}/teams/${team.id}/invites`, { headers: owner.headers })).json()).invites;
      return pending.length;
    }).toBe(1);
    expect(pending[0]).toMatchObject({ email: invitee, role: 'member' });
    expect(JSON.stringify(pending)).not.toContain('token');                            // the token never leaves the email

    for (const who of [member, outsider]) {
      expect((await request.get(`${API}/teams/${team.id}/invites`, { headers: who.headers })).status()).toBe(403);
      expect((await request.delete(`${API}/teams/${team.id}/invites/${pending[0].id}`, { headers: who.headers })).status()).toBe(403);
    }
    expect((await request.delete(`${API}/teams/${team.id}/invites/${pending[0].id}`, { headers: owner.headers })).status()).toBe(200);
    expect((await request.delete(`${API}/teams/${team.id}/invites/${pending[0].id}`, { headers: owner.headers })).status()).toBe(404);
    expect((await (await request.get(`${API}/teams/${team.id}/invites`, { headers: owner.headers })).json()).invites).toEqual([]);
  });

  test('pending invitations count against the team size', async ({ request }) => {
    const { owner, team } = await teamWithOwner(request);
    d1(`UPDATE teams SET max_members = 2 WHERE id = '${team.id}'`);       // the owner plus one more
    const invite = (email) => request.post(`${API}/teams/${team.id}/members`, { headers: owner.headers, data: { email } });
    expect((await invite(`one-${uniq()}@example.com`)).status()).toBe(201);
    await expect.poll(async () => (await invite(`two-${uniq()}@example.com`)).status()).toBe(400);
  });
});

test.describe('The invitation page', () => {
  test('signed out: asks to log in and comes back here; signed in: joins only on the click', async ({ page, request }) => {
    const { owner, team } = await teamWithOwner(request);
    const invitee = await newUser(request);
    const { token } = seedInvite(team, invitee.email);

    await page.goto(`/team-invite?token=${token}`);
    const login = page.getByRole('link', { name: 'Log in' });
    await expect(login).toHaveAttribute('href', `/login?redirect=${encodeURIComponent(`/team-invite?token=${token}`)}`);
    await expect(page.getByRole('button', { name: 'Join the team' })).toHaveCount(0);

    await page.addInitScript((session) => sessionStorage.setItem('sessionToken', session), invitee.token);
    await page.goto(`/team-invite?token=${token}`);
    const join = page.getByRole('button', { name: 'Join the team' });
    await expect(join).toBeVisible();
    // opening the link added nobody
    expect((await members(request, owner.headers, team.id)).map((m) => m.email)).toEqual([owner.email]);
    await join.click();
    await expect(page.getByText('You have joined the team.')).toBeVisible();
    await expect(page).not.toHaveURL(/token=/);                                       // the one-time token is gone from the address bar
    expect((await members(request, owner.headers, team.id)).map((m) => m.email)).toContain(invitee.email);
  });

  test('a wrong or used invitation says so', async ({ page, request }) => {
    const invitee = await newUser(request);
    await page.addInitScript((session) => sessionStorage.setItem('sessionToken', session), invitee.token);
    await page.goto(`/team-invite?token=${'z'.repeat(40)}`);
    await page.getByRole('button', { name: 'Join the team' }).click();
    await expect(page.getByRole('alert')).toContainText('invalid');
    await page.goto('/team-invite');
    await expect(page.getByText('missing its token')).toBeVisible();
  });
});
