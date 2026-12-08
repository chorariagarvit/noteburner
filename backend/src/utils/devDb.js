/**
 * Local development only: make the D1 simulator behave like real D1 under concurrent writes.
 *
 * Real D1 queues writes, so two requests (or a request and work that runs after a response, such as an email or a
 * webhook) never see each other's lock. The local simulator is a plain SQLite file that answers "database is locked"
 * when two writes overlap. That is not a bug in the app, but it made the local end-to-end runs fail now and then.
 * A statement that failed this way never ran, so running it again after a short wait is safe.
 *
 * It does nothing unless ENVIRONMENT is "development" (the `npm run dev` script sets it; production never does).
 */
const RAW = Symbol('rawStatement');
const LOCKED = /database is locked|SQLITE_BUSY/i;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function retryWhileLocked(run) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await run();
    } catch (err) {
      const text = `${err?.message ?? ''} ${err?.cause?.message ?? ''}`;
      if (attempt >= 10 || !LOCKED.test(text)) throw err;
      await wait(20 * (attempt + 1));
    }
  }
}

function wrapStatement(statement) {
  return new Proxy(statement, {
    get(target, prop) {
      if (prop === RAW) return target;
      if (prop === 'bind') return (...args) => wrapStatement(target.bind(...args));
      if (['run', 'first', 'all', 'raw'].includes(prop)) return (...args) => retryWhileLocked(() => target[prop](...args));
      const value = target[prop];
      return typeof value === 'function' ? value.bind(target) : value;
    }
  });
}

/** Swap `env.DB` for a retrying wrapper once; a no-op outside local development. */
export function retryLockedDb(env) {
  if (!env || env.ENVIRONMENT !== 'development' || !env.DB || env.DB[RAW]) return env;
  const db = env.DB;
  env.DB = new Proxy(db, {
    get(target, prop) {
      if (prop === RAW) return target;
      if (prop === 'prepare') return (sql) => wrapStatement(target.prepare(sql));
      if (prop === 'batch') return (statements) => retryWhileLocked(() => target.batch(statements.map((s) => s[RAW] ?? s)));
      const value = target[prop];
      return typeof value === 'function' ? value.bind(target) : value;
    }
  });
  return env;
}
