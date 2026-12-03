import { existsSync } from 'node:fs';
import { chromium } from 'playwright';

/**
 * Launch Playwright's bundled Chromium when installed; otherwise fall back to
 * system Chrome or Edge so E2E suites can still run when cdn.playwright.dev
 * is unreachable.
 */
export async function launchChromium(options = {}) {
  const bundled = chromium.executablePath();
  if (bundled && existsSync(bundled)) {
    return chromium.launch(options);
  }
  for (const channel of ['chrome', 'msedge']) {
    try {
      return await chromium.launch({ ...options, channel });
    } catch {
      /* try next available channel */
    }
  }
  return chromium.launch(options);
}
