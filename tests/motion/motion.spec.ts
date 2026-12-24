import { test, expect, Page } from '../fixtures';
import fs from 'node:fs';
import path from 'node:path';
import { open, PAGES, POS_V2, HOME_V3, setupPos } from '../helpers';

// Motion tests run the real animations (normal motion) and, separately, with the visitor's
// "reduce motion" setting on. Measurements are saved to artifacts/motion-metrics.json for the report.
const METRICS = path.join(__dirname, '../../artifacts/motion-metrics.json');
function record(name: string, data: Record<string, unknown>) {
  let all: Record<string, unknown> = {};
  try { all = JSON.parse(fs.readFileSync(METRICS, 'utf8')); } catch {}
  all[name] = { ...data, at: new Date().toISOString() };
  fs.mkdirSync(path.dirname(METRICS), { recursive: true });
  fs.writeFileSync(METRICS, JSON.stringify(all, null, 2));
}

const cardState = (page: Page) => page.$$eval('#kiro-hero-cards .kh-card', (cards) => cards.map((c) => {
  const r = c.getBoundingClientRect();
  const a = c.getAnimations()[0] as CSSAnimation | undefined;
  return { w: Math.round(r.width), h: Math.round(r.height), top: r.top, transform: getComputedStyle(c).transform,
    anim: a ? { name: a.animationName, state: a.playState, time: Number(a.currentTime), dur: (a.effect!.getTiming().duration as number), iter: a.effect!.getTiming().iterations } : null };
}));

