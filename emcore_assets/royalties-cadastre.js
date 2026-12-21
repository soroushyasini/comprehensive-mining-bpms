(function (global, $, UI) {
    'use strict';
    const Numbers = global.EmcoreRoyaltyNumbers;
    const months = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
        'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
    const noticeFields = [
        ['notice_number', 'شماره نامه ابلاغ', 'text'],
        ['notice_date_fa', 'تاریخ ابلاغ (شمسی)', 'date'],
        ['notified_royalty_amount', 'حقوق دولتی قطعی سال (ریال)', 'money'],
        ['extraction_damage', 'خسارت اضافه یا کسری برداشت (ریال)', 'money'],
        ['discount_amount', 'میزان تخفیف (ریال)', 'money']
    ];
    const balanceFields = [
        ['current_year_royalty', 'حقوق دولتی قطعی سال جاری (ریال)', 'money'],
        ['prior_years_debt', 'مجموع بدهی قطعی سال‌های گذشته (ریال)', 'money'],
        ['late_penalties', 'جرایم دیرکرد محاسبه‌شده (ریال)', 'money'],
        ['confirmed_payments', 'مجموع پرداخت‌های تأییدشده (ریال)', 'money']
    ];
    let sequence = 0;

    const numberText = Numbers.display;

    function period(row) {
        return months[Number(row.observation_month) - 1] + ' ' + UI.persianDigits(row.observation_year);
    }

    function readFields(host) {
        const result = {};
        host.find('[data-field]').each(function () {
            result[this.dataset.field] = this.hasAttribute('data-royalty-number') ? Numbers.value(this) : this.value.trim();
        });
        return result;
    }

    function makeField([name, caption, type], value, widgets, today) {
        const id = 'ry-cadastre-field-' + (++sequence);
        const input = type === 'month' ? $('<select>').append(months.map((month, index) =>
            $('<option>').val(index + 1).text(month))) : $('<input type="text">');
        input.attr({id, 'data-field': name, autocomplete: 'off'}).val(value ?? '');
        input.prop('required', caption.endsWith('*'));
        if (type === 'year') input.attr({maxlength: 4, dir: 'ltr', inputmode: 'numeric'});
        if (type === 'money') {
            input.attr({maxlength: 100, dir: 'ltr', inputmode: 'decimal'});
            Numbers.bind(input[0]);
        }
        if (type === 'text') input.attr('maxlength', 100);
        if (type === 'date') input.attr({maxlength: 10, dir: 'ltr', inputmode: 'numeric', placeholder: '۱۴۰۵/۰۱/۰۱'});
        const host = $('<div>').append(input);
        const field = $('<div>').append($('<label>').attr('for', id).text(caption), host);
        if (type === 'date') widgets.push(new UI.DatePicker(input, {today}));
        return field;
    }

    function detailFacts(specs, row) {
        return $('<dl class="ry-assessment-facts">').append(specs.map(([name, caption, type]) =>
            $('<div>').append($('<dt>').text(caption), $('<dd>').text(type === 'money' ? numberText(row[name]) :
                (row[name] === null || row[name] === '' ? '—' : UI.persianDigits(row[name]))))));
    }

    function create(options) {
        const {panel, endpoint, api, permissions, mineId, setPickerDisabled, button} = options;
        const list = panel.find('.ry-cadastre-list');
        const editor = panel.find('.ry-cadastre-editor');
        const status = panel.find('.ry-cadastre-status');
        const actions = panel.find('.ry-cadastre-actions');
        const add = panel.find('.ry-cadastre-add');
        let revision = 0, draft = null, saving = false, records = [], storageReady = false, maxBytes = null;
        const urls = new Set();

        function today() {
            return UI.todayFromGregorian(options.today() || new Date().toISOString().slice(0, 10));
        }

        function message(text, error = false) {
            status.text(text).toggleClass('error', error).prop('hidden', !text);
        }

        function objectUrl(blob) {
            const url = URL.createObjectURL(blob);
            urls.add(url);
            return url;
        }

        function revoke(url) {
            if (url && urls.delete(url)) URL.revokeObjectURL(url);
        }

        function revokeAll() {
            urls.forEach(url => URL.revokeObjectURL(url));
            urls.clear();
        }

        async function imageRequest(row, download) {
            const body = new URLSearchParams({action: download ? 'cadastre_download' : 'cadastre_image',
                mine_id: mineId(), id: row.id, lock_version: row.lock_version});
            const response = await fetch(endpoint, {method: 'POST', credentials: 'same-origin', body});
            if (!response.ok) {
                let error;
                try { error = (await response.json()).error; } catch (_) { /* non-JSON response */ }
                throw new Error(error || 'دریافت تصویر کاداستر ناموفق بود.');
            }
            if (!/^image\/(?:png|jpeg)(?:;|$)/i.test(response.headers.get('Content-Type') || '')) {
                throw new Error('پاسخ تصویر کاداستر معتبر نیست.');
            }
            return response.blob();
        }

        function showImage(row, host, trigger) {
            let request = 0, url = null, opened = false;
            function closePreview() {
                request++;
                opened = false;
                revoke(url);
                url = null;
                host.empty().prop('hidden', true);
                trigger.text('مشاهدهٔ تصویر');
            }
            trigger.on('click', async () => {
                if (opened) {
                    closePreview();
                    return;
                }
                const current = ++request;
                const epoch = revision;
                opened = true;
                host.empty().prop('hidden', false).text('در حال دریافت تصویر…');
                trigger.text('بستن تصویر');
                try {
                    const blob = await imageRequest(row, false);
                    if (current !== request || epoch !== revision || !document.contains(host[0])) return;
                    url = objectUrl(blob);
                    host.empty().append($('<img>').attr({src: url, alt: 'تصویر اعلان کاداستر ' + period(row)}));
                } catch (error) {
                    if (current !== request || epoch !== revision || !document.contains(host[0])) return;
                    host.empty().append($('<p class="ec-message error" role="alert">').text(error.message));
                }
            });
            return closePreview;
        }

        async function download(row, trigger) {
            const epoch = revision;
            trigger.prop('disabled', true);
            try {
                const blob = await imageRequest(row, true);
                if (epoch !== revision) return;
                const url = URL.createObjectURL(blob);
                const link = $('<a>').attr({href: url, download: row.original_filename}).appendTo(document.body);
                link[0].click();
                link.remove();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
            } catch (error) {
                if (epoch === revision) message(error.message, true);
            } finally { trigger.prop('disabled', false); }
        }

        function load(existingId = null) {
            const id = mineId();
            if (!id) return;
            const current = ++revision;
            revokeAll();
            list.empty();
            records = [];
            add.prop('hidden', !Number(permissions().can_create)).prop('disabled', true);
            message('در حال دریافت اعلام‌های کاداستر…');
            api('cadastre_list', {mine_id: id}).done(response => {
                if (current !== revision) return;
                records = response.data.items;
                storageReady = response.data.storage_ready;
                maxBytes = response.data.max_upload_bytes;
                add.prop('disabled', false);
                message(storageReady ? '' : 'مخزن خصوصی تصاویر در دسترس نیست. اطلاعات ثبت‌شده قابل مشاهده‌اند.');
                if (!records.length) list.append($('<p>').text('اعلام ماهانه‌ای برای این معدن ثبت نشده است.'));
                records.forEach(row => {
                    const rowActions = $('<div class="ec-actions">');
                    const preview = $('<div class="ry-cadastre-image" hidden>');
                    const viewButton = button('مشاهدهٔ تصویر', () => {}, 'ec-small');
                    showImage(row, preview, viewButton);
                    rowActions.append(viewButton, button('دانلود تصویر', function () { download(row, $(this)); }, 'ec-small'));
                    if (Number(permissions().can_update)) rowActions.append(button('ویرایش', function () { open(row, this); }, 'ec-small'));
                    if (Number(permissions().can_delete)) rowActions.append(button('حذف اعلام', () => remove(row), 'ec-small ec-danger'));
                    const details = $('<details class="ry-cadastre-details">').append($('<summary>').text('ارقام اعلامی کاداستر'),
                        $('<h3>').text('اطلاعات ابلاغ'), detailFacts(noticeFields, row),
                        $('<h3>').text('اطلاعات مانده و پرداخت‌ها'), detailFacts(balanceFields, row));
                    list.append($('<article class="ry-cadastre-row">').append(
                        $('<div class="ry-cadastre-row-head">').append($('<h3>').text(period(row)), rowActions),
                        $('<div class="ry-cadastre-balance">').append($('<span>').text('ماندهٔ بدهی قابل پرداخت (ریال)'),
                            $('<strong>').text(numberText(row.payable_balance))),
                        $('<p class="ry-cadastre-file">').append('تصویر کاداستر: ', $('<bdi dir="auto">').text(row.original_filename)),
                        preview, details));
                });
                if (existingId !== null) {
                    const row = records.find(item => item.id === String(existingId));
                    if (row && Number(permissions().can_update)) open(row, add[0]);
                    else message('اعلام ماه مورد نظر برای ویرایش در دسترس نیست.', true);
                }
            }).fail(xhr => {
                if (current === revision) message(UI.errorText(xhr), true);
            });
        }

        function dirty() {
            return draft && (JSON.stringify(readFields(draft.fields)) !== draft.original || Boolean(draft.file));
        }

        function close(force = false) {
            if (!draft) return true;
            if (!force && (saving || (dirty() && !window.confirm('تغییرات اعلام کاداستر ذخیره نشده است. از فرم خارج می‌شوید؟')))) return false;
            const trigger = draft.trigger;
            if (draft.closeStoredPreview) draft.closeStoredPreview();
            revoke(draft.localUrl);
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
            revokeAll();
            records = [];
            list.empty();
            message('');
            return true;
        }

        function open(row, trigger) {
            if (saving || draft || !mineId()) return;
            revision++;
            // Close all existing row previews before hiding the list.
            revokeAll();
            list.find('.ry-cadastre-image').empty().prop('hidden', true);
            message('');
            actions.prop('hidden', true);
            list.prop('hidden', true);
            const widgets = [];
            const currentDate = UI.parseDate(today());
            const fields = $('<div class="ry-cadastre-fields">');
            const required = $('<div class="ec-grid">');
            required.append(makeField(['observation_year', 'سال مشاهده *', 'year'], row ? row.observation_year : currentDate.jy, widgets, today),
                makeField(['observation_month', 'ماه مشاهده *', 'month'], row ? row.observation_month : currentDate.jm, widgets, today),
                makeField(['payable_balance', 'مانده بدهی قابل پرداخت (ریال) *', 'money'], row && row.payable_balance, widgets, today));
            const duplicate = $('<div class="ec-message warning" role="status" hidden>');
            const optional = $('<details class="ry-cadastre-details">').append($('<summary>').text('سایر ارقام کاداستر (اختیاری)'));
            const notices = $('<div class="ec-grid">');
            const balances = $('<div class="ec-grid">');
            noticeFields.forEach(spec => notices.append(makeField(spec, row && row[spec[0]], widgets, today)));
            balanceFields.forEach(spec => balances.append(makeField(spec, row && row[spec[0]], widgets, today)));
            optional.append($('<h3>').text('اطلاعات ابلاغ'), notices, $('<h3>').text('اطلاعات مانده و پرداخت‌ها'), balances);
            fields.append(required, duplicate, optional);
            const fileId = 'ry-cadastre-file-' + (++sequence);
            const input = $('<input type="file" accept=".jpg,.jpeg,.png,image/jpeg,image/png">').attr({id: fileId}).prop('required', !row);
            const fileStatus = $('<p class="ry-cadastre-file" role="status">');
            const localPreview = $('<div class="ry-cadastre-image" hidden>');
            const storedPreview = $('<div class="ry-cadastre-image" hidden>');
            const error = $('<p class="ec-message error" role="alert" hidden>');
            const current = {row, mineId: mineId(), fields, widgets, input, file: null, localUrl: null, trigger};
            draft = current;
            const clearFile = button('پاک کردن انتخاب تصویر', () => { input.val(''); updateFile(null); }, 'ec-small').prop('hidden', true);
            const storedView = row ? button('مشاهدهٔ تصویر', () => {}, 'ec-small') : null;
            if (row) current.closeStoredPreview = showImage(row, storedPreview, storedView);

            function updateFile(file) {
                revoke(current.localUrl);
                current.localUrl = null;
                current.file = file;
                localPreview.empty().prop('hidden', true);
                clearFile.prop('hidden', !file);
                if (file) {
                    if (current.closeStoredPreview) current.closeStoredPreview();
                    current.localUrl = objectUrl(file);
                    localPreview.prop('hidden', false).append($('<img>').attr({src: current.localUrl, alt: 'تصویر انتخاب‌شدهٔ کاداستر'}));
                    fileStatus.empty().append('تصویر انتخاب‌شده: ', $('<bdi dir="auto">').text(file.name));
                } else {
                    fileStatus.empty().append(row ? ['تصویر فعلی: ', $('<bdi dir="auto">').text(row.original_filename)] : 'تصویر هنوز انتخاب نشده است.');
                }
                if (storedView) storedView.prop('hidden', Boolean(file));
            }
            input.on('change', function () {
                error.prop('hidden', true);
                const file = this.files && this.files[0];
                if (file && (!/\.(?:jpg|jpeg|png)$/i.test(file.name) || (file.type && !/^image\/(?:png|jpeg)$/.test(file.type))
                    || (maxBytes && file.size > maxBytes) || file.size === 0)) {
                    input.val('');
                    updateFile(null);
                    error.text('یک تصویر معتبر JPEG یا PNG در اندازهٔ مجاز انتخاب کنید.').prop('hidden', false);
                } else updateFile(file || null);
            });
            updateFile(null);

            let duplicateId = null;
            function showDuplicate(existingId) {
                existingId = existingId ? String(existingId) : null;
                if (existingId === duplicateId) return;
                duplicateId = existingId;
                duplicate.empty().prop('hidden', !existingId);
                if (!existingId) return;
                duplicate.append($('<p>').text('اعلام این ماه قبلاً ثبت شده است.'));
                if (Number(permissions().can_update)) duplicate.append(button('ویرایش ماه موجود', () => {
                    if (close()) load(existingId);
                }));
            }
            function checkDuplicate() {
                const data = readFields(fields);
                const year = Number(UI.latinDigits(data.observation_year));
                const month = Number(UI.latinDigits(data.observation_month));
                const existing = records.find(item => Number(item.observation_year) === year &&
                    Number(item.observation_month) === month && (!row || item.id !== row.id));
                showDuplicate(existing ? existing.id : null);
            }
            fields.on('input change', '[data-field="observation_year"],[data-field="observation_month"]', checkDuplicate);
            current.showDuplicate = showDuplicate;
            const uploadLabel = row ? 'جایگزینی تصویر (اختیاری)' : 'تصویر کاداستر *';
            const upload = $('<div class="ry-cadastre-upload">').append($('<label>').attr('for', fileId).text(uploadLabel),
                input, $('<small>').text('JPEG یا PNG' + (maxBytes ? '، حداکثر ' + UI.fileSize(maxBytes) : '')),
                fileStatus, $('<div class="ec-actions">').append(storedView, clearFile), storedPreview, localPreview);
            optional.before(upload);
            editor.empty().append($('<h3>').text(row ? 'ویرایش اعلام کاداستر' : 'ثبت اعلام ماهانهٔ کاداستر'),
                fields, error, $('<div class="ec-actions">').append(
                    button('ذخیره', () => save(current, error), 'ec-primary'), button('انصراف', () => {
                        if (close()) load();
                    })));
            current.original = JSON.stringify(readFields(fields));
            editor.prop('hidden', false);
            required.find('input').first().trigger('focus');
            checkDuplicate();
        }

        function setSaving(value) {
            saving = value;
            setPickerDisabled(value);
            editor.prop('inert', value);
            actions.prop('inert', value);
            list.prop('inert', value);
        }

        function save(current, error) {
            if (saving || current !== draft) return;
            const values = readFields(current.fields);
            const missing = current.fields.find('[data-field][required]').filter(function () { return !this.value.trim(); }).first();
            if (missing.length || (!current.row && !current.file)) {
                error.text(missing.length ? 'سال، ماه و ماندهٔ بدهی قابل پرداخت الزامی‌اند.' : 'تصویر کاداستر را انتخاب کنید.').prop('hidden', false);
                (missing.length ? missing : current.input).trigger('focus');
                return;
            }
            error.prop('hidden', true);
            const payload = Object.assign({}, values, {mine_id: current.mineId});
            if (current.row) Object.assign(payload, {id: current.row.id, lock_version: current.row.lock_version});
            if (current.file) payload.replace_image = '1';
            setSaving(true);
            api(current.row ? 'cadastre_update' : 'cadastre_create', payload, current.file).done(() => {
                setSaving(false);
                close(true);
                load();
            }).fail(xhr => {
                setSaving(false);
                error.text(UI.errorText(xhr)).prop('hidden', false);
                const existingId = xhr.responseJSON && xhr.responseJSON.details && xhr.responseJSON.details.existing_id;
                if (existingId) current.showDuplicate(existingId);
            });
        }

        function remove(row) {
            if (saving || draft || !window.confirm('اعلام کاداستر ' + period(row) + ' حذف شود؟')) return;
            setSaving(true);
            api('cadastre_delete', {mine_id: mineId(), id: row.id, lock_version: row.lock_version}).done(() => {
                setSaving(false);
                load();
            }).fail(xhr => {
                setSaving(false);
                message(UI.errorText(xhr), true);
            });
        }

        panel.find('.ry-cadastre-refresh').on('click', () => load());
        add.on('click', function () { open(null, this); });
        return {load, leave, hasUnsavedChanges: () => saving || dirty()};
    }
    global.EmcoreRoyaltyCadastre = {create};
})(window, window.jQuery, window.EmcoreUI);
