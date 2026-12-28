// Run from the repository root with playwright-core and jsqr on NODE_PATH.
const { chromium } = require('playwright-core');
const jsQR = require('jsqr');
const assert = require('node:assert/strict');
const fs = require('node:fs');
(async () => {
  const browser = await chromium.launch({channel: process.env.BROWSER_CHANNEL || 'msedge'});
  try {
    const page = await browser.newPage({viewport:{width:360,height:720}});
    const url = 'https://ble.ir/fixture_bot?start='+'a'.repeat(48);
    let link=false, pair=false;
    await page.route('**/*', async route=>{
      const path = new URL(route.request().url()).pathname;
      if(path==='/') return route.fulfill({contentType:'text/html; charset=utf-8',body:fs.readFileSync('panels/emcore_bale_panel.html')});
      if(path.endsWith('qrcode.js')) return route.fulfill({path:'emcore_assets/notifications/qrcode.js'});
      assert.equal(path,'/emcore_api/emcore_bale.php');
      const action=new URLSearchParams(route.request().postData()).get('action');
      if(action==='start') pair={ticket:'one',seconds_left:300};
      if(action==='confirm'){link={...pair,version_id:'x',test_state:'sent'};pair=false;}
      if(action==='disconnect') link=false;
      return route.fulfill({json:{success:true,data:{pair,link,csrf_token:'test',url:action==='start'?url:null}}});
    });
    page.setDefaultTimeout(6000);
    await page.goto('https://fixture.invalid/');
    const click=act=>page.locator('[data-act='+act+']').click();
    await click('start');
    const pixels=await page.locator('canvas').evaluate(c=>[c.width,Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data)]);
    assert.equal(jsQR(Uint8ClampedArray.from(pixels[1]),pixels[0],pixels[0]).data,url);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    Object.assign(pair,{accepted_at:'now',bale_id:42,display_name:'<b>نمونه</b>'});
    await click('status');
    await click('confirm');
    await page.getByText(/متصل به/).waitFor();
    assert.equal(await page.locator('canvas, #emcore-bale b, #emcore-bale a[href]').count(),0);
    page.on('dialog',d=>d.accept());
    await click('disconnect');
    await page.getByText('حسابی متصل نیست.').waitFor();
    console.log('Panel, QR decoding, escaping and disconnect passed');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