test.describe('normal motion', () => {
  // reducedMotion is not a test option in this Playwright version, so emulate the media feature per page.
  test.beforeEach(async ({ page }) => { await page.emulateMedia({ reducedMotion: 'no-preference' }); });

  test('hero cards: same size, bob up and down together, never touch text or each other', async ({ page }) => {
    test.skip(HOME_V3, 'the v3 home page has no photo cards');
    await open(page, '/');
    await page.waitForTimeout(500);
    const s0 = await cardState(page);
    expect(s0).toHaveLength(4);
    for (const c of s0) {
      expect(c.anim?.name).toBe('khBob');
      expect(c.anim?.state).toBe('running');
      expect(c.anim?.iter).toBe(Infinity); // intended: gentle, endless background motion
    }
    expect(new Set(s0.map((c) => `${c.w}x${c.h}`)).size, 'all cards the same size').toBe(1);
    const times = s0.map((c) => c.anim!.time);
    expect(Math.max(...times) - Math.min(...times), 'cards move in sync (ms apart)').toBeLessThan(50);

    // Sample 12 frames over one 6 s cycle: the cards really move, stay in step, and never overlap anything.
    const tops: number[][] = []; const overlaps: string[] = [];
    for (let i = 0; i < 12; i++) {
      await page.waitForTimeout(500);
      tops.push((await cardState(page)).map((c) => c.top));
      overlaps.push(...await page.evaluate(() => {
        const hit = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        const sec = document.querySelector('section[aria-labelledby="cover-title"]')!;
        const cards = [...sec.querySelectorAll('.kh-card')].map((c) => c.getBoundingClientRect());
        const content = [...sec.querySelectorAll('h1,p,a,.cv-bar')].filter((e) => !e.closest('#kiro-hero-cards')).map((e) => [e, e.getBoundingClientRect()] as const);
        const out: string[] = [];
        cards.forEach((c, i) => { content.forEach(([e, r]) => { if (r.width && hit(c, r)) out.push(`card ${i} over ${e.tagName}`); });
          cards.forEach((d, j) => { if (j > i && hit(c, d)) out.push(`card ${i} touches card ${j}`); }); });
        return out;
      }));
    }
    const travel = Math.max(...tops.map((t) => t[0])) - Math.min(...tops.map((t) => t[0]));
    expect(travel, 'cards travel about 10px').toBeGreaterThan(6);
    expect(travel).toBeLessThan(14);
    const outOfStep = tops.map((t) => Math.max(...t.map((v, i) => v - tops[0][i])) - Math.min(...t.map((v, i) => v - tops[0][i])));
    expect(Math.max(...outOfStep), 'all four move together').toBeLessThan(2);
    expect([...new Set(overlaps)]).toEqual([]);
    record('hero-cards', { cardSize: `${s0[0].w}x${s0[0].h}`, durationMs: s0[0].anim!.dur, travelPx: Math.round(travel * 10) / 10, syncSpreadMs: Math.round(Math.max(...times) - Math.min(...times)) });
  });

  test('hero photos cross-fade to new pictures while moving', async ({ page }) => {
    test.skip(HOME_V3, 'the v3 home page has no photo cards');
    await open(page, '/');
    const before = await page.$$eval('#kiro-hero-cards img', (i) => i.map((x) => (x as HTMLImageElement).src.slice(-40)));
    await page.waitForTimeout(4500);
    const after = await page.$$eval('#kiro-hero-cards img', (i) => i.map((x) => (x as HTMLImageElement).src.slice(-40)));
    expect(after).not.toEqual(before);
  });

  test('frame rate and layout shift on the Home page', async ({ page }) => {
    await page.addInitScript(() => {
      (window as any).__cls = 0;
      new PerformanceObserver((l) => { for (const e of l.getEntries() as any[]) if (!e.hadRecentInput) (window as any).__cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
    });
    await open(page, '/');
    const fps = await page.evaluate(() => new Promise<{ fps: number; worstFrameMs: number; slowFrames: number }>((res) => {
      const t: number[] = []; const start = performance.now();
      const step = (now: number) => { t.push(now); if (now - start < 3000) requestAnimationFrame(step); else {
        const gaps = t.slice(1).map((v, i) => v - t[i]);
        res({ fps: Math.round((t.length - 1) / ((t[t.length - 1] - t[0]) / 1000)), worstFrameMs: Math.round(Math.max(...gaps)), slowFrames: gaps.filter((g) => g > 34).length });
      } };
      requestAnimationFrame(step);
    }));
    const cls = await page.evaluate(() => (window as any).__cls as number);
    record('home-frames', { ...fps, cumulativeLayoutShift: Math.round(cls * 1000) / 1000, note: 'headless Chromium on this PC; real devices differ' });
    // Headless Chromium here has no GPU; the number is recorded for trend-watching, the gate is lenient.
    expect(fps.fps, 'animations keep the page responsive').toBeGreaterThanOrEqual(20);
    expect(cls, 'Cumulative Layout Shift (good < 0.1)').toBeLessThan(0.1);
  });

  test('Home card carousel advances by itself and pauses on hover', async ({ page }) => {
    await open(page, '/');
    const track = page.locator('.kc-track');
    test.skip(!(await track.count()), 'no carousel on this build');
    const t0 = await track.evaluate((e) => getComputedStyle(e).transform);
    await page.waitForTimeout(4200);
    const t1 = await track.evaluate((e) => getComputedStyle(e).transform);
    expect(t1).not.toBe(t0);
    await page.locator('.kc').hover();
    await page.waitForTimeout(900);
    const t2 = await track.evaluate((e) => getComputedStyle(e).transform);
    await page.waitForTimeout(4200);
    expect(await track.evaluate((e) => getComputedStyle(e).transform), 'paused while hovered').toBe(t2);
  });

  test('v3 home: slides turn by themselves, stop on hover and on Pause, keyboard picks a slide', async ({ page }) => {
    test.skip(!HOME_V3, 'older home page');
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1366, height: 900 });
    await open(page, '/');
    const hero = page.locator('[data-hero]');
    const theme = () => hero.getAttribute('data-theme');
    expect(await theme()).toBe('bill');
    await expect.poll(theme, { timeout: 9000 }).toBe('kot');
    await hero.hover();
    await page.waitForTimeout(7000);
    expect(await theme(), 'stays put while the pointer is on it').toBe('kot');
    await page.locator('[data-hero-pause]').click();
    await expect(page.locator('[data-hero-pause]')).toHaveAttribute('aria-pressed', 'true');
    await page.waitForTimeout(7000);
    expect(await theme(), 'stays put after Pause').toBe('kot');
    await page.getByRole('tab', { name: 'Kitchen' }).focus();
    await page.keyboard.press('ArrowRight');
    expect(await theme()).toBe('upi');
    await expect(page.getByRole('tab', { name: 'Payments' })).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('End');
    expect(await theme()).toBe('gst');
    // The machine's total always matches the printed bill once the count settles.
    await page.waitForTimeout(1200);
    const screen = await page.locator('[data-pos-amount]').textContent();
    const printed = await page.locator('.rc-total span').last().textContent();
    expect(screen).toBe(printed);
  });

  test('v3 home: the billing machine never covers the headline, buttons or menu', async ({ page }) => {
    test.skip(!HOME_V3, 'older home page');
    for (const [w, h] of [[360, 740], [390, 844], [768, 1024], [1024, 768], [1366, 768], [1920, 1080]]) {
      await page.setViewportSize({ width: w, height: h });
      await open(page, '/');
      const r = await page.evaluate(() => {
        const R = (s: string) => document.querySelector(s)!.getBoundingClientRect();
        const hit = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        const paper = R('.receipt-window'), body = R('.machine-body');
        const parts = ['.head-bar', '.hero-title', '.hero-sub', '.hero-ctas'].map((s) => [s, R(s)] as const);
        return { wide: document.documentElement.scrollWidth, hits: parts.filter(([, b]) => hit(paper, b) || hit(body, b)).map(([s]) => s) };
      });
      expect(r.hits, `${w}x${h}`).toEqual([]);
      expect(r.wide, `${w}x${h} no sideways scroll`).toBeLessThanOrEqual(w);
    }
  });

  test('KIRO LUX offer carousel slides and its dots follow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, '/lux/');
    const slides = page.locator('#slides');
    const t0 = await slides.evaluate((e) => getComputedStyle(e).transform);
    await page.waitForTimeout(5500);
    expect(await slides.evaluate((e) => getComputedStyle(e).transform)).not.toBe(t0);
    await page.locator('#dots button').first().click();
    await expect(page.locator('#dots button').first()).toHaveAttribute('aria-current', 'true');
  });

  test('no full-screen intro blocks the page after loading', async ({ page }) => {
    await open(page, '/');
    await page.waitForTimeout(1200);
    const cover = await page.evaluate(() => {
      const el = document.elementFromPoint(innerWidth / 2, innerHeight / 2) as HTMLElement;
      const fixed = el.closest('[style*="position:fixed"],[style*="position: fixed"]');
      return fixed ? fixed.id || fixed.className : '';
    });
    expect(cover, 'nothing fixed covers the middle of the page').toBe('');
    await page.locator('a:visible').filter({ hasText: HOME_V3 ? /^(Start now|Try free for 3 days|Request a demo)$/ : /^Start free for 14 days$/ }).first().click(); // usable while things animate
    await expect(page).toHaveURL(/\/app\/$|contact\.html#demo$/);   // "Request a demo" since 24 Dec 2026
  });

  test('POS app: sheets open usable mid-animation, toasts appear and go away', async ({ page }) => {
    // POS v3.1+ picks the layout by device, not window size: this desktop browser would get the computer layout.
    // This check is about the phone screens, so it asks for the phone layout the way a person can in Settings.
    await page.addInitScript(() => { try { localStorage.setItem('kiro-layout', 'phone'); } catch { /* private mode */ } });
    await page.setViewportSize({ width: 390, height: 844 });
    if (POS_V2) {
      await setupPos(page, 'QA Motion Cafe');
      await page.locator('[data-act="nav"][data-arg="more"]:visible').first().click();
      await page.locator('details.sg[data-sg="help"] > summary').click();
      await page.locator('[data-act="aboutKiro"]:visible').first().click({ timeout: 2000 });
      const toast2 = page.locator('#toast').filter({ hasText: 'KIRO' });
      await expect(toast2).toBeVisible();
      const t1 = Date.now();
      await expect(toast2).toBeHidden({ timeout: 10_000 });
      record('pos-toast', { visibleForMs: Date.now() - t1 });
      await page.locator('[data-act="newBill"]:visible').first().click();
      await page.locator('[data-act="addItem"][data-arg="i-water-bottle"]').first().click();
      await page.locator('[data-act="billSheet"]:visible').first().click();
      await page.locator('.sheet [data-act="lineNote"]').first().click({ timeout: 2000 }); // clicked while the sheet animates in
      await expect(page.locator('.sheet')).toContainText('Note for Water Bottle');
      return;
    }
    await page.goto('/app/');
    await page.getByLabel('Business name').fill('QA Motion Cafe');
    await page.getByRole('button', { name: 'Start billing' }).click();
    await page.locator('[data-act="profileSheet"]:visible').first().click();
    const sheet = page.locator('.sheet');
    await expect(sheet).toBeVisible();
    await page.getByText('About KIRO').click({ timeout: 2000 }); // clicked immediately, while the sheet animates in
    const toast = page.locator('.toast, [role="status"]').filter({ hasText: 'KIRO' }).first();
    await expect(toast).toBeVisible();
    const t0 = Date.now();
    await expect(toast).toBeHidden({ timeout: 10_000 });
    record('pos-toast', { visibleForMs: Date.now() - t0 });
  });

  test('only intended animations run forever', async ({ page }) => {
    const report: Record<string, string[]> = {};
    for (const p of PAGES) {
      await open(page, p.path);
      await page.waitForTimeout(2500);
      report[p.name] = await page.evaluate(() => document.getAnimations()
        .filter((a) => a.playState === 'running' && a.effect?.getTiming().iterations === Infinity)
        .map((a) => `${(a as CSSAnimation).animationName || 'transition'} on ${(a.effect as KeyframeEffect).target?.className || (a.effect as KeyframeEffect).target?.tagName}`));
    }
    record('infinite-animations', report);
    // Gentle decorative loops from the design: hero cards, floating badges, tilted cards, logo marquee.
    const ALLOWED = [/^hover-float on machine/, /^bob on float/, /^khBob on kh-card/, /^kiroFloat on (deco )?float/, /^kiroBob on tilt/, /^kiroMarquee on kiro-marquee/, /^pdot/, /^pslide/,
      // Home's receipt printer prints, holds, tears off and prints again (owner request 15 Dec 2026). Still for reduced motion.
      /^paper-(loop|smooth|four) on paper/, /^led(-smooth|-four)? on printer-led/];
    const unexpected = Object.entries(report).flatMap(([pg, list]) => list.filter((a) => !ALLOWED.some((r) => r.test(a))).map((a) => `${pg}: ${a}`));
    expect(unexpected, 'endless animations that are not on the allow-list').toEqual([]);
  });
});

