// The signed-in user's own seal (docs/ENVELOPE_DESIGN.md, "Your own seal"): what Studio and the sender's page call.
import { API_BASE } from '../utils/apiBase';
import { getSessionToken } from '../utils/session';

const headers = (json = false) => ({ 'X-Session-Token': getSessionToken() || '', ...(json ? { 'Content-Type': 'application/json' } : {}) });

export const isSignedIn = () => !!getSessionToken();

/** `{ seal }` (null when there is none), or `{ signedOut: true }` when the session is missing or no longer valid. */
export async function fetchMySeal() {
  if (!isSignedIn()) return { signedOut: true };
  const res = await fetch(`${API_BASE}/api/seals/mine`, { headers: headers() });
  if (res.status === 401) return { signedOut: true };
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** `{ seal }` on success, or `{ error }` with the server's own words (confirm your email, daily limit, ...). */
export async function saveMySeal(pathD) {
  const res = await fetch(`${API_BASE}/api/seals`, { method: 'POST', headers: headers(true), body: JSON.stringify({ pathD }) });
  const body = await res.json().catch(() => ({}));
  return res.ok ? body : { error: body.error || `HTTP ${res.status}`, code: body.code };
}

export async function deleteMySeal() {
  const res = await fetch(`${API_BASE}/api/seals/mine`, { method: 'DELETE', headers: headers() });
  return res.ok;
}

/** A recipient reports a seal of someone else's (`true` when it was sent). Anyone can; a few different people switch it off. */
export async function reportSeal(sealId, reason) {
  const res = await fetch(`${API_BASE}/api/seals/report`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sealId, ...(reason ? { reason } : {}) }),
  });
  return res.ok;
}
