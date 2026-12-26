import { test, expect, Page } from '../fixtures';
import { setupPos, signInPos, watchPage, rupees, POS_V2, linkAsOwner } from '../helpers';

// KIRO POS app (web/site/app). Each test gets a fresh browser profile, so its IndexedDB data is
// isolated test data and never real shop data.

test.describe('POS v1.x', () => {
  test.skip(POS_V2, 'kiro-pos is v2: see the POS v2.x tests below');

  async function addItems(page: Page, ids: string[]) {
    await page.locator('[data-act="newBill"]:visible').first().click();
    for (const id of ids) await page.locator(`[data-act="addItem"][data-arg="${id}"]`).first().click();
  }

  test('setup: business name is required, sample menu loads', async ({ page }) => {
    const w = watchPage(page);
    await linkAsOwner(page);
    await page.goto('/app/');
    await page.getByRole('button', { name: 'Start billing' }).click();
    await expect(page.getByText('Today’s sales')).toHaveCount(0); // still on setup
    await setupPos(page);
    for (const label of ['Home', 'Tables', 'New bill', 'Reports', 'More']) await expect(page.getByRole('button', { name: label }).first()).toBeVisible();
    w.expectClean();
  });

  test('bill: totals, GST split and round-off are consistent', async ({ page }) => {
    await setupPos(page);
    await addItems(page, ['i-idli', 'i-idli', 'i-pongal']); // 2 x 40 + 55
    await expect(page.locator('.actionbar')).toContainText('3 items, ₹135.00');
    await expect(page.locator('.actionbar')).toContainText('GST ₹6.76');
    await page.locator('[data-act="toCollect"]').click();
    await expect(page.getByText('₹142', { exact: true }).first()).toBeVisible();
    await page.locator('[data-act="payMethod"][data-arg="cash"]').click();
    await page.locator('[data-act="cashQuick"][data-arg="20000"]').click();
    await page.locator('[data-act="payCash"]').click();
    await expect(page.getByText('Taxable value')).toBeVisible(); // wait for the receipt before reading it
    await expect(page.getByText('Round off')).toBeVisible();
    const receipt = await page.locator('body').innerText();
    // Independent check of the receipt arithmetic: items + CGST + SGST + round off = total.
    const num = (label: string) => rupees(receipt.split(label)[1].split('\n').find((l) => /₹/.test(l))!);
    const items = num('Taxable value'), cgst = num('CGST 2.5%'), sgst = num('SGST 2.5%');
    const roundOff = Number((receipt.match(/Round off\s*\n\s*([+-])₹([\d.]+)/) || [, '+', '0'])[1] + (receipt.match(/Round off\s*\n\s*[+-]₹([\d.]+)/) || [, '0'])[1]);
    const total = num('Total');
    expect(items).toBe(135);
    expect(cgst).toBe(3.38); // 135 x 2.5% = 3.375, rounded per tax component
    expect(sgst).toBe(3.38);
    expect(Math.round((items + cgst + sgst + roundOff) * 100) / 100).toBe(total);
    expect(total).toBe(142);
    await expect(page.getByText('Give back ₹58.00')).toBeVisible();
  });

  test('rapid clicks on "Cash received" create exactly one bill', async ({ page }) => {
    await setupPos(page);
    await addItems(page, ['i-idli']);
    await page.locator('[data-act="toCollect"]').click();
    await page.locator('[data-act="payMethod"][data-arg="cash"]').click();
    await page.locator('[data-act="cashQuick"]').first().click();
    const pay = page.locator('[data-act="payCash"]');
    await pay.evaluate((b: HTMLElement) => { b.click(); b.click(); b.click(); b.click(); });
    await page.locator('[data-act="nav"][data-arg="home"]:visible').first().click();
    await expect(page.getByText(/^1 bill$/).first()).toBeVisible();
  });

  test('rapid clicks on an item tile add one item per click, no more', async ({ page }) => {
    await setupPos(page);
    await page.locator('[data-act="newBill"]:visible').first().click();
    // Five quick taps like a cashier would make (about 60 ms apart): every tap must count once.
    for (let i = 0; i < 5; i++) await page.locator('[data-act="addItem"][data-arg="i-idli"]').first().click({ delay: 10 });
    await expect(page.locator('.actionbar')).toContainText('5 items, ₹200.00');
  });

  test('paid bill survives a page refresh (saved on the device)', async ({ page }) => {
    await setupPos(page);
    await addItems(page, ['i-pongal']);
    await page.locator('[data-act="toCollect"]').click();
    await page.locator('[data-act="payMethod"][data-arg="card"]').click();
    await page.getByRole('button', { name: /received|paid|confirm/i }).first().click();
    await expect(page.getByText('collected')).toBeVisible(); // saved before the reload, not racing it
    await page.reload();
    await expect(page.getByText('Today’s sales')).toBeVisible();
    await expect(page.getByText(/^1 bill$/).first()).toBeVisible();
    await expect(page.getByText(/Card ₹58/)).toBeVisible(); // 55 + 5% GST (2.75) rounded to 58
  });

  // G-01 interim (Phase 0): KIRO cannot see the shop's bank account, so a UPI payment is only the
  // cashier's word. It needs a UPI reference and is labelled "not verified" everywhere it is shown.
  async function toUpi(page: Page) {
    await page.locator('[data-act="toCollect"]').click();
    // A new shop has no UPI ID yet: the collect screen opens on UPI and asks for one first.
    const upiBtn = page.locator('[data-act="payMethod"][data-arg="upi"]');
    if (await upiBtn.isVisible()) await upiBtn.click();
    const upiId = page.locator('#inline-upi');
    await expect(upiId.or(page.locator('#upi-ref'))).toBeVisible();
    if (await upiId.isVisible()) { await upiId.fill('qatestshop@okaxis'); await page.getByRole('button', { name: 'Save and show QR' }).click(); }
    await expect(page.locator('#upi-ref')).toBeVisible();
  }

  test('UPI: "Payment received" is refused without a UPI reference', async ({ page }) => {
    await setupPos(page);
    await addItems(page, ['i-idli']);
    await toUpi(page);
    await page.locator('[data-act="payUpi"]').click();
    await expect(page.locator('#upi-ref-err')).toContainText('Type the UPI reference');
    await page.locator('#upi-ref').fill('12 34'); // spaces are not a reference
    await page.locator('[data-act="payUpi"]').click();
    await expect(page.locator('#upi-ref-err')).toContainText('6 to 30 letters or numbers');
    await expect(page.locator('#upi-ref')).toBeVisible(); // still collecting: nothing was recorded as paid
    await expect(page.getByText('collected')).toHaveCount(0);
  });

  test('UPI: paid with a reference is shown as "confirmed by cashier, not verified"', async ({ page }) => {
    await setupPos(page);
    await addItems(page, ['i-pongal']);
    await toUpi(page);
    await page.locator('#upi-ref').fill('412345678901');
    await page.locator('[data-act="payUpi"]').click();
    await expect(page.getByText('collected')).toBeVisible();
    const body = await page.locator('body').innerText();
    expect(body).toContain('UPI (confirmed by cashier, not verified)');
    expect(body).toContain('412345678901');
    expect(body).toContain('₹58'); // amount unchanged: 55 + 5% GST, rounded
  });

  test('Close day: unverified UPI is listed for matching with the bank statement', async ({ page }) => {
    await setupPos(page);
    await addItems(page, ['i-idli']);
    await toUpi(page);
    await page.locator('#upi-ref').fill('512345678901');
    await page.locator('[data-act="payUpi"]').click();
    await expect(page.getByText('collected')).toBeVisible();
    await page.locator('[data-act="nav"][data-arg="reports"]:visible').first().click();
    await page.locator('[data-act="goto"][data-arg="closeday"]:visible').first().click();
    const card = page.locator('#upi-check');
    await expect(card).toContainText('UPI to check with your bank');
    await expect(card).toContainText('UPI, not verified');
    await expect(card).toContainText('₹42.00'); // 40 + 5% GST = 42
    await expect(card.locator('.sumrow').filter({ hasText: 'UPI payments with no reference' })).toContainText('0');
  });

  test('More menu links to the website and the KIRO LUX shop', async ({ page }) => {
    await setupPos(page);
    await page.locator('[data-act="profileToggle"]:visible, [data-act="profileSheet"]:visible').first().click();
    await page.getByText('KIRO LUX shop (kitchen supplies)').click();
    await expect(page).toHaveURL(/\/lux\/$/);
  });
});

