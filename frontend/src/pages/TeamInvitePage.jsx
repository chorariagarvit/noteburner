import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useI18n } from '../contexts/I18nContext';
import { API_BASE } from '../utils/apiBase';
import { getAuthHeadersWithJSON } from '../utils/session';

/**
 * Accept an emailed team invitation. Joining is an explicit click, by the account the invitation was sent to:
 * opening the link never adds anyone by itself.
 */
export default function TeamInvitePage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const { isAuthenticated, loading: authLoading } = useAuth();
  const { t } = useI18n();
  const [state, setState] = useState('ready'); // ready | joining | joined | error
  const [message, setMessage] = useState('');
  const [team, setTeam] = useState(null);

  useEffect(() => { document.title = 'NoteBurner - Team invitation'; }, []);

  const accept = async () => {
    setState('joining');
    try {
      const res = await fetch(`${API_BASE}/api/teams/invites/accept`, {
        method: 'POST',
        headers: getAuthHeadersWithJSON(),
        body: JSON.stringify({ token })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        // The one-time token has done its job: take it out of the address bar and history
        globalThis.history.replaceState({}, document.title, globalThis.location.pathname);
        setTeam(data.team);
        setState('joined');
      } else {
        setMessage(res.status === 409 ? t('teamInvite.teamFull') : t('teamInvite.invalid'));
        setState('error');
      }
    } catch {
      setMessage(t('teamInvite.networkError'));
      setState('error');
    }
  };

  // After logging in, come straight back to this invitation
  const here = encodeURIComponent(`/team-invite?token=${token || ''}`);

  let body;
  if (!token) {
    body = <p className="text-red-700 dark:text-red-400">{t('teamInvite.missingToken')}</p>;
  } else if (authLoading) {
    body = <p className="text-gray-600 dark:text-gray-300">…</p>;
  } else if (state === 'joined') {
    body = (
      <>
        <p className="text-green-700 dark:text-green-400 mb-4">{t('teamInvite.success')}</p>
        <Link to={team ? `/teams/${team.id}` : '/teams'} className="btn-primary inline-block">{t('teamInvite.goToTeam')}</Link>
      </>
    );
  } else if (!isAuthenticated) {
    body = (
      <>
        <p className="text-gray-600 dark:text-gray-300 mb-4">{t('teamInvite.loginFirst')}</p>
        <div className="flex gap-3 justify-center">
          <Link to={`/login?redirect=${here}`} className="btn-primary inline-block">{t('teamInvite.loginBtn')}</Link>
          <Link to="/signup" className="btn-secondary inline-block">{t('teamInvite.signupBtn')}</Link>
        </div>
      </>
    );
  } else {
    body = (
      <>
        {state === 'error' && <p role="alert" className="text-red-700 dark:text-red-400 mb-4">{message}</p>}
        <button type="button" onClick={accept} disabled={state === 'joining'} className="btn-primary">
          {state === 'joining' ? t('teamInvite.accepting') : t('teamInvite.acceptBtn')}
        </button>
      </>
    );
  }

  return (
    <div className="min-h-[calc(100vh-8rem)] flex items-center justify-center px-4">
      <div className="max-w-md w-full bg-white dark:bg-gray-800 rounded-xl shadow p-8 text-center">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">{t('teamInvite.title')}</h1>
        {body}
      </div>
    </div>
  );
}
