/**
 * Keeping client addresses out of the database.
 *
 *  - `ipFingerprint`: a keyed hash (HMAC-SHA256 with the Worker's secret) of the address. It can tell "has this
 *    account logged in from this address before" without the table holding an address: someone who reads the
 *    table cannot turn it back into addresses (and cannot test a guess without the secret).
 *  - `coarseIp`: the address with its last part blanked (IPv4 /24, IPv6 /48). Enough for the session list to say
 *    roughly where a login came from, not enough to identify a household.
 */
import { collapseIpv6 } from './clientIp.js';

const enc = new TextEncoder();

export async function ipFingerprint(env, ip) {
  if (!ip) return null;
  const key = await crypto.subtle.importKey('raw', enc.encode(env?.APP_TOKEN_SECRET || 'nb-dev-ip-key'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, enc.encode(`nb-ip-v1:${collapseIpv6(String(ip))}`));
  return [...new Uint8Array(mac)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function coarseIp(ip) {
  if (!ip) return null;
  const v = collapseIpv6(String(ip));
  if (/^\d+\.\d+\.\d+\.\d+$/.test(v)) return v.replace(/\.\d+$/, '.0');
  if (v.endsWith('::/64')) return `${v.split(':').slice(0, 3).join(':')}::/48`;
  return null; // not an address we understand: store nothing rather than something raw
}
