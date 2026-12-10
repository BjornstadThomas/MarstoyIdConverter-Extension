/* Shared by the background, popup and content scripts. */
(() => {
    'use strict';
    const M = globalThis.MST = {};
    M.isMarstoy = value => {
        try {
            const url = new URL(value);
            return url.protocol === 'https:' && /^(www\.)?marstoy\.(com|net)$/.test(url.hostname);
        } catch { return false; }
    };
    M.productId = value => {
        const match = String(value || '').match(/\b([mn])\s?(\d{3,8})\b/i);
        return match ? match[1].toUpperCase() + match[2] : null;
    };
    M.idFromUrl = value => {
        try {
            const url = new URL(value, 'https://marstoy.com');
            return url.pathname.startsWith('/products/') ? M.productId(url.pathname.slice(10)) : null;
        } catch { return null; }
    };
    M.call = (area, method, ...args) => {
        const promiseAPI = typeof browser !== 'undefined';
        const api = promiseAPI ? browser : chrome;
        if (promiseAPI) return api[area][method](...args);
        return new Promise((resolve, reject) => {
            api[area][method](...args, result => {
                const error = api.runtime.lastError;
                error ? reject(new Error(error.message)) : resolve(result);
            });
        });
    };
    M.storage = {};
    for (const method of ['get', 'set', 'remove']) {
        M.storage[method] = (...args) => {
            if (typeof browser !== 'undefined') return browser.storage.local[method](...args);
            return new Promise((resolve, reject) => chrome.storage.local[method](...args, result => {
                const error = chrome.runtime.lastError;
                error ? reject(new Error(error.message)) : resolve(result);
            }));
        };
    }
    M.message = message => M.call('runtime', 'sendMessage', message);
    M.errorText = {
        missing_key: 'Save your Rebrickable API key first.',
        auth: 'Rebrickable rejected the API key. Check it in settings.',
        rate_limit: 'Rebrickable is rate limiting requests. Wait before trying again.',
        not_found: 'No matching set was found on Rebrickable.',
        network: 'Could not reach Rebrickable. Check your connection and retry.',
        server: 'Rebrickable is temporarily unavailable. Try again later.',
        invalid_data: 'Rebrickable returned an invalid set response.',
        storage: 'Could not access extension storage.',
        disconnected: 'Reload the Marstoy tab and try again.'
    };
})();