test.describe('reduced motion (visitor turned animations off)', () => {
  test.beforeEach(async ({ page }) => { await page.emulateMedia({ reducedMotion: 'reduce' }); });

  // Owner's decision (2026-11-05): the Home hero cards always move (bob + photo swap), even with reduced motion.
  test('hero cards still move together and swap photos, same size', async ({ page }) => {
    test.skip(HOME_V3, 'the v3 home page has no photo cards');
    await open(page, '/');
    const s = await cardState(page);
    expect(s).toHaveLength(4);
    expect(s.filter((c) => c.anim?.name === 'khBob' && c.anim.state === 'running'), 'all four bob').toHaveLength(4);
    expect(new Set(s.map((c) => `${c.w}x${c.h}`)).size).toBe(1);
    const before = await page.$$eval('#kiro-hero-cards img', (i) => i.map((x) => (x as HTMLImageElement).src.slice(-40)));
    await page.waitForTimeout(4500);
    expect(await page.$$eval('#kiro-hero-cards img', (i) => i.map((x) => (x as HTMLImageElement).src.slice(-40))), 'photos swap').not.toEqual(before);
  });

  test('v3 home: slides do not turn by themselves', async ({ page }) => {
    test.skip(!HOME_V3, 'older home page');
    await open(page, '/');
    await page.waitForTimeout(7500);
    expect(await page.locator('[data-hero]').getAttribute('data-theme')).toBe('bill');
    await expect(page.locator('[data-hero-pause]')).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('tab', { name: 'GST' }).click();
    expect(await page.locator('[data-hero]').getAttribute('data-theme'), 'the visitor can still pick a slide').toBe('gst');
  });

  test('every page: nothing runs forever, content still reachable', async ({ page }) => {
    const running: string[] = [];
    for (const p of PAGES) {
      await open(page, p.path);
      await page.waitForTimeout(1500);
      running.push(...(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getTiming().iterations === Infinity)
        .map((a) => (a as CSSAnimation).animationName))).map((n) => `${p.name}: ${n}`));
      await expect(page.locator('body')).not.toBeEmpty();
    }
    record('reduced-motion-running', { running });
    // Only the hero cards may keep moving (owner's decision); every other loop must stop.
    expect(running.filter((r) => r !== 'Home: khBob')).toEqual([]);
  });
});

