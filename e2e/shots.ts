import type { Page } from '@playwright/test';

/** Keeps a picture of the screen in `shots/` when SHOTS is set. The checks on GitHub put them in their log. */
export async function shot(page: Page, name: string): Promise<void> {
  if (process.env.SHOTS) await page.screenshot({ path: `shots/${name}.jpg`, type: 'jpeg', quality: 55, scale: 'css' });
}
