/**
 * Run slow follow-up work (sending an email) after the response has gone out, so the response time does not
 * depend on whether there was anything to do. Where the platform gives no execution context (unit tests),
 * the work is simply awaited. The work must catch its own errors.
 */
export async function afterResponse(c, work) {
  try {
    c.executionCtx.waitUntil(work());
  } catch {
    await work();
  }
}
