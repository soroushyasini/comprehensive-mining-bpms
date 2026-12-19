(function (global,$,UI) {
    'use strict';
    let sequence=0;
    function defaultError(error) { return error?.responseJSON?.error||error?.message||'ارتباط با سامانه برقرار نشد.'; }
    function button(text,handler,css='') { return $('<button type="button">').addClass('ec-btn '+css).text(text).on('click',handler); }
    function bidi(text,direction='ltr') { return $('<bdi class="ec-letter-token">').attr('dir',direction).text(text||'—'); }
    function field([name,type='text',choices=[],required=false,caption]) {
        const input=type==='select'?$('<select>').append($('<option>').val('').text('همه'),choices.map(([key,label])=>$('<option>').val(key).text(label))):$('<input>').attr('type',type);
        input.attr('data-letter-filter',name).prop('required',required);
        return $('<label class="ec-letter-browser-field">').append($('<span>').text(caption),input);
    }
    function fieldGrid(specs) { return $('<div>').append(specs.map(field)); }
    function readForm(form) {
        const values={};form.find('[data-letter-filter]').each(function(){if(!this.disabled)values[this.dataset.letterFilter]=this.value;});return values;
    }
    function pager(target,offset,more,load) {
        if(!offset&&!more)return;
        target.append($('<nav class="ec-letter-pager" aria-label="صفحه‌بندی">').append(
            offset>0?button('صفحهٔ قبل',()=>load(Math.max(0,offset-25))):null,
            $('<span>').text('صفحهٔ '+UI.persianDigits(Math.floor(offset/25)+1)),
            more?button('صفحهٔ بعد',()=>load(offset+25)):null));
    }
    function letterOrganizationPicker(request) {
        const host=$('<div class="ec-letter-browser-field">').append($('<span>').text('سازمان'));
        const picker=new UI.ParticipantPicker(host,{
            label:'سازمان',allowExternal:false,multiple:false,
            search:term=>{
                const pending=$.Deferred();
                Promise.resolve().then(()=>request('letter_organizations',{term})).then(data=>{
                    pending.resolve({data:data.items.map(org=>({
                        person_key:'organization:'+org.id,organization_id:org.id,name_snapshot:org.name
                    }))});
                }).catch(error=>{pending.reject(error);});
                return pending.promise();
            }
        });
        return {host,picker};
    }
    function letterDisplayDate(date) {
        return /^\d{4}-\d{2}-\d{2}$/.test(date)&&date>'0000-00-00' ? UI.todayFromGregorian(date) : '';
    }
    function letterSearchResult(letter,select,radioName) {
        const types={import:'نامهٔ ورودی',export:'نامهٔ خروجی',internal:'نامهٔ داخلی'};
        const facts=[
            ['نوع نامه',types[letter.type]],['وضعیت',{'0':'جاری','1':'اتمام'}[letter.status]],
            ['برچسب',letter.tag],['تاریخ نامهٔ ورودی',letterDisplayDate(letter.inbound_date)]
        ];
        const radio=$('<input type="radio">').attr('name',radioName).val(letter.id).on('change',()=>select(letter))
            .on('keydown',event=>{
                if(event.key!=='Enter')return;
                event.preventDefault();
                event.stopPropagation();
                radio.prop('checked',true).trigger('change');
            });
        const compact=$('<span>').append($('<strong dir="auto">').text(letter.subject||'بدون موضوع'),
            $('<small>').append(bidi(UI.persianDigits(letter.registry_number),'auto'),' · ',
                [letterDisplayDate(letter.date),letter.registry_name,letter.organization].filter(Boolean).join(' · '),
                letter.inbound_number ? ' · ورودی ' : '',
                letter.inbound_number&&bidi(UI.persianDigits(letter.inbound_number),'auto')));
        const detailsList=$('<dl class="ec-letter-facts">');
        facts.filter(([,text])=>text).forEach(([key,text])=>detailsList.append($('<div>').append($('<dt>').text(key),$('<dd dir="auto">').text(text))));
        const details=detailsList.children().length ? $('<details class="ec-letter-details">').append(
            $('<summary>').attr('aria-label','جزئیات نامهٔ '+UI.persianDigits(letter.registry_number)+'، '+letter.registry_name).text('جزئیات'),
            detailsList) : null;
        return $('<li class="ec-letter-result">').append($('<label class="ec-letter-choice">').append(radio,compact),details);
    }
    function showLetterSelection(selection,letter) {
        $(selection).empty().append(letter ? [
            $('<strong dir="auto">').text(letter.subject||'بدون موضوع'),
            bidi(UI.persianDigits(letter.registry_number),'auto'),letter.registry_name ? ' · '+letter.registry_name : ''
        ] : 'یک نامه را از نتایج انتخاب کنید.');
    }
    function create(options) {
        const {request,onSelect=()=>{},embedded=false,formatError=defaultError}=options;
        if(typeof request!=='function')throw new Error('تابع دریافت نامه برای انتخاب‌گر تعریف نشده است.');
        let destroyed=false,selected=null,started=null;
        const radioName='ec-letter-choice-'+(++sequence);
        const select=letter=>{if(!destroyed){selected=letter;onSelect(letter);}};
        const organization=letterOrganizationPicker(request);
        const organizationInput=organization.host.find('input[type=search]');
        const registries=field(['registry_id','select',[],false,'دبیرخانه'],'');
        const registrySelect=registries.find('select');
        const registryError=$('<small role="alert" class="ec-letter-registry-error">');
        registries.append(registryError);
        registrySelect.find('option').first().text('همه');
        const type=field(['type','select',[['import','نامهٔ ورودی'],['export','نامهٔ خروجی'],['internal','نامهٔ داخلی']],false,'نوع نامه']);
        type.find('option').first().text('همه');
        const term=field(['term','search',[],false,'جست‌وجوی نامه']).find('input')
            .attr({placeholder:'شماره، موضوع یا سازمان',maxlength:150,dir:'auto'}).end();
        const queryInput=term.find('input');
        const advancedFields=fieldGrid([
            ['from_date','text',[],false,'از تاریخ ثبت'],['to_date','text',[],false,'تا تاریخ ثبت'],
            ['tag','text',[],false,'برچسب'],['status','select',[['0','جاری'],['1','اتمام']],false,'وضعیت'],
            ['inbound_from','text',[],false,'از تاریخ نامهٔ ورودی'],['inbound_to','text',[],false,'تا تاریخ نامهٔ ورودی']
        ]).addClass('ec-letter-advanced-fields');
        advancedFields.find('input[data-letter-filter$="_date"],input[data-letter-filter^="inbound_"]').attr({placeholder:'سال/ماه/روز',dir:'ltr',maxlength:10});
        advancedFields.find('input[data-letter-filter=tag]').attr('maxlength',100);
        advancedFields.find('option').first().text('همه');
        const advanced=$('<details class="ec-letter-advanced">').append($('<summary>').text('فیلترهای بیشتر'),advancedFields);
        const searchButton=button('جست‌وجو',()=>search(),'ec-primary');
        const clearFilters=button('پاک کردن فیلترها',()=>{
            searchForm.find('input,select').val('');
            organization.picker.set([]);
            queryInput.trigger('focus');
            return search();
        },'ec-letter-text-link');
        const searchForm=$('<div class="ec-letter-search" role="search" aria-label="جست‌وجوی نامه">').append(
            $('<div class="ec-letter-search-fields">').append(term,
                field(['inbound_number','search',[],false,'شمارهٔ نامهٔ ورودی']).find('input').attr({placeholder:'مثلاً ۰۹/۲۰۰۲',maxlength:100,dir:'auto'}).end(),
                organization.host),
            $('<div class="ec-letter-filter-bar">').append(
                $('<div class="ec-letter-secondary-fields">').append(type,registries),
                $('<div class="ec-letter-search-actions">').append(searchButton,advanced,clearFilters)));
        const results=$('<ul class="ec-letter-results" aria-label="نتایج جست‌وجوی نامه">');
        const statusLine=$('<p class="ec-letter-count" role="status">');
        const feedback=$('<p class="ec-letter-error" role="alert">');
        const pageControls=$('<div>');
        let revision=0, query={};
        async function search(offset=0,fromPager=false) {
            if(destroyed)return;
            const current=++revision;
            const submittedAdvanced=advanced.prop('open');
            select(null);
            results.empty();results.scrollTop(0);pageControls.empty();
            feedback.empty();
            if(!fromPager) {
                if(organizationInput.val().trim()) {
                    statusLine.empty();
                    organizationInput.attr('aria-invalid','true').trigger('focus');
                    feedback.text('سازمان را از پیشنهادها انتخاب کنید یا کادر سازمان را پاک کنید.');
                    return;
                }
                organizationInput.removeAttr('aria-invalid');
                query={...readForm(searchForm),organization_id:organization.picker.get()[0]?.organization_id};
            }
            statusLine.text('در حال جست‌وجو…');
            try {
                const data=await request('letter_browse',{...query,offset});
                if(destroyed||current!==revision)return;
                if(!fromPager&&submittedAdvanced) {
                    if(advancedFields[0].contains(document.activeElement))searchButton.trigger('focus');
                    advanced.prop('open',false);
                }
                const count=data.items.length;
                statusLine.text(!count ? 'نامه‌ای با این جست‌وجو پیدا نشد.' : offset||data.more ?
                    'نتایج '+UI.persianDigits(offset+1)+' تا '+UI.persianDigits(offset+count) :
                    UI.persianDigits(count)+' نامهٔ یافت‌شده');
                results.append(data.items.map(item=>letterSearchResult(item,select,radioName)));
                pager(pageControls,offset,data.more,nextOffset=>search(nextOffset,true));
                if(fromPager)(count ? results.find('input').first() : searchButton).trigger('focus');
            } catch(error) {
                if(!destroyed&&current===revision) {
                    statusLine.empty();
                    feedback.text(formatError(error));
                    pager(pageControls,offset,false,nextOffset=>search(nextOffset,true));
                    if(fromPager)searchButton.trigger('focus');
                }
            }
        }
        organizationInput.on('input',()=>organizationInput.removeAttr('aria-invalid'));
        searchForm.on('keydown','input',event=>{
            if(event.key!=='Enter'||event.isDefaultPrevented())return;
            event.preventDefault();
            event.stopPropagation();
            search();
        });
        const workspace=$('<div class="ec-letter-workspace">').toggleClass('ec-letter-embedded',embedded).append(searchForm,feedback,
            $('<div class="ec-letter-result-bar">').append(statusLine,pageControls),results);
        return {
            host:workspace,
            focus:()=>queryInput.trigger('focus'),
            clearSelection:()=>{results.find('input[type=radio]').prop('checked',false);select(null);},
            getSelection:()=>selected,
            start:()=>{
                if(destroyed)return Promise.resolve();
                if(!started)started=Promise.all([
                    Promise.resolve().then(()=>request('letter_registries',{})).then(data=>{
                        if(!destroyed)data.items.forEach(office=>registrySelect.append($('<option>').val(office.id).text(office.name)));
                    }).catch(error=>{if(!destroyed)registryError.text(formatError(error));}),
                    search()
                ]);
                return started;
            },
            destroy:()=>{
                if(destroyed)return;
                destroyed=true;revision++;selected=null;
                organization.picker.setDisabled(true);
                organization.picker.destroy();
                workspace.remove();
            }
        };
    }
    global.EmcoreCorrespondenceBrowser={create,showSelection:showLetterSelection};
}(window,window.jQuery,window.EmcoreUI));
