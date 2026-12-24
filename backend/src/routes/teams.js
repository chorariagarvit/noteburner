import { Hono } from 'hono';
import { nanoid } from 'nanoid';
import { requireAuth, requireVerifiedEmail, getUserId } from '../middleware/requireAuth.js';
import { rateLimitMiddleware } from '../middleware/rateLimit.js';
import { sha256hex, generateResetToken } from '../utils/password.js';
import { sendTeamInvitationEmail } from '../utils/email.js';
import { afterResponse } from '../utils/afterResponse.js';
import { isEmailShaped, plainName } from '../utils/strings.js';
import { overBudget } from '../utils/budget.js';
import { purgeTeam } from '../utils/teamData.js';

const MAX_TEAM_NAME = 60;
const MAX_OWNED_TEAMS = 50;
const validTeamName = (name) => typeof name === 'string' && name.trim().length >= 3 && name.trim().length <= MAX_TEAM_NAME;
const badTeamName = (c) => c.json({ error: `Team name must be 3 to ${MAX_TEAM_NAME} characters`, code: 'INVALID_NAME' }, 400);

const router = new Hono();

/**
 * Helper: Check if user has permission for team action
 */
async function checkTeamPermission(db, teamId, userId, requiredRole = 'member') {
  const member = await db.prepare(`
    SELECT role FROM team_members WHERE team_id = ? AND user_id = ?
  `).bind(teamId, userId).first();

  if (!member) return false;

  const roleHierarchy = { viewer: 1, member: 2, admin: 3 };
  const requiredLevel = roleHierarchy[requiredRole];
  const userLevel = roleHierarchy[member.role];

  return userLevel >= requiredLevel;
}

/**
 * POST /api/teams
 * Create a new team
 */
router.post('/', requireAuth, requireVerifiedEmail, async (c) => {
  const userId = getUserId(c);

  const body = await c.req.json();

  const { name } = body;
  // Plan is NEVER client-chosen: paid plans are granted only through verified billing
  const plan = 'free';

  if (!validTeamName(name)) return badTeamName(c);
  if (await overBudget(c.env, `teams:${userId}`, 60, 3600)) {
    return c.json({ error: 'Too many teams created. Please try again later.', code: 'RATE_LIMITED' }, 429);
  }

  const teamId = nanoid(16);
  const maxMembers = 5;

  // Get user's email from users table
  const user = await c.env.DB.prepare(`
    SELECT email FROM users WHERE id = ?
  `).bind(userId).first();

  if (!user) {
    return c.json({ error: 'User not found', code: 'USER_NOT_FOUND' }, 404);
  }

  // Create team (the cap is counted inside the insert)
  const created = await c.env.DB.prepare(`
    INSERT INTO teams (id, name, owner_id, plan, max_members)
    SELECT ?1, ?2, ?3, ?4, ?5 WHERE (SELECT COUNT(*) FROM teams WHERE owner_id = ?3) < ?6
  `).bind(teamId, name.trim(), userId, plan, maxMembers, MAX_OWNED_TEAMS).run();
  if (!created.meta.changes) {
    return c.json({ error: `You can own at most ${MAX_OWNED_TEAMS} teams`, code: 'TEAM_LIMIT_REACHED', max: MAX_OWNED_TEAMS }, 409);
  }

  // Add creator as admin with their actual email
  await c.env.DB.prepare(`
    INSERT INTO team_members (id, team_id, user_id, email, role)
    VALUES (?, ?, ?, ?, 'admin')
  `).bind(nanoid(16), teamId, userId, user.email).run();

  // Create default compliance settings
  await c.env.DB.prepare(`
    INSERT INTO compliance_settings (id, team_id)
    VALUES (?, ?)
  `).bind(nanoid(16), teamId).run();

  return c.json({
    success: true,
    team: {
      id: teamId,
      name: name.trim(),
      plan,
      max_members: maxMembers,
      created_at: new Date().toISOString()
    }
  }, 201);
});

/**
 * GET /api/teams
 * List user's teams
 */
