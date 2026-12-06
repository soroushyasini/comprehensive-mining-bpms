'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{createRequire}=require('node:module');
let playwright;try{playwright=require('playwright');}catch{playwright=createRequire(path.join(process.env.EMCORE_TEST_NODE_MODULES||path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'),'package.json'))('playwright');}
let checks=0;function check(value,message){assert.ok(value,message);checks++;}
async function checkHistoryLetters(context) {
 const page=await context.newPage();
 try {
  await page.setViewportSize({width:390,height:844});
  await page.goto('http://127.0.0.1:33388/panel');
  await page.locator('.mh-history-trigger[data-mine-id="7"]').click();
  await page.getByRole('button',{name:'ثبت سابقه جدید',exact:true}).click();
  const editor=page.locator('#mh-editor');
  await editor.getByLabel('دسته‌بندی *',{exact:true}).selectOption('1');
  await editor.getByLabel('شرح *',{exact:true}).fill('آزمون مرورگری مکاتبات سابقه');
  const registry=editor.getByRole('combobox',{name:'دبیرخانه',exact:true});
  const number=editor.getByRole('combobox',{name:'شمارهٔ نامه',exact:true});
  check(await number.isDisabled(),'letter number waits for registry selection');
  await registry.fill('نمونه');
  await editor.getByRole('option',{name:'دبیرخانهٔ نمونهٔ الف',exact:true}).click();
  await number.fill('120');
  const suggested=editor.getByRole('option',{name:/IN-120.*پاسخ ناظر نمونه/});
  await suggested.waitFor();
  await number.press('ArrowDown');
  await number.press('Enter');
  await editor.locator('.mh-letter-list').getByText('IN-120',{exact:true}).waitFor();
  await number.fill('121');
  await editor.getByRole('option',{name:/IN-121/}).click();
  check(await editor.locator('.mh-letter-list li').count()===2,'two picked letters remain on the same form');
  await editor.getByRole('button',{name:'ذخیره',exact:true}).click();
  const record=page.locator('.mh-entry').filter({hasText:'آزمون مرورگری مکاتبات سابقه'});
  const letters=record.locator('.mh-entry-content .mh-entry-letters');
  await letters.getByText('IN-121',{exact:true}).waitFor();
  check(await letters.getByText('پاسخ ناظر نمونه',{exact:true}).isVisible(),'linked metadata appears below the record description');
  await record.getByRole('button',{name:'ویرایش',exact:true}).click();
  const first=editor.locator('.mh-letter-list li').filter({hasText:'IN-120'});
  await first.getByRole('button',{name:'برداشتن پیوند',exact:true}).click();
  await editor.getByRole('button',{name:'ذخیره',exact:true}).click();
  await editor.getByText('دلیل برداشتن پیوند نامه را وارد کنید.',{exact:true}).waitFor();
  await first.getByLabel('دلیل برداشتن پیوند').fill('نامه با سابقه ارتباط نداشت');
  await editor.getByRole('button',{name:'ذخیره',exact:true}).click();
  await letters.getByText('IN-121',{exact:true}).waitFor();
  check(await letters.getByText('IN-120',{exact:true}).count()===0,'removed link disappears after saving the edit');
 } finally { await page.close(); }
}
async function checkMinePermits(page) {
 const mine = page.getByRole('row').filter({hasText:'تپه سیاه شمالی'});
 await mine.getByRole('button',{name:'مجوزها',exact:true}).click();
 const modal = page.getByRole('dialog',{name:/مجوزها.*تپه سیاه شمالی/});
 await modal.getByText('هنوز تصویری برای این معدن ثبت نشده است.').waitFor();
 await modal.getByLabel('نوع مجوز').selectOption('discovery_certificate');
 await modal.getByLabel('کد کاداستر').fill('CAD-55');
 await modal.getByLabel('شماره پروانه').fill('LIC-67');
 const buffer = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=','base64');
 await modal.getByLabel('تصویر مجوز',{exact:true}).setInputFiles({name:'permit.png',mimeType:'image/png',buffer});
 await modal.getByRole('button',{name:'بارگذاری تصویر'}).click();
 await modal.getByText('تصویر مجوز ثبت شد.').waitFor();
 await modal.getByText('LIC-67',{exact:true}).waitFor();
 const popup = page.waitForEvent('popup');
 await modal.getByRole('button',{name:'نمایش تصویر permit.png'}).click();
 const image = await popup;
 await image.locator('img').waitFor();
 check(await image.locator('img').evaluate(img=>img.naturalWidth === 1), 'permit preview streams the uploaded image');
 await image.close();
 await modal.getByRole('button',{name:'بستن',exact:true}).click();
}
async function checkMineFiltersAndForm(page) {
 const table = page.locator('#tableContainer');
 const search = page.getByPlaceholder('جستجو در نام معدن، کانی یا طرف مرتبط...');
 const relationship = page.getByRole('combobox', {name: 'فیلتر نوع رابطه'});
 const modal = page.locator('#modalOverlay');
 const status = modal.getByLabel('وضعیت');
 const save = modal.getByRole('button', {name: 'ذخیره', exact: true});
 const cancel = modal.getByRole('button', {name: 'انصراف', exact: true});
 const ownedMine = table.getByRole('row').filter({hasText: 'معدن با وضعیت قدیمی'});
 const contractorMine = table.getByRole('row').filter({hasText: 'معدن منقضی'});

 const oldSpelling = table.getByRole('row').filter({hasText: 'معدن با املای قدیمی'});
 await oldSpelling.locator('.badge-green').getByText('دارای پروانه بهره‌برداری', {exact: true}).waitFor();
 await oldSpelling.getByRole('button', {name: 'ویرایش', exact: true}).click();
 await modal.waitFor({state: 'visible'});
 check(await status.inputValue() === 'دارای پروانه بهره‌برداری', 'old spelling selects the canonical status');
 await cancel.click();

 await search.fill('شرکت آزمایشی معدن');
 await relationship.selectOption('owned');
 check(await ownedMine.isVisible() && await contractorMine.count() === 0, 'search combines with relationship filter');
 await ownedMine.getByRole('button', {name: 'ویرایش', exact: true}).click();
 await modal.waitFor({state: 'visible'});
 check(await status.inputValue() === 'در حال تمدید', 'legacy status selected only in its own editor');
 await cancel.click();
 await page.getByRole('button', {name: /افزودن معدن/}).click();
 const options = await status.locator('option').evaluateAll(items => items.slice(1).map(item => item.value));
 assert.deepEqual(options, [
  'دارای پروانه اکتشاف', 'دارای گواهی کشف', 'دارای پروانه بهره‌برداری',
  'در حال دریافت پروانه اکتشاف', 'در حال دریافت گواهی کشف', 'در حال دریافت پروانه بهره‌برداری',
  'ابطال', 'تعیین تکلیف', 'فاقد اطلاعات'
 ], 'new records have exactly nine current statuses in order');
 await modal.locator('#f_company_id').selectOption('1');
 await modal.locator('#f_mine_name').fill('معدن آزمون بازخوانی فهرست');
 await modal.locator('#f_mineral_type').fill('مس');
 await status.selectOption('در حال دریافت پروانه بهره‌برداری');
 const newMine = table.getByRole('row').filter({hasText: 'معدن آزمون بازخوانی فهرست'});
 await save.click();
 await newMine.locator('.badge-yellow').getByText('در حال دریافت پروانه بهره‌برداری', {exact: true}).waitFor();
 check(await contractorMine.count() === 0 && await search.inputValue() === 'شرکت آزمایشی معدن'
   && await relationship.inputValue() === 'owned', 'creation preserves search and filter');

 await newMine.getByRole('button', {name: 'ویرایش', exact: true}).click();
 await modal.waitFor({state: 'visible'});
 await modal.locator('#f_relationship_type').selectOption('contractor');
 await save.click();
 await newMine.waitFor({state: 'detached'});
 check(await ownedMine.isVisible() && await contractorMine.count() === 0, 'edited row leaves the current filter');
 await relationship.selectOption('contractor');
 await newMine.getByRole('button', {name: 'حذف', exact: true}).click();
 await newMine.waitFor({state: 'detached'});
 check(await contractorMine.isVisible() && await ownedMine.count() === 0
   && await search.inputValue() === 'شرکت آزمایشی معدن'
   && await relationship.inputValue() === 'contractor', 'deletion preserves search and filter');

 await page.reload();
 await ownedMine.waitFor();
 check(await search.inputValue() === '' && await relationship.inputValue() === ''
   && await contractorMine.isVisible(), 'full page reload resets filter controls and results');
}
(async()=>{
 const channel=process.env.EMCORE_TEST_BROWSER_CHANNEL||(process.platform==='win32'&&!fs.existsSync(playwright.chromium.executablePath())?'chrome':undefined);
 const browser=await playwright.chromium.launch({headless:true,channel});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1000},extraHTTPHeaders:{'X-MH-Fixture-Actor':'admin'},acceptDownloads:true});
  await checkHistoryLetters(context);
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.goto('http://127.0.0.1:33388/panel');await page.locator('.mh-history-trigger[data-mine-id="1"]').waitFor();
  await checkMineFiltersAndForm(page);
  await checkMinePermits(page);
  await page.evaluate(()=>{const host=document.createElement('form');host.id='pm-case-form';document.body.prepend(host);for(const node of [...document.body.children])if(node!==host)host.append(node);window.__submits=0;host.addEventListener('submit',e=>{e.preventDefault();window.__submits++;});});
  const search = page.getByRole('searchbox', {name: 'جست‌وجو'});
  await search.press('Enter');
  check(await page.evaluate(()=>window.__submits===0),'live search does not submit the ProcessMaker form');
  await page.locator('.mh-history-trigger[data-mine-id="1"]').click();await page.locator('.mh-entry').first().waitFor();
  check((await page.locator('#mh-view-title').textContent()).includes('تپه سیاه شمالی'),'viewer identifies mine');
  check(await page.locator('.mh-entry').count()===25,'first category paginates at 25');
  check(await page.locator('.mh-description img').count()===0,'history text does not create injected markup');
  await page.getByRole('button',{name:'نمایش بیشتر',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('.mh-entry').length>25);
  await page.getByRole('button',{name:'ثبت سابقه جدید',exact:true}).click();await page.locator('#mh-editor').waitFor({state:'visible'});
  check(await page.locator('#mh-view').isHidden(),'viewer hidden while editing');
  await page.locator('#mh-editor .ec-date-trigger').click();await page.locator('#mh-editor .ec-calendar').waitFor({state:'visible'});
  await page.keyboard.press('Escape');check(await page.locator('#mh-editor').isVisible()&&await page.locator('#mh-editor .ec-calendar').isHidden(),'calendar escape does not close editor');
  await page.locator('#mh-category-search').fill('لاگ');await page.locator('#mh-category').selectOption('3');
  await page.locator('#mh-date').fill('۱۴۰۵/۰۷/۱۲');await page.locator('#mh-description').fill('پیگیری مرورگر <img src=x onerror=alert(1)>');
  const pdf=Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF');
  await page.locator('#mh-files').setInputFiles([{name:'success.pdf',mimeType:'application/pdf',buffer:pdf},{name:'retry.pdf',mimeType:'application/pdf',buffer:pdf}]);
  let failOnce=true;await page.route('**/emcore_api/emcore_mine_history.php',async route=>{
   const body=route.request().postData()||'';
   if(failOnce && body.includes('filename="retry.pdf"')){failOnce=false;return route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({success:false,error:'خطای آزمایشی اتصال'})});}return route.continue();
  });
  await page.getByRole('button',{name:'ذخیره',exact:true}).click();await page.getByRole('button',{name:'تلاش مجدد پیوست‌های باقی‌مانده'}).waitFor();
  await page.locator('#mh-editor [role="alert"]').waitFor();
  check(await page.locator('#mh-description').isDisabled(),'saved content locked while partial uploads remain');
  check(await page.locator('#mh-editor .ec-file').count()===1,'successful attachment retained after second fails');
  await page.getByRole('button',{name:'تلاش مجدد پیوست‌های باقی‌مانده'}).click();await page.locator('#mh-editor').waitFor({state:'hidden'});
  const entry=page.locator('.mh-entry').filter({hasText:'پیگیری مرورگر'});await entry.waitFor();
  check(await entry.locator('img,script').count()===0,'newly saved markup is rendered as literal text');
  check(await entry.getByRole('button',{name:/\.pdf/}).count()===2,'retry adds only missing file');
  const downloadEvent=page.waitForEvent('download');await entry.getByRole('button',{name:/success.pdf/}).click();const download=await downloadEvent;check(download.suggestedFilename()==='success.pdf','authorized download uses original filename');
  await entry.getByRole('button',{name:'ویرایش',exact:true}).click();await page.locator('#mh-editor').waitFor({state:'visible'});
  check((await page.locator('#mh-description').inputValue()).includes('پیگیری مرورگر'),'editor fetched existing record');
  await page.locator('#mh-description').fill('پیگیری مرورگر اصلاح شد');await page.getByRole('button',{name:'ذخیره',exact:true}).click();
  await page.locator('#mh-editor').waitFor({state:'hidden'});await page.locator('.mh-entry').filter({hasText:'پیگیری مرورگر اصلاح شد'}).waitFor();
  check(await page.getByText('ویرایش‌شده',{exact:true}).count()>0,'edited marker displayed');
  await page.locator('#mh-view').getByRole('button',{name:'بستن',exact:true}).click();
  check(await page.locator('.mh-history-trigger[data-mine-id="1"]').evaluate(e=>e===document.activeElement),'focus returns to mine row');
  await page.locator('#mh-category-toolbar').click();await page.locator('#mh-manager').waitFor({state:'visible'});
  const categoryRow=page.locator('.mh-category-row').last();await categoryRow.locator('input[type="text"]').first().fill('دستهٔ آزمون مرورگر');
  await categoryRow.getByRole('button',{name:'افزودن',exact:true}).click();await page.getByText('دسته‌بندی ذخیره شد.',{exact:true}).waitFor();
  check(await page.locator('#mh-manager input').evaluateAll(inputs=>inputs.some(x=>x.value==='دستهٔ آزمون مرورگر')),'new category appears in management list');
  await page.locator('#mh-manager').getByRole('button',{name:'بستن',exact:true}).click();
  await page.locator('.mh-history-trigger[data-mine-id="2"]').click();await page.getByText('هنوز سابقه‌ای برای این معدن ثبت نشده است.',{exact:true}).waitFor();
  check(await page.locator('#mh-view .mh-entry').count()===0,'second mine does not show first mine history');
  await page.locator('#mh-view').getByRole('button',{name:'بستن',exact:true}).click();
  // Existing mine editor remains functional after adding the new assets.
  await page.locator('#tableContainer tr').filter({hasText:'تپه سیاه شمالی'}).getByRole('button',{name:'ویرایش',exact:true}).click();
  await page.locator('#modalOverlay').waitFor({state:'visible'});check(await page.locator('#f_mine_name').inputValue()==='تپه سیاه شمالی','existing mine edit still loads');await page.getByRole('button',{name:'انصراف',exact:true}).click();
  check(await page.evaluate(()=>window.__submits===0),'all controls avoid submitting host ProcessMaker form');
  const readerContext=await browser.newContext({viewport:{width:390,height:844},extraHTTPHeaders:{'X-MH-Fixture-Actor':'reader'}}),mobile=await readerContext.newPage();mobile.on('pageerror',e=>errors.push(e.message));
  await mobile.goto('http://127.0.0.1:33388/panel');await mobile.locator('.mh-history-trigger[data-mine-id="1"]').waitFor();
  await mobile.getByPlaceholder('جستجو در نام معدن، کانی یا طرف مرتبط...').fill('تپه سیاه شمالی');
  await mobile.getByRole('combobox', {name: 'فیلتر نوع رابطه'}).selectOption('owned');
  const readerMine = mobile.locator('#tableContainer').getByRole('row').filter({hasText: 'تپه سیاه شمالی'});
  check(await readerMine.isVisible() && await readerMine.getByRole('button', {name: /ویرایش|حذف/}).count() === 0,
    'filtered redraw does not expose edit or delete to readers');
  check(await mobile.locator('#tableContainer').evaluate(e=>e.scrollWidth<=e.clientWidth), 'mine list fits narrow panels without horizontal scrolling');
  await readerMine.getByRole('button',{name:'مجوزها',exact:true}).click();
  const readerPermits = mobile.getByRole('dialog',{name:/مجوزها/});
  await readerPermits.getByText('LIC-67',{exact:true}).waitFor();
  check(await readerPermits.getByRole('button',{name:'بارگذاری تصویر'}).count()===0, 'read-only users see permit metadata without upload actions');
  await readerPermits.getByRole('button',{name:'بستن',exact:true}).click();
  await readerMine.getByRole('button', {name: 'سوابق', exact: true}).click();await mobile.locator('.mh-entry').first().waitFor();
  check(await mobile.getByRole('button',{name:'ثبت سابقه جدید',exact:true}).isHidden(),'reader cannot create');
  check(await mobile.locator('#mh-view').getByRole('button',{name:'ویرایش',exact:true}).count()===0 && await mobile.locator('#mh-view').getByRole('button',{name:'حذف',exact:true}).count()===0,'reader sees no mutation actions');
  check(await mobile.locator('#mh-view .ec-dialog').evaluate(e=>e.getBoundingClientRect().right<=innerWidth && e.getBoundingClientRect().left>=0),'mobile modal fits viewport');
  await mobile.keyboard.press('Tab');check(await mobile.locator('#mh-view').evaluate(e=>e.contains(document.activeElement)),'keyboard focus trapped in modal');
  const creatorContext=await browser.newContext({extraHTTPHeaders:{'X-MH-Fixture-Actor':'creator'}}),creatorPage=await creatorContext.newPage();creatorPage.on('pageerror',e=>errors.push(e.message));
  await creatorPage.setViewportSize({width:320,height:680});
  await creatorPage.goto('http://127.0.0.1:33388/panel');
  await creatorPage.locator('.mh-history-trigger[data-mine-id="2"]').waitFor();
  const addMine = creatorPage.getByRole('button', {name:'افزودن معدن', exact:true});
  await addMine.click();
  const mineForm = creatorPage.getByRole('dialog', {name:'افزودن معدن'});
  check(await mineForm.evaluate(e=>e.getBoundingClientRect().right<=innerWidth && e.getBoundingClientRect().left>=0),
    'mine editor fits a 320px viewport');
  check(await mineForm.getByRole('button', {name:'ذخیره', exact:true}).evaluate(e=>e.getBoundingClientRect().bottom<=innerHeight),
    'save remains visible in the narrow mine editor');
  const calendarTriggers = mineForm.getByRole('button',{name:/^تقویم /});
  check(await calendarTriggers.count()===3, 'all three editable Jalali fields have calendar triggers');
  check(await calendarTriggers.evaluateAll(triggers=>triggers.every(trigger=>{
    const icon=trigger.getBoundingClientRect(), input=trigger.parentElement.querySelector('input').getBoundingClientRect();
    return icon.left>=input.left && Math.abs(icon.right-input.right)<2;
  })), 'the trigger stays inside the right edge of each date input');
  const validity = mineForm.getByLabel('اعتبار پروانه (شمسی)',{exact:true});
  await validity.fill('۱۴۰۵/۰۷/۱۲');
  await mineForm.getByRole('button',{name:'تقویم اعتبار پروانه (شمسی)'}).click();
  await mineForm.getByRole('gridcell',{name:'۱۴۰۵/۰۷/۱۲',exact:true}).click();
  check(await validity.inputValue()==='۱۴۰۵/۰۷/۱۲' &&
    await mineForm.getByLabel(/اعتبار پروانه \(میلادی/).inputValue()==='2026-10-04', 'Jalali calendar selection updates the Gregorian preview');
  await mineForm.getByRole('button',{name:'تقویم اعتبار پروانه (شمسی)'}).click();
  await creatorPage.keyboard.press('Escape');
  check(await mineForm.isVisible() && await mineForm.getByRole('dialog',{name:'انتخاب تاریخ شمسی'}).isHidden(),
    'Escape closes the calendar before closing the editor');
  await creatorPage.keyboard.press('Escape');
  await mineForm.waitFor({state:'hidden'});
  check(await addMine.evaluate(e=>e===document.activeElement), 'closing the mine editor returns focus to its button');
  await creatorPage.setViewportSize({width:1280,height:800});
  await creatorPage.locator('.mh-history-trigger[data-mine-id="2"]').click();
  await creatorPage.getByRole('button',{name:'ثبت سابقه جدید',exact:true}).click();await creatorPage.locator('#mh-editor').waitFor({state:'visible'});
  await creatorPage.locator('#mh-category').selectOption('2');await creatorPage.locator('#mh-description').fill('سابقهٔ کاربر ثبت‌کننده');
  await creatorPage.locator('#mh-date').fill('۱۴۰۴/۱۲/۳۰');await creatorPage.getByRole('button',{name:'ذخیره',exact:true}).click();
  await creatorPage.locator('#mh-editor [role="alert"]').waitFor();check(await creatorPage.locator('#mh-editor').isVisible(),'invalid leap date rejected in UI');
  await creatorPage.locator('#mh-date').fill('۱۴۰۵/۰۷/۱۲');await creatorPage.locator('#mh-files').setInputFiles({name:'creator.pdf',mimeType:'application/pdf',buffer:pdf});
  await creatorPage.getByRole('button',{name:'ذخیره',exact:true}).click();await creatorPage.locator('#mh-editor').waitFor({state:'hidden'});await creatorPage.locator('.mh-entry').waitFor();
  check(await creatorPage.locator('#mh-view').getByRole('button',{name:'ویرایش',exact:true}).count()===0,'create-only user saves record and attachment without edit access');
  const deleterContext=await browser.newContext({extraHTTPHeaders:{'X-MH-Fixture-Actor':'deleter'}}),deleterPage=await deleterContext.newPage();deleterPage.on('dialog',d=>d.accept());deleterPage.on('pageerror',e=>errors.push(e.message));
  await deleterPage.goto('http://127.0.0.1:33388/panel');await deleterPage.locator('.mh-history-trigger[data-mine-id="2"]').click();await deleterPage.locator('.mh-entry').waitFor();
  check(await deleterPage.locator('#mh-view').getByRole('button',{name:'ویرایش',exact:true}).count()===0,'delete-only user has no edit action');
  await deleterPage.getByRole('button',{name:'حذف پیوست',exact:true}).click();await deleterPage.getByRole('button',{name:'حذف پیوست',exact:true}).waitFor({state:'detached'});
  check(await deleterPage.locator('.mh-entry .ec-file').count()===0,'delete-only user deletes attachments directly from viewer');
  await deleterPage.locator('#mh-view').getByRole('button',{name:'حذف',exact:true}).click();await deleterPage.getByText('هنوز سابقه‌ای برای این معدن ثبت نشده است.',{exact:true}).waitFor();
  fs.mkdirSync('.codex-build/mine-history-runtime',{recursive:true});await page.locator('.mh-history-trigger[data-mine-id="1"]').click();await page.locator('.mh-entry').first().waitFor();
  await page.screenshot({path:'.codex-build/mine-history-runtime/history-desktop.png',fullPage:true});await mobile.screenshot({path:'.codex-build/mine-history-runtime/history-mobile.png',fullPage:true});
  check(errors.length===0,'no browser runtime errors: '+errors.join('; '));console.log(`Mine history browser: ${checks} checks passed (desktop, mobile, real API and partial upload retry).`);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
