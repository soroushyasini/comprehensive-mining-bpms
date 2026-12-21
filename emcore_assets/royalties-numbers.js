(function (global, UI) {
    'use strict';
    const separator = /[,٬]/g;

    function raw(value) {
        const parts = UI.latinDigits(String(value ?? '')).replace(/٫/g, '.').split('.');
        parts[0] = parts[0].replace(separator, '');
        return parts.join('.');
    }

    function formatted(value) {
        const normalized = raw(value);
        // Keep incomplete input editable and let the API reject invalid syntax.
        if (!/^-?\d*(?:\.\d*)?$/.test(normalized)) return String(value);
        const parts = normalized.split('.');
        const whole = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '٬');
        return UI.persianDigits(whole + (parts.length > 1 ? '٫' + parts[1] : ''));
    }

    function display(value) {
        if (value === null || value === undefined || value === '') return '—';
        let normalized = raw(value);
        if (normalized.includes('.')) normalized = normalized.replace(/0+$/, '').replace(/\.$/, '');
        return formatted(normalized);
    }

    function offsetAt(text, characterCount) {
        if (!characterCount) return 0;
        let count = 0;
        for (let index = 0; index < text.length; index++) {
            if (text[index] !== '٬' && text[index] !== ',' && ++count === characterCount) return index + 1;
        }
        return text.length;
    }

    function formatInput(input) {
        const previous = input.value;
        const next = formatted(previous);
        if (next === previous) return;
        const begin = previous.slice(0, input.selectionStart).replace(separator, '').length;
        const end = previous.slice(0, input.selectionEnd).replace(separator, '').length;
        const direction = input.selectionDirection;
        input.value = next;
        input.setSelectionRange(offsetAt(next, begin), offsetAt(next, end), direction);
    }

    function bind(input) {
        input.setAttribute('data-royalty-number', '');
        if (input.value !== '') input.value = display(input.value);
        input.addEventListener('input', event => { if (!event.isComposing) formatInput(input); });
        input.addEventListener('compositionend', () => formatInput(input));
        // When the caret touches a generated separator, delete the adjacent digit.
        input.addEventListener('beforeinput', event => {
            if (!event.cancelable || input.selectionStart !== input.selectionEnd) return;
            const caret = input.selectionStart;
            const backward = event.inputType === 'deleteContentBackward';
            const forward = event.inputType === 'deleteContentForward';
            const neighbor = backward ? caret - 1 : caret;
            if ((!backward && !forward) || !/[٬,]/.test(input.value[neighbor] || '')) return;
            const digit = backward ? neighbor - 1 : neighbor + 1;
            if (!/[0-9۰-۹٠-٩]/.test(input.value[digit] || '')) return;
            event.preventDefault();
            const from = Math.min(neighbor, digit);
            input.setRangeText('', from, Math.max(neighbor, digit) + 1, 'start');
            input.dispatchEvent(new Event('input', {bubbles: true}));
        });
    }

    function value(input) {
        const text = input.value.trim();
        const normalized = raw(text);
        return /^-?\d*(?:\.\d*)?$/.test(normalized) ? normalized : text;
    }

    global.EmcoreRoyaltyNumbers = {bind, display, value};
})(window, window.EmcoreUI);
