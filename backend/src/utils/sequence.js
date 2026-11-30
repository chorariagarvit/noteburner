/**
 * Run async steps one at a time, in order. Used where the order matters (events of one webhook,
 * retries that must wait, chunked uploads) or where parallel calls would overload the database.
 * It is the one place in the code base that awaits inside a loop on purpose.
 * @template T, R
 * @param {Iterable<T>} items
 * @param {(item: T, index: number) => Promise<R>} step
 * @returns {Promise<R[]>}
 */
export async function eachInOrder(items, step) {
  const results = [];
  let index = 0;
  for (const item of items) {
    results.push(await step(item, index++)); // NOSONAR - sequential on purpose, see above
  }
  return results;
}

/** Split a list into chunks of at most `size`. */
export function chunksOf(items, size) {
  const chunks = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}
