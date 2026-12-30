const {chromium}=require('playwright-core');
const fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
 try{
  const page=await browser.newPage({viewport:{width:1250,height:850}});
  const errors=[],calls=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',d=>d.accept());
  page.setDefaultTimeout(4000);
  const data={admin:true,manage:true,can:{can_create:1,can_update:1},rules:[],inbox:[],jobs:[],sources:[],templates:[],destinations:[],
    today:'1405/10/08',modules:[{module_key:'reminders',name_fa:'شخصی'},{module_key:'contracts',name_fa:'قراردادها'}],
    targets:[{module_key:'contracts',code:'group:1',label:'حسابداری'}]};
  await page.route('**/*',r=>{
   if(r.request().method()==='GET'){
    const path=new URL(r.request().url()).pathname;
    if(path==='/jquery.js')return r.fulfill({path:require.resolve('jquery')});
    if(path.startsWith('/emcore_assets/'))return r.fulfill({path:'.'+path});
    return r.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><script src="/jquery.js"></script>'+fs.readFileSync('panels/emcore_reminders_panel.html','utf8')});
   }
   const post=Object.fromEntries(new URLSearchParams(r.request().postData()));
   const p=JSON.parse(post.payload);calls.push({action:post.action,p});
   if(post.action==='save')data.rules=[{id:1,title:p.title,state:'active',revision:1,next_at:'2026-12-30 04:30:00'}];
   const out=post.action==='tasks'?{rows:[{id:7,title:'کار',state:'باز'}]}:
    post.action==='timeline'?{id:7,rev:1,owner:'آزمایش',people:[],events:[],labels:{finish:'انجام شد'},options:{finish:[]}}:
    post.action==='preview'?{people:2,times:[{label:'1405/10/09 08:00',warnings:[]}]}:data;
   return r.fulfill({json:{success:true,csrf_token:'token',data:out}});
  });
  await page.goto('https://fixture.invalid/');
  const click=key=>page.click('[data-cmd="'+key+'"]');
  await page.click('[data-id=new]');
  await page.fill('.title','یادآوری');
  await page.selectOption('.module','contracts');
  await page.getByText('حسابداری').click();
  await page.selectOption('.freq','week');
  await page.fill('.step','2');
  await page.click('.date');
  await page.click('.ec-calendar:visible [data-day="9"]');
  await page.selectOption('.end','until');
  await page.click('.until');
  await page.click('.ec-calendar:visible [data-day="21"]');
  await page.click('.clock');
  const dial=page.locator('.dial');
  async function pick(n,count,r){
   const {width:w}=await dial.boundingBox(),a=n*Math.PI*2/count;
   await dial.click({position:{x:w*(.5+r*Math.sin(a)),y:w*(.5-r*Math.cos(a))}});
  }
  await pick(5,12,.27);
  await pick(37,60,.42);
  await page.click('.accept');
  await page.click('.clock');
  await pick(0,12,.42);
  await page.keyboard.press('Escape');
  assert.equal(await page.inputValue('.clock'),'۱۷:۳۷');
  await click('preview');
  await click('save');
  await page.waitForSelector('[data-cmd=done]');
  const saved=calls.find(x=>x.action==='save').p;
  assert.deepEqual(saved.targets,['self','group:1']);
  assert.equal(saved.step,'2');
  assert.equal(saved.work,'any');
  await page.click('[data-id=tasks]');
  await click('openTask');
  await click('chooseAction');
  await page.fill('.work-note','آزمون');
  await click('submitAction');
  await page.waitForSelector('.compose:empty',{state:'attached'});
  assert.equal(calls.find(x=>x.action==='act').p.note,'آزمون');
  assert.equal(saved.clock,'17:37');
  assert.equal(saved.date,'1405/10/09');
  assert.equal(saved.until,'1405/10/21');
  await page.click('[data-id=templates]');
  await page.fill('.name','هشدار');
  await page.selectOption('.basis','1');
  await page.fill('.exceptions','1406/01/01');
  await click('store');
  await page.waitForFunction(()=>document.querySelector('.notice').textContent.includes('ثبت شد'));
  assert(calls.find(x=>x.action==='template').p.working);
  await page.setViewportSize({width:360,height:720});
  await page.click('[data-id=new]');
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.click('.date');
  const cal=await page.locator('.ec-calendar:visible').boundingBox();
  assert(cal.x>=0&&cal.x+cal.width<=360);
  await page.keyboard.press('Escape');
  await page.click('.clock');
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  assert.equal(await page.inputValue('.clock'),'۰۰:۵۹');
  assert.deepEqual(errors,[]);
  console.log('Reminder UI passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