router.get('/', requireAuth, async (c) => {
  const userId = getUserId(c);

  const teams = await c.env.DB.prepare(`
    SELECT t.id, t.name, t.plan, t.max_members, t.created_at,
           tm.role as my_role,
           COUNT(DISTINCT tm2.id) as member_count
    FROM teams t
    JOIN team_members tm ON t.id = tm.team_id AND tm.user_id = ?
    LEFT JOIN team_members tm2 ON t.id = tm2.team_id
    GROUP BY t.id
    ORDER BY t.created_at DESC
  `).bind(userId).all();

  return c.json({ teams: teams.results || [] });
});

/**
 * GET /api/teams/:id
 * Get team details
 */
router.get('/:id', requireAuth, async (c) => {
  const userId = getUserId(c);
  
  const teamId = c.req.param('id');

  // Optimized: Single query with permission check
  const team = await c.env.DB.prepare(`
    SELECT t.*, COUNT(DISTINCT tm.id) as member_count,
           tm2.role as my_role
    FROM teams t
    LEFT JOIN team_members tm ON t.id = tm.team_id
    JOIN team_members tm2 ON t.id = tm2.team_id AND tm2.user_id = ?
    WHERE t.id = ?
    GROUP BY t.id
  `).bind(userId, teamId).first();

  if (!team) {
    return c.json({ error: 'Team not found or access denied', code: 'NOT_FOUND' }, 404);
  }

  return c.json({ team });
});

/**
 * PUT /api/teams/:id
 * Update team settings
 */
router.put('/:id', requireAuth, async (c) => {
  const userId = getUserId(c);
  
  const teamId = c.req.param('id');
  const body = await c.req.json();

  // Check admin permission
  const isAdmin = await checkTeamPermission(c.env.DB, teamId, userId, 'admin');
  if (!isAdmin) {
    return c.json({ error: 'Admin access required', code: 'ACCESS_DENIED' }, 403);
  }

  const { name, custom_domain } = body;
  const updates = [];
  const params = [];

  if (name) {
    if (!validTeamName(name)) return badTeamName(c);
    updates.push('name = ?');
    params.push(name.trim());
  }
  if (custom_domain !== undefined) {
    if (custom_domain && (typeof custom_domain !== 'string' || custom_domain.length > 253)) {
      return c.json({ error: 'Invalid custom domain', code: 'INVALID_DOMAIN' }, 400);
    }
    updates.push('custom_domain = ?');
    params.push(custom_domain || null);
  }

  if (updates.length === 0) {
    return c.json({ error: 'No updates provided', code: 'NO_UPDATES' }, 400);
  }

  updates.push("updated_at = datetime('now')");
  params.push(teamId);

  await c.env.DB.prepare(`
    UPDATE teams SET ${updates.join(', ')} WHERE id = ?
  `).bind(...params).run();

  return c.json({ success: true, message: 'Team updated' });
});

/**
 * DELETE /api/teams/:id
 * Delete team (admin only)
 */
router.delete('/:id', requireAuth, async (c) => {
  const userId = getUserId(c);
  
  const teamId = c.req.param('id');

  // Check if user is owner
  const team = await c.env.DB.prepare(`
    SELECT owner_id FROM teams WHERE id = ?
  `).bind(teamId).first();

  if (!team) {
    return c.json({ error: 'Team not found', code: 'NOT_FOUND' }, 404);
  }

  if (team.owner_id !== userId) {
    return c.json({ error: 'Only team owner can delete team', code: 'ACCESS_DENIED' }, 403);
  }

  // messages and files have no cascade: without this, link holders could still open them
  await purgeTeam(c.env, teamId);

  return c.json({ success: true, message: 'Team deleted' });
});

/**
 * GET /api/teams/:id/members
 * List team members
 */
router.get('/:id/members', requireAuth, async (c) => {
  const userId = getUserId(c);
  
  const teamId = c.req.param('id');

  // Optimized: Combine permission check with members query
  const members = await c.env.DB.prepare(`
    SELECT tm.id, tm.user_id, tm.email, tm.role, tm.joined_at
    FROM team_members tm
    WHERE tm.team_id = ?
      AND EXISTS (
        SELECT 1 FROM team_members tm2
        WHERE tm2.team_id = tm.team_id AND tm2.user_id = ?
      )
    ORDER BY tm.joined_at ASC
  `).bind(teamId, userId).all();

  if (!members.results || members.results.length === 0) {
    return c.json({ error: 'Access denied', code: 'ACCESS_DENIED' }, 403);
  }

  return c.json({ members: members.results || [] });
});

