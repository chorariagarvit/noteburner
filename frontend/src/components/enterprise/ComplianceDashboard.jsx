import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { getAuthHeaders, getAuthHeadersWithJSON } from '../../utils/session';
import { useI18n } from '../../contexts/I18nContext';
import { API_BASE } from '../../utils/apiBase';
import { downloadBlob } from '../../utils/download';
import { alertDialog } from '../../utils/dialog';
import { useModalA11y } from '../../hooks/useModalA11y';
import StatusMessage from '../StatusMessage';

export default function ComplianceDashboard() {
  // from the address bar: encoded, so a crafted link cannot turn a request into one for another endpoint
  const teamId = encodeURIComponent(useParams().teamId);
  const [settings, setSettings] = useState(null);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const deleteDialogRef = useRef(null);
  useModalA11y(deleteDialogRef, showDeleteConfirm, () => setShowDeleteConfirm(false));
  const { t } = useI18n();

  const loadData = useCallback(async () => {
    try {
      setLoading(true);

      // Load compliance settings
      const settingsRes = await fetch(`${API_BASE}/api/compliance/${teamId}/settings`, {
        headers: getAuthHeaders()
      });
      const settingsData = await settingsRes.json();
      setSettings(settingsData.settings);

      // Load compliance report
      const reportRes = await fetch(`${API_BASE}/api/compliance/${teamId}/report`, {
        headers: getAuthHeaders()
      });
      const reportData = await reportRes.json();
      setReport(reportData.report);

    } catch (err) {
      console.error('Failed to load compliance data:', err);
    } finally {
      setLoading(false);
    }
  }, [teamId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveSettings = async () => {
    setSaving(true);
    setMessage(null);

    try {
      const response = await fetch(`${API_BASE}/api/compliance/${teamId}/settings`, {
        method: 'PUT',
        headers: getAuthHeadersWithJSON(),
        body: JSON.stringify(settings)
      });

      if (!response.ok) throw new Error('Failed to save settings');

      setMessage({ type: 'success', text: 'Settings saved successfully!' });
      void loadData();
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setSaving(false);
    }
  };

  const handleExport = async (type, format = 'json') => {
    try {
      const url = `${API_BASE}/api/compliance/${teamId}/export/${type}?format=${format}`;
      
      const response = await fetch(url, {
        headers: getAuthHeaders()
      });
      if (!response.ok) throw new Error(`Export failed (HTTP ${response.status})`);

      const day = new Date().toISOString().split('T')[0];
      if (format === 'csv') {
        downloadBlob(await response.blob(), `${type}-${day}.csv`);
      } else {
        const data = await response.json();
        downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `${type}-${day}.json`);
      }

      setMessage({ type: 'success', text: `${type} exported successfully!` });
    } catch (err) {
      setMessage({ type: 'error', text: `Export failed: ${err.message}` });
    }
  };

  const handleDeleteAllData = async () => {
    try {
      const response = await fetch(`${API_BASE}/api/compliance/${teamId}/gdpr/delete-all`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders()
        },
        body: JSON.stringify({ confirmation: 'DELETE_ALL_DATA' })
      });

      if (!response.ok) throw new Error('Failed to delete data');

      await alertDialog('All team data has been deleted per GDPR request');
      window.location.href = '/';
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    }
  };

  if (loading) {
    return <div className="text-center py-12 text-gray-900 dark:text-gray-100">{t('compliance.loading')}</div>;
  }

  return (
    <div className="max-w-6xl mx-auto p-6">
      <div className="mb-6">
        <h1 className="text-3xl font-bold text-gray-900 dark:text-white">{t('compliance.title')}</h1>
        <p className="text-gray-600 dark:text-gray-300 mt-2">
          {t('compliance.subtitle')}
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

      <div className="grid md:grid-cols-2 gap-6 mb-6">
        {/* Compliance Status */}
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow border border-gray-200 dark:border-gray-700 p-6">
          <h2 className="text-xl font-bold mb-4 text-gray-900 dark:text-white">{t('compliance.gdprTitle')}</h2>
          
          {report?.gdpr_compliance && (
            <div className="space-y-3">
              <div className="flex justify-between items-center pb-2 border-b border-gray-100 dark:border-gray-700">
                <span className="text-gray-600 dark:text-gray-400">{t('compliance.gdprEnabled')}</span>
                <span className={`font-medium ${report.gdpr_compliance.enabled ? 'text-green-700 dark:text-green-400' : 'text-gray-600 dark:text-gray-400'}`}>
                  {report.gdpr_compliance.enabled ? '✓ Yes' : '✗ No'}
                </span>
              </div>
              <div className="flex justify-between items-center pb-2 border-b border-gray-100 dark:border-gray-700">
                <span className="text-gray-600 dark:text-gray-400">{t('compliance.dataRetention')}</span>
                <span className="font-medium text-gray-900 dark:text-gray-100">{report.gdpr_compliance.data_retention_days} days</span>
              </div>
              <div className="flex justify-between items-center pb-2 border-b border-gray-100 dark:border-gray-700">
                <span className="text-gray-600 dark:text-gray-400">{t('compliance.autoDelete')}</span>
                <span className={`font-medium ${report.gdpr_compliance.auto_delete_enabled ? 'text-green-700 dark:text-green-400' : 'text-gray-600 dark:text-gray-400'}`}>
                  {report.gdpr_compliance.auto_delete_enabled ? '✓ Enabled' : '✗ Disabled'}
                </span>
              </div>
              <div className="flex justify-between items-center pb-2 border-b border-gray-100 dark:border-gray-700">
                <span className="text-gray-600 dark:text-gray-400">{t('compliance.rightAccess')}</span>
                <span className="text-green-700 dark:text-green-400 font-medium">{t('compliance.supported')}</span>
              </div>
              <div className="flex justify-between items-center pb-2 border-b border-gray-100 dark:border-gray-700">
                <span className="text-gray-600 dark:text-gray-400">{t('compliance.rightDeletion')}</span>
                <span className="text-green-700 dark:text-green-400 font-medium">{t('compliance.supported')}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-gray-600 dark:text-gray-400">{t('compliance.rightExport')}</span>
                <span className="text-green-700 dark:text-green-400 font-medium">{t('compliance.supported')}</span>
              </div>
            </div>
          )}
        </div>

        {/* Statistics */}
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow border border-gray-200 dark:border-gray-700 p-6">
          <h2 className="text-xl font-bold mb-4 text-gray-900 dark:text-white">{t('compliance.statsTitle')}</h2>
          
          {report?.statistics && (
            <div className="space-y-3">
              <div className="flex justify-between items-center pb-2 border-b border-gray-100 dark:border-gray-700">
                <span className="text-gray-600 dark:text-gray-400">{t('compliance.statMessages')}</span>
                <span className="font-bold text-lg text-gray-900 dark:text-gray-100">{report.statistics.total_messages || 0}</span>
              </div>
              <div className="flex justify-between items-center pb-2 border-b border-gray-100 dark:border-gray-700">
                <span className="text-gray-600 dark:text-gray-400">{t('compliance.statBurned')}</span>
                <span className="font-bold text-lg text-red-600 dark:text-red-400">{report.statistics.burned_messages || 0}</span>
              </div>
              <div className="flex justify-between items-center pb-2 border-b border-gray-100 dark:border-gray-700">
                <span className="text-gray-600 dark:text-gray-400">{t('compliance.statPasswordProtected')}</span>
                <span className="font-bold text-lg text-green-700 dark:text-green-400">{report.statistics.password_protected || 0}</span>
              </div>
              <div className="flex justify-between items-center pb-2 border-b border-gray-100 dark:border-gray-700">
                <span className="text-gray-600 dark:text-gray-400">{t('compliance.statAuditLogs')}</span>
                <span className="font-bold text-lg text-gray-900 dark:text-gray-100">{report.statistics.audit_log_entries || 0}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-gray-600 dark:text-gray-400">{t('compliance.statTeamMembers')}</span>
                <span className="font-bold text-lg text-gray-900 dark:text-gray-100">{report.statistics.team_members || 0}</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Settings */}
      {settings && (
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow border border-gray-200 dark:border-gray-700 p-6 mb-6">
          <h2 className="text-xl font-bold mb-4 text-gray-900 dark:text-white">{t('compliance.settingsTitle')}</h2>
          
          <div className="grid md:grid-cols-2 gap-6">
            <div>
              <label htmlFor="retention-days" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                {t('compliance.retentionLabel')}
              </label>
              <input
                id="retention-days"
                type="number"
                value={settings.data_retention_days}
                onChange={(e) => setSettings({ ...settings, data_retention_days: Number.parseInt(e.target.value) })}
                min="1"
                max="3650"
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
              />
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                {t('compliance.retentionHint')}
              </p>
            </div>

            <div>
              <label htmlFor="audit-retention" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                {t('compliance.auditRetentionLabel')}
              </label>
              <input
                id="audit-retention"
                type="number"
                value={settings.audit_log_retention}
                onChange={(e) => setSettings({ ...settings, audit_log_retention: Number.parseInt(e.target.value) })}
                min="1"
                max="30"
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
              />
            </div>

            <div>
              <label htmlFor="min-password" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                {t('compliance.minPasswordLabel')}
              </label>
              <select
                id="min-password"
                value={settings.min_password_strength}
                onChange={(e) => setSettings({ ...settings, min_password_strength: Number.parseInt(e.target.value) })}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
              >
                <option value={0}>{t('compliance.pwdNone')}</option>
                <option value={1}>{t('compliance.pwdWeak')}</option>
                <option value={2}>{t('compliance.pwdFair')}</option>
                <option value={3}>{t('compliance.pwdGood')}</option>
                <option value={4}>{t('compliance.pwdStrong')}</option>
              </select>
              <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">{t('compliance.minPasswordAdvisory')}</p>
            </div>

            <div className="flex items-center justify-between">
              <div>
                <div className="font-medium text-gray-700 dark:text-gray-300">{t('compliance.gdprToggle')}</div>
                <div className="text-sm text-gray-500 dark:text-gray-400">{t('compliance.gdprToggleDesc')}</div>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  aria-label={t('compliance.gdprToggle')}
                  checked={settings.gdpr_enabled}
                  onChange={(e) => setSettings({ ...settings, gdpr_enabled: e.target.checked })}
                  className="sr-only peer"
                />
                <span className="sr-only">{t('compliance.gdprToggle')}</span>
                <div className="w-11 h-6 bg-gray-200 peer-focus:ring-2 peer-focus:ring-amber-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-700"></div>
              </label>
            </div>

            <div className="flex items-center justify-between">
              <div>
                <div className="font-medium text-gray-700 dark:text-gray-300">{t('compliance.autoDeleteToggle')}</div>
                <div className="text-sm text-gray-500 dark:text-gray-400">{t('compliance.autoDeleteDesc')}</div>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  aria-label={t('compliance.autoDeleteToggle')}
                  checked={settings.auto_delete_enabled}
                  onChange={(e) => setSettings({ ...settings, auto_delete_enabled: e.target.checked })}
                  className="sr-only peer"
                />
                <span className="sr-only">{t('compliance.autoDeleteToggle')}</span>
                <div className="w-11 h-6 bg-gray-200 peer-focus:ring-2 peer-focus:ring-amber-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-700"></div>
              </label>
            </div>

            <div className="flex items-center justify-between">
              <div>
                <div className="font-medium text-gray-700 dark:text-gray-300">{t('compliance.requirePasswordToggle')}</div>
                <div className="text-sm text-gray-500 dark:text-gray-400">{t('compliance.requirePasswordDesc')}</div>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  aria-label={t('compliance.requirePasswordToggle')}
                  checked={settings.require_password}
                  onChange={(e) => setSettings({ ...settings, require_password: e.target.checked })}
                  className="sr-only peer"
                />
                <span className="sr-only">{t('compliance.requirePasswordToggle')}</span>
                <div className="w-11 h-6 bg-gray-200 peer-focus:ring-2 peer-focus:ring-amber-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-700"></div>
              </label>
            </div>
          </div>

          <button
            onClick={handleSaveSettings}
            disabled={saving}
            className="mt-6 px-6 py-2 bg-amber-700 dark:bg-amber-700 text-white rounded-lg hover:bg-amber-800 dark:hover:bg-amber-700 font-medium disabled:opacity-50"
          >
            {saving ? t('compliance.saving') : t('compliance.saveBtn')}
          </button>
        </div>
      )}

      {/* Data Export */}
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow border border-gray-200 dark:border-gray-700 p-6 mb-6">
        <h2 className="text-xl font-bold mb-4 text-gray-900 dark:text-white">{t('compliance.exportTitle')}</h2>
        <p className="text-gray-600 dark:text-gray-300 mb-4">{t('compliance.exportSubtitle')}</p>
        
        <div className="grid md:grid-cols-2 gap-4">
          <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4">
            <h3 className="font-medium mb-2 text-gray-900 dark:text-white">{t('compliance.exportAuditTitle')}</h3>
            <p className="text-sm text-gray-600 dark:text-gray-400 mb-3">{t('compliance.exportAuditDesc')}</p>
            <div className="flex gap-2">
              <button
                onClick={() => handleExport('audit-logs', 'json')}
                className="flex-1 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 text-sm text-gray-900 dark:text-gray-100"
              >
                JSON
              </button>
              <button
                onClick={() => handleExport('audit-logs', 'csv')}
                className="flex-1 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 text-sm text-gray-900 dark:text-gray-100"
              >
                CSV
              </button>
            </div>
          </div>

          <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4">
            <h3 className="font-medium mb-2 text-gray-900 dark:text-white">{t('compliance.exportMessagesTitle')}</h3>
            <p className="text-sm text-gray-600 dark:text-gray-400 mb-3">{t('compliance.exportMessagesDesc')}</p>
            <div className="flex gap-2">
              <button
                onClick={() => handleExport('messages', 'json')}
                className="flex-1 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 text-sm text-gray-900 dark:text-gray-100"
              >
                JSON
              </button>
              <button
                onClick={() => handleExport('messages', 'csv')}
                className="flex-1 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 text-sm text-gray-900 dark:text-gray-100"
              >
                CSV
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* GDPR Right to be Forgotten */}
      <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-6">
        <h2 className="text-xl font-bold text-red-900 dark:text-red-200 mb-2">{t('compliance.deleteTitle')}</h2>
        <p className="text-red-800 dark:text-red-300 mb-4">
          {t('compliance.deleteDesc')}
        </p>
        <button
          onClick={() => setShowDeleteConfirm(true)}
          className="px-6 py-2 bg-red-600 dark:bg-red-700 text-white rounded-lg hover:bg-red-700 dark:hover:bg-red-600 font-medium"
        >
          {t('compliance.deleteBtn')}
        </button>
      </div>

      {/* Delete Confirmation Modal */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 bg-black bg-opacity-50 dark:bg-opacity-70 flex items-center justify-center p-4 z-50">
          <div ref={deleteDialogRef} role="alertdialog" aria-modal="true" aria-labelledby="delete-data-title" tabIndex={-1} className="bg-white dark:bg-gray-800 rounded-lg max-w-md w-full p-6">
            <h2 id="delete-data-title" className="text-2xl font-bold text-red-900 dark:text-red-200 mb-4">{t('compliance.confirmTitle')}</h2>
            <p className="text-gray-700 dark:text-gray-300 mb-6">
              {t('compliance.confirmDesc')}
            </p>
            <ul className="list-disc list-inside text-sm text-gray-600 dark:text-gray-400 mb-6 space-y-1">
              <li>{t('compliance.confirmItem1')}</li>
              <li>{t('compliance.confirmItem2')}</li>
              <li>{t('compliance.confirmItem3')}</li>
              <li>{t('compliance.confirmItem4')}</li>
              <li>{t('compliance.confirmItem5')}</li>
            </ul>
            <p className="text-red-800 dark:text-red-300 font-medium mb-6">
              {t('compliance.irreversible')}
            </p>
            <div className="flex gap-3">
              <button
                onClick={handleDeleteAllData}
                className="flex-1 px-4 py-2 bg-red-600 dark:bg-red-700 text-white rounded-lg hover:bg-red-700 dark:hover:bg-red-600 font-medium"
              >
                {t('compliance.confirmYes')}
              </button>
              <button
                onClick={() => setShowDeleteConfirm(false)}
                className="flex-1 px-4 py-2 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 font-medium"
              >
                {t('compliance.confirmCancel')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
