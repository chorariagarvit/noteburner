// frontend/public/openapi.json is what Postman, Insomnia and Swagger import: it must stay true to the code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const spec = JSON.parse(read('frontend/public/openapi.json'));
const METHODS = ['get', 'post', 'put', 'delete', 'patch'];

// Which source file serves which part of the documented URL space (the Worker mounts them in backend/src/index.js)
const MOUNTS = [
  ['/v1', 'backend/src/routes/api-v1.js'],
  ['/integrations', 'backend/src/routes/integrations.js'],
  ['/app-token', 'backend/src/routes/app-token.js'],
  ['/messages', 'backend/src/routes/messages.js'],
  ['/media', 'backend/src/routes/media.js'],
  ['/stats', 'backend/src/routes/stats.js'],
  ['/seasons', 'backend/src/routes/seasons.js'],
  ['/audit', 'backend/src/routes/audit.js'],
  ['/auth', 'backend/src/routes/auth.js'],
  ['/premium', 'backend/src/routes/premium.js'],
  ['/api-keys', 'backend/src/routes/api-keys.js'],
  ['/teams', 'backend/src/routes/teams.js'],
  ['/branding', 'backend/src/routes/branding.js'],
  ['/compliance', 'backend/src/routes/compliance.js'],
  ['/health', 'backend/src/routes/health.js']
];
const ROOT = ['/', 'backend/src/index.js']; // GET / on the API host

function routesIn(file) {
  const found = new Set();
  for (const m of read(file).matchAll(/\b(?:router|app)\.(get|post|put|delete|patch)\(\s*['"]([^'"]+)['"]/g)) {
    found.add(`${m[1]} ${m[2]}`);
  }
  return found;
}

test('it is an OpenAPI 3.1 document at the package version', () => {
  assert.match(spec.openapi, /^3\.1\./);
  assert.equal(spec.info.version, JSON.parse(read('package.json')).version, 'bump info.version with every release');
  assert.ok(spec.servers.some((s) => s.url === 'https://noteburner.work/api'));
});

test('the license is the same in the LICENSE file, package.json, the README and the spec', () => {
  const license = JSON.parse(read('package.json')).license;
  assert.equal(spec.info.license.identifier, license);
  assert.match(read('LICENSE'), license === 'MIT' ? /^MIT License/ : new RegExp(license));
  assert.ok(read('README.md').includes(`[${license}](./LICENSE)`), 'README license section');
  assert.equal(JSON.parse(read('backend/package.json')).license, license);
});

test('every documented path and method exists in the code', () => {
  for (const [docPath, ops] of Object.entries(spec.paths)) {
    const mount = docPath === '/' ? ROOT : MOUNTS.find(([prefix]) => docPath === prefix || docPath.startsWith(`${prefix}/`));
    assert.ok(mount, `${docPath}: no known source file`);
    const rest = docPath.slice(mount[0] === '/' ? 0 : mount[0].length) || '/';
    const codePath = rest.replace(/\{(\w+)\}/g, ':$1');
    const routes = routesIn(mount[1]);
    const shape = (r) => r.replace(/:\w+/g, ':_');
    const shapes = new Set([...routes].map(shape));
    for (const method of METHODS.filter((m) => ops[m])) {
      assert.ok(shapes.has(shape(`${method} ${codePath}`)), `${method.toUpperCase()} ${docPath} is documented but ${mount[1]} has no ${method} ${codePath}`);
    }
  }
});

test('every route of the Worker is documented', () => {
  const documented = new Set();
  for (const [docPath, ops] of Object.entries(spec.paths)) {
    for (const method of METHODS.filter((m) => ops[m])) documented.add(`${method} ${docPath.replace(/\{(\w+)\}/g, ':$1')}`);
  }
  const missing = [];
  for (const [prefix, file] of MOUNTS) {
    for (const route of routesIn(file)) {
      const [method, p] = route.split(' ');
      const full = `${method} ${prefix}${p === '/' ? '' : p}`.replace(/:(\w+)/g, (_, n) => `:${n}`);
      // parameter names may differ between code and docs ({id} vs :teamId): compare by shape
      const shape = (r) => r.replace(/:\w+/g, ':_');
      if (![...documented].some((d) => shape(d) === shape(full))) missing.push(full);
    }
  }
  assert.deepEqual(missing, [], 'add these to frontend/public/openapi.json');
  for (const route of ['post /integrations/webhooks/subscribe', 'get /integrations/webhooks', 'delete /integrations/webhooks/:id']) {
    assert.ok(documented.has(route), `${route} must be documented`);
  }
});

test('the webhook events match the ones the backend sends', () => {
  const src = read('backend/src/utils/webhooks.js');
  const events = JSON.parse(/WEBHOOK_EVENTS = (\[[^\]]*\])/.exec(src)[1].replaceAll("'", '"'));
  assert.deepEqual(Object.keys(spec.webhooks).sort(), [...events].sort());
  assert.deepEqual([...spec.components.schemas.WebhookEvent.enum].sort(), [...events].sort());
});

test('the retry and limit numbers in the docs match the code', () => {
  const src = read('backend/src/utils/webhooks.js');
  const num = (name) => Number(new RegExp(`${name} = ([\\d_]+)`).exec(src)[1].replaceAll('_', ''));
  const text = JSON.stringify(spec) + read('docs/WEBHOOKS.md');
  assert.ok(text.includes(`${num('MAX_ATTEMPTS')} attempts`), 'attempt count');
  assert.ok(text.includes(`${num('MAX_CONSECUTIVE_FAILURES')} `), 'failure limit');
  assert.ok(text.includes(`${num('MAX_WEBHOOKS_PER_USER')} `), 'per-account limit');
});

test('every $ref points at something that exists', () => {
  const refs = [...JSON.stringify(spec).matchAll(/"\$ref":"#\/([^"]+)"/g)].map((m) => m[1]);
  assert.ok(refs.length > 10);
  for (const ref of refs) {
    const target = ref.split('/').reduce((node, key) => node?.[key], spec);
    assert.ok(target, `dangling $ref #/${ref}`);
  }
});

test('every operation has an id or summary, and no secret value is documented', () => {
  for (const [p, ops] of Object.entries(spec.paths)) {
    for (const method of METHODS.filter((m) => ops[m])) assert.ok(ops[method].summary, `${method} ${p} needs a summary`);
  }
  assert.doesNotMatch(JSON.stringify(spec), /whsec_[0-9a-f]{16}|nb_[A-Za-z0-9]{20}/);
});
