import { useContext, useEffect, useState } from 'react';
import { Monitor, Moon, Settings, Sun } from 'lucide-react';
import { useI18n } from '../contexts/I18nContext';
import { ThemeContext } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { API_BASE } from '../utils/apiBase';
import { getAuthHeadersWithJSON } from '../utils/session';

const SCHEMES = [
  { value: 'system', Icon: Monitor },
  { value: 'light', Icon: Sun },
  { value: 'dark', Icon: Moon },
];

/** Settings that live in this browser only. For now: the theme (System, Light or Dark). */
export default function SettingsPage() {
  const { t } = useI18n();
  const { scheme, setScheme } = useContext(ThemeContext);
  const { user } = useAuth();
  const [resend, setResend] = useState('idle'); // idle | sending | sent | failed

  const resendConfirmation = async () => {
    setResend('sending');
    try {
      const res = await fetch(`${API_BASE}/api/auth/resend-verification`, { method: 'POST', headers: getAuthHeadersWithJSON(), body: '{}' });
      setResend(res.ok ? 'sent' : 'failed');
    } catch {
      setResend('failed');
    }
  };

  useEffect(() => {
    document.title = `NoteBurner - ${t('settings.title')}`;
    window.scrollTo(0, 0);
  }, [t]);

  return (
    <div className="min-h-[calc(100vh-8rem)] bg-gray-50 dark:bg-gray-900 py-12">
      <div className="max-w-2xl mx-auto px-4">
        <div className="card">
          <div className="text-center mb-8">
            <Settings className="w-12 h-12 text-blue-600 dark:text-blue-500 mx-auto mb-4" aria-hidden="true" />
            <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-2">{t('settings.title')}</h1>
            <p className="text-gray-600 dark:text-gray-300">{t('settings.intro')}</p>
          </div>

          <fieldset>
            <legend className="text-lg font-semibold text-gray-900 dark:text-white mb-1">{t('settings.themeLegend')}</legend>
            <p id="theme-help" className="text-sm text-gray-600 dark:text-gray-300 mb-4">{t('settings.themeHelp')}</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {SCHEMES.map(({ value, Icon }) => (
                <label
                  key={value}
                  className="flex items-center gap-3 p-4 rounded-lg border border-gray-300 dark:border-gray-600 cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-700 has-[:checked]:border-blue-600 has-[:checked]:bg-blue-50 dark:has-[:checked]:bg-gray-700 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-blue-600"
                >
                  <input
                    type="radio"
                    name="scheme"
                    value={value}
                    checked={scheme === value}
                    onChange={() => setScheme(value)}
                    aria-describedby="theme-help"
                    className="w-4 h-4 accent-blue-600"
                  />
                  <Icon className="w-5 h-5 text-gray-700 dark:text-gray-200" aria-hidden="true" />
                  <span className="font-medium text-gray-900 dark:text-white">{t(`a11y.theme_${value}`)}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {user && user.emailVerified === false && (
            <section className="mt-8" aria-labelledby="verify-title">
              <h2 id="verify-title" className="text-lg font-semibold text-gray-900 dark:text-white mb-1">{t('settings.verifyTitle')}</h2>
              <p className="text-sm text-gray-600 dark:text-gray-300 mb-4">{t('settings.verifyHelp')}</p>
              <button type="button" className="btn-secondary" onClick={resendConfirmation} disabled={resend === 'sending' || resend === 'sent'}>
                {t('settings.verifyBtn')}
              </button>
              {resend === 'sent' && <output className="mt-3 block text-sm text-green-700 dark:text-green-400">{t('settings.verifySent')}</output>}
              {resend === 'failed' && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-400">{t('settings.verifyFailed')}</p>}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
