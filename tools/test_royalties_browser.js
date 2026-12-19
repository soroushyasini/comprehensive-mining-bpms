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

        const outsider = await browser.newPage({extraHTTPHeaders: {'X-Royalties-Fixture-Actor': 'mines_only'}});
        await outsider.goto(origin + '/panel');
        await expect(outsider.getByText('دسترسی کافی ندارید')).toBeVisible();
        await expect(outsider.getByRole('combobox', {name: 'جست‌وجوی معدن'})).toHaveCount(0);
        await expect(outsider.locator('.ry-case')).toBeHidden();
        console.log('Royalties browser: keyboard, alias/code suggestions, same names, stale responses, clear, read-only, narrow viewport and forbidden access passed.');
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
