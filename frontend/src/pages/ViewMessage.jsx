import { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { Flame, Lock, Eye, EyeOff, Download, AlertTriangle, X as XIcon, MessageSquare, Clock } from 'lucide-react';
import { fireConfetti } from '../utils/confetti';
import { deriveAuthTag, decryptMessage, decryptFile } from '../utils/crypto';
import { getMessage, getMessageMeta, getMedia, deleteMessage, confirmMediaDownload } from '../utils/api';
import { useCountdown, formatTimeLeft } from '../hooks/useCountdown';
import { CountdownTimer } from '../components/CountdownTimer';
import { setMessageOpenGraph } from '../utils/openGraph';
import TOTPInput from '../components/TOTPInput';
import { useI18n } from '../contexts/I18nContext';
import { API_BASE } from '../utils/apiBase';
import { downloadBlob } from '../utils/download';
import { parseCode } from '../envelope/choices';
import { unpackLetter } from '../envelope/letter';

// The envelope picture and its styles load only for a message that came in an envelope
const EnvelopeRecipient = lazy(() => import('../envelope/EnvelopeRecipient'));

/** What the visitor sees when the link points at nothing (invalid) or the check could not run (unavailable). */
function LinkProblem({ invalid, onRetry, t }) {
  return (
    <div className="min-h-[calc(100vh-8rem)] bg-gradient-to-br from-orange-50 to-red-50 dark:from-gray-800 dark:to-gray-900 py-12">
      <div className="max-w-xl mx-auto px-4">
        <div className="card text-center animate-fade-in">
          <div className="inline-flex rounded-full bg-amber-100 dark:bg-amber-900/30 p-6 mb-6">
            <AlertTriangle className="w-12 h-12 text-amber-700 dark:text-amber-400" aria-hidden="true" />
          </div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-3">
            {invalid ? t('view.invalidTitle') : t('view.unavailableTitle')}
          </h1>
          <p className="text-lg text-gray-600 dark:text-gray-300 mb-8">
            {invalid ? t('view.invalidDesc') : t('view.unavailableDesc')}
          </p>
          {invalid ? (
            <Link to="/create" className="btn-primary inline-block">{t('view.invalidCta')}</Link>
          ) : (
            <button type="button" onClick={onRetry} className="btn-primary">{t('view.retry')}</button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * The stored file ids as `{ id, number, name?, type?, size? }`. The names a sender's envelope carried are used only when
 * they match the stored files one for one (a failed upload can leave fewer files than names); otherwise files stay "File N".
 */
function listFiles(ids, names) {
  const matched = names.length === ids.length;
  return ids.map((id, i) => ({ id, number: i + 1, ...(matched ? names[i] : {}) }));
}

/** The files attached to a message; each one is decrypted and downloaded on demand. */
function AttachedFiles({ files, downloading, onDownload, t }) {
  if (files.length === 0) return null;
  return (
    <div className="space-y-3 mb-6">
      <h3 className="font-semibold text-gray-900 dark:text-white">Attached Files ({files.length})</h3>
      <p className="text-sm text-amber-700 dark:text-amber-400 mb-2">⚠️ Files are decrypted and downloaded on-demand to save memory. You have 24 hours to download them before they're permanently deleted.</p>
      {files.map((file) => (
        <div key={file.id} className="flex items-center justify-between bg-gray-50 dark:bg-gray-700 p-4 rounded-lg">
          <span className="text-gray-700 dark:text-gray-200 break-all">{file.name || `File ${file.number}`}</span>
          <button
            onClick={() => onDownload(file.id)}
            disabled={downloading[file.id]}
            className="btn-secondary flex items-center gap-2"
          >
            <Download className="w-4 h-4" />
            {downloading[file.id] ? t('view.downloading') : t('view.fileDownload')}
          </button>
        </div>
      ))}
    </div>
  );
}

/**
 * Decryption worked. Burn the message now only if this was the last allowed view (the server tells us);
 * for max-views > 1 or "unlimited" it stays until its views or expiry run out.
 */
async function burnAfterLastView(identifier, data, protection) {
  if (data.viewsRemaining !== 0 && data.viewsRemaining !== undefined) return;
  try {
    await deleteMessage(identifier, protection);
  } catch (err) {
    console.error('Failed to delete message:', err);
    // Continue anyway - the message was decrypted successfully
  }
}

/** Confetti: a burst from the middle, then a second one from each side. */
function celebrate() {
  fireConfetti({ particleCount: 100, spread: 70, origin: { y: 0.6 } });
  setTimeout(() => {
    fireConfetti({ particleCount: 50, angle: 60, spread: 55, origin: { x: 0 } });
    fireConfetti({ particleCount: 50, angle: 120, spread: 55, origin: { x: 1 } });
  }, 200);
}

function ViewMessage() {
  const { identifier } = useParams();
  const messageIdentifier = identifier; // Can be either token or custom slug
  const navigate = useNavigate();
  const { t } = useI18n();
  // The link check below must not run again when only the language changes
  const tRef = useRef(t);
  useEffect(() => { tRef.current = t; }, [t]);
  
  // State declarations MUST come before useEffect
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [decrypted, setDecrypted] = useState(false);
  const [message, setMessage] = useState('');
  const [mediaFiles, setMediaFiles] = useState([]); // file ids (and, for an envelope, names), never decrypted files
  const [decryptedPassword, setDecryptedPassword] = useState(''); // Store password for on-demand decryption
  const [mediaAuthTag, setMediaAuthTag] = useState(null); // password proof, sent with file downloads
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState({});
  const [unlocking, setUnlocking] = useState(false);
  const [showPreview, setShowPreview] = useState(true);
  const [expiresAt, setExpiresAt] = useState(null);
  const [totpRequired, setTotpRequired] = useState(false);
  const [totpVerified, setTotpVerified] = useState(false);
  const [totpProof, setTotpProof] = useState(null);
  const [meta, setMeta] = useState(null);
  const [showPw, setShowPw] = useState(false);   // the password dialog of an envelope
  const protectionRef = useRef(null);            // the proof the message was opened with, kept for "Burn it now"
  // Whether the link points at a message that exists: checking, ready, invalid (never existed, expired or already read) or unavailable (could not check)
  const [linkStatus, setLinkStatus] = useState('checking');
  const [checkAttempt, setCheckAttempt] = useState(0);
  // The server says whether THIS visitor's country may open the message (Cloudflare geolocation)
  const geoBlocked = !!(meta?.geoRestricted && !meta.geoAllowed);
  // An unknown code (from a newer version) is shown as a plain message, never as a broken envelope
  const envelopeDesign = meta?.envelope ? parseCode(meta.envelope, meta.sealPath ?? null) : null;
  const [totpError, setTotpError] = useState('');
  const timeLeft = useCountdown(expiresAt);
  
  // Set Open Graph tags - must be at component level, not in useEffect. Not for a link to nothing: that page
  // keeps its own title.
  if (linkStatus !== 'invalid') setMessageOpenGraph();
  
  useEffect(() => {
    document.title = 'NoteBurner - View Message';
    
    if (!messageIdentifier) return undefined;

    // Ask the server whether the link points at a message before showing anything about it. This also brings
    // the expiry and the protections (2FA, country) without decrypting.
    let cancelled = false;
    setLinkStatus('checking');
    getMessageMeta(messageIdentifier)
      .then((data) => {
        if (cancelled) return;
        setMeta(data);
        if (data.expiresAt) setExpiresAt(data.expiresAt);
        if (data.totpRequired) setTotpRequired(true);
        setLinkStatus('ready');
      })
      .catch((err) => {
        if (cancelled) return;
        // 404: no such message or already read. 410: expired. The page says the same for all of them.
        const gone = err.status === 404 || err.status === 410;
        if (gone) document.title = `${tRef.current('view.invalidTitle')} - NoteBurner`;
        setLinkStatus(gone ? 'invalid' : 'unavailable');
      });
    return () => { cancelled = true; };
  }, [messageIdentifier, checkAttempt]);

  const handleExpire = () => {
    setError('This message has expired and is no longer available.');
    navigate('/');
  };

  const handleTOTPVerify = async (code) => {
    try {
      setTotpError('');
      const response = await fetch(`${API_BASE}/api/messages/${messageIdentifier}/verify-totp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ code }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || 'Failed to verify TOTP code');
      }

      setTotpProof(data.proof || null);
      setTotpVerified(true);
      setTotpError('');
    } catch (err) {
      setTotpError(err.message);
      throw err; // Re-throw so TOTPInput can handle it
    }
  };

  const handleShare = (platform) => {
    const shareText = 'I just sent a self-destructing message 🔥 Try NoteBurner for secure, encrypted messaging!';
    const shareUrl = globalThis.location.origin;
    
    const urls = {
      twitter: `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}`,
      reddit: `https://reddit.com/submit?title=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}`,
      facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`
    };
    
    globalThis.open(urls[platform], '_blank', 'width=600,height=400');
  };

  const handleDecrypt = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      if (!password) {
        throw new Error('Password is required');
      }

      // Check if TOTP is required but not verified
      if (totpRequired && !totpVerified) {
        setError('Please verify the 2FA code first');
        setLoading(false);
        return;
      }

      // Fetch encrypted message
      // Prove knowledge of the password to the server (it enforces attempts + one-time view)
      const metaData = meta || await getMessageMeta(messageIdentifier);
      const authTag = metaData.authRequired ? await deriveAuthTag(password, metaData.salt, metaData.kdf) : null;
      const protection = { totpProof, authTag };

      const data = await getMessage(messageIdentifier, protection);
      
      // Store expiration time
      if (data.expiresAt) {
        setExpiresAt(data.expiresAt);
      }

      // Decrypt message
      const decryptedText = await decryptMessage(
        data.encryptedData,
        data.iv,
        data.salt,
        password,
        metaData.kdf
      );

      // An envelope with files carries their names inside the encrypted letter (a plain message never does)
      const { text: readable, files: names } = envelopeDesign ? unpackLetter(decryptedText) : { text: decryptedText, files: [] };
      setMessage(readable);
      setDecryptedPassword(password); // Store password for on-demand file decryption
      setMediaAuthTag(authTag);       // and the proof, for messages that are still stored while their files are fetched

      // Store media file IDs instead of decrypting all files at once; an envelope's names come from inside the letter
      if (data.mediaFiles && data.mediaFiles.length > 0) {
        setMediaFiles(listFiles(data.mediaFiles, names));
      }

      protectionRef.current = protection;
      if (envelopeDesign) {
        // The envelope's own opening replaces the unlocking screen and the wait
        await burnAfterLastView(messageIdentifier, data, protection);
        setShowPw(false);
        setDecrypted(true);
        return;
      }

      // Show unlocking animation
      setUnlocking(true);
      
      // Wait for unlock animation to complete
      await new Promise(resolve => setTimeout(resolve, 1500));
      
      await burnAfterLastView(messageIdentifier, data, protection);

      setUnlocking(false);
      setDecrypted(true);
      celebrate();
    } catch (err) {
      setError(err.message || 'Failed to decrypt message. Check your password.');
      setUnlocking(false); // Reset unlocking state on error
    } finally {
      setLoading(false);
    }
  };

  const handleBurnNow = () => {
    // The same burn as any other: with views left it destroys the message for everyone; for a one-view message the
    // server already did it when it was opened, so a "not found" answer here is expected and fine.
    deleteMessage(messageIdentifier, protectionRef.current || {}).catch(() => {});
  };

  const handleBurned = () => { setMessage(''); setMediaFiles([]); };

  const handleDownload = async (fileId) => {
    try {
      setDownloading(prev => ({ ...prev, [fileId]: true }));
      
      // Fetch and decrypt file on-demand
      const mediaData = await getMedia(fileId, mediaAuthTag);
      const decryptedFile = await decryptFile(
        mediaData.fileData,
        mediaData.iv,
        mediaData.salt,
        decryptedPassword,
        mediaData.fileName,
        mediaData.fileType,
        meta?.kdf
      );
      
      // Force download (not open in browser)
      // downloadBlob sanitizes the file name, forces the download attribute and cleans up after a short delay
      downloadBlob(decryptedFile.blob, decryptedFile.fileName);
      
      // Only delete file after successful download
      // If there's a network error or decryption failure, file stays available
      await confirmMediaDownload(fileId, mediaAuthTag);
      
      // Remove this file from the list (one-time download)
      setMediaFiles(prev => prev.filter((f) => f.id !== fileId));
      
      setDownloading(prev => ({ ...prev, [fileId]: false }));
    } catch (err) {
      console.error('Failed to download file:', err);
      setError('Failed to download file: ' + err.message + '. You can retry.');
      setDownloading(prev => ({ ...prev, [fileId]: false }));
      // File remains available for retry on error
    }
  };

  const passwordForm = (
          <form onSubmit={handleDecrypt} className="space-y-6">
            <div>
              <label htmlFor="password" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                {t('view.enterPassword')}
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t('view.passwordPlaceholder')}
                  className="input-field pr-10"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? t('a11y.hidePassword') : t('a11y.showPassword')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
                >
                  {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
            </div>

            {/* TOTP Input - shown if 2FA is required */}
            {totpRequired && !totpVerified && (
              <TOTPInput onVerify={handleTOTPVerify} error={totpError} />
            )}

            {/* TOTP Verified Badge */}
            {totpRequired && totpVerified && (
              <div className="p-3 bg-green-100 border border-green-300 rounded-lg">
                <p className="text-sm text-green-800 text-center">
                  ✅ Two-factor authentication verified successfully
                </p>
              </div>
            )}

            {error && (
              <div role="alert" className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-400 px-4 py-3 rounded-lg">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="btn-primary w-full text-lg"
            >
              {loading ? t('view.decrypting') : t('view.decryptButton')}
            </button>
          </form>
  );

  const expiryNotice = (
    <>
          {timeLeft && !timeLeft.expired && (
            <div className="mt-6 bg-orange-50 dark:bg-orange-900/20 border border-orange-200 dark:border-orange-800 rounded-lg p-4">
              <div className="flex items-center justify-center gap-3">
                <Clock className="w-5 h-5 text-orange-600 dark:text-orange-400 animate-pulse" />
                <div className="text-center">
                  <p className="text-sm font-semibold text-orange-900 dark:text-orange-300">
                    {t('view.expiresIn')}
                  </p>
                  <p className="text-2xl font-mono font-bold text-orange-700 dark:text-orange-400">
                    {formatTimeLeft(timeLeft)}
                  </p>
                </div>
              </div>
            </div>
          )}

          {timeLeft?.expired && (
            <div className="mt-6 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4">
              <div className="flex items-center justify-center gap-3">
                <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400" />
                <p className="text-sm font-semibold text-red-900 dark:text-red-300">
                  ⏰ This message has expired
                </p>
              </div>
            </div>
          )}
    </>
  );

  // The readable message with its countdown, files and destroyed notice (shared by the plain and the envelope page)
  const messageBody = (
    <>
            <div className="bg-white dark:bg-gray-700 border-2 border-primary-200 dark:border-primary-700 rounded-lg p-6 mb-6">
              <pre data-clarity-mask="true" className="whitespace-pre-wrap text-gray-800 dark:text-gray-100 font-sans">
                {message}
              </pre>
            </div>

            {expiresAt && (
              <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-4 mb-6">
                <h3 className="font-semibold text-blue-900 dark:text-blue-400 mb-3">Time Remaining</h3>
                <CountdownTimer expiresAt={expiresAt} onExpire={handleExpire} />
              </div>
            )}

            <AttachedFiles files={mediaFiles} downloading={downloading} onDownload={handleDownload} t={t} />

            <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4 mb-6">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 flex-shrink-0 mt-0.5" />
                <div className="text-sm text-red-800 dark:text-red-300">
                  <p className="font-semibold mb-1">This message has self-destructed</p>
                  <p>It has been permanently deleted from our servers. There are no backups or recovery options. Make sure to save any important information now.</p>
                </div>
              </div>
            </div>
    </>
  );

  const shareSection = (
            <div className="border-t border-gray-200 dark:border-gray-700 pt-6">
              <div className="text-center mb-6">
                <div className="inline-flex items-center justify-center w-16 h-16 bg-primary-100 dark:bg-primary-900/30 rounded-full mb-4">
                  <Flame className="w-8 h-8 text-primary-600 dark:text-primary-500" />
                </div>
                <h3 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">
                  {t('view.afterBurnTitle')}
                </h3>
                <p className="text-base text-gray-600 dark:text-gray-400 mb-1">
                  {t('view.afterBurnSendOwn')}
                </p>
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  No registration. No tracking. Just pure privacy.
                </p>
              </div>
              
              <div className="flex flex-col sm:flex-row gap-3 justify-center mb-6">
                <button
                  onClick={() => navigate('/')}
                  className="btn-primary flex items-center justify-center gap-2 text-lg px-6 py-3"
                >
                  <Flame className="w-5 h-5" />
                  {t('view.afterBurnCta')}
                </button>
              </div>
              
              <div className="text-center">
                <p className="text-sm text-gray-600 dark:text-gray-400 mb-3">Share NoteBurner with friends:</p>
                <div className="flex gap-3 justify-center">
                  <button
                    onClick={() => handleShare('twitter')}
                    className="btn-secondary flex items-center gap-2 text-sm"
                  >
                    <XIcon className="w-4 h-4" />
                    {t('view.shareX')}
                  </button>
                  <button
                    onClick={() => handleShare('reddit')}
                    className="btn-secondary flex items-center gap-2 text-sm"
                  >
                    <MessageSquare className="w-4 h-4" />
                    {t('view.shareReddit')}
                  </button>
                </div>
              </div>
            </div>
  );

  if (!decrypted && linkStatus === 'checking') {
    return (
      <output data-page-loading="true" className="min-h-[calc(100vh-8rem)] flex items-center justify-center text-gray-600 dark:text-gray-300">
        <span className="w-5 h-5 mr-3 border-2 border-current border-t-transparent rounded-full animate-spin" aria-hidden="true" />
        {t('view.checkingLink')}
      </output>
    );
  }

  if (!decrypted && (linkStatus === 'invalid' || linkStatus === 'unavailable')) {
    return <LinkProblem invalid={linkStatus === 'invalid'} onRetry={() => setCheckAttempt((n) => n + 1)} t={t} />;
  }

  if (envelopeDesign) {
    return (
      <Suspense fallback={<output data-page-loading="true" className="block py-24 text-center text-gray-600 dark:text-gray-300">{t('view.checkingLink')}</output>}>
        <EnvelopeRecipient
          design={envelopeDesign}
          message={message}
          opened={decrypted}
          t={t}
          sealDisabled={geoBlocked}
          sealedExtras={(
            <div className="mt-4">
              {geoBlocked && (
                <div role="alert" className="mb-4 p-4 rounded-lg border border-red-300 bg-red-50 text-red-800 dark:border-red-700 dark:bg-red-900/30 dark:text-red-200">
                  {t('view.geoBlocked')}
                </div>
              )}
              {expiryNotice}
            </div>
          )}
          pwOpen={showPw}
          onSealClick={() => { setError(''); setShowPw(true); }}
          onPwClose={() => setShowPw(false)}
          letterContent={<div className="card animate-fade-in">{messageBody}</div>}
          afterContent={<div className="card">{shareSection}</div>}
          onBurn={handleBurnNow}
          onBurned={handleBurned}
          onUnfolded={celebrate}
          attachments={meta?.attachments || 0}
          files={mediaFiles}
          downloading={downloading}
          onDownload={handleDownload}
        >
          {passwordForm}
        </EnvelopeRecipient>
      </Suspense>
    );
  }

  if (decrypted) {
    return (
      <div className="min-h-[calc(100vh-8rem)] bg-gradient-to-br from-orange-50 to-red-50 dark:from-gray-800 dark:to-gray-900 py-12">
        <div className="max-w-3xl mx-auto px-4">
          <div className="card animate-fade-in">
            <div className="text-center mb-6">
              <Flame className="w-16 h-16 text-primary-600 dark:text-primary-500 mx-auto mb-4 animate-pulse" />
              <h2 className="text-3xl font-bold text-gray-900 dark:text-white mb-2">
                {t('view.decryptedTitle')}
              </h2>
              <p className="text-gray-600 dark:text-gray-300">
                {t('view.decryptedDesc')}
              </p>
            </div>

            {messageBody}

            {shareSection}
          </div>
        </div>
      </div>
    );
  }

  if (unlocking) {
    return (
      <div className="min-h-[calc(100vh-8rem)] bg-gradient-to-br from-green-50 to-emerald-50 dark:from-gray-800 dark:to-gray-900 py-12 flex items-center justify-center">
        <div className="text-center">
          <div className="relative inline-block mb-6">
            <div className="absolute inset-0 bg-green-400 dark:bg-green-500 rounded-full animate-ping opacity-75"></div>
            <div className="relative bg-white dark:bg-gray-800 rounded-full p-8 shadow-2xl">
              <Lock className="w-16 h-16 text-green-700 dark:text-green-400 animate-bounce" />
            </div>
          </div>
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-2 animate-pulse">{t('view.unlocking')}</h2>
          <p className="text-gray-600 dark:text-gray-300">{t('view.decryptionSuccess')}</p>
        </div>
      </div>
    );
  }

  // Show preview page first
  if (showPreview) {
    return (
      <div className="min-h-[calc(100vh-8rem)] bg-gradient-to-br from-purple-50 via-pink-50 to-orange-50 dark:from-gray-900 dark:via-purple-900/20 dark:to-pink-900/20 py-12 flex items-center justify-center">
        <div className="max-w-2xl mx-auto px-4">
          <div className="card text-center">
            <div className="mb-8">
              <div className="relative inline-block">
                <div className="absolute inset-0 bg-gradient-to-r from-primary-400 to-pink-400 rounded-full animate-pulse opacity-30 blur-xl"></div>
                <div className="relative bg-gradient-to-r from-primary-500 to-pink-500 rounded-full p-8 shadow-2xl">
                  <Lock className="w-20 h-20 text-white animate-bounce" style={{ animationDuration: '2s' }} />
                </div>
              </div>
            </div>

            <h1 className="text-4xl md:text-5xl font-bold text-gray-900 dark:text-white mb-4 bg-gradient-to-r from-primary-600 to-pink-600 dark:from-primary-400 dark:to-pink-400 bg-clip-text text-transparent">
              {t('view.previewTitle')}
            </h1>
            
            <p className="text-lg text-gray-600 dark:text-gray-300 mb-3">
              🔐 Encrypted end-to-end
            </p>
            <p className="text-lg text-gray-600 dark:text-gray-300 mb-3">
              🔥 Self-destructs after reading
            </p>
            <p className="text-lg text-gray-600 dark:text-gray-300 mb-8">
              ⏱️ One-time access only
            </p>

            {geoBlocked && (
              <div role="alert" className="mb-6 p-4 rounded-lg border border-red-300 bg-red-50 text-red-800 dark:border-red-700 dark:bg-red-900/30 dark:text-red-200">
                {t('view.geoBlocked')}
              </div>
            )}

            <button
              onClick={() => setShowPreview(false)}
              disabled={geoBlocked}
              className="btn-primary text-xl px-8 py-4 shadow-lg hover:shadow-xl transform hover:scale-105 transition-all disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none"
            >
              <Lock className="w-6 h-6 inline-block mr-2" />
              {t('view.previewUnlock')}
            </button>

            <div className="mt-8 pt-8 border-t border-gray-200 dark:border-gray-700">
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Powered by <span className="font-semibold text-primary-600 dark:text-primary-400">NoteBurner</span>
                <br />
                Military-grade encryption • Zero knowledge • No tracking
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[calc(100vh-8rem)] bg-gray-50 dark:bg-gray-900 py-12">
      <div className="max-w-2xl mx-auto px-4">
        <div className="card">
          <div className="text-center mb-8">
            <Lock className="w-12 h-12 text-primary-600 dark:text-primary-500 mx-auto mb-4" />
            <h2 className="text-3xl font-bold text-gray-900 dark:text-white mb-2">
              {t('view.encryptedTitle')}
            </h2>
            <p className="text-gray-600 dark:text-gray-300">
              {t('view.decryptPrompt')}
            </p>
          </div>

          {passwordForm}

          {expiryNotice}

          <div className="mt-6 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg p-4">
            <div className="flex items-start gap-3">
              <Flame className="w-5 h-5 text-amber-700 dark:text-amber-400 flex-shrink-0 mt-0.5" />
              <div className="text-sm text-amber-800 dark:text-amber-300">
                  <p className="font-semibold mb-1">{t('view.warningTitle')}</p>
                  <p>{t('view.warningDesc')}</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default ViewMessage;
