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

        const annual = page.getByRole('tabpanel', {name:'محاسبه‌نامه قطعی'});
        await assessment.click();
        await page.getByRole('button', {name:'ثبت محاسبه‌نامه'}).click();
        const annualEditor = annual.locator('.ry-assessment-editor');
        await annualEditor.getByLabel('سال عملکرد *').fill('۱۴۰۴');
        await annualEditor.getByLabel('از تاریخ عملکرد (شمسی)').fill('۱۴۰۴/۰۱/۰۱');
        await annualEditor.getByLabel('تا تاریخ عملکرد (شمسی)').fill('۱۴۰۴/۱۲/۲۹');
        await annualEditor.getByLabel('شمارهٔ نامه ابلاغ').fill('۹۳۸۶۶۸۷');
        await annualEditor.getByLabel('تاریخ ابلاغ (شمسی)').fill('۱۴۰۵/۰۹/۱۲');
        await annualEditor.getByRole('button', {name:'بازکردن تقویم'}).last().click();
        await expect(annualEditor.getByRole('dialog', {name:'انتخاب تاریخ شمسی'})).toBeVisible();
        await annualEditor.getByRole('dialog', {name:'انتخاب تاریخ شمسی'}).getByRole('gridcell', {name:'۱۴۰۵/۰۹/۱۲'}).click();
        await annualEditor.getByLabel('حقوق دولتی قطعی سال (ریال) *').fill('۱۲٬۵۰۷٬۲۴۴٬۷۵۰');
        await annualEditor.getByLabel('مانده بدهی قبلی (ریال)').fill('۴۱٬۰۸۴٬۱۳۱٬۳۷۵');
        await annualEditor.getByLabel('مانده اعلامی نامه (ریال)').fill('۴۸٬۷۲۹٬۳۷۶٬۱۲۵');
        await annualEditor.getByText('جزئیات مواد معدنی (۰)', {exact:true}).click();
        await annualEditor.getByRole('button', {name:'افزودن مادهٔ معدنی'}).click();
        const minerals = annualEditor.locator('.ry-assessment-detail-edit');
        await minerals.nth(0).getByLabel('ماده معدنی *').fill('مگنتیت (غیرپلاسری)');
        await minerals.nth(0).getByLabel('استخراج اسمی (تن)').fill('۱۰۰۰۰');
        await minerals.nth(0).getByLabel('استخراج واقعی (تن)').fill('۰');
        await minerals.nth(0).getByLabel('استخراج لحاظ‌شده (تن)').fill('۵۸۶۳');
        await minerals.nth(0).getByLabel('قیمت پایه مصوب (ریال)').fill('۲۱۳۳۲۵۰');
        await minerals.nth(0).getByLabel('حقوق دولتی ردیف (ریال)').fill('۱۲٬۵۰۷٬۲۴۴٬۷۵۰');
        await annualEditor.getByRole('button', {name:'افزودن مادهٔ معدنی'}).click();
        await minerals.nth(1).getByLabel('ماده معدنی *').fill('هماتیت');
        await minerals.nth(1).getByLabel('استخراج واقعی (تن)').fill('۱۲٫۵');
        page.once('dialog', dialog=>dialog.dismiss());
        await page.getByRole('tab', {name:'پرداخت'}).click();
        await expect(annualEditor).toBeVisible();
        await input.fill('آهن شرق');
        page.once('dialog', dialog=>dialog.dismiss());
        await page.getByRole('option', {name:/آهن شرق/}).click();
        await expect(page.locator('.ry-cadastre')).toHaveText('211303');
        await expect(annualEditor.getByLabel('سال عملکرد *')).toHaveValue('۱۴۰۴');
        await annualEditor.getByRole('button', {name:'ذخیره'}).click();
        const annualRow = annual.locator('.ry-assessment-row');
        await expect(annualRow.getByRole('heading', {name:'سال عملکرد ۱۴۰۴'})).toBeVisible();
        await expect(annualRow.getByText('۱۲٬۵۰۷٬۲۴۴٬۷۵۰', {exact:true}).first()).toBeVisible();
        await expect(annualRow.getByText('۴۸٬۷۲۹٬۳۷۶٬۱۲۵', {exact:true})).toBeVisible();
        await expect(annualRow.getByText('نامه‌ای پیوند نخورده است')).toBeVisible();
        await annualRow.getByText('جزئیات مواد معدنی (۲)', {exact:true}).click();
        await expect(annualRow.getByRole('cell', {name:'هماتیت'})).toBeVisible();
        await expect(annualRow.getByRole('cell', {name:'۱۲٫۵',exact:true})).toBeVisible();
        await annualRow.getByRole('button', {name:'ویرایش'}).click();
        await expect(annualEditor.getByLabel('تاریخ ابلاغ (شمسی)')).toHaveValue('1405/09/12');
        await annualEditor.getByRole('button', {name:'انتخاب نامه'}).click();
        await expect(annualEditor.getByRole('radio', {name:/نامهٔ دبیرخانهٔ دوم/})).toBeVisible();
        await annualEditor.getByRole('radio', {name:/نامهٔ دبیرخانهٔ دوم/}).check();
        await page.route('**/emcore_royalties.php', async route=>{
            const body = new URLSearchParams(route.request().postData());
            if (body.get('action')==='assessment_update') {
                await route.fulfill({status:503, json:{success:false,error:'ارتباط با مکاتبات برقرار نیست'}});
            } else await route.continue();
        });
        await annualEditor.getByRole('button', {name:'ذخیره'}).click();
        await expect(annualEditor.getByRole('alert').filter({hasText:'ارتباط با مکاتبات برقرار نیست'})).toBeVisible();
        await expect(annualEditor.getByRole('radio', {name:/نامهٔ دبیرخانهٔ دوم/})).toBeChecked();
        await expect(minerals).toHaveCount(2);
        await page.unroute('**/emcore_royalties.php');
        await annualEditor.getByRole('button', {name:'ذخیره'}).click();
        await expect(annualRow.getByText('نامهٔ دبیرخانهٔ دوم', {exact:true})).toBeVisible();
        await reader.getByRole('tab', {name:'محاسبه‌نامه قطعی'}).tap();
        await expect(reader.getByText('سال عملکرد ۱۴۰۴')).toBeVisible();
        await expect(reader.getByRole('button', {name:'ثبت محاسبه‌نامه'})).toBeHidden();
        await expect(reader.locator('.ry-assessment-row').getByRole('button', {name:'ویرایش'})).toHaveCount(0);
        await reader.getByText('جزئیات مواد معدنی (۲)', {exact:true}).tap();
        assert.ok(await reader.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth));
        await page.setViewportSize({width:320,height:844});
        await annualRow.getByRole('button', {name:'ویرایش'}).click();
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth));
        await annualEditor.getByRole('button', {name:'برداشتن پیوند نامه'}).click();
        await expect(annualEditor.getByText('پیوند نامه با ذخیرهٔ محاسبه‌نامه برداشته می‌شود.')).toBeVisible();
        await annualEditor.getByRole('button', {name:'ذخیره'}).click();
        await expect(annualRow.getByText('نامه‌ای پیوند نخورده است')).toBeVisible();
        await page.setViewportSize({width:1100,height:800});
        await input.fill('آهن شرق');
        await page.getByRole('option', {name:/آهن شرق/}).click();
        await expect(page.locator('.ry-cadastre')).toHaveText('0211302');
        await expect(annual.getByText('محاسبه‌نامه‌ای برای این معدن ثبت نشده است.')).toBeVisible();
        let releaseAnnual, annualIntercepted;
        const holdAnnual = new Promise(resolve=>{releaseAnnual=resolve;});
        const waitingAnnual = new Promise(resolve=>{annualIntercepted=resolve;});
        await page.route('**/emcore_royalties.php', async route=>{
            const body = new URLSearchParams(route.request().postData());
            if (body.get('action')==='assessment_list' && body.get('mine_id')==='2') {
                const response = await route.fetch();
                annualIntercepted();
                await holdAnnual;
                await route.fulfill({response});
            } else await route.continue();
        });
        await input.fill('معدن دیگر');
        await page.getByRole('option', {name:/معدن دیگر/}).click();
        await waitingAnnual;
        await input.fill('آهن شرق');
        await page.getByRole('option', {name:/آهن شرق/}).click();
        await expect(annual.getByText('محاسبه‌نامه‌ای برای این معدن ثبت نشده است.')).toBeVisible();
        const lateAnnual = page.waitForResponse(response=>{
            const body = new URLSearchParams(response.request().postData() || '');
            return body.get('action')==='assessment_list' && body.get('mine_id')==='2';
        });
        releaseAnnual();
        await lateAnnual;
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        await expect(annualRow).toHaveCount(0);
        await page.unroute('**/emcore_royalties.php');
        await input.fill('معدن دیگر');
        await page.getByRole('option', {name:/معدن دیگر/}).click();
        await expect(annualRow.getByRole('heading', {name:'سال عملکرد ۱۴۰۴'})).toBeVisible();
        page.once('dialog', dialog=>dialog.accept());
        await annualRow.getByRole('button', {name:'حذف محاسبه‌نامه'}).click();
        await expect(annual.getByText('محاسبه‌نامه‌ای برای این معدن ثبت نشده است.')).toBeVisible();
        assert.deepEqual(errors, []);

        const outsider = await browser.newPage({extraHTTPHeaders: {'X-Royalties-Fixture-Actor': 'mines_only'}});
        await outsider.goto(origin + '/panel');
        await expect(outsider.getByText('دسترسی کافی ندارید')).toBeVisible();
        await expect(outsider.getByRole('combobox', {name: 'جست‌وجوی معدن'})).toHaveCount(0);
        await expect(outsider.locator('.ry-case')).toBeHidden();
        console.log('Royalties browser: mine selection, payments, annual sample, calendar, multiple minerals, optional letters, dirty guard, retry, read-only and mobile passed.');
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
