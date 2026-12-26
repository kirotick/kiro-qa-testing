import { test, expect } from '../fixtures';

// First-visit country card and country words (kiro-web, 17 Dec 2026).
test.describe('country card', () => {
  test.use({ countryAnswered: false });

  test('every new visit asks the country; Esc does not skip it; choosing keeps the home page in that country’s money', async ({ page, context }) => {
    await page.goto('/');
    const card = page.locator('.cpick');
    await expect(card).toBeVisible();
    await expect(page.locator('.cpick-name')).toHaveText(['India', 'UAE', 'United Kingdom', 'United States', 'Canada', 'Australia']);
    await expect(page.locator('.cpick-other')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(card).toBeVisible();
    await page.locator('[data-cpick-slug=uk]').click();
    await expect(page).toHaveURL(/\/(index\.html)?$/);            // stays on the home page, at the top
    await expect(page.locator('.lh-print')).toContainText('£');
    await page.goto('/pricing.html');
    await expect(page.locator('.cpick')).toBeHidden();
    await expect(page.locator('main')).toContainText(/£\d{3}/);          // a pound price (the amount is set in kiro-web data)
    await expect(page.locator('main')).toContainText('VAT');
    await expect(page.locator('main')).not.toContainText(/₹\d/);
    // a new visit (new tab) asks again, with the last choice highlighted
    const again = await context.newPage();
    await again.goto('/');
    await expect(again.locator('.cpick')).toBeVisible();
    // The last choice gets a "Last time" mark; the card itself takes focus so no flag looks pre-selected (website, 18 Dec).
    await expect(again.locator('[data-cpick-slug=uk]')).toHaveClass(/is-last/);
  });

  test('Others closes the card and shows US dollar prices', async ({ page }) => {
    await page.goto('/');
    await page.locator('.cpick-other').click();
    await expect(page.locator('.cpick')).toBeHidden();
    await page.goto('/pricing.html');
    await expect(page.locator('main')).toContainText(/\$\d{3}/);
    await expect(page.locator('main')).not.toContainText(/₹\d/);
  });

  test('landing on a country page counts as choosing it', async ({ page }) => {
    await page.goto('/india.html');
    await expect(page.locator('.cpick')).toBeHidden();
    await page.goto('/pricing.html');
    await expect(page.locator('main')).toContainText(/₹\d{1,2},\d{3}/);
  });
});
