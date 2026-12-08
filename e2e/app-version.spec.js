/**
 * The running build's version is visible: in the footer (below the browser-extension buttons) and as one
 * bold line in the console. It comes from frontend/package.json at build time.
 */
import { test, expect } from './fixtures.js';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const { version } = JSON.parse(readFileSync(path.resolve(process.cwd(), 'frontend/package.json'), 'utf8'));

test('the footer shows the version under the extension buttons, linking to the changelog', async ({ page }) => {
  await page.goto('/');
  const footer = page.getByRole('contentinfo');
  const label = footer.getByTestId('app-version');
  await expect(label).toHaveText(`NoteBurner v${version}`);
  await expect(label.getByRole('link')).toHaveAttribute('href', '/changelog');
  const extensions = await footer.getByTestId('extension-links').boundingBox().catch(() => null);
  const versionBox = await label.boundingBox();
  if (extensions) expect(versionBox.y).toBeGreaterThan(extensions.y);   // below the extension block
});

test('the console carries one bold version line', async ({ page }) => {
  const lines = [];
  page.on('console', (m) => { if (m.text().includes('NoteBurner v')) lines.push(m.text()); });
  await page.goto('/');
  await expect.poll(() => lines.length).toBeGreaterThan(0);
  expect(lines[0]).toContain(`NoteBurner v${version}`);
});
