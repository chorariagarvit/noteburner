import { bodyLimit } from 'hono/body-limit';

const KB = 1024;
const MB = 1024 * KB;

// The routes that carry ciphertext or files; everything else is small JSON
const LARGER = [
  [/^\/api\/media\/chunk$/, 68 * MB],           // one 50 MB part, as base64
  [/^\/api\/media\/?$/, 135 * MB],               // the one-request upload, up to 100 MB as base64
  [/^\/api\/media\/complete$/, 256 * KB],
  [/^\/api\/premium\/webhook$/, MB],
  [/^\/api\/(v1\/)?messages(\/group)?\/?$/, 3 * MB] // above the route's own limit, so its error still answers
];
const DEFAULT_LIMIT = 64 * KB;

const tooLarge = (c) => c.json({ error: 'Request body too large', code: 'BODY_TOO_LARGE' }, 413);
const limiters = new Map();

function limiterFor(size) {
  if (!limiters.has(size)) limiters.set(size, bodyLimit({ maxSize: size, onError: tooLarge }));
  return limiters.get(size);
}

export function limitRequestBody(c, next) {
  const size = LARGER.find(([path]) => path.test(c.req.path))?.[1] ?? DEFAULT_LIMIT;
  return limiterFor(size)(c, next);
}
