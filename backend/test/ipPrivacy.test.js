import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ipFingerprint, coarseIp } from '../src/utils/ipPrivacy.js';

test('the fingerprint is stable, keyed, and does not contain the address', async () => {
  const env = { APP_TOKEN_SECRET: 'secret-a' };
  const a = await ipFingerprint(env, '203.0.113.7');
  assert.match(a, /^[0-9a-f]{32}$/);
  assert.equal(a, await ipFingerprint(env, '203.0.113.7'));
  assert.notEqual(a, await ipFingerprint(env, '203.0.113.8'));
  assert.notEqual(a, await ipFingerprint({ APP_TOKEN_SECRET: 'secret-b' }, '203.0.113.7'));   // useless without the key
  assert.ok(!a.includes('203'));
  assert.equal(await ipFingerprint(env, null), null);
});

test('addresses in the same IPv6 /64 are one client', async () => {
  const env = { APP_TOKEN_SECRET: 's' };
  assert.equal(await ipFingerprint(env, '2001:db8:1:2::1'), await ipFingerprint(env, '2001:db8:1:2:ffff::9'));
});

test('coarse addresses blank the last part', () => {
  assert.equal(coarseIp('203.0.113.7'), '203.0.113.0');
  assert.equal(coarseIp('2001:db8:1:2:aaaa::1'), '2001:db8:1::/48');
  assert.equal(coarseIp('::ffff:198.51.100.4'), '198.51.100.0');
  assert.equal(coarseIp('unknown'), null);
  assert.equal(coarseIp(null), null);
});
