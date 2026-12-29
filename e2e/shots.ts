import { mkdirSync, writeFileSync } from 'node:fs';
import type { Page } from '@playwright/test';

/** Keeps a picture of the screen in `shots/` when SHOTS is set. The checks on GitHub put them in their log. */
export async function shot(page: Page, name: string): Promise<void> {
  if (process.env.SHOTS) await page.screenshot({ path: `shots/${name}.jpg`, type: 'jpeg', quality: 55, scale: 'css' });
}
/** The same for a picture that the app made. */
export function keep(jpeg: Buffer, name: string): void {
  if (!process.env.SHOTS) return;
  mkdirSync('shots', { recursive: true });
  writeFileSync(`shots/${name}.jpg`, jpeg);
}
