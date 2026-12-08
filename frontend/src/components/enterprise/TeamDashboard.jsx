import { useState, useEffect, useRef, useCallback } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getAuthHeaders, getAuthHeadersWithJSON } from '../../utils/session';
import { useI18n } from '../../contexts/I18nContext';
import { API_BASE } from '../../utils/apiBase';
import { confirmDialog, alertDialog } from '../../utils/dialog';
import { useModalA11y } from '../../hooks/useModalA11y';

export default function TeamDashboard() {
  const { teamId } = useParams();
  const [team, setTeam] = useState(null);
  const [members, setMembers] = useState([]);
  const [invites, setInvites] = useState([]);
  const [messages, setMessages] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('overview');
  const [showInviteModal, setShowInviteModal] = useState(false);
  const inviteDialogRef = useRef(null);
  useModalA11y(inviteDialogRef, showInviteModal, () => setShowInviteModal(false));
  const [newMemberEmail, setNewMemberEmail] = useState('');
  const [newMemberRole, setNewMemberRole] = useState('member');
  const { t } = useI18n();

  const loadTeamData = useCallback(async () => {
    try {
      setLoading(true);
      
      // Load team details
      const teamRes = await fetch(`${API_BASE}/api/teams/${teamId}`, {
        headers: getAuthHeaders()
      });
      const teamData = await teamRes.json();
      setTeam(teamData.team);

      // Load members
      const membersRes = await fetch(`${API_BASE}/api/teams/${teamId}/members`, {
        headers: getAuthHeaders()
      });
      const membersData = await membersRes.json();
      setMembers(membersData.members || []);

      // Pending invitations (admins only; anyone else just gets none)
      const invitesRes = await fetch(`${API_BASE}/api/teams/${teamId}/invites`, {
        headers: getAuthHeaders()
      });
      setInvites(invitesRes.ok ? (await invitesRes.json()).invites || [] : []);

      // Load messages
      const messagesRes = await fetch(`${API_BASE}/api/teams/${teamId}/messages?limit=20`, {
        headers: getAuthHeaders()
      });
      const messagesData = await messagesRes.json();
      setMessages(messagesData.messages || []);

      // Load stats
      const statsRes = await fetch(`${API_BASE}/api/teams/${teamId}/stats`, {
        headers: getAuthHeaders()
      });
      const statsData = await statsRes.json();
      setStats(statsData.stats);

    } catch (err) {
      console.error('Failed to load team data:', err);
    } finally {
      setLoading(false);
    }
  }, [teamId]);

  useEffect(() => {
    if (teamId) {
      void loadTeamData();
    }
  }, [teamId, loadTeamData]);

  const handleInviteMember = async (e) => {
    e.preventDefault();
    
    try {
      const response = await fetch(`${API_BASE}/api/teams/${teamId}/members`, {
        method: 'POST',
        headers: getAuthHeadersWithJSON(),
        body: JSON.stringify({
          email: newMemberEmail,
          role: newMemberRole
        })
      });

      if (!response.ok) throw new Error(t('teamDashboard.inviteFailed'));

      setNewMemberEmail('');
      setNewMemberRole('member');
      setShowInviteModal(false);
      await alertDialog(t('teamDashboard.inviteSent'));
      // The invitation is saved just after the answer is sent, so give it a moment before listing
      setTimeout(() => { void loadTeamData(); }, 800);
    } catch (err) {
      await alertDialog('Error: ' + err.message);
    }
  };

  const handleWithdrawInvite = async (inviteId) => {
    try {
      const response = await fetch(`${API_BASE}/api/teams/${teamId}/invites/${inviteId}`, {
        method: 'DELETE',
        headers: getAuthHeaders()
      });
      if (!response.ok) throw new Error(t('teamDashboard.inviteFailed'));
      setInvites((prev) => prev.filter((i) => i.id !== inviteId));
    } catch (err) {
      await alertDialog('Error: ' + err.message);
    }
  };

  const handleRemoveMember = async (memberId) => {
    if (!(await confirmDialog('Remove this member from the team?'))) return;

    try {
      const response = await fetch(`${API_BASE}/api/teams/${teamId}/members/${memberId}`, {
        method: 'DELETE',
        headers: getAuthHeaders()
      });
      if (!response.ok) throw new Error('Failed to remove member');
      void loadTeamData();
    } catch (err) {
      await alertDialog('Error: ' + err.message);
    }
  };

  const handleUpdateRole = async (memberId, newRole) => {
    try {
      const response = await fetch(`${API_BASE}/api/teams/${teamId}/members/${memberId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders()
        },
        body: JSON.stringify({ role: newRole })
      });
      if (!response.ok) throw new Error('Failed to change role');
      void loadTeamData();
    } catch (err) {
      await alertDialog('Error: ' + err.message);
    }
  };

  if (loading) {
    return <div className="text-center py-12 text-gray-900 dark:text-gray-100">{t('teamDashboard.loading')}</div>;
  }

  if (!team) {
    return <div className="text-center py-12 text-gray-900 dark:text-gray-100">{t('teamDashboard.notFound')}</div>;
  }

  return (
    <div className="max-w-7xl mx-auto p-6">
      {/* Team Header */}
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow border border-gray-200 dark:border-gray-700 p-6 mb-6">
        <div className="flex justify-between items-start mb-4">
          <div>
            <h1 className="text-3xl font-bold text-gray-900 dark:text-white">{team.name}</h1>
            <div className="flex gap-4 mt-2">
              <span className="px-3 py-1 bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 rounded-full text-sm font-medium capitalize">
                {t('teamDashboard.planBadge', { plan: team.plan })}
              </span>
              <span className="text-gray-500 dark:text-gray-400 text-sm">
                {t('teamDashboard.memberCount', { count: members.length, max: team.max_members })}
              </span>
            </div>
          </div>
        </div>
        
        {/* Quick Actions */}
        <div className="flex gap-3">
          <Link
            to={`/teams/${teamId}/branding`}
            className="px-4 py-2 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 font-medium"
          >
            🎨 {t('teamDashboard.brandingBtn')}
          </Link>
          <Link
            to={`/teams/${teamId}/compliance`}
            className="px-4 py-2 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 font-medium"
          >
            🔒 {t('teamDashboard.complianceBtn')}
          </Link>
          <Link
            to="/api-keys"
            className="px-4 py-2 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 font-medium"
          >
            🔑 {t('teamDashboard.apiKeysBtn')}
          </Link>
        </div>
      </div>

      {/* Stats Cards */}
      {stats && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow border border-gray-200 dark:border-gray-700 p-4">
            <div className="text-sm text-gray-600 dark:text-gray-400 mb-1">{t('teamDashboard.statMessages')}</div>
            <div className="text-2xl font-bold text-gray-900 dark:text-white">{stats.total_messages || 0}</div>
          </div>
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow border border-gray-200 dark:border-gray-700 p-4">
            <div className="text-sm text-gray-600 dark:text-gray-400 mb-1">{t('teamDashboard.statBurned')}</div>
            <div className="text-2xl font-bold text-red-600 dark:text-red-400">{stats.burned_messages || 0}</div>
          </div>
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow border border-gray-200 dark:border-gray-700 p-4">
            <div className="text-sm text-gray-600 dark:text-gray-400 mb-1">{t('teamDashboard.statViews')}</div>
            <div className="text-2xl font-bold text-blue-600 dark:text-blue-400">{stats.total_views || 0}</div>
          </div>
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow border border-gray-200 dark:border-gray-700 p-4">
            <div className="text-sm text-gray-600 dark:text-gray-400 mb-1">{t('teamDashboard.statActiveMembers')}</div>
            <div className="text-2xl font-bold text-green-700 dark:text-green-400">{stats.member_count || 0}</div>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="border-b border-gray-200 dark:border-gray-700 mb-6">
        <nav className="flex gap-8">
          <button
            onClick={() => setActiveTab('overview')}
            className={`pb-3 font-medium ${
              activeTab === 'overview'
                ? 'border-b-2 border-amber-500 text-amber-700 dark:text-amber-400'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
            }`}
          >
            {t('teamDashboard.tabOverview')}
          </button>
          <button
            onClick={() => setActiveTab('members')}
            className={`pb-3 font-medium ${
              activeTab === 'members'
                ? 'border-b-2 border-amber-500 text-amber-700 dark:text-amber-400'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
            }`}
          >
            {t('teamDashboard.tabMembers')}
          </button>
          <button
            onClick={() => setActiveTab('messages')}
            className={`pb-3 font-medium ${
              activeTab === 'messages'
                ? 'border-b-2 border-amber-500 text-amber-700 dark:text-amber-400'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
            }`}
          >
            {t('teamDashboard.tabMessages')}
          </button>
        </nav>
      </div>

      {/* Tab Content */}
      {activeTab === 'overview' && (
        <div className="grid gap-6">
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow border border-gray-200 dark:border-gray-700 p-6">
            <h2 className="text-xl font-bold mb-4 text-gray-900 dark:text-white">{t('teamDashboard.recentActivity')}</h2>
            {stats?.recent_activity && stats.recent_activity.length > 0 ? (
              <div className="space-y-2">
                {stats.recent_activity.slice(0, 7).map((day) => (
                  <div key={day.date} className="flex justify-between items-center py-2 border-b border-gray-100 dark:border-gray-700">
                    <span className="text-gray-600 dark:text-gray-400">{new Date(day.date).toLocaleDateString()}</span>
                    <div className="flex gap-4 text-sm">
                      <span className="text-green-700 dark:text-green-400">+{day.messages_created} {t('teamDashboard.created')}</span>
                      <span className="text-blue-600 dark:text-blue-400">{day.messages_viewed} {t('teamDashboard.viewed')}</span>
                      <span className="text-red-600 dark:text-red-400">{day.messages_burned} {t('teamDashboard.burned')}</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-gray-500 dark:text-gray-400">{t('teamDashboard.noActivity')}</p>
            )}
          </div>
        </div>
      )}

      {activeTab === 'members' && (
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow border border-gray-200 dark:border-gray-700">
          <div className="p-6 border-b border-gray-200 dark:border-gray-700 flex justify-between items-center">
            <h2 className="text-xl font-bold text-gray-900 dark:text-white">{t('teamDashboard.membersTitle')}</h2>
            <button
              onClick={() => setShowInviteModal(true)}
              className="px-4 py-2 bg-amber-700 text-white rounded-lg hover:bg-amber-800"
            >
              {t('teamDashboard.inviteBtn')}
            </button>
          </div>

          <div className="overflow-x-auto">
<table className="w-full">
            <thead className="bg-gray-50 dark:bg-gray-900">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">{t('teamDashboard.colEmail')}</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">{t('teamDashboard.colRole')}</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">{t('teamDashboard.colJoined')}</th>
                <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">{t('teamDashboard.colActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
              {members.map((member) => (
                <tr key={member.id}>
                  <td className="px-6 py-4 text-sm text-gray-900 dark:text-gray-100">{member.email}</td>
                  <td className="px-6 py-4">
                    <select
                      aria-label={`${t('a11y.memberRole')}: ${member.email}`}
                      value={member.role}
                      onChange={(e) => handleUpdateRole(member.id, e.target.value)}
                      className="text-sm border border-gray-300 dark:border-gray-600 rounded px-2 py-1 bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                    >
                      <option value="viewer">{t('teamDashboard.roleViewer')}</option>
                      <option value="member">{t('teamDashboard.roleMember')}</option>
                      <option value="admin">{t('teamDashboard.roleAdmin')}</option>
                    </select>
                  </td>
                  <td className="px-6 py-4 text-sm text-gray-500 dark:text-gray-400">
                    {new Date(member.joined_at).toLocaleDateString()}
                  </td>
                  <td className="px-6 py-4 text-right">
                    <button
                      onClick={() => handleRemoveMember(member.id)}
                      className="text-red-600 dark:text-red-400 hover:text-red-800 dark:hover:text-red-300 text-sm"
                    >
                      {t('teamDashboard.removeBtn')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
</div>

          {invites.length > 0 && (
            <div className="p-6 border-t border-gray-200 dark:border-gray-700">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-3">{t('teamDashboard.pendingTitle')}</h3>
              <ul className="divide-y divide-gray-200 dark:divide-gray-700">
                {invites.map((invite) => (
                  <li key={invite.id} className="py-3 flex items-center justify-between gap-4 text-sm">
                    <span className="text-gray-900 dark:text-gray-100 break-all">
                      {invite.email} <span className="text-gray-500 dark:text-gray-400">({invite.role})</span>
                    </span>
                    <span className="text-gray-500 dark:text-gray-400 whitespace-nowrap">
                      {t('teamDashboard.pendingExpires')} {new Date(invite.expires_at).toLocaleDateString()}
                    </span>
                    <button
                      onClick={() => handleWithdrawInvite(invite.id)}
                      className="text-red-600 dark:text-red-400 hover:text-red-800 dark:hover:text-red-300"
                    >
                      {t('teamDashboard.withdrawBtn')}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {activeTab === 'messages' && (
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow border border-gray-200 dark:border-gray-700">
          <div className="p-6 border-b border-gray-200 dark:border-gray-700">
            <h2 className="text-xl font-bold text-gray-900 dark:text-white">{t('teamDashboard.messagesTitle')}</h2>
          </div>

          {messages.length === 0 ? (
            <div className="text-center py-12 text-gray-500 dark:text-gray-400">{t('teamDashboard.noMessages')}</div>
          ) : (
            <div className="overflow-x-auto">
<table className="w-full">
              <thead className="bg-gray-50 dark:bg-gray-900">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">{t('teamDashboard.colId')}</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">{t('teamDashboard.colCreated')}</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">{t('teamDashboard.colExpires')}</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">{t('teamDashboard.colViews')}</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">{t('teamDashboard.colStatus')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                {messages.map((msg) => (
                  <tr key={msg.id}>
                    <td className="px-6 py-4 text-sm font-mono text-gray-900 dark:text-gray-100">{msg.id}</td>
                    <td className="px-6 py-4 text-sm text-gray-500 dark:text-gray-400">
                      {new Date(msg.created_at).toLocaleDateString()}
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-500 dark:text-gray-400">
                      {new Date(msg.expires_at).toLocaleDateString()}
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-500 dark:text-gray-400">
                      {msg.view_count} / {msg.max_views}
                    </td>
                    <td className="px-6 py-4">
                      {msg.burned_at ? (
                        <span className="px-2 py-1 text-xs rounded-full bg-red-100 dark:bg-red-900/40 text-red-800 dark:text-red-300">
                          {t('teamDashboard.statusBurned')}
                        </span>
                      ) : (
                        <span className="px-2 py-1 text-xs rounded-full bg-green-100 dark:bg-green-900/40 text-green-800 dark:text-green-300">
                          {t('teamDashboard.statusActive')}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
</div>
          )}
        </div>
      )}

      {/* Invite Member Modal */}
      {showInviteModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
          <dialog open ref={inviteDialogRef} aria-modal="true" aria-labelledby="invite-member-title" tabIndex={-1} className="bg-white dark:bg-gray-800 rounded-lg max-w-md w-full p-6">
            <h2 id="invite-member-title" className="text-2xl font-bold mb-4 text-gray-900 dark:text-white">{t('teamDashboard.inviteModalTitle')}</h2>
            <form onSubmit={handleInviteMember}>
              <div className="mb-4">
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">{t('teamDashboard.inviteEmailLabel')}</label>
                <input
                  type="email"
                  aria-label={t('teamDashboard.inviteEmailLabel')}
                  value={newMemberEmail}
                  onChange={(e) => setNewMemberEmail(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                  required
                />
              </div>

              <div className="mb-6">
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">{t('teamDashboard.inviteRoleLabel')}</label>
                <select
                  aria-label={t('teamDashboard.inviteRoleLabel')}
                  value={newMemberRole}
                  onChange={(e) => setNewMemberRole(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                >
                  <option value="viewer">{t('teamDashboard.roleViewerFull')}</option>
                  <option value="member">{t('teamDashboard.roleMemberFull')}</option>
                  <option value="admin">{t('teamDashboard.roleAdminFull')}</option>
                </select>
              </div>

              <div className="flex gap-3">
                <button
                  type="submit"
                  className="flex-1 px-4 py-2 bg-amber-700 dark:bg-amber-700 text-white rounded-lg hover:bg-amber-800 dark:hover:bg-amber-700"
                >
                  {t('teamDashboard.sendInviteBtn')}
                </button>
                <button
                  type="button"
                  onClick={() => setShowInviteModal(false)}
                  className="flex-1 px-4 py-2 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700"
                >
                  {t('teamDashboard.cancelBtn')}
                </button>
              </div>
            </form>
          </dialog>
        </div>
      )}
    </div>
  );
}
