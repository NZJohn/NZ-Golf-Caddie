import { clubRow, editClub, editorCarry, expect, openTab, save, setUp, test } from './golfer.ts';

test('Chrome finds nothing that would stop it being installed', async ({ page, context }) => {
  await page.goto('./');
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  const cdp = await context.newCDPSession(page);
  const { errors, url } = await cdp.send('Page.getAppManifest');
  expect(errors).toEqual([]);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  // A private window, which is what a test runs in, is the one thing it may object to.
  expect(installabilityErrors.map((e) => e.errorId).filter((id) => id !== 'in-incognito')).toEqual([]);

  // Chrome needs these two sizes, and Android needs an icon it can cut to shape.
  const { icons } = (await (await page.request.get(url)).json()) as { icons: { sizes: string; purpose?: string }[] };
  expect(icons.map((i) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
  expect(icons.some((i) => i.purpose?.includes('maskable'))).toBe(true);
});

test('a club changed with no signal is still changed after closing the app', async ({ page, context }) => {
  await setUp(page);
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await context.setOffline(true);
  await openTab(page, 'My bag');
  await editClub(page, '7-iron');
  await editorCarry(page).fill('139');
  await save(page);
  await expect(clubRow(page, '7-iron')).toContainText('139');
  await page.close();
  const again = await context.newPage();
  await again.goto('./#bag');
  await expect(clubRow(again, '7-iron')).toContainText('139');
});