// Browser zoom: the hero cards grow and shrink with zoom like the heading (always 1.4 x its size),
// stay the same size and never touch the text, at 125%, 100%, 80% and 67% on a 1536x730 laptop.
for (const zoom of [1.25, 1, 0.8, 0.67]) {
  test(`zoom ${Math.round(zoom * 100)}%: hero cards scale with the heading`, async ({ browser }) => {
    test.skip(HOME_V3, 'the v3 home page has no photo cards');
    const ctx = await browser.newContext({ viewport: { width: Math.round(1536 / zoom), height: Math.round(730 / zoom) } });
    await ctx.addInitScript(() => { try { window.sessionStorage.setItem('kiro-country', 'india'); } catch { /* no storage */ } });   // country already answered (see fixtures.ts)
    const page = await ctx.newPage();
    await open(page, '/');
    const r = await page.evaluate(() => {
      const R = (e: Element) => e.getBoundingClientRect();
      const hit = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top - 10 < b.bottom && b.top < a.bottom;
      const sec = document.querySelector('section[aria-labelledby="cover-title"]')!;
      const cards = [...sec.querySelectorAll('.kh-card')];
      const h1 = parseFloat(getComputedStyle(sec.querySelector('h1')!).fontSize);
      const content = [...sec.querySelectorAll('h1,p,a,.cv-bar')].filter((e) => !e.closest('#kiro-hero-cards') && R(e).width);
      const touches = cards.flatMap((k, i) => [...content.filter((e) => hit(R(k), R(e))).map((e) => `card${i}/${e.tagName}`), ...cards.filter((m, j) => j > i && hit(R(k), R(m))).map((_, j) => `card${i}/card`)]);
      return { w: R(cards[0]).width, h: R(cards[0]).height, h1, sizes: new Set(cards.map((k) => Math.round(R(k).width))).size, touches };
    });
    expect(r.sizes).toBe(1);
    expect(r.touches).toEqual([]);
    // Card height = 2.6 x heading size (owner: "big"), unless the free space caps it; shape stays 0.7.
    if (zoom <= 1) expect(Math.abs(r.h / r.h1 - 2.6), 'card height follows the heading').toBeLessThan(0.05);
    expect(Math.abs(r.w / r.h - 0.7)).toBeLessThan(0.02);
    await ctx.close();
  });
}
