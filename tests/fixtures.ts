import { test as base } from '@playwright/test';
export * from '@playwright/test';

// The website asks every new visit which country the business is in (kiro-web, 17 Dec 2026), and keeps the answer
// for that visit only (sessionStorage). Every suite starts as a visitor from India who has answered, so pages look
// as they always did. The country card itself is tested in e2e/country-card.spec.ts with countryAnswered: false.
export const test = base.extend<{ countryAnswered: boolean }>({
  countryAnswered: [true, { option: true }],
  context: async ({ context, countryAnswered }, use) => {
    if (countryAnswered) await context.addInitScript(() => { try { window.sessionStorage.setItem('kiro-country', 'india'); } catch { /* no storage */ } });
    await use(context);
  },
});
