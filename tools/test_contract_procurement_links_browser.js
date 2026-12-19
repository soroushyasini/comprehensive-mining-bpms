'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {createRequire}=require('node:module');
const {randomBytes}=require('node:crypto');
let req;try{require.resolve('playwright');req=require;}catch{req=createRequire(path.join(process.env.EMCORE_TEST_NODE_MODULES||path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'),'package.json'));}
const {chromium,firefox}=req('playwright'),{expect}=req('playwright/test');
const origin=process.env.EMCORE_LINK_FIXTURE_URL||'http://127.0.0.1:33418';
const contractMenu=origin+'/fixture/menu_open_case?MENU_UID=contract';
const procurementMenu=origin+'/fixture/menu_open_case?MENU_UID=procurement';
const requestId=()=>randomBytes(16).toString('hex');
(async()=>{
    const browser=process.env.EMCORE_TEST_BROWSER==='firefox'?await firefox.launch():await chromium.launch({channel:'chrome'});
    try{
        const context=await browser.newContext({viewport:{width:1100,height:800}}),page=await context.newPage();
        const errors=[];page.on('pageerror',err=>errors.push(err.message));
        const endpoint=origin+'/emcore_api/emcore_contracts.php';
        const lookup=await (await context.request.post(endpoint,{form:{action:'lookups'}})).json();
        const suffix=requestId().slice(0,8),titles=['Link browser A '+suffix,'Link browser B '+suffix];
        const contracts=[];
        for(const [index,title] of titles.entries()){
            const response=await context.request.post(endpoint,{headers:{'X-CSRF-Token':lookup.csrf_token},form:{action:'create',payload:JSON.stringify({title,official_number:'1405/99'+index+'-'+suffix,own_company_id:'1',request_id:requestId()})}});
            assert.equal(response.status(),200);contracts.push((await response.json()).data);
        }
        // Both actual panels learn their installation-specific menu URL.
        await page.goto(procurementMenu);
        await expect(page.locator('tbody tr').filter({hasText:'Tender fixture 2'})).toBeVisible();
        await page.goto(contractMenu);
        await page.getByRole('button',{name:titles[0],exact:true}).click();
        await page.getByRole('tab',{name:'مناقصات',exact:true}).click();
        await page.locator('.ec-cp-head button').click();
        const picker=page.locator('dialog.ec-cp-dialog');
        await picker.locator('.ec-cp-search').fill('1405/111');
        await picker.locator('input[value="2"]').check();
        await picker.locator('.ec-cp-search').fill('1405/112');
        await picker.locator('input[value="3"]').check();
        await expect(picker.locator('.ec-cp-selection')).toContainText('۲ انتخاب');
        await picker.locator('.ec-cp-primary').click();
        await expect(page.locator('.ec-cp-related')).toHaveCount(2);
        await page.locator('.ec-cp-related').filter({hasText:'Tender fixture 2'}).locator('.ec-cp-link').click();
        await picker.locator('.ec-cp-primary').click();
        await expect(page).toHaveURL(procurementMenu);
        const related=page.locator('#procurementContractLinks .ec-cp-related');
        await expect(related.filter({hasText:titles[0]})).toBeVisible();
        await page.locator('#procurementContractLinks .ec-cp-head button').click();
        await picker.locator('.ec-cp-search').fill(suffix);
        await expect(picker.locator('input[value="'+contracts[0].id+'"]').first()).toBeDisabled();
        await picker.locator('input[value="'+contracts[1].id+'"]').check();
        await page.setViewportSize({width:390,height:700});
        const bounds=await picker.boundingBox();assert.ok(bounds.width<=390&&bounds.height<=700&&bounds.x>=0);
        await picker.locator('.ec-cp-primary').click();
        await expect(related.filter({hasText:titles[1]})).toBeVisible();
        await related.filter({hasText:titles[1]}).locator('.ec-cp-link').click();
        await picker.locator('.ec-cp-primary').click();
        await expect(page).toHaveURL(contractMenu);
        await expect(page.locator('.ct-case-header')).toContainText(titles[1]);
        await expect(page.locator('.ec-cp-related')).toHaveCount(1);
        page.once('dialog',dialog=>dialog.accept());
        await page.locator('.ec-cp-remove').click();
        await expect(page.locator('.ec-cp-related')).toHaveCount(0);
        await page.goto(procurementMenu);
        await page.locator('tbody tr').filter({hasText:'Tender fixture 2'}).getByRole('button',{name:/مشاهده/}).click();
        await expect(page.locator('#procurementContractLinks .ec-cp-related').filter({hasText:titles[0]})).toBeVisible();
        await expect(page.locator('#procurementContractLinks .ec-cp-related').filter({hasText:titles[1]})).toHaveCount(0);
        // Remove the test's remaining links so the tender fixture stays reusable.
        await context.request.post(endpoint,{headers:{'X-CSRF-Token':lookup.csrf_token},form:{action:'link_remove',payload:JSON.stringify({contract_id:contracts[0].id,target_ids:['2','3'],request_id:requestId()})}});
        assert.deepEqual(errors,[]);
        console.log('Both panels: multi-select across searches, direct menu navigation, reciprocal link/removal, and mobile dialog passed.');
    }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exit(1);});
