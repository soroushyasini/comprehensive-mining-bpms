'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {createRequire} = require('node:module');
let req;
try {
    require.resolve('playwright');
    req = require;
} catch {
    req = createRequire(path.join(process.env.EMCORE_TEST_NODE_MODULES ||
        path.join(process.env.USERPROFILE, '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'), 'package.json'));
}
const {chromium} = req('playwright');
const {expect} = req('playwright/test');
const origin = 'http://127.0.0.1:33468';

(async () => {
    const browser = await chromium.launch({channel: process.env.EMCORE_TEST_BROWSER_CHANNEL || 'chrome'});
    try {
        const page = await browser.newPage({viewport: {width: 1100, height: 800}});
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(origin + '/panel');
        const input = page.getByRole('combobox', {name: 'جست‌وجوی معدن'});
        const caseView = page.locator('.ry-case');
        await expect(caseView).toBeHidden();
        await input.fill('زبرکوه');
        await expect(page.getByRole('option')).toHaveCount(2);
        await input.fill('آهن شرق');
        await expect(page.getByRole('option')).toHaveCount(1);
        await input.press('ArrowDown');
        await input.press('Enter');
        await expect(caseView).toBeVisible();
        await expect(page.locator('.ry-cadastre')).toHaveText('0211302');
        await expect(page.locator('.ry-readonly')).toBeHidden();

        const assessment = page.getByRole('tab', {name: 'محاسبه‌نامه قطعی'});
        await assessment.focus();
        await assessment.press('ArrowLeft');
        await expect(page.getByRole('tab', {name: 'اعلام کاداستر'})).toHaveAttribute('aria-selected', 'true');
        await expect(page.getByRole('tabpanel', {name: 'اعلام کاداستر'})).toBeVisible();
        await input.fill('۲۱۱۳۰۳');
        await page.getByRole('option', {name: /معدن دیگر/}).click();
        await expect(page.locator('.ry-cadastre')).toHaveText('211303');
        await expect(assessment).toHaveAttribute('aria-selected', 'true');

        // Hold one response while switching to another mine.
        let release, intercepted;
        const held = new Promise(resolve => { release = resolve; });
        const pending = new Promise(resolve => { intercepted = resolve; });
        await page.route('**/emcore_royalties.php', async route => {
            const body = new URLSearchParams(route.request().postData());
            if (body.get('action') === 'get_mine' && body.get('mine_id') === '1') {
                const response = await route.fetch();
                intercepted();
                await held;
                await route.fulfill({response});
            } else {
                await route.continue();
            }
        });
        await input.fill('۰۲۱۱۳۰۲');
        await page.getByRole('option', {name: /آهن شرق/}).click();
        await pending;
        await expect(caseView).toBeHidden();
        await input.fill('بیشه');
        await page.getByRole('option', {name: /بیشه/}).click();
        await expect(page.locator('.ry-mine-name')).toHaveText('بیشه');
        const lateResponse = page.waitForResponse(response =>
            new URLSearchParams(response.request().postData() || '').get('mine_id') === '1');
        release();
        await lateResponse;
        await expect(page.locator('.ry-mine-name')).toHaveText('بیشه');
        await expect(page.locator('.ry-cadastre')).toHaveText('ثبت نشده');
        await page.getByRole('button', {name: /حذف بیشه/}).click();
        await expect(caseView).toBeHidden();
        await input.fill('معدن حذف‌شده');
        await expect(page.getByText('گزینه‌ای یافت نشد.')).toBeVisible();
        await page.unroute('**/emcore_royalties.php');
        let failed = false;
        await page.route('**/emcore_royalties.php', async route => {
            const body = new URLSearchParams(route.request().postData());
            if (!failed && body.get('action') === 'get_mine') {
                failed = true;
                await route.fulfill({status: 503, json: {success: false, error: 'ارتباط موقتاً قطع است'}});
            } else {
                await route.continue();
            }
        });
        await input.fill('معدن دیگر');
        await page.getByRole('option', {name: /معدن دیگر/}).click();
        await expect(page.getByText('ارتباط موقتاً قطع است')).toBeVisible();
        await expect(caseView).toBeHidden();
        await page.getByRole('button', {name: 'تلاش مجدد'}).click();
        await expect(page.locator('.ry-cadastre')).toHaveText('211303');
        await expect(caseView).toBeVisible();
        await page.unroute('**/emcore_royalties.php');
        const payments = page.getByRole('tabpanel', {name: 'پرداخت'});
        await page.getByRole('tab', {name: 'پرداخت'}).click();
        await page.getByRole('button', {name: 'ثبت مکاتبه پرداخت'}).click();
        const editor = payments.locator('.ry-payment-editor');
        await expect(editor.locator('.ec-letter-workspace')).toBeVisible();
        await editor.getByRole('radio', {name: /پاسخ ناظر نمونه/}).check();
        await editor.getByLabel('توضیح مکاتبه *').fill('توضیح پرداخت مرحله اول');
        page.once('dialog', dialog => dialog.dismiss());
        await page.getByRole('tab', {name: 'اعلام کاداستر'}).click();
        await expect(editor).toBeVisible();
        await input.fill('آهن شرق');
        page.once('dialog', dialog => dialog.dismiss());
        await page.getByRole('option', {name: /آهن شرق/}).click();
        await expect(page.locator('.ry-cadastre')).toHaveText('211303');
        await expect(editor.getByLabel('توضیح مکاتبه *')).toHaveValue('توضیح پرداخت مرحله اول');
        await page.route('**/emcore_royalties.php', async route => {
            const body = new URLSearchParams(route.request().postData());
            if (body.get('action') === 'payment_create') {
                await route.fulfill({status: 503, json: {success: false, error: 'ارتباط با مکاتبات برقرار نیست'}});
            } else await route.continue();
        });
        await editor.getByRole('button', {name: 'ذخیره'}).click();
        await expect(editor.getByRole('alert').filter({hasText: 'ارتباط با مکاتبات برقرار نیست'})).toBeVisible();
        await expect(editor.getByLabel('توضیح مکاتبه *')).toHaveValue('توضیح پرداخت مرحله اول');
        await page.unroute('**/emcore_royalties.php');
        await editor.getByRole('button', {name: 'ذخیره'}).click();
        const paymentRow = payments.locator('.ry-payment-row');
        await expect(paymentRow.getByText('توضیح پرداخت مرحله اول')).toBeVisible();
        await expect(paymentRow.getByText('پاسخ ناظر نمونه')).toBeVisible();
        await paymentRow.getByRole('button', {name: 'ویرایش'}).click();
        await expect(editor.locator('.ec-letter-workspace')).toHaveCount(0);
        await editor.getByLabel('توضیح مکاتبه *').fill('توضیح اصلاح‌شده');
        await editor.getByRole('button', {name: 'تغییر نامه'}).click();
        await editor.getByRole('radio', {name: /نامهٔ دبیرخانهٔ دوم/}).check();
        await editor.getByRole('button', {name: 'ذخیره'}).click();
        await expect(paymentRow.getByText('توضیح اصلاح‌شده')).toBeVisible();
        await expect(paymentRow.getByText('نامهٔ دبیرخانهٔ دوم')).toBeVisible();
        await page.getByRole('tab', {name: 'محاسبه‌نامه قطعی'}).click();
        await page.getByRole('tab', {name: 'پرداخت'}).click();
        await expect(paymentRow.getByText('توضیح اصلاح‌شده')).toBeVisible();
        await input.fill('آهن شرق');
        await page.getByRole('option', {name: /آهن شرق/}).click();
        await expect(page.locator('.ry-cadastre')).toHaveText('0211302');
        await page.getByRole('tab', {name: 'پرداخت'}).click();
        await expect(paymentRow).toHaveCount(0);
        await input.fill('معدن دیگر');
        await page.getByRole('option', {name: /معدن دیگر/}).click();
        await page.getByRole('tab', {name: 'پرداخت'}).click();
        await expect(paymentRow.getByText('توضیح اصلاح‌شده')).toBeVisible();
        assert.deepEqual(errors, []);

        const reader = await browser.newPage({
            viewport: {width: 390, height: 844},
            isMobile: true,
            hasTouch: true,
            extraHTTPHeaders: {'X-Royalties-Fixture-Actor': 'reader'}
        });
        await reader.goto(origin + '/panel');
        await reader.getByRole('combobox', {name: 'جست‌وجوی معدن'}).fill('آهن');
        await reader.getByRole('option', {name: /آهن شرق/}).tap();
        await expect(reader.locator('.ry-readonly')).toBeVisible();
        await expect(reader.locator('.ry-cadastre')).toHaveText('0211302');
        assert.ok(await reader.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
        await reader.getByRole('combobox', {name: 'جست‌وجوی معدن'}).fill('معدن دیگر');
        await reader.getByRole('option', {name: /معدن دیگر/}).tap();
        await reader.getByRole('tab', {name: 'پرداخت'}).tap();
        await expect(reader.getByText('توضیح اصلاح‌شده')).toBeVisible();
        await expect(reader.getByRole('button', {name: 'ثبت مکاتبه پرداخت'})).toBeHidden();
        await expect(reader.getByRole('button', {name: 'ویرایش'})).toHaveCount(0);
        assert.ok(await reader.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
        await page.setViewportSize({width: 390, height: 844});
        await paymentRow.getByRole('button', {name: 'ویرایش'}).click();
        await editor.getByRole('button', {name: 'تغییر نامه'}).click();
        await expect(editor.getByRole('radio', {name: /نامهٔ دبیرخانهٔ دوم/})).toBeVisible();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
        await editor.getByRole('button', {name: 'انصراف'}).click();
        await expect(editor).toBeHidden();
        await page.setViewportSize({width: 1100, height: 800});
        page.once('dialog', dialog => dialog.accept());
        await paymentRow.getByRole('button', {name: 'حذف پیوند'}).click();
        await expect(paymentRow).toHaveCount(0);
        await expect(payments.getByText('مکاتبه‌ای برای پرداخت این معدن ثبت نشده است.')).toBeVisible();

        const outsider = await browser.newPage({extraHTTPHeaders: {'X-Royalties-Fixture-Actor': 'mines_only'}});
        await outsider.goto(origin + '/panel');
        await expect(outsider.getByText('دسترسی کافی ندارید')).toBeVisible();
        await expect(outsider.getByRole('combobox', {name: 'جست‌وجوی معدن'})).toHaveCount(0);
        await expect(outsider.locator('.ry-case')).toBeHidden();
        console.log('Royalties browser: mine selection, shared letter browser, save/retry, dirty guard, replacement, delete, read-only and mobile passed.');
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
