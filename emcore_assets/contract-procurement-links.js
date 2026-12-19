(function () {
    'use strict';
    const labels={contract:'قرارداد',procurement:'مناقصه'};
    const plurals={contract:'قراردادها',procurement:'مناقصات'};
    const states={registered:'ثبت اولیه',interested:'علاقه‌مند',documents_submitted:'ارسال مدارک',won:'برنده',lost:'شکست',not_interested:'عدم تمایل',withdrawn:'انصراف',unknown:'نامشخص',draft:'پیش‌نویس',awaiting_signature:'در انتظار امضا',active:'فعال',suspended:'تعلیق‌شده',terminated:'خاتمه‌یافته',closed:'بسته‌شده'};
    const fa=value=>String(value??'').replace(/[0-9]/g,d=>'۰۱۲۳۴۵۶۷۸۹'[d]);
    const el=(tag,css,text)=>{const node=document.createElement(tag);if(css)node.className=css;if(text!==undefined)node.textContent=text;return node;};
    function button(text,action,css='') {
        const node=el('button','ec-cp-button '+css,text);node.type='button';node.addEventListener('click',action);return node;
    }
    function metadata(row,kind) {
        const meta=el('div','ec-cp-meta');
        if(row.status&&(kind==='procurement'||row.status!=='unknown'))meta.append(el('span','ec-cp-badge '+(['won','active'].includes(row.status)?'ec-cp-positive':['lost','terminated'].includes(row.status)?'ec-cp-negative':'ec-cp-neutral'),states[row.status]||row.status));
        if(row.number){const number=el('bdi','',fa(row.number));number.dir='auto';meta.append(number);}
        if(row.company)meta.append(el('span',kind==='contract'?'ec-cp-badge ec-cp-positive ec-cp-company':'',row.company));
        if(row.organization)meta.append(el('span','',row.organization));
        if(row.date)meta.append(el('bdi','',fa(row.date)));
        return meta;
    }
    // ProcessMaker menu URLs are installation-specific. Learn only actual same-origin menu URLs.
    function menuUrl(raw) {
        try {
            const url=new URL(raw,location.href),menu=url.searchParams.get('MENU_UID');
            if(url.origin!==location.origin||!(/\/menu_open_case\/?$/.test(url.pathname))||!menu)return null;
            url.search=new URLSearchParams({MENU_UID:menu}).toString();url.hash='';return url.href;
        }
        catch (_) { return null; }
    }
    function rememberPanel(kind) {
        try {const url=menuUrl(window.top.location.href);if(url)localStorage.setItem('emcore.cp.menu.'+kind,url);}catch (_){}
    }
    function takePending(kind) {
        try {
            const key='emcore.cp.pending.'+kind,raw=sessionStorage.getItem(key);
            if(!raw)return null;
            const pending=JSON.parse(raw);sessionStorage.removeItem(key);
            if(Date.now()-pending.at<120000 && /^\d+$/.test(pending.id))return pending.id;
        }catch (_){}
        return null;
    }
    function openInModule(kind,id) {
        try {
            const url=menuUrl(localStorage.getItem('emcore.cp.menu.'+kind));
            if(!url)return false;
            sessionStorage.setItem('emcore.cp.pending.'+kind,JSON.stringify({id:String(id),at:Date.now()}));
            window.top.location.href=url;return true;
        }catch (_) {return false;}
    }
    function dialog(title,context) {
        const node=el('dialog','ec-cp-dialog');node.dir='rtl';node.setAttribute('aria-label',title);
        const head=el('header','ec-cp-dialog-head'),name=el('div');
        name.append(el('h2','',title),el('p','ec-cp-context',context));
        const close=button('بستن',()=>node.close());head.append(name,close);
        const body=el('div','ec-cp-dialog-body'),foot=el('footer','ec-cp-dialog-foot');
        node.append(head,body,foot);document.body.append(node);
        node.addEventListener('keydown',event=>event.stopPropagation());
        node.addEventListener('close',()=>node.remove());
        node.showModal();return {node,body,foot,close};
    }
    function mount(host,options) {
        const target=options.kind==='contract'?'procurement':'contract',single=labels[target],plural=plurals[target];
        const caption=target==='contract'?'قراردادهای مرتبط':'مناقصات مرتبط';
        const title=el('h3','',caption),list=el('ul','ec-cp-list'),notice=el('p','ec-cp-notice');notice.setAttribute('role','status');
        const header=el('div','ec-cp-head');header.append(title);
        const request=(action,data={})=>options.request(action,data);
        const error=err=>options.errorText(err);
        let offset=0,loadGeneration=0;
        if(options.canEdit)header.append(button('+ پیوند '+single,openPicker,'ec-cp-soft'));
        host.classList.add('ec-cp-section');host.replaceChildren(header,notice,list);
        function preview(row) {
            const view=dialog('مشاهدهٔ '+single,row.title);
            view.body.append(metadata(row,target));
            const details=el('dl','ec-cp-detail');
            const fields=target==='contract'?{contract_type:'نوع قرارداد',deadline:'تاریخ پایان',unit_name:'واحد مسئول'}:{deadline:'مهلت پاسخ',unit_name:'واحد مربوطه',source_name:'اخذ شده از'};
            for(const [key,caption] of Object.entries(fields)){
                const pair=el('div');pair.append(el('dt','',caption),el('dd','',row[key]?fa(row[key]):'ثبت نشده'));details.append(pair);
            }
            view.body.append(details);
            try {
                if(menuUrl(localStorage.getItem('emcore.cp.menu.'+target)))view.foot.append(button('باز کردن پرونده در ماژول '+plural,()=>{
                    if(!openInModule(target,row.id))view.body.append(el('p','ec-cp-error','بازکردن ماژول ممکن نشد. از منوی سامانه وارد شوید.'));
                },'ec-cp-primary'));
            }catch (_){}
            view.foot.append(button('بستن',()=>view.node.close()));
        }
        async function reload() {
            const generation=++loadGeneration;
            list.setAttribute('aria-busy','true');notice.textContent='در حال دریافت…';
            try {
                const result=await request('linked_list',{offset});
                if(!host.isConnected || generation!==loadGeneration)return;
                if(offset>0&&!result.rows.length){offset=Math.max(0,offset-25);return reload();}
                notice.textContent='';list.replaceChildren();
                title.textContent=caption+(offset===0&&!result.more?' ('+fa(result.rows.length)+')':'');
                if(!result.rows.length)list.append(el('li','ec-cp-empty','هنوز '+single+' مرتبطی ثبت نشده است.'));
                for(const row of result.rows){
                    const li=el('li','ec-cp-related'),info=el('div','ec-cp-record');
                    info.append(button(row.title,()=>preview(row),'ec-cp-link'),metadata(row,target));li.append(info);
                    if(options.canEdit)li.append(button('برداشتن پیوند',async event=>{
                        if(!confirm('پیوند با «'+row.title+'» برداشته شود؟'))return;
                        const control=event.currentTarget;control.disabled=true;
                        try {await request('link_remove',{target_ids:[String(row.id)],request_id:options.requestId()});await reload();notice.textContent='پیوند برداشته شد.';header.querySelector('button')?.focus();}
                        catch(err){notice.textContent=error(err);control.disabled=false;}
                    },'ec-cp-remove'));
                    list.append(li);
                }
                if(offset||result.more)list.append(pager(offset,result.more,next=>{offset=next;reload();}));
            }catch(err){if(generation===loadGeneration){notice.textContent=error(err);const retry=el('li');retry.append(button('تلاش دوباره',reload));list.replaceChildren(retry);}}
            finally{if(generation===loadGeneration)list.removeAttribute('aria-busy');}
        }
        function pager(position,more,go) {
            const nav=el('li','ec-cp-pager');
            if(position)nav.append(button('صفحهٔ قبل',()=>go(position-25)));
            nav.append(el('span','', 'صفحهٔ '+fa(position/25+1)));
            if(more)nav.append(button('صفحهٔ بعد',()=>go(position+25)));
            return nav;
        }
        function openPicker() {
            const view=dialog('پیوند '+single,options.title);
            view.node.classList.add('ec-cp-picker-dialog');
            const search=el('input','ec-cp-search');search.type='search';search.maxLength=150;search.placeholder=target==='contract'?'عنوان، شماره، شرکت یا طرف مقابل':'عنوان، شماره، مناقصه‌گزار یا سازمان';search.setAttribute('aria-label','جست‌وجوی '+plural);
            const results=el('ul','ec-cp-list ec-cp-choices'),count=el('p','ec-cp-notice'),feedback=el('p','ec-cp-error');count.setAttribute('role','status');feedback.setAttribute('role','alert');
            const selection=el('p','ec-cp-selection');selection.setAttribute('role','status');
            const selected=new Map();let start=0,sequence=0,timer,busy=false,receipt=null;
            const save=button('ثبت پیوند',async()=>{
                busy=true;feedback.textContent='';update();view.close.disabled=true;cancel.disabled=true;
                try {
                    const ids=[...selected.keys()];receipt=receipt||options.requestId();
                    await request('link_add',{target_ids:ids,request_id:receipt});view.node.close();offset=0;await reload();notice.textContent='پیوند ثبت شد.';
                }catch(err){feedback.textContent=error(err);}
                finally{busy=false;view.close.disabled=false;cancel.disabled=false;update();}
            },'ec-cp-primary');
            const cancel=button('انصراف',()=>view.node.close());
            function update(){selection.textContent=fa(selected.size)+' انتخاب'+(selected.size?' · '+[...selected.values()].map(row=>row.title).join('، '):'');save.disabled=busy||!selected.size;results.querySelectorAll('input').forEach(input=>input.disabled=busy||input.dataset.linked==='1');search.disabled=busy;}
            async function searchRows(){
                const generation=++sequence;count.textContent='در حال جست‌وجو…';results.replaceChildren();
                try {
                    const result=await request('link_candidates',{search:search.value,offset:start});
                    if(generation!==sequence||!view.node.open)return;
                    count.textContent=result.rows.length?'نتایج '+fa(start+1)+' تا '+fa(start+result.rows.length):'پرونده‌ای پیدا نشد.';
                    for(const row of result.rows){
                        const li=el('li'),label=el('label','ec-cp-choice'),input=el('input');input.type='checkbox';input.value=String(row.id);input.dataset.linked=Number(row.linked)?'1':'0';input.checked=Number(row.linked)||selected.has(input.value);
                        input.addEventListener('change',()=>{if(input.checked){if(selected.size>=100){input.checked=false;feedback.textContent='حداکثر ۱۰۰ پرونده را انتخاب کنید.';return;}selected.set(input.value,row);}else selected.delete(input.value);receipt=null;feedback.textContent='';update();});
                        const info=el('span','ec-cp-record');info.append(el('strong','',row.title),metadata(row,target));label.append(input,info);
                        if(Number(row.linked))label.append(el('span','ec-cp-badge ec-cp-positive','پیوند دارد'));li.append(label);results.append(li);
                    }
                    if(start||result.more)results.append(pager(start,result.more,next=>{start=next;searchRows();}));
                    update();
                }catch(err){if(generation===sequence){count.textContent=error(err);const retry=el('li');retry.append(button('تلاش دوباره',searchRows));results.append(retry);}}
            }
            view.body.append(search,count,results,feedback);view.foot.append(selection,save,cancel);
            search.addEventListener('input',()=>{start=0;sequence++;clearTimeout(timer);timer=setTimeout(searchRows,220);});
            view.node.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
            view.node.addEventListener('close',()=>{clearTimeout(timer);sequence++;});
            update();searchRows();search.focus();
        }
        reload();
    }
    window.EmcoreContractProcurementLinks={mount,rememberPanel,takePending};
}());
