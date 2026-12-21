(function ($, UI) {
    'use strict';
    const root = $('[data-emcore-royalties]').last();
    if (!root.length || !UI || root.data('royaltiesMounted')) return;
    root.data('royaltiesMounted', true);

    const endpoint = '/emcore_api/emcore_royalties.php';
    const message = root.find('.ry-message');
    const retry = root.find('.ry-retry');
    const caseView = root.find('.ry-case');
    const tabs = root.find('[data-ry-tab]');
    const panels = root.find('[data-ry-panel]');
    let mines = [], permissions = {}, picker, selected = null, generation = 0, token = '', today = '';
    let retryAction = loadLookups;
    const paymentPanel = panels.filter('[data-ry-panel="payment"]');
    const paymentList = paymentPanel.find('.ry-payment-list');
    const paymentEditor = paymentPanel.find('.ry-payment-editor');
    const paymentStatus = paymentPanel.find('.ry-payment-status');
    const paymentActions = paymentPanel.find('.ry-payment-actions');
    let activeTab = 'assessment', paymentRevision = 0, paymentDraft = null, paymentSaving = false;
    const assessments = window.EmcoreRoyaltyAssessments
        ? window.EmcoreRoyaltyAssessments.create({
            panel: panels.filter('[data-ry-panel="assessment"]'),
            api, permissions: () => permissions, mineId: () => selected && selected.mine_id,
            today: () => today, setPickerDisabled: value => picker.setDisabled(value),
            button, letterSummary
        }) : null;
    if (!assessments) panels.filter('[data-ry-panel="assessment"]').find('.ry-assessment-status')
        .text('فایل محاسبه‌نامه‌ها بارگذاری نشده است. پنل را به‌روز کنید.').prop('hidden', false);
    const cadastre = window.EmcoreRoyaltyCadastre
        ? window.EmcoreRoyaltyCadastre.create({
            panel: panels.filter('[data-ry-panel="cadastre"]'), endpoint,
            api, permissions: () => permissions, mineId: () => selected && selected.mine_id,
            today: () => today, setPickerDisabled: value => picker.setDisabled(value),
            button
        }) : null;
    if (!cadastre) panels.filter('[data-ry-panel="cadastre"]').find('.ry-cadastre-status')
        .text('فایل ثبت اعلام‌های کاداستر بارگذاری نشده است. پنل را به‌روز کنید.').prop('hidden', false);

    function api(action, payload = {}, file = null) {
        const data = Object.assign({}, payload, {action});
        const options = {
            url: endpoint,
            method: 'POST',
            dataType: 'json',
            headers: token ? {'X-CSRF-Token': token} : {},
            data
        };
        if (file) {
            const form = new FormData();
            Object.keys(data).forEach(key => form.append(key, data[key]));
            form.append('file', file);
            options.data = form;
            options.processData = false;
            options.contentType = false;
        }
        return $.ajax(options);
    }

    function normalize(value) {
        return UI.latinDigits(value).toLowerCase()
            .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
            .replace(/[\u200c\s]+/g, ' ').trim();
    }

    function mineLabel(mine) {
        const parts = [mine.mine_name];
        if (mine.alias_name && mine.alias_name !== mine.mine_name) parts.push(mine.alias_name);
        parts.push(mine.cadastre_code ? 'کاداستر ' + mine.cadastre_code : 'شناسه ' + mine.id);
        return parts.join(' — ');
    }

    function showMessage(text, error = false, onRetry = null) {
        message.text(text).prop('hidden', !text).toggleClass('error', error);
        retry.prop('hidden', !onRetry);
        retryAction = onRetry;
    }

    function activateTab(key, focus = false) {
        if (key !== activeTab && !leaveActiveTab()) return false;
        const changed = key !== activeTab;
        activeTab = key;
        tabs.each(function () {
            const active = this.dataset.ryTab === key;
            $(this).attr({'aria-selected': String(active), tabindex: active ? 0 : -1});
            if (active && focus) this.focus();
        });
        panels.each(function () { this.hidden = this.dataset.ryPanel !== key; });
        if (changed && key === 'payment') loadPayments();
        if (changed && key === 'assessment' && assessments) assessments.load();
        if (changed && key === 'cadastre' && cadastre) cadastre.load();
        return true;
    }

    function chooseMine(items) {
        if (!leaveActiveTab()) {
            picker.set(selected ? [selected] : []);
            return;
        }
        selected = items.length ? items[0] : null;
        const requestGeneration = ++generation;
        caseView.prop('hidden', true);
        if (!selected) {
            showMessage('');
            return;
        }
        const mineId = selected.mine_id;
        showMessage('در حال دریافت پروندهٔ معدن…');
        api('get_mine', {mine_id: mineId}).done(response => {
            if (requestGeneration !== generation) return;
            const mine = response.data;
            if (!mine || String(mine.id) !== String(mineId)) {
                showMessage('پاسخ پروندهٔ معدن معتبر نیست.', true, () => chooseMine([selected]));
                return;
            }
            root.find('.ry-mine-name').text(mine.mine_name);
            root.find('.ry-cadastre').text(mine.cadastre_code || 'ثبت نشده');
            root.find('.ry-alias').text(mine.alias_name || '');
            root.find('.ry-alias-line').prop('hidden', !mine.alias_name);
            root.find('.ry-readonly').prop('hidden',
                Boolean(Number(permissions.can_create) || Number(permissions.can_update) || Number(permissions.can_delete)));
            const alreadyAssessment = activeTab === 'assessment';
            activateTab('assessment');
            showMessage('');
            caseView.prop('hidden', false);
            if (alreadyAssessment && assessments) assessments.load();
        }).fail(xhr => {
            if (requestGeneration !== generation) return;
            showMessage(UI.errorText(xhr), true, () => chooseMine([selected]));
        });
    }

    function loadLookups() {
        generation++;
        selected = null;
        caseView.prop('hidden', true);
        if (picker) {
            picker.destroy();
            picker = null;
        }
        showMessage('در حال دریافت فهرست معادن…');
        api('lookups').done(response => {
            mines = response.data.mines;
            permissions = response.permissions || {};
            token = response.csrf_token || '';
            today = response.today || '';
            picker = new UI.ParticipantPicker(root.find('.ry-picker'), {
                label: 'جست‌وجوی معدن',
                allowExternal: false,
                multiple: false,
                closeOnSelect: true,
                search(term) {
                    const words = normalize(term).split(' ').filter(Boolean);
                    const items = mines.filter(mine => {
                        const searchable = normalize(mineLabel(mine));
                        return words.every(word => searchable.includes(word));
                    }).slice(0, 30).map(mine => ({
                        person_key: 'mine:' + mine.id,
                        mine_id: mine.id,
                        name_snapshot: mineLabel(mine)
                    }));
                    return $.Deferred().resolve({data: items}).promise();
                },
                onChange: chooseMine
            });
            showMessage(mines.length ? '' : 'معدن فعالی برای انتخاب وجود ندارد.');
        }).fail(xhr => showMessage(UI.errorText(xhr), true, loadLookups));
    }

    function paymentMessage(text, error = false) {
        paymentStatus.text(text).toggleClass('error', error).prop('hidden', !text);
    }

    function button(text, handler, css = '') {
        return $('<button type="button">').addClass('ec-btn ' + css).text(text).on('click', handler);
    }

    function paymentDirty() {
        return paymentDraft && (paymentDraft.description.val() !== paymentDraft.originalDescription ||
            Boolean(paymentDraft.browser && paymentDraft.browser.getSelection()));
    }

    function closePaymentEditor(force = false) {
        if (!paymentDraft) return true;
        if (!force && (paymentSaving || (paymentDirty() &&
            !window.confirm('تغییرات مکاتبه ذخیره نشده است. از فرم خارج می‌شوید؟')))) return false;
        const trigger = paymentDraft.trigger;
        if (paymentDraft.browser) paymentDraft.browser.destroy();
        paymentDraft = null;
        paymentEditor.empty().prop('hidden', true);
        paymentActions.prop('hidden', false);
        paymentList.prop('hidden', false);
        if (trigger && document.contains(trigger)) $(trigger).trigger('focus');
        return true;
    }

    function leavePayment() {
        if (paymentSaving || !closePaymentEditor()) return false;
        paymentRevision++;
        paymentList.empty();
        paymentMessage('');
        return true;
    }

    function leaveActiveTab() {
        if (activeTab === 'assessment' && assessments) return assessments.leave();
        if (activeTab === 'cadastre' && cadastre) return cadastre.leave();
        if (activeTab === 'payment') return leavePayment();
        return true;
    }

    function letterSummary(row) {
        const box = $('<div class="ry-payment-letter">');
        if (row.letter) {
            box.append($('<strong dir="auto">').text(row.letter.subject || 'بدون موضوع'),
                $('<small>').append($('<bdi dir="auto">').text(UI.persianDigits(row.letter.registry_number)),
                    ' · ', row.letter.registry_name));
        } else if (row.letter_status === 'none') {
            box.append($('<span>').text('نامه‌ای پیوند نخورده است'));
        } else {
            box.append($('<span class="ec-badge warning">').text(row.letter_status === 'restricted'
                ? 'نامه برای شما قابل مشاهده نیست' : 'دسترسی به مکاتبات برقرار نیست'));
        }
        return box;
    }

    function loadPayments() {
        if (!selected || activeTab !== 'payment') return;
        const revision = ++paymentRevision;
        const mineId = selected.mine_id;
        paymentList.empty();
        paymentPanel.find('.ry-payment-add').prop('hidden', !Number(permissions.can_create));
        paymentMessage('در حال دریافت مکاتبات پرداخت…');
        api('payment_list', {mine_id: mineId}).done(response => {
            if (revision !== paymentRevision) return;
            const data = response.data;
            paymentMessage(data.correspondence_available ? '' : 'اتصال به مکاتبات فعلاً در دسترس نیست. توضیحات ثبت‌شده قابل مشاهده‌اند.');
            if (!data.items.length) paymentList.append($('<p>').text('مکاتبه‌ای برای پرداخت این معدن ثبت نشده است.'));
            data.items.forEach(row => {
                const actions = $('<div class="ec-actions">');
                if (Number(permissions.can_update)) actions.append(button('ویرایش', function () { openPaymentEditor(row, this); }, 'ec-small'));
                if (Number(permissions.can_delete)) actions.append(button('حذف پیوند', function () { deletePayment(row); }, 'ec-small ec-danger'));
                paymentList.append($('<article class="ry-payment-row">').append(
                    $('<div class="ry-payment-row-head">').append(letterSummary(row), actions),
                    $('<p class="ry-payment-description">').text(row.description)));
            });
        }).fail(xhr => {
            if (revision === paymentRevision) paymentMessage(UI.errorText(xhr), true);
        });
    }

    function openPaymentEditor(row, trigger) {
        if (paymentSaving || paymentDraft || !selected) return;
        paymentRevision++;
        paymentMessage('');
        paymentList.prop('hidden', true);
        paymentActions.prop('hidden', true);
        const description = $('<textarea maxlength="5000" rows="4" required>').val(row ? row.description : '');
        const descriptionLabel = $('<label>').text('توضیح مکاتبه *').append(description);
        const summary = $('<div class="ec-letter-selection" role="status">');
        const browserHost = $('<div>');
        const error = $('<p class="ec-message error" role="alert" hidden>');
        const draft = {row, mineId: selected.mine_id, description, originalDescription: description.val(), browser: null, trigger};
        paymentDraft = draft;
        const save = button('ذخیره', () => savePayment(draft, error), 'ec-primary');
        function updateSelection(letter) {
            summary.empty();
            if (letter) window.EmcoreCorrespondenceBrowser.showSelection(summary, letter);
            else if (row) summary.append(letterSummary(row));
            else summary.text('یک نامه را از نتایج انتخاب کنید.');
            save.prop('disabled', !row && !letter);
        }
        function startBrowser() {
            if (draft.browser) return;
            if (!window.EmcoreCorrespondenceBrowser) {
                error.text('فایل مرورگر مشترک مکاتبات بارگذاری نشده است. پنل را به‌روز کنید.').prop('hidden', false);
                return;
            }
            draft.browser = window.EmcoreCorrespondenceBrowser.create({
                embedded: true,
                request(action, input) {
                    return api(action, Object.assign({}, input, {mine_id: draft.mineId}, row ? {id: row.id} : {}))
                        .then(response => response.data);
                },
                onSelect: updateSelection
            });
            browserHost.empty().append(draft.browser.host,
                button('بستن انتخاب‌گر نامه', () => {
                    draft.browser.destroy();
                    draft.browser = null;
                    browserHost.empty();
                    updateSelection(null);
                    browserHost.append(button(row ? 'تغییر نامه' : 'انتخاب نامه', startBrowser));
                }));
            draft.browser.start();
            draft.browser.focus();
        }
        updateSelection(null);
        paymentEditor.empty().append($('<h3>').text(row ? 'ویرایش مکاتبه پرداخت' : 'ثبت مکاتبه پرداخت'),
            summary, browserHost, descriptionLabel, error,
            $('<div class="ec-actions">').append(save, button('انصراف', () => closePaymentEditor())));
        paymentEditor.prop('hidden', false);
        if (row) {
            browserHost.append(button('تغییر نامه', startBrowser));
            description.trigger('focus');
        } else startBrowser();
    }

    function setPaymentSaving(saving) {
        paymentSaving = saving;
        picker.setDisabled(saving);
        paymentEditor.prop('inert', saving);
        paymentActions.prop('inert', saving);
        paymentList.prop('inert', saving);
    }

    function savePayment(draft, error) {
        if (paymentSaving || draft !== paymentDraft) return;
        const chosen = draft.browser && draft.browser.getSelection();
        const description = draft.description.val().trim();
        if (!description || (!draft.row && !chosen)) {
            error.text(!description ? 'توضیح مکاتبه را وارد کنید.' : 'نامه را از نتایج انتخاب کنید.').prop('hidden', false);
            if (!description) draft.description.trigger('focus');
            return;
        }
        error.prop('hidden', true);
        const payload = {mine_id: draft.mineId, description};
        if (draft.row) Object.assign(payload, {id: draft.row.id, lock_version: draft.row.lock_version});
        if (chosen) payload.letter_id = chosen.id;
        setPaymentSaving(true);
        api(draft.row ? 'payment_update' : 'payment_create', payload).done(() => {
            setPaymentSaving(false);
            closePaymentEditor(true);
            loadPayments();
        }).fail(xhr => {
            setPaymentSaving(false);
            error.text(UI.errorText(xhr)).prop('hidden', false);
        });
    }

    function deletePayment(row) {
        if (paymentSaving || paymentDraft || !window.confirm('پیوند این مکاتبه از پروندهٔ حقوق دولتی حذف شود؟')) return;
        setPaymentSaving(true);
        api('payment_delete', {mine_id: selected.mine_id, id: row.id, lock_version: row.lock_version}).done(() => {
            setPaymentSaving(false);
            loadPayments();
        }).fail(xhr => {
            setPaymentSaving(false);
            paymentMessage(UI.errorText(xhr), true);
        });
    }

    paymentPanel.find('.ry-payment-refresh').on('click', loadPayments);
    paymentPanel.find('.ry-payment-add').on('click', function () { openPaymentEditor(null, this); });
    window.addEventListener('beforeunload', event => {
        if (paymentSaving || paymentDirty() || (assessments && assessments.hasUnsavedChanges()) ||
            (cadastre && cadastre.hasUnsavedChanges())) {
            event.preventDefault();
            event.returnValue = '';
        }
    });

    // Each panel instance has independent accessible tab IDs.
    const prefix = 'ry-' + $('[data-emcore-royalties]').length + '-';
    tabs.each(function () {
        const key = this.dataset.ryTab;
        const tabId = prefix + key + '-tab';
        const panelId = prefix + key + '-panel';
        $(this).attr({id: tabId, 'aria-controls': panelId});
        panels.filter('[data-ry-panel="' + key + '"]').attr({id: panelId, 'aria-labelledby': tabId});
    });
    tabs.on('click', function () { activateTab(this.dataset.ryTab); });
    tabs.on('keydown', function (event) {
        const index = tabs.index(this);
        let next;
        if (event.key === 'ArrowLeft') next = (index + 1) % tabs.length;
        else if (event.key === 'ArrowRight') next = (index + tabs.length - 1) % tabs.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = tabs.length - 1;
        else return;
        event.preventDefault();
        activateTab(tabs[next].dataset.ryTab, true);
    });
    retry.on('click', () => { if (retryAction) retryAction(); });
    loadLookups();
})(jQuery, window.EmcoreUI);
