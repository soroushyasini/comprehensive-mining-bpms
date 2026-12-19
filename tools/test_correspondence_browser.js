'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {createRequire}=require('node:module');
let req;try{require.resolve('playwright');req=require;}catch{req=createRequire(path.join(process.env.EMCORE_TEST_NODE_MODULES||path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'),'package.json'));}
const {chromium,firefox}=req('playwright'),{expect}=req('playwright/test');
const origin=process.env.EMCORE_LINK_FIXTURE_URL||'http://127.0.0.1:33418';
(async()=>{
    const browser=process.env.EMCORE_TEST_BROWSER==='firefox'?await firefox.launch():await chromium.launch({channel:'chrome'});
    try{
        const page=await browser.newPage({viewport:{width:950,height:800}}),errors=[];
        page.on('pageerror',error=>errors.push(error.message));
        await page.route(origin+'/standalone-letter-browser',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="${origin}/emcore_assets/emcore-ui.css">
            <link rel="stylesheet" href="${origin}/emcore_assets/correspondence-browser.css">
            <main class="emcore-ui"><form id="host-form"><div id="one"></div><div id="two"></div></form></main>
            <script src="${origin}/fixture-jquery.js"></script>
            <script src="${origin}/emcore_assets/emcore-ui.js"></script>
            <script src="${origin}/emcore_assets/correspondence-browser.js"></script>`}));
        await page.goto(origin+'/standalone-letter-browser');
        await page.evaluate(async()=>{
            window.hostSubmissions=0;document.querySelector('form').addEventListener('submit',event=>{event.preventDefault();window.hostSubmissions++;});
            window.calls=[];window.pickers={};window.observed={};
            const letter=(id,subject)=>({id,subject,registry_number:'1405/123',registry_name:'دبیرخانه نمونه',type:'import',inbound_number:'09/2002',date:'2026-12-01',organization:'سازمان نمونه'});
            for(const name of ['one','two']){
                const request=async(action,input)=>{
                    window.calls.push({name,action,input});
                    if(action==='letter_registries')return {items:[{id:'4',name:'دبیرخانه نمونه'}]};
                    if(action==='letter_organizations'){if(input.term==='fail')throw new Error('Fixture organization error');return {items:[{id:'5',name:'سازمان نمونه'}]};}
                    if(input.term==='slow')return new Promise(resolve=>{window.releaseSlow=()=>resolve({items:[letter('99','Stale')],more:false});});
                    return {items:[letter('1',name+' first'),letter('2',name+' second')],more:false};
                };
                const picker=EmcoreCorrespondenceBrowser.create({request,embedded:true,onSelect:row=>window.observed[name]=row?.id||null});
                window.pickers[name]=picker;
                document.querySelector('#'+name).append(picker.host[0]);
                await picker.start();await picker.start();
            }
        });
        const a=page.locator('#one'),b=page.locator('#two');
        await a.getByRole('radio',{name:/one first/}).check();
        await b.getByRole('radio',{name:/two second/}).check();
        await expect(a.getByRole('radio',{name:/one first/})).toBeChecked();
        assert.deepEqual(await page.evaluate(()=>[pickers.one.getSelection().id,pickers.two.getSelection().id]),['1','2']);
        assert.equal(await page.evaluate(()=>calls.filter(call=>call.action==='letter_registries').length),2);
        await a.getByRole('searchbox',{name:'شمارهٔ نامهٔ ورودی',exact:true}).fill('09/2002');
        const organization=a.getByRole('combobox',{name:'سازمان'});
        await organization.fill('نمونه');await a.getByRole('option',{name:'سازمان نمونه'}).click();
        await a.getByRole('searchbox',{name:'جست‌وجوی نامه'}).press('Enter');
        await expect(a.getByRole('radio')).toHaveCount(2);
        const sent=await page.evaluate(()=>calls.filter(call=>call.action==='letter_browse'&&call.name==='one').at(-1).input);
        assert.equal(sent.organization_id,'5');assert.equal(sent.inbound_number,'09/2002');
        assert.equal(await page.evaluate(()=>hostSubmissions),0);
        assert.ok(await page.evaluate(()=>[...new FormData(document.querySelector('form')).keys()].every(key=>key.startsWith('ec-letter-choice-'))));
        await a.getByRole('searchbox',{name:'جست‌وجوی نامه'}).fill('slow');await a.getByRole('button',{name:'جست‌وجو',exact:true}).click();
        await page.waitForFunction(()=>typeof releaseSlow==='function');
        await a.getByRole('searchbox',{name:'جست‌وجوی نامه'}).fill('fast');await a.getByRole('button',{name:'جست‌وجو',exact:true}).click();
        await expect(a.getByRole('radio',{name:/one first/})).toBeVisible();await page.evaluate(()=>releaseSlow());
        await expect(a.getByText('Stale',{exact:true})).toHaveCount(0);
        await organization.fill('fail');await expect(a.locator('.ec-picker small[role=status]')).not.toBeEmpty();
        await page.evaluate(()=>pickers.one.destroy());await expect(a.locator('.ec-letter-workspace')).toHaveCount(0);
        await expect(b.getByRole('radio',{name:/two second/})).toBeChecked();
        await page.evaluate(()=>pickers.two.clearSelection());assert.equal(await page.evaluate(()=>pickers.two.getSelection()),null);
        assert.deepEqual(errors,[]);
        console.log('Independent correspondence browser: no contracts assets, two instances, organization/inbound search, Enter, stale responses, clear and destroy passed.');
    }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exit(1);});
