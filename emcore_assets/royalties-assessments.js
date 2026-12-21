(function (global, $, UI) {
    'use strict';
    const headerFields = [
        ['performance_year', 'سال عملکرد *', 'year'],
        ['period_start_fa', 'از تاریخ عملکرد (شمسی)', 'date'],
        ['period_end_fa', 'تا تاریخ عملکرد (شمسی)', 'date'],
        ['notice_number', 'شمارهٔ نامه ابلاغ', 'text'],
        ['notice_date_fa', 'تاریخ ابلاغ (شمسی)', 'date'],
        ['royalty_amount', 'حقوق دولتی قطعی سال (ریال) *', 'money'],
        ['prior_debt', 'مانده بدهی قبلی (ریال)', 'money'],
        ['announced_balance', 'مانده اعلامی نامه (ریال)', 'money']
    ];
    const detailFields = [
        ['mineral_name', 'ماده معدنی *', 'text'],
        ['mineral_type', 'نوع', 'text'],
        ['nominal_extraction', 'استخراج اسمی (تن)', 'quantity'],
        ['actual_extraction', 'استخراج واقعی (تن)', 'quantity'],
        ['considered_extraction', 'استخراج لحاظ‌شده (تن)', 'quantity'],
        ['over_extraction', 'اضافه‌برداشت (تن)', 'quantity'],
        ['over_extraction_damage', 'خسارت اضافه‌برداشت (ریال)', 'money'],
        ['actual_five_months', 'استخراج واقعی ۵ ماهه (تن)', 'quantity'],
        ['base_price', 'قیمت پایه مصوب (ریال)', 'money'],
        ['royalty_amount', 'حقوق دولتی ردیف (ریال)', 'money']
    ];
    let fieldSequence = 0;

    // DECIMAL values arrive as strings and never pass through JavaScript Number.
    function numberText(value) {
        if (value === null || value === undefined || value === '') return '—';
        const parts = String(value).split('.');
        const fraction = (parts[1] || '').replace(/0+$/, '');
        return UI.persianDigits(parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '٬') + (fraction ? '٫' + fraction : ''));
    }

    function plainText(value) {
        return value === null || value === undefined || value === '' ? '—' : UI.persianDigits(String(value));
    }

    function makeField([name, caption, kind], value, widgets, today) {
        const id = 'ry-assessment-field-' + (++fieldSequence);
        const input = $('<input type="text">').attr({id, 'data-field': name, autocomplete: 'off'}).val(value ?? '');
        const required = caption.endsWith('*');
        input.prop('required', required);
        if (kind === 'date') input.attr({maxlength: 10, inputmode: 'numeric', placeholder: '۱۴۰۵/۰۱/۰۱', dir: 'ltr'});
        if (kind === 'year') input.attr({maxlength: 4, inputmode: 'numeric', placeholder: '۱۴۰۴', dir: 'ltr'});
        if (kind === 'money' || kind === 'quantity') input.attr({maxlength: 100, inputmode: kind === 'money' ? 'numeric' : 'decimal', dir: 'ltr'});
        if (kind === 'text') input.attr('maxlength', name === 'notice_number' ? 100 : 150);
        const host = $('<div>').append(input);
        const field = $('<div>').append($('<label>').attr('for', id).text(caption), host);
        if (kind === 'date') widgets.push(new UI.DatePicker(input, {today}));
        return field;
    }

    function readFields(host) {
        const values = {};
        host.find('[data-field]').each(function () { values[this.dataset.field] = this.value.trim(); });
        return values;
    }

    function detailTable(rows) {
        const box = $('<details class="ry-assessment-detail-view">');
        box.append($('<summary>').text('جزئیات مواد معدنی (' + UI.persianDigits(rows.length) + ')'));
        if (!rows.length) return box.append($('<p>').text('جزئیات مواد معدنی ثبت نشده است.'));
        const table = $('<table class="ry-assessment-table">');
        const heading = $('<tr>');
        detailFields.forEach(([, caption]) => heading.append($('<th scope="col">').text(caption.replace(/ \*$/, ''))));
        table.append($('<thead>').append(heading));
        const body = $('<tbody>');
        rows.forEach(row => {
            const tr = $('<tr>');
            detailFields.forEach(([name, , kind]) => {
                tr.append($('<td>').text(kind === 'text' ? plainText(row[name]) : numberText(row[name])));
            });
            body.append(tr);
        });
        return box.append($('<div class="ry-assessment-table-scroll" role="region" aria-label="جدول جزئیات مواد معدنی" tabindex="0">')
            .append(table.append(body)));
    }

    function create(options) {
        const {panel, api, permissions, mineId, setPickerDisabled, button, letterSummary} = options;
        const list = panel.find('.ry-assessment-list');
        const editor = panel.find('.ry-assessment-editor');
        const status = panel.find('.ry-assessment-status');
        const actions = panel.find('.ry-assessment-actions');
        const add = panel.find('.ry-assessment-add');
        let revision = 0, draft = null, saving = false;

        function today() {
            const current = options.today();
            if (current) return UI.todayFromGregorian(current);
            return UI.todayFromGregorian(new Date().toISOString().slice(0, 10));
        }

        function message(text, error = false) {
            status.text(text).toggleClass('error', error).prop('hidden', !text);
        }

        function facts(row) {
            const values = [
                ['بازهٔ عملکرد', [row.period_start_fa, row.period_end_fa].map(plainText).join(' تا ')],
                ['شمارهٔ نامه ابلاغ', plainText(row.notice_number)],
                ['تاریخ ابلاغ', plainText(row.notice_date_fa)],
                ['حقوق دولتی قطعی سال (ریال)', numberText(row.royalty_amount)],
                ['مانده بدهی قبلی (ریال)', numberText(row.prior_debt)],
                ['مانده اعلامی نامه (ریال)', numberText(row.announced_balance)]
            ];
            return $('<dl class="ry-assessment-facts">').append(values.map(([caption, value]) =>
                $('<div>').append($('<dt>').text(caption), $('<dd>').text(value))));
        }

        function load() {
            const id = mineId();
            if (!id) return;
            const current = ++revision;
            list.empty();
            add.prop('hidden', !Number(permissions().can_create));
            message('در حال دریافت محاسبه‌نامه‌ها…');
            api('assessment_list', {mine_id: id}).done(response => {
                if (current !== revision) return;
                const data = response.data;
                message(data.correspondence_available ? '' : 'اتصال به مکاتبات فعلاً در دسترس نیست. اطلاعات محاسبه‌نامه قابل مشاهده است.');
                if (!data.items.length) list.append($('<p>').text('محاسبه‌نامه‌ای برای این معدن ثبت نشده است.'));
                data.items.forEach(row => {
                    const rowActions = $('<div class="ec-actions">');
                    if (Number(permissions().can_update)) rowActions.append(button('ویرایش', function () { open(row, this); }, 'ec-small'));
                    if (Number(permissions().can_delete)) rowActions.append(button('حذف محاسبه‌نامه', () => remove(row), 'ec-small ec-danger'));
                    list.append($('<article class="ry-assessment-row">').append(
                        $('<div class="ry-assessment-row-head">').append($('<h3>').text('سال عملکرد ' + UI.persianDigits(row.performance_year)), rowActions),
                        facts(row), letterSummary(row), detailTable(row.details)));
                });
            }).fail(xhr => {
                if (current === revision) message(UI.errorText(xhr), true);
            });
        }

        function getValues(current) {
            const result = readFields(current.fields);
            result.details = current.detailsHost.children('.ry-assessment-detail-edit').map(function () {
                return readFields($(this));
            }).get();
            return result;
        }

        function isDirty() {
            return draft && (JSON.stringify(getValues(draft)) !== draft.original ||
                draft.removeLetter || Boolean(draft.browser && draft.browser.getSelection()));
        }

        function close(force = false) {
            if (!draft) return true;
            if (!force && (saving || (isDirty() && !window.confirm('تغییرات محاسبه‌نامه ذخیره نشده است. از فرم خارج می‌شوید؟')))) return false;
            const trigger = draft.trigger;
            if (draft.browser) draft.browser.destroy();
            draft.widgets.forEach(widget => widget.destroy());
            draft = null;
            editor.empty().prop('hidden', true);
            actions.prop('hidden', false);
            list.prop('hidden', false);
            if (trigger && document.contains(trigger)) $(trigger).trigger('focus');
            return true;
        }

        function leave() {
            if (saving || !close()) return false;
            revision++;
            list.empty();
            message('');
            return true;
        }

        function open(row, trigger) {
            if (saving || draft || !mineId()) return;
            revision++;
            message('');
            actions.prop('hidden', true);
            list.prop('hidden', true);
            const widgets = [];
            const fields = $('<div class="ec-grid ry-assessment-fields">');
            headerFields.forEach(spec => fields.append(makeField(spec, row && row[spec[0]], widgets, today)));
            const detailsHost = $('<div class="ry-assessment-detail-rows">');
            const detailSummary = $('<summary>');
            const updateCount = () => {
                const count = detailsHost.children().length;
                detailSummary.text('جزئیات مواد معدنی (' + UI.persianDigits(count) + ')');
                addDetail.prop('disabled', count >= 100);
            };
            const addDetail = button('افزودن مادهٔ معدنی', () => appendDetail({}, true));
            function appendDetail(detail, focus = false) {
                if (detailsHost.children().length >= 100) return;
                const grid = $('<div class="ec-grid">');
                detailFields.forEach(spec => grid.append(makeField(spec, detail[spec[0]], widgets, today)));
                const item = $('<section class="ry-assessment-detail-edit">').append(
                    $('<div class="ry-assessment-row-head">').append($('<h3>').text('مادهٔ معدنی'),
                        button('حذف ردیف ماده', () => { item.remove(); updateCount(); addDetail.trigger('focus'); }, 'ec-small ec-danger')),
                    grid);
                detailsHost.append(item);
                updateCount();
                if (focus) item.find('input').first().trigger('focus');
            }
            const details = $('<details class="ry-assessment-detail-form">').append(detailSummary, detailsHost, addDetail)
                .prop('open', Boolean(row && row.details.length));
            (row ? row.details : []).forEach(detail => appendDetail(detail));
            updateCount();
            const letterHost = $('<div>');
            const summary = $('<div class="ec-letter-selection" role="status">');
            const letterControls = $('<div class="ec-actions">');
            const error = $('<p class="ec-message error" role="alert" hidden>');
            const current = {row, mineId: mineId(), fields, detailsHost, widgets, browser: null, removeLetter: false, trigger};
            draft = current;
            function showSelection(letter) {
                summary.empty();
                if (letter) {
                    current.removeLetter = false;
                    global.EmcoreCorrespondenceBrowser.showSelection(summary, letter);
                } else if (current.removeLetter) summary.text('پیوند نامه با ذخیرهٔ محاسبه‌نامه برداشته می‌شود.');
                else if (row) summary.append(letterSummary(row));
                else summary.text('نامه‌ای پیوند نخورده است (اختیاری).');
                removeLink.text(current.removeLetter ? 'لغو برداشتن پیوند' : 'برداشتن پیوند نامه');
            }
            function disposeBrowser() {
                if (current.browser) current.browser.destroy();
                current.browser = null;
                letterHost.empty();
                browse.text(row && row.letter_status !== 'none' ? 'تغییر نامه' : 'انتخاب نامه');
            }
            function startBrowser() {
                if (!global.EmcoreCorrespondenceBrowser) {
                    error.text('فایل مرورگر مشترک مکاتبات بارگذاری نشده است. پنل را به‌روز کنید.').prop('hidden', false);
                    return;
                }
                if (current.browser) {
                    disposeBrowser();
                    showSelection(null);
                    return;
                }
                current.browser = global.EmcoreCorrespondenceBrowser.create({
                    embedded: true,
                    request(action, input) {
                        return api(action, Object.assign({}, input, {mine_id: current.mineId, letter_scope: 'assessment'},
                            row ? {assessment_id: row.id} : {})).then(response => response.data);
                    },
                    onSelect: showSelection
                });
                letterHost.append(current.browser.host);
                browse.text('بستن انتخاب‌گر نامه');
                current.browser.start();
                current.browser.focus();
            }
            const browse = button(row && row.letter_status !== 'none' ? 'تغییر نامه' : 'انتخاب نامه', startBrowser);
            const removeLink = button('برداشتن پیوند نامه', () => {
                disposeBrowser();
                current.removeLetter = !current.removeLetter;
                showSelection(null);
            }, 'ec-danger').prop('hidden', !row || row.letter_status === 'none');
            letterControls.append(browse, removeLink);
            showSelection(null);
            editor.empty().append($('<h3>').text(row ? 'ویرایش محاسبه‌نامه قطعی' : 'ثبت محاسبه‌نامه قطعی'),
                fields, details, $('<h3>').text('مکاتبهٔ مرتبط (اختیاری)'), summary, letterControls, letterHost, error,
                $('<div class="ec-actions">').append(button('ذخیره', () => save(current, error), 'ec-primary'),
                    button('انصراف', () => close())));
            current.original = JSON.stringify(getValues(current));
            editor.prop('hidden', false);
            fields.find('input').first().trigger('focus');
        }

        function setSaving(value) {
            saving = value;
            setPickerDisabled(value);
            editor.prop('inert', value);
            actions.prop('inert', value);
            list.prop('inert', value);
        }

        function save(current, error) {
            if (saving || draft !== current) return;
            const values = getValues(current);
            const invalid = current.fields.find('input[required]').filter(function () { return !this.value.trim(); }).first();
            const invalidDetail = current.detailsHost.find('input[required]').filter(function () { return !this.value.trim(); }).first();
            if (invalid.length || invalidDetail.length) {
                if (invalidDetail.length) invalidDetail.closest('details').prop('open', true);
                (invalid.length ? invalid : invalidDetail).trigger('focus');
                error.text('سال عملکرد، حقوق دولتی سال و نام مواد معدنی افزوده‌شده الزامی‌اند.').prop('hidden', false);
                return;
            }
            error.prop('hidden', true);
            const payload = Object.assign({}, values, {mine_id: current.mineId, details: JSON.stringify(values.details)});
            if (current.row) Object.assign(payload, {id: current.row.id, lock_version: current.row.lock_version});
            const chosen = current.browser && current.browser.getSelection();
            if (chosen) payload.letter_id = chosen.id;
            else if (current.removeLetter) payload.letter_id = '';
            setSaving(true);
            api(current.row ? 'assessment_update' : 'assessment_create', payload).done(() => {
                setSaving(false);
                close(true);
                load();
            }).fail(xhr => {
                setSaving(false);
                error.text(UI.errorText(xhr)).prop('hidden', false);
            });
        }

        function remove(row) {
            if (saving || draft || !window.confirm('محاسبه‌نامهٔ سال ' + UI.persianDigits(row.performance_year) + ' حذف شود؟')) return;
            setSaving(true);
            api('assessment_delete', {mine_id: mineId(), id: row.id, lock_version: row.lock_version}).done(() => {
                setSaving(false);
                load();
            }).fail(xhr => {
                setSaving(false);
                message(UI.errorText(xhr), true);
            });
        }

        panel.find('.ry-assessment-refresh').on('click', load);
        add.on('click', function () { open(null, this); });
        return {load, leave, hasUnsavedChanges: () => saving || isDirty()};
    }
    global.EmcoreRoyaltyAssessments = {create};
})(window, window.jQuery, window.EmcoreUI);
