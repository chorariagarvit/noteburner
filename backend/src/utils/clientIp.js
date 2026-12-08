/**
 * The address a rate limit should be keyed on.
 *
 * An IPv6 customer is handed a whole /64 (2^64 addresses), so keying on the full address would let one
 * client rotate through addresses and never meet its limit. IPv6 therefore collapses to its /64 prefix.
 * IPv4 (and IPv4-mapped IPv6) stays as is.
 */
export function rateLimitIp(req) {
  // Only the header Cloudflare sets itself: X-Forwarded-For is client-controlled
  const raw = (req.header('CF-Connecting-IP') || 'unknown').trim();
  return collapseIpv6(raw);
}

export function collapseIpv6(ip) {
  if (!ip.includes(':')) return ip;
  if (/^::ffff:\d+\.\d+\.\d+\.\d+$/i.test(ip)) return ip.slice(7);
  const halves = ip.toLowerCase().split('::');
  if (halves.length > 2) return ip;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? head.length !== 8 : missing < 0) return ip;
  const groups = halves.length === 1 ? head : [...head, ...Array(missing).fill('0'), ...tail];
  if (!groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return ip;
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}
