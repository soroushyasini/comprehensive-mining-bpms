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

async function openMine(page, query) {
    const back = page.getByRole('button', {name: 'بازگشت به فهرست معادن'});
    if (await back.isVisible()) await back.click();
    await page.getByRole('searchbox', {name: 'جست‌وجوی معدن'}).fill(query);
    await page.locator('.ry-mine-rows').getByRole('button', {name: /محاسبه‌نامه قطعی/}).click();
}

async function checkMineTableLayout(browser) {
    const page = await browser.newPage({viewport: {width: 1500, height: 800}});
    const extraMines = Array.from({length: 35}, (_, index) => ({
        id: 100 + index, mine_name: 'معدن آزمایشی ' + index,
        alias_name: 'نام مستعار طولانی برای آزمون نمایش پیشنهادهای معدن', cadastre_code: String(300000 + index)
    }));
    try {
        await page.route('**/emcore_royalties.php', async route => {
            const body = new URLSearchParams(route.request().postData());
            if (body.get('action') === 'lookups') {
                const response = await route.fetch();
                const json = await response.json();
                json.data.mines.push(...extraMines);
                await route.fulfill({response, json});
            } else if (body.get('action') === 'get_mine' && Number(body.get('mine_id')) >= 100) {
                await route.fulfill({json: {success: true, data: extraMines.find(mine => mine.id === Number(body.get('mine_id')))}});
            } else await route.continue();
        });
        await page.goto(origin + '/panel');
        const input = page.getByRole('searchbox', {name: 'جست‌وجوی معدن'});
        const list = page.locator('.ry-mine-rows');
        await expect(list.getByRole('row')).toHaveCount(38);
        for (const width of [1500, 320]) {
            await page.setViewportSize({width, height: 844});
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
            await list.getByRole('row').last().getByRole('button', {name: /پرداخت/}).scrollIntoViewIfNeeded();
            await expect(list.getByRole('row').last().getByRole('button')).toHaveCount(3);
        }
        await input.fill('۳۰۰۰۳۴');
        await expect(list.getByRole('row')).toHaveCount(1);
        const action = list.getByRole('button', {name: /پرداخت/});
        await action.focus();
        await action.press('Enter');
        await expect(page.locator('.ry-case')).toBeVisible();
        await expect(page.getByRole('tab', {name: 'پرداخت'})).toHaveAttribute('aria-selected', 'true');
        await page.getByRole('button', {name: 'بازگشت به فهرست معادن'}).click();
        await expect(input).toHaveValue('۳۰۰۰۳۴');
        await expect(action).toBeFocused();
        await page.getByRole('button', {name: 'پاک کردن'}).click();
        await expect(list.getByRole('row')).toHaveCount(38);
        console.log('Mine table: complete list, filter, direct entry, return, and narrow layout passed.');
    } finally {
        await page.close();
    }
}