// ---------- POS v2.x (kiro-pos v2.0.0 and later) ----------
// Same promises as v1: correct arithmetic, no double bills, data kept on the device, UPI needs a reference.
// Sample menu prices: Extra Gulab Jamun ₹15, Water Bottle ₹20, both GST 5% (CGST 2.5% + SGST 2.5%).
test.describe('POS v2.x', () => {
  test.skip(!POS_V2, 'kiro-pos is v1: see the POS v1.x tests above');

  async function newBillWith(page: Page, ids: string[]) {
    await page.locator('[data-act="newBill"]:visible').first().click();
    for (const id of ids) await page.locator(`[data-act="addItem"][data-arg="${id}"]`).first().click();
  }
  // A new bill is takeaway; the sample shop sends orders to the kitchen, so the one button is "KOT & Collect".
  const collect = (page: Page) => page.locator('[data-act="kotCollect"]:visible').first().click();
  // Test-only: sets the plan code the app expects (one plan with everything since 26 Dec 2026).
  const usePro = (page: Page) => page.evaluate(() => { (window as any).__kiro.S.settings.plan = { code: 'pro', since: new Date().toISOString() }; });

  test('setup: business name is required, sample menu loads', async ({ page }) => {
    const w = watchPage(page);
    await linkAsOwner(page);
    await page.goto('/app/');
    await page.locator('[data-act="welcomeNew"]').click();
    // v3.1: the name is step 3 of sign-up; Next with an empty name stays there with a plain message.
    if (await page.locator('#su-next').count()) {
      const errText = () => page.evaluate(() => (document.getElementById('su-err')?.textContent || '').trim());
      for (let i = 0; i < 3 && !(await errText()); i++) await page.locator('#su-next').click();
      await expect(page.locator('#su-err')).toContainText('Type your business name');
      await expect(page.locator('#setup-name')).toBeVisible();
    } else { // v3.0.x one-page sign-up
      await page.getByRole('button', { name: 'Start billing' }).click();
      await expect(page.locator('#setup-name-err')).toContainText('Type your shop name');
    }
    await expect(page.getByText('Today’s sales')).toHaveCount(0); // still on setup
    await setupPos(page);
    for (const label of ['Home', 'Tables', 'Orders', 'Bills', 'Settings', 'New bill']) await expect(page.getByRole('button', { name: label }).first()).toBeVisible();
    w.expectClean();
  });

  test('bill: totals, GST split and round-off are consistent', async ({ page }) => {
    await setupPos(page);
    await newBillWith(page, ['i-extra-gulab-jamun', 'i-extra-gulab-jamun', 'i-extra-gulab-jamun', 'i-water-bottle']); // 3 x 15 + 20 = 65
    await expect(page.locator('[data-act="kotCollect"]:visible').first()).toContainText('₹68');
    await collect(page);
    await expect(page.locator('#due-amount')).toHaveText('₹68');
    await page.locator('[data-act="payMethod"][data-arg="cash"]').click();
    await page.locator('[data-act="cashQuick"][data-arg="10000"]').click();
    await page.locator('[data-act="payCash"]').click();
    await expect(page.getByText('Taxable value')).toBeVisible();
    const receipt = await page.locator('body').innerText();
    const num = (label: string) => rupees(receipt.split(label)[1].split('\n').find((l) => /₹/.test(l))!);
    const items = num('Taxable value'), cgst = num('CGST 2.5%'), sgst = num('SGST 2.5%'), total = num('Total');
    const ro = receipt.match(/Round off\s*\n\s*([+\-−])\s*₹([\d.]+)/);
    const roundOff = ro ? (ro[1] === '+' ? 1 : -1) * Number(ro[2]) : 0;
    expect(items).toBe(65);
    expect(cgst).toBe(1.63); // 65 x 2.5% = 1.625, rounded per tax component
    expect(sgst).toBe(1.63);
    expect(Math.round((items + cgst + sgst + roundOff) * 100) / 100).toBe(total);
    expect(total).toBe(68);
    await expect(page.getByText('Give back ₹32.00')).toBeVisible();
  });

  test('rapid clicks on "Cash received" create exactly one payment', async ({ page }) => {
    await setupPos(page);
    await newBillWith(page, ['i-water-bottle']);
    await collect(page);
    await page.locator('[data-act="payMethod"][data-arg="cash"]').click();
    await page.locator('[data-act="cashQuick"]').first().click();
    await page.locator('[data-act="payCash"]').evaluate((b: HTMLElement) => { b.click(); b.click(); b.click(); b.click(); });
    await expect(page.getByText('collected').first()).toBeVisible();
    const pays = await page.evaluate(() => (window as any).__kiro.S.orders.filter((o: any) => o.status === 'paid').map((o: any) => o.payments.length));
    expect(pays).toEqual([1]);
  });

  test('rapid clicks on an item tile add one item per click, no more', async ({ page }) => {
    await setupPos(page);
    await page.locator('[data-act="newBill"]:visible').first().click();
    for (let i = 0; i < 5; i++) await page.locator('[data-act="addItem"][data-arg="i-extra-gulab-jamun"]').first().click({ delay: 10 });
    await expect(page.locator('[data-act="kotCollect"]:visible').first()).toContainText('₹79'); // 5 x 15 = 75 + 5% GST = 78.75, rounded
  });

  test('paid bill survives a page refresh (saved on the device)', async ({ page }) => {
    await setupPos(page);
    await newBillWith(page, ['i-water-bottle']);
    await collect(page);
    await page.locator('[data-act="payMethod"][data-arg="card"]').click();
    await page.locator('[data-act="payCard"]').click();
    await expect(page.getByText('collected').first()).toBeVisible(); // saved before the reload, not racing it
    await page.reload();
    await signInPos(page);
    const paid = await page.evaluate(() => (window as any).__kiro.S.orders.filter((o: any) => o.status === 'paid').map((o: any) => [o.payments[0].method, o.snapshot.total]));
    expect(paid).toEqual([['card', 2100]]); // 20 + 5% GST = 21
  });

  // G-01 interim, carried over to v2.0.0: KIRO cannot see the shop's bank, so UPI needs a reference and is "not verified".
  async function toUpi(page: Page) {
    await collect(page);
    const upiBtn = page.locator('[data-act="payMethod"][data-arg="upi"]');
    if (await upiBtn.isVisible()) await upiBtn.click();
    const upiId = page.locator('#inline-upi');
    await expect(upiId.or(page.locator('#upi-ref'))).toBeVisible();
    if (await upiId.isVisible()) { await upiId.fill('qatestshop@okaxis'); await page.getByRole('button', { name: 'Save and show QR' }).click(); }
    await expect(page.locator('#upi-ref')).toBeVisible();
  }

  test('UPI: "Payment received" is refused without a UPI reference', async ({ page }) => {
    await setupPos(page);
    await newBillWith(page, ['i-water-bottle']);
    await toUpi(page);
    await page.locator('[data-act="payUpi"]').click();
    await expect(page.locator('#upi-ref-err')).toContainText('Type the UPI reference');
    await page.locator('#upi-ref').fill('12 34');
    await page.locator('[data-act="payUpi"]').click();
    await expect(page.locator('#upi-ref-err')).toContainText('6 to 30 letters or numbers');
    await expect(page.locator('#upi-ref')).toBeVisible();
    await expect(page.getByText('collected')).toHaveCount(0);
  });

  test('UPI: paid with a reference is shown as "confirmed by cashier, not verified"', async ({ page }) => {
    await setupPos(page);
    await newBillWith(page, ['i-water-bottle']);
    await toUpi(page);
    await page.locator('#upi-ref').fill('412345678901');
    await page.locator('[data-act="payUpi"]').click();
    await expect(page.getByText('collected').first()).toBeVisible();
    const body = await page.locator('body').innerText();
    expect(body).toContain('UPI (confirmed by cashier, not verified)');
    expect(body).toContain('412345678901');
    expect(body).toContain('₹21');
  });

  test('Close day: unverified UPI is listed for matching with the bank statement', async ({ page }) => {
    await setupPos(page);
    await usePro(page);
    await newBillWith(page, ['i-water-bottle']);
    await toUpi(page);
    await page.locator('#upi-ref').fill('512345678901');
    await page.locator('[data-act="payUpi"]').click();
    await expect(page.getByText('collected').first()).toBeVisible();
    await page.evaluate(() => (window as any).__kiro.go('closeday'));
    const card = page.locator('#upi-check');
    await expect(card).toContainText('UPI to check with your bank');
    await expect(card).toContainText('UPI, not verified');
    await expect(card).toContainText('₹21.00');
    await expect(card.locator('.sumrow').filter({ hasText: 'UPI payments with no reference' })).toContainText('0');
  });

  test.fixme('More menu links to the website and the KIRO LUX shop (not in v2.0.0: owner to decide)', async () => {});
});