const INVITE_TTL_MS = 7 * 24 * 3600 * 1000;
const MAX_PENDING_INVITES = 20;

/**
 * POST /api/teams/:id/members
 * Invite someone to the team (admin only). Nobody is added on the spot: the address gets an email with a
 * one-time link, and joins only when the owner of that address, logged in with it, accepts.
 * Every outcome answers the same way, so this cannot be used to find out which addresses have accounts.
 */
router.post('/:id/members', requireAuth, requireVerifiedEmail, async (c) => {
  const userId = getUserId(c);

  const teamId = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));

  const isAdmin = await checkTeamPermission(c.env.DB, teamId, userId, 'admin');
  if (!isAdmin) {
    return c.json({ error: 'Admin access required', code: 'ACCESS_DENIED' }, 403);
  }

  const { email, role = 'member' } = body;

  if (!['viewer', 'member', 'admin'].includes(role)) {
    return c.json({ error: 'Invalid role', code: 'INVALID_ROLE' }, 400);
  }

  if (typeof email !== 'string' || !isEmailShaped(email)) {
    return c.json({ error: 'Valid email required', code: 'INVALID_EMAIL' }, 400);
  }
  const address = email.toLowerCase();

  const team = await c.env.DB.prepare(`
    SELECT name, max_members, owner_id FROM teams WHERE id = ?
  `).bind(teamId).first();

  // Only the owner decides who gets admin rights (PUT and DELETE already enforce the same rule)
  if (role === 'admin' && userId !== team.owner_id) {
    return c.json({ error: 'Only the team owner can grant admin', code: 'OWNER_REQUIRED' }, 403);
  }

  const now = Date.now();
  const [{ count: members }, { count: pending }] = await Promise.all([
    c.env.DB.prepare('SELECT COUNT(*) AS count FROM team_members WHERE team_id = ?').bind(teamId).first(),
    c.env.DB.prepare(
      'SELECT COUNT(*) AS count FROM team_invites WHERE team_id = ? AND accepted_at IS NULL AND expires_at > ?'
    ).bind(teamId, now).first()
  ]);
  if (members + pending >= team.max_members) {
    return c.json({
      error: 'Team member limit reached (members plus pending invitations)',
      code: 'MEMBER_LIMIT_REACHED',
      max: team.max_members
    }, 400);
  }
  if (pending >= MAX_PENDING_INVITES) {
    return c.json({ error: 'Too many pending invitations', code: 'TOO_MANY_INVITES' }, 429);
  }

  // Mail budgets: what one account can send, and what one address can receive from anyone. The first is told;
  // the second answers as usual (it must not say anything about the address).
  if (await overBudget(c.env, `invites-by:${userId}`, 20, 86_400)) {
    return c.json({ error: 'Too many invitations sent today', code: 'TOO_MANY_INVITES' }, 429);
  }
  const addressFull = await overBudget(c.env, `invites-to:${await sha256hex(address)}`, 3, 86_400);

  const answer = () => c.json({
    success: true,
    message: 'If that address can be invited, an invitation has been emailed. It joins the team only when its owner accepts.'
  }, 201);

  const alreadyMember = await c.env.DB.prepare(
    'SELECT 1 AS yes FROM team_members WHERE team_id = ? AND email = ?'
  ).bind(teamId, address).first();

  // Sending (and the database work behind it) happens after the answer, so timing says nothing either
  const deliver = async () => {
    try {
      if (alreadyMember || addressFull) return;
      const token = generateResetToken(); // 256 random bits, hex
      let added = false;
      // A new invitation for the same address replaces the old one (this is also how it is re-sent)
      await c.env.DB.batch([
        c.env.DB.prepare('DELETE FROM team_invites WHERE team_id = ? AND email = ? AND accepted_at IS NULL').bind(teamId, address),
        // seats are counted inside the insert, so parallel invitations cannot all fit into the last one
        c.env.DB.prepare(`
          INSERT INTO team_invites (id, team_id, email, role, invited_by, token_hash, created_at, expires_at)
          SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8
          WHERE (SELECT COUNT(*) FROM team_members WHERE team_id = ?2)
              + (SELECT COUNT(*) FROM team_invites WHERE team_id = ?2 AND accepted_at IS NULL AND expires_at > ?7) < ?9
        `).bind(nanoid(16), teamId, address, role, userId, await sha256hex(token), now, now + INVITE_TTL_MS, team.max_members)
      ]).then(([, insert]) => { added = insert.meta.changes > 0; });
      if (!added) return;
      const inviter = await c.env.DB.prepare('SELECT display_name, email FROM users WHERE id = ?').bind(userId).first();
      const base = c.env.FRONTEND_URL || 'https://noteburner.work';
      const sent = await sendTeamInvitationEmail(
        c.env, address, plainName(team.name) || 'a team', plainName(inviter?.display_name) || plainName(inviter?.email?.split('@')[0]) || 'A teammate', role,
        `${base}/team-invite?token=${token}`
      );
      if (!sent) console.log('[DEV] Team invitation email not sent - check email service config');
    } catch (err) {
      console.error('Team invitation failed:', err);
    }
  };
  await afterResponse(c, deliver);
  return answer();
});

