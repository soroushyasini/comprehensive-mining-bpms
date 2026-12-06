(function (global,$) {
    'use strict';
    let letterFieldSequence=0;
    function letterSuggest(labelText,fetchRows,caption,onChoose,previewText,formatError) {
        const id='ec-letter-field-'+(++letterFieldSequence);
        const input=$('<input type="search">').attr({id,autocomplete:'off',maxlength:100,role:'combobox',
            'aria-autocomplete':'list','aria-expanded':'false','aria-controls':id+'-list'});
        const list=$('<div class="ec-suggestions">').attr({id:id+'-list',role:'listbox','aria-label':labelText}).prop('hidden',true);
        const hint=$('<p class="ec-letter-hint" role="status">');
        const preview=$('<p class="ec-letter-preview" dir="auto">').prop('hidden',true);
        const host=$('<div class="ec-letter-field">').append($('<label>').attr('for',id).text(labelText),input,list,hint,preview);
        let revision=0,timer,rows=[],active=-1;
        function close() {
            revision++;
            clearTimeout(timer);
            list.prop('hidden',true);
            input.attr('aria-expanded','false').removeAttr('aria-activedescendant');
            hint.empty();
            preview.empty().prop('hidden',true);
            active=-1;
        }
        function showPreview(text) { preview.text(text||''); }
        function choose(row) {
            input.val(caption(row));
            close();
            onChoose(row);
        }
        function search() {
            close();
            const version=revision;
            timer=setTimeout(async()=>{
                try {
                    const result=await fetchRows(input.val().trim());
                    if(version!==revision)return;
                    rows=result;
                    list.empty();
                    rows.forEach((row,i)=>{
                        const title=caption(row),detail=previewText ? previewText(row) : '';
                        const item=$('<div>').attr({id:id+'-option-'+i,role:'option','aria-selected':'false'})
                            .append($('<bdi dir="auto">').text(title));
                        if(detail)item.attr('aria-label',title+' · '+detail)
                            .append($('<small class="ec-letter-touch-preview" dir="auto">').text(detail));
                        list.append(item.on('mousedown',e=>e.preventDefault()).on('click',()=>choose(row))
                            .on('mouseenter',()=>showPreview(detail)));
                    });
                    list.prop('hidden',!rows.length);
                    preview.prop('hidden',!previewText||!rows.length);
                    input.attr('aria-expanded',String(!!rows.length));
                    if(!rows.length)hint.text('موردی پیدا نشد.');
                } catch(err) {
                    if(version===revision)hint.text(formatError(err));
                }
            },160);
        }
        list.on('mouseleave',()=>showPreview(active>=0&&previewText ? previewText(rows[active]) : ''));
        input.on('focus',search).on('blur',close).on('input',()=>{
            onChoose(null);
            search();
        }).on('keydown',e=>{
            if (e.key==='Escape'&&!list.prop('hidden')) {
                e.preventDefault();
                e.stopPropagation();
                close();
            }
            if (e.key==='Enter'&&!list.prop('hidden')) {
                e.preventDefault();
                if (active>=0)choose(rows[active]);
            }
            if (!['ArrowDown','ArrowUp'].includes(e.key)||list.prop('hidden'))return;
            e.preventDefault();
            active=active<0 ? (e.key==='ArrowDown'?0:rows.length-1)
                : (active+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length;
            const option=list.children().attr('aria-selected','false').eq(active).attr('aria-selected','true')[0];
            input.attr('aria-activedescendant',option.id);
            option.scrollIntoView({block:'nearest'});
            showPreview(previewText ? previewText(rows[active]) : '');
        });
        return {host,input,close,reset(){input.val('');close();}};
    }

    function create(fetchRows, select, formatError) {
        let registry=null, disabled=false;
        const number=letterSuggest('شمارهٔ نامه',term=>fetchRows('letter_search',{registry_id:registry.id,term}),
            row=>row.registry_number,row=>select(row ? {...row,registry_name:registry.name} : null),row=>row.subject,formatError);
        number.input.prop('disabled',true).attr({placeholder:'ابتدا دبیرخانه را انتخاب کنید',dir:'auto'});
        const offices=letterSuggest('دبیرخانه',term=>fetchRows('letter_registries',{term}),row=>row.name,row=>{
            registry=row;
            number.reset();
            select(null);
            number.input.prop('disabled',disabled||!row).attr('placeholder',row?'بخشی از شماره را وارد کنید':'ابتدا دبیرخانه را انتخاب کنید');
            if(row&&!disabled)number.input.trigger('focus');
        },null,formatError);
        const host=$('<div class="ec-letter-picker">').append(offices.host,number.host);
        return {
            host,
            reset() {
                registry=null;
                offices.reset();
                number.reset();
                number.input.prop('disabled',true).attr('placeholder','ابتدا دبیرخانه را انتخاب کنید');
            },
            resetNumber() { number.reset(); },
            close() { offices.close();number.close(); },
            setDisabled(value) {
                disabled=value;
                offices.input.prop('disabled',disabled);
                number.input.prop('disabled',disabled||!registry);
                if(disabled)this.close();
            }
        };
    }

    global.EmcoreCorrespondencePicker={create};
}(window,window.jQuery));
