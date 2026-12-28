import { button, expect, openSettings, setUp, test } from './golfer.ts';

test('Settings has an Install button when the phone offers one', async ({ page }) => {
  await setUp(page);
  await openSettings(page);
  await expect(button(page, 'Install')).toHaveCount(0);
  await page.evaluate(() => {
    const e = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: async () => void document.body.setAttribute('data-asked', 'yes') });
    window.dispatchEvent(e);
  });
  await button(page, 'Install').tap();
  await expect(page.locator('body[data-asked="yes"]')).toHaveCount(1);
  await expect(button(page, 'Install')).toHaveCount(0);
});

test('the phone check says what works and what does not', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: -44.7, longitude: 169.1, accuracy: 8 });
  await setUp(page);
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await openSettings(page, 'Phone check');
  await button(page, 'Check this phone').tap();
  await expect(page.getByText('Working, accurate to about 8 m here.')).toBeVisible();
  await expect(page.getByText('Ready to use with no signal.')).toBeVisible();
  // Every check gives an answer, and the position itself is never shown.
  await expect(page.getByText('Not checked yet')).toHaveCount(0);
  await expect(button(page, 'Check this phone')).toBeEnabled();
  await expect(page.getByRole('main')).not.toContainText(/44\.7|169\.1/);
});

test('the phone check explains when location is turned off', async ({ page, context }) => {
  await context.clearPermissions();
  await setUp(page);
  await openSettings(page, 'Phone check');
  await button(page, 'Check this phone').tap();
  await expect(page.getByText(/Location is turned off for this app/)).toBeVisible();
});