(async () => {
    const browser = await chromium.launch({channel: process.env.EMCORE_TEST_BROWSER_CHANNEL || 'chrome'});
    try {
        await checkMineTableLayout(browser);
        const page = await browser.newPage({viewport: {width: 1100, height: 800}});
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(origin + '/panel');
        const input = page.getByRole('searchbox', {name: 'جست‌وجوی معدن'});
        const caseView = page.locator('.ry-case');
        await expect(caseView).toBeHidden();
        await input.fill('زبرکوه');
        await expect(page.locator('.ry-mine-rows tr')).toHaveCount(2);
        await input.fill('آهن شرق');
        await expect(page.locator('.ry-mine-rows tr')).toHaveCount(1);
        await page.locator('.ry-mine-rows').getByRole('button', {name: /محاسبه‌نامه قطعی/}).click();
        await expect(caseView).toBeVisible();
        await expect(page.locator('.ry-cadastre')).toHaveText('0211302');
        await expect(page.locator('.ry-readonly')).toBeHidden();

        const assessment = page.getByRole('tab', {name: 'محاسبه‌نامه قطعی'});
        await assessment.focus();
        await assessment.press('ArrowLeft');
        await expect(page.getByRole('tab', {name: 'اعلام کاداستر'})).toHaveAttribute('aria-selected', 'true');
        await expect(page.getByRole('tabpanel', {name: 'اعلام کاداستر'})).toBeVisible();
        await openMine(page, '۲۱۱۳۰۳');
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
        await openMine(page, '۰۲۱۱۳۰۲');
        await pending;
        await expect(caseView).toBeHidden();
        await openMine(page, 'بیشه');
        await expect(page.locator('.ry-mine-name')).toHaveText('بیشه');
        const lateResponse = page.waitForResponse(response =>
            new URLSearchParams(response.request().postData() || '').get('mine_id') === '1');
        release();
        await lateResponse;
        await expect(page.locator('.ry-mine-name')).toHaveText('بیشه');
        await expect(page.locator('.ry-cadastre')).toHaveText('ثبت نشده');
        await page.getByRole('button', {name: 'بازگشت به فهرست معادن'}).click();
        await expect(caseView).toBeHidden();
        await input.fill('معدن حذف‌شده');
        await expect(page.getByText('معدنی مطابق جست‌وجو یافت نشد.')).toBeVisible();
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
        await openMine(page, 'معدن دیگر');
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
        page.once('dialog', dialog => dialog.dismiss());
        await page.getByRole('button', {name: 'بازگشت به فهرست معادن'}).click();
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
        await openMine(page, 'آهن شرق');
        await expect(page.locator('.ry-cadastre')).toHaveText('0211302');
        await page.getByRole('tab', {name: 'پرداخت'}).click();
        await expect(paymentRow).toHaveCount(0);
        await openMine(page, 'معدن دیگر');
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
        await openMine(reader, 'آهن شرق');
        await expect(reader.locator('.ry-readonly')).toBeVisible();
        await expect(reader.locator('.ry-cadastre')).toHaveText('0211302');
        assert.ok(await reader.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
        await openMine(reader, 'معدن دیگر');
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
        const annualAmount = annualEditor.getByLabel('حقوق دولتی قطعی سال (ریال) *');
        await annualAmount.pressSequentially('1234567.89');
        await expect(annualAmount).toHaveValue('۱٬۲۳۴٬۵۶۷٫۸۹');
        await annualAmount.fill('1234');
        await annualAmount.evaluate(element => element.setSelectionRange(1,1));
        await annualAmount.press('Delete');
        await expect(annualAmount).toHaveValue('۱۳۴');
        await annualAmount.fill('1234');
        await annualAmount.evaluate(element => element.setSelectionRange(2,2));
        await annualAmount.press('Backspace');
        await expect(annualAmount).toHaveValue('۲۳۴');
        await annualAmount.fill('12507244750.123456');
        await expect(annualAmount).toHaveValue('۱۲٬۵۰۷٬۲۴۴٬۷۵۰٫۱۲۳۴۵۶');
        await annualEditor.getByLabel('مانده بدهی قبلی (ریال)').fill('۴۱٬۰۸۴٬۱۳۱٬۳۷۵');
        await annualEditor.getByLabel('مانده اعلامی نامه (ریال)').fill('۴۸٬۷۲۹٬۳۷۶٬۱۲۵');
        await annualEditor.getByText('جزئیات مواد معدنی (۰)', {exact:true}).click();
        await annualEditor.getByRole('button', {name:'افزودن مادهٔ معدنی'}).click();
        const minerals = annualEditor.locator('.ry-assessment-detail-edit');
        await minerals.nth(0).getByLabel('ماده معدنی *').fill('مگنتیت (غیرپلاسری)');
        await minerals.nth(0).getByLabel('استخراج اسمی (تن)').fill('۱۰۰۰۰');
        await expect(minerals.nth(0).getByLabel('استخراج اسمی (تن)')).toHaveValue('۱۰٬۰۰۰');
        await minerals.nth(0).getByLabel('استخراج واقعی (تن)').fill('۰');
        await minerals.nth(0).getByLabel('استخراج لحاظ‌شده (تن)').fill('۵۸۶۳');
        await minerals.nth(0).getByLabel('قیمت پایه مصوب (ریال)').fill('۲۱۳۳۲۵۰٫۵');
        await expect(minerals.nth(0).getByLabel('قیمت پایه مصوب (ریال)')).toHaveValue('۲٬۱۳۳٬۲۵۰٫۵');
        await minerals.nth(0).getByLabel('حقوق دولتی ردیف (ریال)').fill('۱۲٬۵۰۷٬۲۴۴٬۷۵۰');
        await annualEditor.getByRole('button', {name:'افزودن مادهٔ معدنی'}).click();
        await minerals.nth(1).getByLabel('ماده معدنی *').fill('هماتیت');
        await minerals.nth(1).getByLabel('استخراج واقعی (تن)').fill('۱۲٫۵');
        page.once('dialog', dialog=>dialog.dismiss());
        await page.getByRole('tab', {name:'پرداخت'}).click();
        await expect(annualEditor).toBeVisible();
        page.once('dialog', dialog=>dialog.dismiss());
        await page.getByRole('button', {name: 'بازگشت به فهرست معادن'}).click();
        await expect(page.locator('.ry-cadastre')).toHaveText('211303');
        await expect(annualEditor.getByLabel('سال عملکرد *')).toHaveValue('۱۴۰۴');
        const annualRequest = page.waitForRequest(request => new URLSearchParams(request.postData() || '').get('action') === 'assessment_create');
        await annualEditor.getByRole('button', {name:'ذخیره'}).click();
        const annualPayload = new URLSearchParams((await annualRequest).postData());
        assert.equal(annualPayload.get('royalty_amount'),'12507244750.123456');
        assert.equal(JSON.parse(annualPayload.get('details'))[0].base_price,'2133250.5');
        const annualRow = annual.locator('.ry-assessment-row');
        await expect(annualRow.getByRole('heading', {name:'سال عملکرد ۱۴۰۴'})).toBeVisible();
        await expect(annualRow.getByText('۱۲٬۵۰۷٬۲۴۴٬۷۵۰٫۱۲۳۴۵۶', {exact:true}).first()).toBeVisible();
        await expect(annualRow.getByText('۴۸٬۷۲۹٬۳۷۶٬۱۲۵', {exact:true})).toBeVisible();
        await expect(annualRow.getByText('نامه‌ای پیوند نخورده است')).toBeVisible();
        await annualRow.getByText('جزئیات مواد معدنی (۲)', {exact:true}).click();
        await expect(annualRow.getByRole('cell', {name:'هماتیت'})).toBeVisible();
        await expect(annualRow.getByRole('cell', {name:'۱۲٫۵',exact:true})).toBeVisible();
        await annualRow.getByRole('button', {name:'ویرایش'}).click();
        await expect(annualEditor.getByLabel('تاریخ ابلاغ (شمسی)')).toHaveValue('1405/09/12');
        await expect(annualAmount).toHaveValue('۱۲٬۵۰۷٬۲۴۴٬۷۵۰٫۱۲۳۴۵۶');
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
        await openMine(page, 'آهن شرق');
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
        await openMine(page, 'معدن دیگر');
        await waitingAnnual;
        await openMine(page, 'آهن شرق');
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
        await openMine(page, 'معدن دیگر');
        await expect(annualRow.getByRole('heading', {name:'سال عملکرد ۱۴۰۴'})).toBeVisible();
        page.once('dialog', dialog=>dialog.accept());
        await annualRow.getByRole('button', {name:'حذف محاسبه‌نامه'}).click();
        await expect(annual.getByText('محاسبه‌نامه‌ای برای این معدن ثبت نشده است.')).toBeVisible();
        assert.deepEqual(errors, []);

        const cadastreTab = page.getByRole('tab', {name:'اعلام کاداستر'});
        const cadastre = page.getByRole('tabpanel', {name:'اعلام کاداستر'});
        const cadastreEditor = cadastre.locator('.ry-cadastre-editor');
        const cadastreRows = cadastre.locator('.ry-cadastre-row');
        const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=','base64');
        const pngNew = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
        await cadastreTab.click();
        await page.getByRole('button', {name:'ثبت اعلام ماهانه'}).click();
        await cadastreEditor.getByLabel('سال مشاهده *').fill('۱۴۰۵');
        await cadastreEditor.getByLabel('ماه مشاهده *').selectOption('9');
        await cadastreEditor.getByLabel('مانده بدهی قابل پرداخت (ریال) *').fill('۰');
        await cadastreEditor.getByRole('button', {name:'ذخیره'}).click();
        await expect(cadastreEditor.getByRole('alert')).toHaveText('تصویر کاداستر را انتخاب کنید.');
        await cadastreEditor.getByLabel('تصویر کاداستر *').setInputFiles({name:'تصویر نمونه.png',mimeType:'image/png',buffer:png});
        await expect(cadastreEditor.getByAltText('تصویر انتخاب‌شدهٔ کاداستر')).toBeVisible();
        await page.route('**/emcore_royalties.php', async route=>{
            if (route.request().postData()?.includes('cadastre_create')) {
                await route.fulfill({status:503,json:{success:false,error:'مخزن تصویر در دسترس نیست'}});
            } else await route.continue();
        });
        await cadastreEditor.getByRole('button', {name:'ذخیره'}).click();
        await expect(cadastreEditor.getByRole('alert')).toHaveText('مخزن تصویر در دسترس نیست');
        await expect(cadastreEditor.getByLabel('مانده بدهی قابل پرداخت (ریال) *')).toHaveValue('۰');
        await expect(cadastreEditor.getByAltText('تصویر انتخاب‌شدهٔ کاداستر')).toBeVisible();
        await page.unroute('**/emcore_royalties.php');
        page.once('dialog', dialog=>dialog.dismiss());
        await page.getByRole('tab', {name:'پرداخت'}).click();
        await expect(cadastreEditor).toBeVisible();
        page.once('dialog', dialog=>dialog.dismiss());
        await page.getByRole('button', {name: 'بازگشت به فهرست معادن'}).click();
        await expect(page.locator('.ry-cadastre')).toHaveText('211303');
        await expect(cadastreEditor.getByAltText('تصویر انتخاب‌شدهٔ کاداستر')).toBeVisible();
        await cadastreEditor.getByRole('button', {name:'ذخیره'}).click();
        await expect(cadastreRows.getByRole('heading', {name:'آذر ۱۴۰۵'})).toBeVisible();
        await expect(cadastreRows.locator('.ry-cadastre-balance strong')).toHaveText('۰');
        await cadastreRows.getByRole('button', {name:'مشاهدهٔ تصویر'}).click();
        await expect(cadastreRows.getByAltText('تصویر اعلان کاداستر آذر ۱۴۰۵')).toBeVisible();
        await cadastreRows.getByRole('button', {name:'بستن تصویر'}).click();
        await expect(cadastreRows.locator('img')).toHaveCount(0);
        const downloaded = page.waitForEvent('download');
        await cadastreRows.getByRole('button', {name:'دانلود تصویر'}).click();
        assert.equal((await downloaded).suggestedFilename(),'تصویر نمونه.png');
        await cadastreRows.getByText('ارقام اعلامی کاداستر', {exact:true}).click();
        await expect(cadastreRows.getByText('مجموع پرداخت‌های تأییدشده (ریال)', {exact:true})).toBeVisible();
        await page.getByRole('button', {name:'ثبت اعلام ماهانه'}).click();
        await cadastreEditor.getByLabel('سال مشاهده *').fill('۱۴۰۵');
        await cadastreEditor.getByLabel('ماه مشاهده *').selectOption('9');
        await expect(cadastreEditor.getByText('اعلام این ماه قبلاً ثبت شده است.')).toBeVisible();
        page.once('dialog', dialog=>dialog.accept());
        await cadastreEditor.getByRole('button', {name:'ویرایش ماه موجود'}).click();
        await expect(cadastreEditor.getByRole('heading', {name:'ویرایش اعلام کاداستر'})).toBeVisible();
        await expect(cadastreEditor.getByText('تصویر نمونه.png', {exact:true})).toBeVisible();
        await expect(cadastreEditor.getByLabel('مانده بدهی قابل پرداخت (ریال) *')).toHaveValue('۰');
        await cadastreEditor.getByText('سایر ارقام کاداستر (اختیاری)', {exact:true}).click();
        await expect(cadastreEditor.getByLabel('مجموع پرداخت‌های تأییدشده (ریال)')).toHaveValue('');
        await cadastreEditor.getByLabel('تاریخ ابلاغ (شمسی)').fill('۱۴۰۳/۱۲/۱۸');
        await cadastreEditor.getByLabel('مجموع پرداخت‌های تأییدشده (ریال)').fill('۴٬۸۶۲٬۰۰۰٬۰۰۰');
        const monthlyAmount = cadastreEditor.getByLabel('مانده بدهی قابل پرداخت (ریال) *');
        await monthlyAmount.fill('');
        await monthlyAmount.pressSequentially('39031147519.125');
        await expect(monthlyAmount).toHaveValue('۳۹٬۰۳۱٬۱۴۷٬۵۱۹٫۱۲۵');
        await cadastreEditor.getByRole('button', {name:'مشاهدهٔ تصویر'}).click();
        await expect(cadastreEditor.getByAltText('تصویر اعلان کاداستر آذر ۱۴۰۵')).toBeVisible();
        await cadastreEditor.getByLabel('جایگزینی تصویر (اختیاری)').setInputFiles({name:'تصویر جایگزین.png',mimeType:'image/png',buffer:pngNew});
        await expect(cadastreEditor.getByAltText('تصویر انتخاب‌شدهٔ کاداستر')).toBeVisible();
        await cadastreEditor.getByRole('button', {name:'ذخیره'}).click();
        await expect(cadastreRows.locator('.ry-cadastre-balance strong')).toHaveText('۳۹٬۰۳۱٬۱۴۷٬۵۱۹٫۱۲۵');
        await expect(cadastreRows.getByText('تصویر جایگزین.png', {exact:true})).toBeVisible();
        await reader.getByRole('tab', {name:'اعلام کاداستر'}).tap();
        await expect(reader.getByText('۳۹٬۰۳۱٬۱۴۷٬۵۱۹٫۱۲۵', {exact:true})).toBeVisible();
        await expect(reader.getByRole('button', {name:'ثبت اعلام ماهانه'})).toBeHidden();
        await expect(reader.locator('.ry-cadastre-row').getByRole('button', {name:'ویرایش'})).toHaveCount(0);
        await reader.getByRole('button', {name:'مشاهدهٔ تصویر'}).tap();
        await expect(reader.getByAltText('تصویر اعلان کاداستر آذر ۱۴۰۵')).toBeVisible();
        assert.ok(await reader.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth));
        await page.setViewportSize({width:320,height:844});
        await cadastreRows.getByRole('button', {name:'ویرایش'}).click();
        await expect(cadastreEditor.getByLabel('مانده بدهی قابل پرداخت (ریال) *')).toHaveValue('۳۹٬۰۳۱٬۱۴۷٬۵۱۹٫۱۲۵');
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth));
        await cadastreEditor.getByRole('button', {name:'انصراف'}).click();
        await expect(cadastreRows).toHaveCount(1);
        await page.setViewportSize({width:1100,height:800});
        let releaseImage, imageIntercepted;
        const holdImage = new Promise(resolve=>{releaseImage=resolve;});
        const pendingImage = new Promise(resolve=>{imageIntercepted=resolve;});
        await page.route('**/emcore_royalties.php', async route=>{
            const body = new URLSearchParams(route.request().postData() || '');
            if (body.get('action')==='cadastre_image') {
                const response = await route.fetch();
                imageIntercepted();
                await holdImage;
                await route.fulfill({response});
            } else await route.continue();
        });
        await cadastreRows.getByRole('button', {name:'مشاهدهٔ تصویر'}).click();
        await pendingImage;
        await openMine(page, 'آهن شرق');
        await expect(page.locator('.ry-cadastre')).toHaveText('0211302');
        await cadastreTab.click();
        await expect(cadastre.getByText('اعلام ماهانه‌ای برای این معدن ثبت نشده است.')).toBeVisible();
        const lateImage = page.waitForResponse(response=>new URLSearchParams(response.request().postData() || '').get('action')==='cadastre_image');
        releaseImage();
        await lateImage;
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        await expect(cadastre.locator('img')).toHaveCount(0);
        await page.unroute('**/emcore_royalties.php');
        await openMine(page, 'معدن دیگر');
        await cadastreTab.click();
        await expect(cadastreRows.getByRole('heading', {name:'آذر ۱۴۰۵'})).toBeVisible();
        page.once('dialog', dialog=>dialog.accept());
        await cadastreRows.getByRole('button', {name:'حذف اعلام'}).click();
        await expect(cadastre.getByText('اعلام ماهانه‌ای برای این معدن ثبت نشده است.')).toBeVisible();
        assert.deepEqual(errors, []);

        const outsider = await browser.newPage({extraHTTPHeaders: {'X-Royalties-Fixture-Actor': 'mines_only'}});
        await outsider.goto(origin + '/panel');
        await expect(outsider.getByText('دسترسی کافی ندارید')).toBeVisible();
        await expect(outsider.getByRole('searchbox', {name: 'جست‌وجوی معدن'})).toBeDisabled();
        await expect(outsider.locator('.ry-case')).toBeHidden();
        console.log('Royalties browser: mine selection, payments, annual assessments, monthly cadastre, image preview/download, duplicate guidance, retry, read-only and mobile passed.');
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
