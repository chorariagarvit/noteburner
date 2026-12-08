import { test } from 'node:test';
import assert from 'node:assert/strict';
import { retryLockedDb } from '../src/utils/devDb.js';

/** A fake D1 whose statements fail with "database is locked" the first `locked` times. */
function fakeD1(locked) {
  let failures = locked;
  const log = [];
  const statement = (sql, args = []) => ({
    sql,
    bind: (...a) => statement(sql, a),
    run: async () => { if (failures-- > 0) throw Object.assign(new Error('D1_ERROR'), { cause: new Error('database is locked: SQLITE_BUSY') }); log.push(['run', sql, args]); return { meta: { changes: 1 } }; },
    first: async () => { log.push(['first', sql, args]); return { n: 1 }; },
  });
  return { log, prepare: (sql) => statement(sql), batch: async (stmts) => { if (failures-- > 0) throw new Error('database is locked'); log.push(['batch', stmts.map((s) => s.sql)]); return []; } };
}

test('in development a locked statement is retried until it runs', async () => {
  const env = retryLockedDb({ ENVIRONMENT: 'development', DB: fakeD1(3) });
  const out = await env.DB.prepare('UPDATE t SET a = ?').bind(1).run();
  assert.equal(out.meta.changes, 1);
});

test('a batch is retried as a whole, with the plain statements', async () => {
  const raw = fakeD1(2);
  const env = retryLockedDb({ ENVIRONMENT: 'development', DB: raw });
  await env.DB.batch([env.DB.prepare('DELETE FROM a').bind(), env.DB.prepare('INSERT INTO b').bind(1)]);
  assert.deepEqual(raw.log, [['batch', ['DELETE FROM a', 'INSERT INTO b']]]);
});

test('other errors are never retried or hidden', async () => {
  const db = fakeD1(0);
  db.prepare = () => ({ bind() { return this; }, run: async () => { throw new Error('UNIQUE constraint failed'); } });
  const env = retryLockedDb({ ENVIRONMENT: 'development', DB: db });
  await assert.rejects(() => env.DB.prepare('x').bind().run(), /UNIQUE/);
});

test('it gives up after a while instead of waiting forever', async () => {
  const env = retryLockedDb({ ENVIRONMENT: 'development', DB: fakeD1(1000) });
  await assert.rejects(() => env.DB.prepare('x').run(), /D1_ERROR/);
});

test('outside development (production, tests without the variable) the database is left exactly as it is', () => {
  const db = fakeD1(0);
  for (const ENVIRONMENT of ['production', undefined]) assert.equal(retryLockedDb({ ENVIRONMENT, DB: db }).DB, db);
});
