document.addEventListener('DOMContentLoaded', async () => {
    'use strict';
    const M = globalThis.MST;
    const status = document.getElementById('status-text');
    const keyStatus = document.getElementById('key-status');
    const input = document.getElementById('api-key');
    const convert = document.getElementById('convert-btn');
    function errorText(error) { return M.errorText[error] || error || 'Unexpected error.'; }
    try {
        const result = await M.message({ action: 'settings' });
        keyStatus.textContent = result.ok ? (result.configured ? 'API key saved.' : 'No API key saved.') : errorText(result.error);
        if (result.ok && !result.configured) document.querySelector('details').open = true;
    } catch { keyStatus.textContent = 'Unable to load settings. Reload the extension.'; }
    document.getElementById('settings-form').addEventListener('submit', async event => {
        event.preventDefault();
        try {
            const result = await M.message({ action: 'saveKey', key: input.value });
            keyStatus.textContent = result.ok ? 'API key saved. Open a Marstoy tab and click Convert.' : errorText(result.error);
            if (result.ok) input.value = '';
        } catch { keyStatus.textContent = 'Unable to save the API key.'; }
    });
    document.getElementById('clear-cache').addEventListener('click', async () => {
        try {
            const result = await M.message({ action: 'clearCache' });
            status.textContent = result.ok ? 'Cache cleared. Reload the Marstoy page to fetch fresh data.' : errorText(result.error);
        } catch { status.textContent = 'Unable to clear cache.'; }
    });
    convert.addEventListener('click', async () => {
        convert.disabled = true;
        status.textContent = 'Converting… Uncached products take about one second each.';
        try {
            const [tab] = await M.call('tabs', 'query', { active: true, currentWindow: true });
            if (!tab || !M.isMarstoy(tab.url)) {
                status.textContent = 'Open an HTTPS Marstoy product, collection, search or wishlist page first.';
                return;
            }
            const result = await M.call('tabs', 'sendMessage', tab.id, { action: 'convert' });
            if (!result || result.error) { status.textContent = errorText(result?.error || 'disconnected'); return; }
            if (!result.total) { status.textContent = 'No supported M/N product IDs found on this page.'; return; }
            status.textContent = `${result.converted} converted; ${result.skipped} already processed or removed; ${result.failed} failed.`;
            if (result.missingImages) status.textContent += ` ${result.missingImages} titles updated without an image.`;
            if (result.errors?.length) status.textContent += ' ' + result.errors.map(errorText).join(' ');
        } catch { status.textContent = errorText('disconnected'); }
        finally { convert.disabled = false; }
    });
});