/**
 * GET /api/teams/:id/invites
 * Pending invitations (admin only)
 */
router.get('/:id/invites', requireAuth, async (c) => {
  const userId = getUserId(c);
  const teamId = c.req.param('id');
  if (!(await checkTeamPermission(c.env.DB, teamId, userId, 'admin'))) {
    return c.json({ error: 'Admin access required', code: 'ACCESS_DENIED' }, 403);
  }
  const rows = await c.env.DB.prepare(`
    SELECT id, email, role, created_at, expires_at FROM team_invites
    WHERE team_id = ? AND accepted_at IS NULL AND expires_at > ?
    ORDER BY created_at DESC
  `).bind(teamId, Date.now()).all();
  return c.json({ invites: rows.results || [] });
});

/**
 * DELETE /api/teams/:id/invites/:inviteId
 * Withdraw a pending invitation (admin only)
 */
router.delete('/:id/invites/:inviteId', requireAuth, async (c) => {
  const userId = getUserId(c);
  const teamId = c.req.param('id');
  if (!(await checkTeamPermission(c.env.DB, teamId, userId, 'admin'))) {
    return c.json({ error: 'Admin access required', code: 'ACCESS_DENIED' }, 403);
  }
  const gone = await c.env.DB.prepare(
    'DELETE FROM team_invites WHERE id = ? AND team_id = ? AND accepted_at IS NULL RETURNING id'
  ).bind(c.req.param('inviteId'), teamId).first();
  if (!gone) return c.json({ error: 'Invitation not found', code: 'NOT_FOUND' }, 404);
  return c.json({ success: true });
});

/**
 * POST /api/teams/invites/accept  { token }
 * Join a team from an emailed invitation. The caller must be logged in with the verified account whose address
 * the invitation was sent to. Every way of failing answers the same, so a token reveals nothing to anyone else.
 */
