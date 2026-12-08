import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rateLimitIp, collapseIpv6 } from '../src/utils/clientIp.js';

const req = (headers) => ({ header: (name) => headers[name] });

test('IPv4 is used as is', () => {
  assert.equal(rateLimitIp(req({ 'CF-Connecting-IP': '203.0.113.7' })), '203.0.113.7');
});

test('addresses in the same IPv6 /64 share one bucket, other /64s do not', () => {
  const a = collapseIpv6('2001:db8:1:2:aaaa:bbbb:cccc:dddd');
  assert.equal(a, '2001:db8:1:2::/64');
  assert.equal(collapseIpv6('2001:0db8:0001:0002:0:0:0:1'), a);
  assert.equal(collapseIpv6('2001:db8:1:2::9'), a);
  assert.notEqual(collapseIpv6('2001:db8:1:3::9'), a);
});

test('compressed and loopback forms are expanded correctly', () => {
  assert.equal(collapseIpv6('::1'), '0:0:0:0::/64');
  assert.equal(collapseIpv6('2001:db8::'), '2001:db8:0:0::/64');
});

test('IPv4-mapped IPv6 is treated as the IPv4 address', () => {
  assert.equal(collapseIpv6('::ffff:198.51.100.4'), '198.51.100.4');
});

test('anything that is not a clean IPv6 address is returned untouched', () => {
  assert.equal(collapseIpv6('not:an:ip'), 'not:an:ip');
  assert.equal(collapseIpv6('1:2:3:4:5:6:7:8:9'), '1:2:3:4:5:6:7:8:9');
  assert.equal(collapseIpv6('1::2::3'), '1::2::3');
});

test('a spoofable X-Forwarded-For is ignored; a missing CF header maps to "unknown"', () => {
  assert.equal(rateLimitIp(req({ 'X-Forwarded-For': '198.51.100.9' })), 'unknown');
});
