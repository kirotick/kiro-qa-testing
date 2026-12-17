import { test, expect } from '@playwright/test';

// First-visit country card and country words (kiro-web, 17 Dec 2026).
test.describe('country card', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('first visit asks the country; Esc does not skip it; choosing opens that page', async ({ page }) => {
    await page.goto('/');
    const card = page.locator('.cpick');
    await expect(card).toBeVisible();
    await expect(page.locator('.cpick-name')).toHaveText(['India', 'UAE', 'United Kingdom', 'United States', 'Canada', 'Australia']);
    await expect(page.locator('.cpick-other')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(card).toBeVisible();
    await page.locator('[data-cpick-slug=uk]').click();
    await expect(page).toHaveURL(/uk\.html$/);
    await page.goto('/pricing.html');
    await expect(page.locator('.cpick')).toBeHidden();
    await expect(page.locator('main')).toContainText('£229');
    await expect(page.locator('main')).toContainText('VAT');
    await expect(page.locator('main')).not.toContainText('₹9,999');
  });

  test('Others closes the card and shows US dollar prices', async ({ page }) => {
    await page.goto('/');
    await page.locator('.cpick-other').click();
    await expect(page.locator('.cpick')).toBeHidden();
    await page.goto('/pricing.html');
    await expect(page.locator('main')).toContainText('$299');
  });

  test('landing on a country page counts as choosing it', async ({ page }) => {
    await page.goto('/india.html');
    await expect(page.locator('.cpick')).toBeHidden();
    await page.goto('/pricing.html');
    await expect(page.locator('main')).toContainText('₹9,999');
  });
});
