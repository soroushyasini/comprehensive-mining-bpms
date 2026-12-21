(function ($, UI) {
    'use strict';
    const root = $('[data-emcore-royalties]').last();
    if (!root.length || !UI || root.data('royaltiesMounted')) return;
    root.data('royaltiesMounted', true);

    const endpoint = '/emcore_api/emcore_royalties.php';
    const message = root.find('.ry-message');
    const retry = root.find('.ry-retry');
    const caseView = root.find('.ry-case');
    const listView = root.find('.ry-mine-card');
    const search = listView.find('.ry-search-input');
    const rows = listView.find('.ry-mine-rows');
    const back = root.find('.ry-back');
    const tabs = root.find('[data-ry-tab]');
    const panels = root.find('[data-ry-panel]');
    let mines = [], permissions = {}, selected = null, generation = 0, token = '', today = '', previousButton = null;
    let retryAction = loadLookups;
    const paymentPanel = panels.filter('[data-ry-panel="payment"]');
    const paymentList = paymentPanel.find('.ry-payment-list');
    const paymentEditor = paymentPanel.find('.ry-payment-editor');
    const paymentStatus = paymentPanel.find('.ry-payment-status');
    const paymentActions = paymentPanel.find('.ry-payment-actions');
    let activeTab = null, paymentRevision = 0, paymentDraft = null, paymentSaving = false;
    const assessments = window.EmcoreRoyaltyAssessments
        ? window.EmcoreRoyaltyAssessments.create({
            panel: panels.filter('[data-ry-panel="assessment"]'),
            api, permissions: () => permissions, mineId: () => selected && selected.mine_id,
            today: () => today, setPickerDisabled: setNavigationDisabled,
            button, letterSummary
        }) : null;
    if (!assessments) panels.filter('[data-ry-panel="assessment"]').find('.ry-assessment-status')
        .text('فایل محاسبه‌نامه‌ها بارگذاری نشده است. پنل را به‌روز کنید.').prop('hidden', false);
    const cadastre = window.EmcoreRoyaltyCadastre
        ? window.EmcoreRoyaltyCadastre.create({
            panel: panels.filter('[data-ry-panel="cadastre"]'), endpoint,
            api, permissions: () => permissions, mineId: () => selected && selected.mine_id,
            today: () => today, setPickerDisabled: setNavigationDisabled,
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

    function renderMines() {
        const words = normalize(search.val()).split(' ').filter(Boolean);
        const visible = mines.filter(mine => {
            const searchable = normalize([mine.mine_name, mine.alias_name, mine.cadastre_code].join(' '));
            return words.every(word => searchable.includes(word));
        });
        rows.empty();
        visible.forEach(mine => {
            const actions = $('<div class="ry-row-actions">').attr('aria-label', 'عملیات ' + mine.mine_name);
            tabs.each(function () {
                const key = this.dataset.ryTab;
                const label = $(this).text();
                actions.append(button(label, function () { chooseMine(mine, key, this); })
                    .attr('aria-label', label + ' ' + mine.mine_name));
            });
            rows.append($('<tr>').append(
                $('<th scope="row" class="ry-row-name">').text(mine.mine_name),
                $('<td class="ry-row-detail">').append($('<span class="ry-mobile-label" aria-hidden="true">').text('نام مستعار'), $('<span>').text(mine.alias_name || '—')),
                $('<td class="ry-row-detail">').append($('<span class="ry-mobile-label" aria-hidden="true">').text('کد کاداستر'), $('<bdi>').text(mine.cadastre_code || '—')),
                $('<td>').append(actions)));
        });
        listView.find('.ry-result-count').text(UI.persianDigits(String(visible.length)) + ' معدن').prop('hidden', false);
        listView.find('.ry-empty').prop('hidden', visible.length !== 0);
        listView.find('.ry-clear').prop('hidden', !search.val());
    }

    function setNavigationDisabled(disabled) {
        back.prop('disabled', disabled);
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

    function chooseMine(mine, key, trigger) {
        if (!leaveActiveTab()) return;
        activeTab = null;
        selected = null;
        previousButton = trigger;
        const requestGeneration = ++generation;
        caseView.prop('hidden', true);
        const mineId = mine.id;
        const retryMine = () => chooseMine(mine, key, trigger);
        showMessage('در حال دریافت پروندهٔ معدن…');
        api('get_mine', {mine_id: mineId}).done(response => {
            if (requestGeneration !== generation) return;
            const detail = response.data;
            if (!detail || String(detail.id) !== String(mineId)) {
                showMessage('پاسخ پروندهٔ معدن معتبر نیست.', true, retryMine);
                return;
            }
            selected = {mine_id: detail.id};
            root.find('.ry-mine-name').text(detail.mine_name);
            root.find('.ry-cadastre').text(detail.cadastre_code || 'ثبت نشده');
            root.find('.ry-alias').text(detail.alias_name || '');
            root.find('.ry-alias-line').prop('hidden', !detail.alias_name);
            root.find('.ry-readonly').prop('hidden',
                Boolean(Number(permissions.can_create) || Number(permissions.can_update) || Number(permissions.can_delete)));
            showMessage('');
            listView.prop('hidden', true);
            caseView.prop('hidden', false);
            activateTab(key, true);
        }).fail(xhr => {
            if (requestGeneration !== generation) return;
            showMessage(UI.errorText(xhr), true, retryMine);
        });
    }

    back.on('click', () => {
        if (!leaveActiveTab()) return;
        generation++;
        activeTab = null;
        selected = null;
        caseView.prop('hidden', true);
        listView.prop('hidden', false);
        if (previousButton && document.contains(previousButton)) previousButton.focus();
        else search.trigger('focus');
    });
    search.on('input', renderMines);
    listView.find('.ry-clear').on('click', () => { search.val(''); renderMines(); search.trigger('focus'); });

    function loadLookups() {
        generation++;
        selected = null;
        caseView.prop('hidden', true);
        activeTab = null;
        listView.prop('hidden', false);
        search.prop('disabled', true);
        listView.find('.ry-mine-table-wrap, .ry-result-count, .ry-clear').prop('hidden', true);
        showMessage('در حال دریافت فهرست معادن…');
        api('lookups').done(response => {
            mines = response.data.mines;
            permissions = response.permissions || {};
            token = response.csrf_token || '';
            today = response.today || '';
            search.prop('disabled', false);
            renderMines();
            listView.find('.ry-mine-table-wrap').prop('hidden', false);
            showMessage('');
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
        setNavigationDisabled(saving);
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
    // The panel lives inside a ProcessMaker Dynaform. Enter in its text fields
    // must not implicitly submit the host form; panel actions use explicit buttons.
    root.on('keydown', 'input[type="text"], input[type="search"]', function (event) {
        if (event.key === 'Enter') event.preventDefault();
    });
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