router.post('/invites/accept', requireAuth, rateLimitMiddleware(10, 300), async (c) => {
  const userId = getUserId(c);
  const { token } = await c.req.json().catch(() => ({}));
  const refuse = () => c.json({
    error: 'This invitation is invalid, has expired, or was sent to a different address',
    code: 'INVITE_INVALID'
  }, 404);
  if (typeof token !== 'string' || token.length < 16 || token.length > 200) return refuse();

  const now = Date.now();
  const tokenHash = await sha256hex(token);
  const invite = await c.env.DB.prepare(`
    SELECT i.id, i.team_id, i.email, i.role, t.name AS team_name, t.max_members
    FROM team_invites i JOIN teams t ON t.id = i.team_id
    WHERE i.token_hash = ? AND i.accepted_at IS NULL AND i.expires_at > ?
  `).bind(tokenHash, now).first();
  const user = await c.env.DB.prepare('SELECT email, email_verified FROM users WHERE id = ?').bind(userId).first();
  if (!invite || !user || user.email !== invite.email || user.email_verified !== 1) return refuse();

  const { count } = await c.env.DB.prepare('SELECT COUNT(*) AS count FROM team_members WHERE team_id = ?').bind(invite.team_id).first();
  if (count >= invite.max_members) {
    return c.json({ error: 'This team is full', code: 'MEMBER_LIMIT_REACHED' }, 409);
  }

  // Claim the invitation first: two simultaneous accepts cannot both win
  const claimed = await c.env.DB.prepare(
    'UPDATE team_invites SET accepted_at = ? WHERE id = ? AND accepted_at IS NULL RETURNING id'
  ).bind(now, invite.id).first();
  if (!claimed) return refuse();

  try {
    const joined = await c.env.DB.prepare(`
      INSERT INTO team_members (id, team_id, user_id, email, role)
      SELECT ?1, ?2, ?3, ?4, ?5 WHERE (SELECT COUNT(*) FROM team_members WHERE team_id = ?2) < ?6
    `).bind(nanoid(16), invite.team_id, userId, invite.email, invite.role, invite.max_members).run();
    if (!joined.meta.changes) {
      // someone else took the last seat: the invitation stays usable for when one frees up
      await c.env.DB.prepare('UPDATE team_invites SET accepted_at = NULL WHERE id = ?').bind(invite.id).run();
      return c.json({ error: 'This team is full', code: 'MEMBER_LIMIT_REACHED' }, 409);
    }
  } catch (err) {
    if (!/UNIQUE/i.test(String(err?.message))) throw err; // already a member: accepting again is harmless
  }
  return c.json({ success: true, team: { id: invite.team_id, name: invite.team_name }, role: invite.role });
});

/**
 * PUT /api/teams/:teamId/members/:memberId
 * Update member role (admin only)
 */
router.put('/:teamId/members/:memberId', requireAuth, async (c) => {
  const userId = getUserId(c);
  
  const teamId = c.req.param('teamId');
  const memberId = c.req.param('memberId');
  const body = await c.req.json();

  const isAdmin = await checkTeamPermission(c.env.DB, teamId, userId, 'admin');
  if (!isAdmin) {
    return c.json({ error: 'Admin access required', code: 'ACCESS_DENIED' }, 403);
  }

  const { role } = body;
  const validRoles = ['viewer', 'member', 'admin'];

  if (!validRoles.includes(role)) {
    return c.json({ error: 'Invalid role', code: 'INVALID_ROLE' }, 400);
  }

  // The owner's membership can't be changed, and only the owner can change another admin's role
  const target = await c.env.DB.prepare(`
    SELECT tm.user_id, tm.role, t.owner_id
    FROM team_members tm JOIN teams t ON tm.team_id = t.id
    WHERE tm.id = ? AND tm.team_id = ?
  `).bind(memberId, teamId).first();
  if (!target) {
    return c.json({ error: 'Member not found', code: 'NOT_FOUND' }, 404);
  }
  if (target.user_id === target.owner_id) {
    return c.json({ error: 'The team owner\'s role cannot be changed', code: 'CANNOT_MODIFY_OWNER' }, 403);
  }
  if ((target.role === 'admin' || role === 'admin') && userId !== target.owner_id) {
    return c.json({ error: 'Only the team owner can grant or revoke admin', code: 'OWNER_REQUIRED' }, 403);
  }

  await c.env.DB.prepare(`
    UPDATE team_members SET role = ? WHERE id = ? AND team_id = ?
  `).bind(role, memberId, teamId).run();

  return c.json({ success: true, message: 'Member role updated' });
});

/**
 * DELETE /api/teams/:teamId/members/:memberId
 * Remove team member (admin only)
 */
