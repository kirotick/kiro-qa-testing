import { Page, expect, ConsoleMessage, Request } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// Which POS app is being tested: v1.x (one setup page) or v2.x (welcome, owner account and PIN, sign-in after a reload).
// Read from the kiro-pos checkout next to this repository (same place scripts/serve.mjs serves /app/ from).
const POS_DIR = process.env.KIRO_POS_APP || path.join(process.env.KIRO_WORKSPACE ? path.resolve(process.env.KIRO_WORKSPACE) : path.resolve(__dirname, '../..'), 'kiro-pos/app');
export const POS_V2 = (() => { try { return fs.readFileSync(path.join(POS_DIR, 'index.html'), 'utf8').includes('data-act="welcomeNew"'); } catch { return false; } })();
export const POS_PIN = '2580';
// Which home page is served: v3 (Dec 2026: slide picker and billing machine, [data-hero]) or the older design.
const SITE_DIR = process.env.KIRO_SITE || path.join(process.env.KIRO_WORKSPACE ? path.resolve(process.env.KIRO_WORKSPACE) : path.resolve(__dirname, '../..'), 'kiro-web/web/site');
export const HOME_V3 = (() => { try { return fs.readFileSync(path.join(SITE_DIR, 'index.html'), 'utf8').includes('data-hero'); } catch { return false; } })();

// Every screen that is published. Add new pages here and every suite (screens, responsive, a11y,
// visual, performance) picks them up.
export const PAGES = [
  { name: 'Home', path: '/', title: /KIRO/ },
  { name: 'Features', path: '/features.html', title: /features/i },
  { name: 'Pricing', path: '/pricing.html', title: /pricing/i },
  { name: 'Marketplace', path: '/marketplace.html', title: /marketplace/i },
  { name: 'Blog', path: '/blog.html', title: /blog/i },
  { name: 'Downloads', path: '/downloads.html', title: /device|download/i },
  { name: 'Contact', path: '/contact.html', title: /contact/i },
  { name: 'Log in (old page)', path: '/login.html', title: /sign in/i }, // name kept so screenshot file names stay stable
  { name: 'Restaurant', path: '/restaurant.html', title: /restaurant/i },
  { name: 'India', path: '/india.html', title: /India/i },
  { name: 'UAE', path: '/uae.html', title: /United Arab Emirates/i },
  { name: 'UK', path: '/uk.html', title: /United Kingdom/i },
  { name: 'USA', path: '/usa.html', title: /United States/i },
  { name: 'Canada', path: '/canada.html', title: /Canada/i },
  { name: 'Australia', path: '/australia.html', title: /Australia/i },
  { name: 'Cafe', path: '/cafe.html', title: /café|cafe/i },
  { name: 'Bar', path: '/bar.html', title: /bar/i },
  { name: 'Bakery', path: '/bakery.html', title: /bakery/i },
  { name: 'Cloud kitchen', path: '/cloud-kitchen.html', title: /cloud kitchen/i },
  { name: 'Quick service', path: '/quick-service.html', title: /quick service/i },
  { name: 'POS app', path: '/app/', title: /KIRO POS/ },
  { name: 'KIRO LUX shop', path: '/lux/', title: /KIRO LUX/ },
] as const;

export const VIEWPORTS = [
  { w: 320, h: 568, kind: 'mobile' }, { w: 360, h: 800, kind: 'mobile' }, { w: 375, h: 812, kind: 'mobile' },
  { w: 390, h: 844, kind: 'mobile' }, { w: 414, h: 896, kind: 'mobile' }, { w: 480, h: 900, kind: 'mobile' },
  { w: 844, h: 390, kind: 'mobile-landscape' }, { w: 768, h: 1024, kind: 'tablet' }, { w: 820, h: 1180, kind: 'tablet' },
  { w: 1180, h: 820, kind: 'tablet-landscape' }, { w: 1024, h: 768, kind: 'laptop' }, { w: 1280, h: 800, kind: 'laptop' },
  { w: 1366, h: 768, kind: 'laptop' }, { w: 1440, h: 900, kind: 'desktop' }, { w: 1920, h: 1080, kind: 'desktop' },
] as const;

