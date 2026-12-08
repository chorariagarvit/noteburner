/* global __APP_VERSION__ */
// The version this build was made from (frontend/package.json), injected by Vite at build time.
// Outside a Vite build (unit tests) there is no injected value.
export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

/** One bold line in the browser console, so anyone with DevTools open can see which build they are on. */
export function logVersion(log = console.info) {
  log(`%cNoteBurner v${APP_VERSION}`, 'font-weight: bold; font-size: 14px;');
}