router.delete('/:teamId/members/:memberId', requireAuth, async (c) => {
  const userId = getUserId(c);
  
  const teamId = c.req.param('teamId');
  const memberId = c.req.param('memberId');

  const isAdmin = await checkTeamPermission(c.env.DB, teamId, userId, 'admin');
  if (!isAdmin) {
    return c.json({ error: 'Admin access required', code: 'ACCESS_DENIED' }, 403);
  }

  // Don't allow removing the owner
  const member = await c.env.DB.prepare(`
    SELECT tm.user_id, t.owner_id
    FROM team_members tm
    JOIN teams t ON tm.team_id = t.id
    WHERE tm.id = ? AND tm.team_id = ?
  `).bind(memberId, teamId).first();

  if (member && member.user_id === member.owner_id) {
    return c.json({ error: 'Cannot remove team owner', code: 'CANNOT_REMOVE_OWNER' }, 400);
  }

  if (member) {
    const targetRole = await c.env.DB.prepare('SELECT role FROM team_members WHERE id = ? AND team_id = ?')
      .bind(memberId, teamId).first();
    if (targetRole?.role === 'admin' && userId !== member.owner_id) {
      return c.json({ error: 'Only the team owner can remove an admin', code: 'OWNER_REQUIRED' }, 403);
    }
  }

  await c.env.DB.prepare(`
    DELETE FROM team_members WHERE id = ? AND team_id = ?
  `).bind(memberId, teamId).run();

  return c.json({ success: true, message: 'Member removed' });
});

/**
 * GET /api/teams/:id/messages
 * List team messages (metadata only, never content). Burned messages are gone; see /stats.
 */
router.get('/:id/messages', requireAuth, async (c) => {
  const userId = getUserId(c);
  const teamId = c.req.param('id');
  const limit = Math.min(Math.max(Number.parseInt(c.req.query('limit') || '50') || 50, 1), 200);
  const offset = Math.max(Number.parseInt(c.req.query('offset') || '0') || 0, 0);

  if (!(await checkTeamPermission(c.env.DB, teamId, userId, 'viewer'))) {
    return c.json({ error: 'Access denied', code: 'ACCESS_DENIED' }, 403);
  }

  const [list, count] = await Promise.all([
    c.env.DB.prepare(`
      SELECT id, created_at, expires_at, view_count, max_views, custom_slug IS NOT NULL AS has_custom_slug, user_id AS created_by
      FROM messages
      WHERE team_id = ? AND accessed = 0
      ORDER BY created_at DESC
      LIMIT ? OFFSET ?
    `).bind(teamId, limit, offset).all(),
    c.env.DB.prepare(
      `SELECT COUNT(*) AS total FROM messages WHERE team_id = ? AND accessed = 0`
    ).bind(teamId).first()
  ]);

  const total = count?.total || 0;
  return c.json({
    messages: list.results || [],
    pagination: { total, limit, offset, has_more: offset + limit < total }
  });
});

/**
 * GET /api/teams/:id/stats
 * Team usage statistics (admins). Totals come from the daily counters, because burned
 * messages are deleted; "active" figures describe what still exists.
 */
router.get('/:id/stats', requireAuth, async (c) => {
  const userId = getUserId(c);
  const teamId = c.req.param('id');

  if (!(await checkTeamPermission(c.env.DB, teamId, userId, 'admin'))) {
    return c.json({ error: 'Admin access required', code: 'ACCESS_DENIED' }, 403);
  }

  const [totals, active, members, recent] = await Promise.all([
    c.env.DB.prepare(`
      SELECT COALESCE(SUM(messages_created), 0) AS created,
             COALESCE(SUM(messages_viewed), 0) AS viewed,
             COALESCE(SUM(messages_burned), 0) AS burned
      FROM team_stats WHERE team_id = ?
    `).bind(teamId).first(),
    c.env.DB.prepare(
      `SELECT COUNT(*) AS n FROM messages WHERE team_id = ? AND accessed = 0`
    ).bind(teamId).first(),
    c.env.DB.prepare(`SELECT COUNT(*) AS n FROM team_members WHERE team_id = ?`).bind(teamId).first(),
    c.env.DB.prepare(`
      SELECT date, messages_created, messages_viewed, messages_burned
      FROM team_stats
      WHERE team_id = ? AND date >= date('now', '-30 days')
      ORDER BY date DESC
    `).bind(teamId).all()
  ]);

  return c.json({
    stats: {
      total_messages: totals.created,
      viewed_messages: totals.viewed,
      total_views: totals.viewed,
      burned_messages: totals.burned,
      active_messages: active.n,
      member_count: members.n,
      recent_activity: recent.results || []
    }
  });
});

export default router;