// Console errors we know are not bugs (none today). Keep this list short and explained.
const IGNORED_CONSOLE = [/Download the React DevTools/];

/** Collects console errors, page crashes and failed requests while a test runs. */
export function watchPage(page: Page) {
  const errors: string[] = [];
  const failed: string[] = [];
  page.on('console', (m: ConsoleMessage) => {
    if (m.type() === 'error' && !IGNORED_CONSOLE.some((r) => r.test(m.text()))) errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push('Uncaught: ' + e.message));
  page.on('requestfailed', (r: Request) => {
    const u = r.url();
    // Third-party font/CDN hiccups are reported separately; our own files must never fail.
    failed.push(`${r.failure()?.errorText} ${u}`);
  });
  page.on('response', (r) => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`); });
  return {
    errors, failed,
    expectClean() {
      expect(errors, 'console errors / uncaught exceptions').toEqual([]);
      expect(failed, 'failed or 4xx/5xx requests').toEqual([]);
    },
  };
}

/** Opens a page and waits until the canvas pages have been drawn by dc-lite (or plain pages loaded). */
export async function open(page: Page, path: string) {
  await page.goto(path, { waitUntil: 'load' });
  await page.waitForFunction(() => {
    const root = document.getElementById('dc-root');
    return !root || root.childElementCount > 0;
  });
}

/** kiro-pos v3.2+: only a device linked as an owner by a KIRO QR may set up a shop (owner decision 24 Dec 2026).
 *  The QR sign-in has its own tests (kiro-pos source/tests/qr_join and tests/e2e/qr-join.spec.ts); everywhere else
 *  the test device starts already linked, the way a scanned owner's phone is. */
export const POS_QR_JOIN = (() => { try { return fs.readFileSync(path.join(POS_DIR, 'index.html'), 'utf8').includes("'kiro-link'"); } catch { return false; } })();
export async function linkAsOwner(page: Page) {
  if (!POS_QR_JOIN) return;
  await page.addInitScript(() => {
    try { localStorage.setItem('kiro-link', JSON.stringify({ shopNo: 'KR-IN-00999', companyId: 'qa', role: 'owner', name: 'QA Owner', shopName: '', country: 'IN', type: '', at: new Date().toISOString() })); } catch { /* private mode */ }
  });
}

/** Fresh POS app with an owner set up and the sample menu. Data lives in this browser context only. */
export async function setupPos(page: Page, name = 'QA Test Cafe') {
  if (POS_V2) {
    await linkAsOwner(page);
    await page.goto('/app/');
    await page.locator('[data-act="welcomeNew"]').click();
    if (await page.locator('#su-next').count()) {
      // kiro-pos v3.1+: sign-up in 5 steps (country, type, name, owner login, last few things), then the shop setup
      // questions, which are required. The questions have their own tests in kiro-pos; here they are marked done
      // so these tests start on Home like a shop that finished setup.
      // Move one step at a time and wait until the app has really moved (steps slide in with motion on).
      const step = () => page.evaluate(() => Number((window as any).__kiro?.UI?.suStep ?? -1));
      const next = async () => {
        const s0 = await step();
        await page.locator('#su-next').click();
        await page.waitForFunction((s) => Number((window as any).__kiro?.UI?.suStep ?? -1) !== s, s0, { timeout: 5_000 }).catch(() => { /* last step: the app leaves sign-up instead */ });
        await page.waitForTimeout(150);
      };
      for (let i = 0; i < 3 && !(await page.locator('#setup-name').isVisible()); i++) await next(); // all steps are in the page; only one shows
      await page.locator('#setup-name').fill(name); await next();
      await page.locator('#setup-owner').fill('QA Owner');
      await page.locator('#setup-mobile').fill('9876543210');
      await page.locator('#setup-pw').fill('qaTest2580x');
      await page.locator('#setup-pin').fill(POS_PIN);
      await next();
      if (!(await page.locator('#setup-sample').isChecked())) await page.locator('label:has(#setup-sample)').click();
      await next(); // Start billing
      // Sign-up finishes after the PIN is hashed (takes a moment): wait until the app has moved on.
      try {
        await page.waitForFunction(() => { const K = (window as any).__kiro; return !!K && (K.UI.screen === 'onboard' || K.UI.screen === 'home'); }, null, { timeout: 30_000 });
      } catch {
        // Say why, instead of only "timeout": which screen and step it stayed on, and the message it showed.
        const info = await page.evaluate(() => { const K = (window as any).__kiro; return { screen: K?.UI?.screen, step: K?.UI?.suStep, error: (document.getElementById('su-err')?.textContent || '').trim(), fieldErrors: Array.from(document.querySelectorAll('.err')).map((e) => (e.textContent || '').trim()).filter(Boolean) }; });
        throw new Error('Sign-up did not finish: ' + JSON.stringify(info));
      }
      await page.evaluate(() => { const K = (window as any).__kiro, ob = K.S.settings.onboard; if (ob && ob.required && !ob.finished) { ob.finished = true; K.go('home'); } });
      await expect(page.getByText('Today’s sales').first()).toBeVisible();
      return;
    }
    // kiro-pos v3.0.x: one page
    await page.getByLabel('Business name').fill(name);
    await page.getByLabel('Your name').fill('QA Owner');
    await page.getByLabel('Owner PIN', { exact: true }).fill(POS_PIN);
    await page.getByLabel('Type the PIN again').fill(POS_PIN);
    const s2 = page.getByLabel(/sample menu/i);
    if (!(await s2.isChecked())) await s2.check();
    await page.getByRole('button', { name: 'Start billing' }).click();
    await expect(page.getByText('Today’s sales').first()).toBeVisible();
    return;
  }
  await page.goto('/app/');
  await page.getByLabel('Business name').fill(name);
  const sample = page.getByLabel(/sample menu/i);
  if (!(await sample.isChecked())) await sample.check();
  await page.getByRole('button', { name: 'Start billing' }).click();
  await expect(page.getByText('Today’s sales')).toBeVisible();
}

/** v2: after a reload the owner signs in again with their own PIN. */
export async function signInPos(page: Page) {
  // v3.13 (owner 29 Dec 2026): one passcode box, no list of names; the passcode says who it is.
  const pass = page.locator('#ds-pin');
  // v3.15 (owner 30 Dec 2026): the device stays logged in, so after a reload the shop may already be open.
  const home = page.getByText('Today’s sales').first();
  await expect(pass.or(page.getByRole('button', { name: 'QA Owner' }).first()).or(home).first()).toBeVisible();
  if (!(await pass.count()) && (await home.isVisible())) return;
  if (await pass.count()) {
    await pass.fill(POS_PIN); await page.locator('form[data-submit=dsUnlock] button[type=submit]').click();
    await expect(page.getByText('Today’s sales').first()).toBeVisible();
    return;
  }
  await page.getByRole('button', { name: 'QA Owner' }).first().click();
  // Computers and tablets: the PIN box is inside the sign-in card (v3.1); phones: the PIN sheet.
  const box = page.locator('.ks-pinbox #sp-pin');
  if (await box.count()) { await box.fill(POS_PIN); await page.locator('.ks-pinbox button[type=submit]').click(); }
  else { await page.locator('#sp-pin').fill(POS_PIN); await page.getByRole('button', { name: 'Sign in' }).click(); } // phones and v3.0.x
  await expect(page.getByText('Today’s sales').first()).toBeVisible();
}

export const rupees = (s: string) => Number(s.replace(/[^\d.]/g, ''));
