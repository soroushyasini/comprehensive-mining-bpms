const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs');
(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
 try {
  const page=await browser.newPage({viewport:{width:1250,height:800}});
  const errors=[];
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('dialog',d=>d.accept());
  page.setDefaultTimeout(4000);
  let write=1;
  const uid='a'.repeat(32),calls=[];
  const data={rev:1,users:[{uid,label:'کاربر آزمایشی',username:'demo',display_name:'<b>نمونه</b>',verified_at:'2026-12-29 05:58:14'},
    {uid:'b'.repeat(32),label:'کاربر دوم',username:'test'}],modules:[{module_key:'procurement_notices',name_fa:'فراخوان‌ها'}],
    groups:[],grants:[],members:[],tests:[]};
  await page.route('**/*',async r=>{
    if(r.request().method()==='GET')return r.fulfill({contentType:'text/html; charset=utf-8',body:fs.readFileSync('panels/emcore_notification_admin_panel.html')});
    const p=Object.fromEntries(new URLSearchParams(r.request().postData()));
    calls.push(p);
    if(p.action==='group'){
      data.groups=[{id:1,title:p.title,is_active:1}];
      data.members=JSON.parse(p.members).map(usr_uid=>({group_id:1,usr_uid}));
    }
    if(p.action==='grant')data.grants=[{usr_uid:p.uid,module_key:p.module,target_id:p.target,target_type:p.type,can_send:p.send}];
    await r.fulfill({json:{success:true,permissions:{can_update:write},csrf_token:'token',data:p.action==='history'?[]:data}});
  });
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  await page.goto('https://admin.invalid/');
  await click('ارسال آزمایشی');
  await page.getByText(/درخواست ارسال ثبت/).waitFor();
  assert.equal(calls.at(-1).uid,uid);
  assert.equal(await page.locator('td b').count(),0);
  await click('گروه‌ها');
  await page.fill('.title','حسابداری');
  await page.locator('.member').first().check();
  await click('ذخیره گروه');
  await page.getByText(/حسابداری ·/).waitFor();
  await click('مجوز ارجاع');
  await page.check('.send');
  await click('ذخیره مجوز');
  await page.getByText('حذف',{exact:true}).waitFor();
  assert.equal(calls.at(-1).type,'group');
  await click('تبادل اسناد');
  await page.locator('.upload').first().check();
  await page.locator('[data-do=files]').first().click();
  await page.waitForFunction(()=>!document.querySelector('.upload').checked);
  assert.equal(calls.at(-1).upload,'1');
  await click('سوابق تغییرات');
  await page.getByText(/زمان رویدادها/).waitFor();
  write=0;
  await page.setViewportSize({width:360,height:720});
  await page.reload();
  await page.getByText('دسترسی فقط برای مشاهده').waitFor();
  assert.equal(await page.locator('[data-do=test]').count(),0);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.deepEqual(errors,[]);
  console.log('Notification admin browser checks passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
