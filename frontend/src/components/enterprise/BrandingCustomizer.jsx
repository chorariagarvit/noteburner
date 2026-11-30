import { useState, useEffect, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { getAuthHeaders, getAuthHeadersWithJSON } from '../../utils/session';
import { useI18n } from '../../contexts/I18nContext';
import { API_BASE } from '../../utils/apiBase';
import { readableTextColor } from '../../utils/color';
import StatusMessage from '../StatusMessage';

export default function BrandingCustomizer() {
  const { teamId } = useParams();
  const { t } = useI18n();
  const [branding, setBranding] = useState({
    primary_color: '#f59e0b',
    secondary_color: '#1f2937',
    logo_url: null,
    custom_favicon: null,
    white_label: false,
    custom_footer: null
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);

  const loadBranding = useCallback(async () => {
    try {
      const response = await fetch(`${API_BASE}/api/branding/${teamId}`, {
        headers: getAuthHeaders()
      });
      const data = await response.json();
      setBranding(data.branding);
    } catch (err) {
      console.error('Failed to load branding:', err);
    } finally {
      setLoading(false);
    }
  }, [teamId]);

  useEffect(() => {
    void loadBranding();
  }, [loadBranding]);

  const handleSave = async () => {
    setSaving(true);
    setMessage(null);

    try {
      const response = await fetch(`${API_BASE}/api/branding/${teamId}`, {
        method: 'PUT',
        headers: getAuthHeadersWithJSON(),
        body: JSON.stringify(branding)
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to save branding');
      }

      setMessage({ type: 'success', text: 'Branding saved successfully!' });
      void loadBranding();
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveLogo = async () => {
    try {
      await fetch(`${API_BASE}/api/branding/${teamId}/logo`, {
        method: 'DELETE',
        headers: getAuthHeaders()
      });
      setBranding({ ...branding, logo_url: null });
      setMessage({ type: 'success', text: 'Logo removed' });
    } catch {
      // Intentionally not logged: the failure is reported to the caller/user below
      setMessage({ type: 'error', text: 'Failed to remove logo' });
    }
  };

  if (loading) {
    return <div className="text-center py-12 text-gray-900 dark:text-gray-100">{t('branding.loading')}</div>;
  }

  return (
    <div className="max-w-4xl mx-auto p-6">
      <div className="mb-6">
        <h1 className="text-3xl font-bold text-gray-900 dark:text-white">{t('branding.title')}</h1>
        <p className="text-gray-600 dark:text-gray-300 mt-2">
          {t('branding.subtitle')}
        </p>
      </div>

      {message && (
        <StatusMessage type={message.type} className={`mb-6 px-4 py-3 rounded-lg ${
          message.type === 'success' 
            ? 'bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 text-green-800 dark:text-green-200'
            : 'bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
        }`}>
          {message.text}
        </StatusMessage>
      )}

      <div className="grid md:grid-cols-2 gap-8">
        {/* Settings Panel */}
        <div className="space-y-6">
          {/* Colors */}
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow border border-gray-200 dark:border-gray-700 p-6">
            <h2 className="text-xl font-bold mb-4 text-gray-900 dark:text-white">{t('branding.colorsTitle')}</h2>
            
            <div className="space-y-4">
              <div>
                <label htmlFor="brand-primary" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  {t('branding.primaryColor')}
                </label>
                <div className="flex gap-2">
                  <input
                    id="brand-primary"
                    type="color"
                    value={branding.primary_color}
                    onChange={(e) => setBranding({ ...branding, primary_color: e.target.value })}
                    className="h-10 w-20 rounded border border-gray-300 dark:border-gray-600 cursor-pointer"
                  />
                  <input
                    type="text"
                    aria-label={`${t('branding.primaryColor')} (hex)`}
                    value={branding.primary_color}
                    onChange={(e) => setBranding({ ...branding, primary_color: e.target.value })}
                    className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg font-mono text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                    placeholder="#f59e0b"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="brand-secondary" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  {t('branding.secondaryColor')}
                </label>
                <div className="flex gap-2">
                  <input
                    id="brand-secondary"
                    type="color"
                    value={branding.secondary_color}
                    onChange={(e) => setBranding({ ...branding, secondary_color: e.target.value })}
                    className="h-10 w-20 rounded border border-gray-300 dark:border-gray-600 cursor-pointer"
                  />
                  <input
                    type="text"
                    aria-label={`${t('branding.secondaryColor')} (hex)`}
                    value={branding.secondary_color}
                    onChange={(e) => setBranding({ ...branding, secondary_color: e.target.value })}
                    className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg font-mono text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                    placeholder="#1f2937"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Logo */}
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow border border-gray-200 dark:border-gray-700 p-6">
            <h2 className="text-xl font-bold mb-4 text-gray-900 dark:text-white">{t('branding.logoTitle')}</h2>
            
            {branding.logo_url ? (
              <div>
                <img
                  src={branding.logo_url}
                  alt="Team logo"
                  decoding="async"
                  className="max-h-16 mb-3"
                />
                <button
                  onClick={handleRemoveLogo}
                  className="text-red-600 dark:text-red-400 hover:text-red-800 dark:hover:text-red-300 text-sm"
                >
                  {t('branding.removeLogo')}
                </button>
              </div>
            ) : (
              <div>
                <input
                  type="url"
                  aria-label={t('branding.logoPlaceholder')}
                  maxLength={2048}
                  value={branding.logo_url || ''}
                  onChange={(e) => setBranding({ ...branding, logo_url: e.target.value })}
                  placeholder={t('branding.logoPlaceholder')}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg mb-2 bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                />
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {t('branding.logoHint')}
                </p>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow border border-gray-200 dark:border-gray-700 p-6">
            <h2 className="text-xl font-bold mb-4 text-gray-900 dark:text-white">{t('branding.footerTitle')}</h2>
            <textarea
              aria-label={t('branding.footerTitle')}
              maxLength={500}
              value={branding.custom_footer || ''}
              onChange={(e) => setBranding({ ...branding, custom_footer: e.target.value })}
              placeholder={t('branding.footerPlaceholder')}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg h-24 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
            />
          </div>

          {/* White Label */}
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow border border-gray-200 dark:border-gray-700 p-6">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-xl font-bold mb-2 text-gray-900 dark:text-white">{t('branding.whiteLabelTitle')}</h2>
                <p className="text-sm text-gray-600 dark:text-gray-400 mb-3">
                  {t('branding.whiteLabelDesc')}
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  aria-label={t('branding.whiteLabelTitle')}
                  checked={branding.white_label}
                  onChange={(e) => setBranding({ ...branding, white_label: e.target.checked })}
                  className="sr-only peer"
                />
                <span className="sr-only">{t('branding.whiteLabelTitle')}</span>
                <div className="w-11 h-6 bg-gray-200 peer-focus:ring-2 peer-focus:ring-amber-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-700"></div>
              </label>
            </div>
          </div>

          {/* Save Button */}
          <button
            onClick={handleSave}
            disabled={saving}
            className="w-full px-6 py-3 bg-amber-700 dark:bg-amber-700 text-white rounded-lg hover:bg-amber-800 dark:hover:bg-amber-700 font-medium disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saving ? t('branding.saving') : t('branding.saveBtn')}
          </button>
        </div>

        {/* Preview Panel */}
        <div className="sticky top-6">
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow border border-gray-200 dark:border-gray-700 p-6">
            <h2 className="text-xl font-bold mb-4 text-gray-900 dark:text-white">{t('branding.previewTitle')}</h2>
            
            <div
              className="border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-lg p-6"
              style={{
                '--color-primary': branding.primary_color,
                '--color-secondary': branding.secondary_color
              }}
            >
              {/* Header Preview */}
              <div className="mb-6 pb-4 border-b border-gray-200 dark:border-gray-700">
                {branding.logo_url ? (
                  <img src={branding.logo_url} alt="Logo" className="h-8 mb-2" />
                ) : (
                  <div className="text-xl font-bold mb-2 text-gray-900 dark:text-white">
                    {branding.white_label ? 'Your Brand' : '🔥 NoteBurner'}
                  </div>
                )}
                <div className="h-1 rounded" style={{ backgroundColor: branding.primary_color, width: '60px' }}></div>
              </div>

              {/* Content Preview */}
              <div className="space-y-3">
                <button
                  className="w-full py-2 px-4 rounded-lg font-medium"
                  style={{ backgroundColor: branding.primary_color, color: readableTextColor(branding.primary_color) }}
                >
                  Primary Button
                </button>
                
                <button
                  className="w-full py-2 px-4 rounded-lg font-medium"
                  style={{ backgroundColor: branding.secondary_color, color: readableTextColor(branding.secondary_color) }}
                >
                  Secondary Button
                </button>

                <div className="p-3 rounded-lg" style={{ backgroundColor: branding.primary_color + '20', borderLeft: `4px solid ${branding.primary_color}` }}>
                  <div className="font-medium text-gray-900 dark:text-white">
                    Accent Text
                  </div>
                </div>
              </div>

              {/* Footer Preview */}
              <div className="mt-6 pt-4 border-t border-gray-200 dark:border-gray-700 text-xs text-gray-600 dark:text-gray-400 text-center">
                {branding.custom_footer || (
                  branding.white_label ? '' : '© 2026 NoteBurner. All rights reserved.'
                )}
              </div>
            </div>

            <div className="mt-4 p-3 bg-blue-50 dark:bg-blue-900/20 rounded-lg text-sm text-blue-800 dark:text-blue-200">
              {t('branding.previewHint')}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
