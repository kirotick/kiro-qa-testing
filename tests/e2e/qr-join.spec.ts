import { test, expect } from '../fixtures';
import { POS_QR_JOIN } from '../helpers';

// kiro-pos v3.2+ (owner decisions 24 Dec 2026): only KIRO creates shops; a device joins by scanning a KIRO QR.
// These checks need no server: a device that was never linked cannot reach shop setup.
test.describe('Scan KIRO QR', () => {
  test.skip(!POS_QR_JOIN, 'POS app before v3.2 has the old self sign-up');

  test('a new device sees Scan KIRO QR, and its button never opens setup without a QR', async ({ page }) => {
    await page.goto('/app/');
    await expect(page.getByText('Scan KIRO QR').first()).toBeVisible();
    await expect(page.getByText('Create a new business')).toHaveCount(0);
    await page.locator('[data-act="welcomeNew"]').first().click();
    await expect(page.getByRole('heading', { name: 'Scan KIRO QR' })).toBeVisible();
    await expect(page.locator('#setup-name')).toHaveCount(0);
  });

  test('a broken code is refused on the device, before any server call', async ({ page }) => {
    await page.goto('/app/');
    await page.locator('[data-act="welcomeNew"]').first().click();
    await page.locator('#jq-code').fill('KIRO1:KR-IN-1');
    await page.getByRole('button', { name: 'Sign in with this code' }).click();
    await expect(page.getByText('That code is not complete')).toBeVisible();
  });

  test('a QR link wipes its secret from the address bar at once', async ({ page }) => {
    await page.route('https://cdn.jsdelivr.net/**', (r) => r.abort());   // no server here: the sign-in itself fails offline
    await page.goto('/app/#join=KIRO1:KR-IN-00001:AbCdEfGhIjKlMnOpQrStUvWxYz012345');
    await expect.poll(() => page.url()).not.toContain('AbCd');
  });
});
