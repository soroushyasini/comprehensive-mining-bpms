'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const base = new URL(process.env.EMCORE_BOREHOLES_TEST_URL || 'http://127.0.0.1:33426');
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname), 'Use the loopback fixture only');
const { chromium } = process.env.EMCORE_TEST_NODE_MODULES
  ? createRequire(path.join(process.env.EMCORE_TEST_NODE_MODULES, 'package.json'))('playwright')
  : require('playwright');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEElEQVR4nGOYftIWghjgLABi/AmvyRcZSAAAAABJRU5ErkJggg==', 'base64');
const photo = (name, buffer = png) => ({ name, buffer, mimeType: 'image/png' });

async function run() {
  const browser = await chromium.launch({ executablePath: process.env.EMCORE_TEST_CHROME_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 1365, height: 900 }, acceptDownloads: true });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const code = 'Browser-' + Date.now();
    let token = '';
    async function api(module, action, fields = {}) {
      const response = await page.request.post(new URL(`/emcore_api/emcore_${module}.php`, base).href, {
        headers: { 'X-CSRF-Token': token }, form: { action, ...fields },
      });
      const payload = await response.json();
      assert.ok(payload.success, JSON.stringify(payload));
      token = payload.csrf_token || token;
      return payload;
    }
    await api('boreholes', 'lookups');
    const first = await api('boreholes', 'create', { mine_id: 1, borehole_code: code + '-A' });
    await api('boreholes', 'create', { mine_id: 2, borehole_code: code + '-B' });
    await api('boreholes', 'create', { mine_id: 1, borehole_code: code + '-Z' });
    await page.goto(new URL('/panel', base).href);
    await page.getByRole('searchbox', { name: 'کد گمانه' }).fill(code);
    await page.getByRole('button', { name: 'جست‌وجو', exact: true }).click();
    const codeHeader = page.getByRole('columnheader').filter({ has: page.getByRole('button', { name: 'کد گمانه', exact: true }) });
    await codeHeader.getByRole('button').click();
    await page.locator('th[aria-sort=ascending]').filter({ hasText: 'کد گمانه' }).waitFor();
    assert.equal(await page.locator('[data-bh=rows] .bh-code').first().textContent(), code + '-A');
    await codeHeader.getByRole('button').click();
    await page.locator('th[aria-sort=descending]').waitFor();
    assert.equal(await page.locator('[data-bh=rows] .bh-code').first().textContent(), code + '-Z');
    const rowButton = page.getByRole('button', { name: 'مشاهدهٔ شناسنامهٔ ' + code + '-Z، معدن یک' });
    assert.equal(await rowButton.evaluate((node) => getComputedStyle(node).borderTopStyle), 'solid');
    assert.equal(await rowButton.evaluate((node) => getComputedStyle(node).textDecorationLine), 'none');
    await page.setViewportSize({ width: 390, height: 850 });
    const sortSelect = page.getByRole('combobox', { name: 'مرتب‌سازی' });
    await sortSelect.selectOption('availability');
    await page.getByRole('button', { name: 'تغییر جهت مرتب‌سازی، صعودی' }).click();
    await page.getByRole('button', { name: 'تغییر جهت مرتب‌سازی، نزولی' }).waitFor();

    const reportLookups = await api('drilling_reports', 'lookups');
    await page.goto(new URL('/reports-panel', base).href);
    const add = page.getByRole('button', { name: 'گزارش جدید' });
    const dialog = page.getByRole('dialog');
    for (const width of [320, 390, 800, 1365]) {
      await page.setViewportSize({ width, height: 850 });
      await add.click();
      await dialog.getByRole('heading', { name: 'گزارش جدید حفاری' }).waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'Page overflow at ' + width);
      const geometry = await dialog.evaluate((element) => {
        const modalBody = element.querySelector('.emcore-modal-body').getBoundingClientRect();
        const foot = element.querySelector('.emcore-modal-foot').getBoundingClientRect();
        return modalBody.right <= innerWidth && modalBody.left >= 0 && modalBody.bottom <= foot.top + 1 && foot.bottom <= innerHeight;
      });
      assert.ok(geometry, 'Form actions are out of view at ' + width);
      if (process.env.EMCORE_TEST_SCREENSHOTS && (width === 390 || width === 1365)) {
        await documentFonts(page);
        await dialog.screenshot({ path: path.join(process.env.EMCORE_TEST_SCREENSHOTS, 'drilling-form-' + width + '.png') });
      }
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      await add.evaluate((node) => new Promise((resolve, reject) => {
        if (node === document.activeElement) return resolve();
        node.addEventListener('focus', resolve, { once: true });
        setTimeout(() => reject(new Error('Focus not restored to the opener')), 1000);
      }));
    }

    await add.click();
    const mine = dialog.getByRole('combobox', { name: 'معدن (اجباری)' });
    const borehole = dialog.getByRole('combobox', { name: 'گمانه (اجباری)' });
    assert.ok(await borehole.isDisabled());
    await mine.fill('پروژه');
    await mine.press('ArrowDown'); await mine.press('Enter');
    assert.equal(await mine.inputValue(), 'معدن یک');
    await borehole.fill(code);
    assert.equal(await dialog.getByRole('option', { name: code + '-B' }).count(), 0);
    await dialog.getByRole('option', { name: code + '-A' }).click();
    await mine.fill('دو'); await mine.press('ArrowDown'); await mine.press('Enter');
    assert.equal(await borehole.inputValue(), '');
    await mine.fill('پروژه'); await mine.press('ArrowDown'); await mine.press('Enter');
    await borehole.fill(code + '-A');
    const save = dialog.getByRole('button', { name: 'ثبت گزارش', exact: true });
    await save.click();
    await dialog.getByRole('alert').getByText('گمانه را از پیشنهادها انتخاب کنید.').waitFor();
    await borehole.press('ArrowDown'); await borehole.press('Enter');
    await dialog.getByLabel('دستگاه حفاری *', { exact: true }).selectOption(String(reportLookups.data.rigs[0].id));
    await dialog.getByLabel('تاریخ شمسی *', { exact: true }).fill('1403/01/02');
    await dialog.getByLabel('شرح عملیات حفاری').fill(code);
    const photoInput = dialog.getByLabel('انتخاب تصاویر');
    await photoInput.setInputFiles([photo('good.png'), photo('broken.png', png.subarray(0, png.length - 7))]);
    await save.click();
    await dialog.getByRole('alert').getByText('فایل تصویر ناقص است').waitFor();
    assert.equal(await dialog.getByLabel('شرح عملیات حفاری').inputValue(), code);
    assert.equal(await dialog.locator('.report-image').count(), 2);
    await dialog.locator('.report-image').filter({ hasText: 'broken.png' }).getByRole('button', { name: 'برداشتن' }).click();
    const jpeg = Buffer.from(await page.evaluate(() => document.createElement('canvas').toDataURL('image/jpeg').split(',')[1]), 'base64');
    await photoInput.setInputFiles({ name: 'second.jpg', buffer: jpeg, mimeType: 'image/jpeg' });
    await save.click(); await dialog.waitFor({ state: 'hidden' });
    await api('boreholes', 'update', { id: first.id, lock_version: 1, mine_id: 1, borehole_code: code + '-A', status: 'inactive' });

    await page.getByLabel('جست‌وجو').fill(code);
    await page.getByRole('button', { name: 'اعمال فیلتر' }).click();
    await page.getByRole('button', { name: 'ویرایش', exact: true }).click();
    assert.equal(await borehole.inputValue(), code + '-A — غیرفعال');
    await dialog.locator('.report-image').filter({ hasText: 'good.png' }).getByRole('button', { name: 'برداشتن' }).click();
    await save.click(); await dialog.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'مشاهده', exact: true }).click();
    const card = dialog.locator('.report-image').filter({ hasText: 'second.jpg' });
    await card.getByRole('button', { name: 'پیش‌نمایش' }).click();
    await card.getByRole('img', { name: 'second.jpg' }).evaluate((node) => node.decode());
    assert.equal(await dialog.locator('.report-image').count(), 1);
    assert.equal(await dialog.getByLabel('انتخاب تصاویر').isVisible(), false);
    const waitingDownload = page.waitForEvent('download');
    await card.getByRole('button', { name: 'دریافت' }).click();
    assert.equal((await waitingDownload).suggestedFilename(), 'second.jpg');
    assert.deepEqual(errors, []);
    console.log('Drilling panels browser checks passed at 320, 390, 800, and 1365 px.');
  } finally { await browser.close(); }
}

function documentFonts(page) { return page.evaluate(() => document.fonts.ready.then(() => true)); }

run().catch((error) => { console.error(error); process.exitCode = 1; });
