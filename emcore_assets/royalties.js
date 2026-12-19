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
    let mines = [], permissions = {}, picker, selected = null, generation = 0;
    let retryAction = loadLookups;

    function api(action, payload = {}) {
        return $.ajax({
            url: endpoint,
            method: 'POST',
            dataType: 'json',
            data: Object.assign({}, payload, {action})
        });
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
        tabs.each(function () {
            const active = this.dataset.ryTab === key;
            $(this).attr({'aria-selected': String(active), tabindex: active ? 0 : -1});
            if (active && focus) this.focus();
        });
        panels.each(function () { this.hidden = this.dataset.ryPanel !== key; });
    }

    function chooseMine(items) {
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
            activateTab('assessment');
            showMessage('');
            caseView.prop('hidden', false);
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
            picker = new UI.ParticipantPicker(root.find('.ry-picker'), {
                label: 'جست‌وجوی معدن',
                allowExternal: false,
                multiple: false,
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
