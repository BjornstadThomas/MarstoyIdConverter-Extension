(() => {
    'use strict';
    const M = globalThis.MST;
    const api = typeof browser !== 'undefined' ? browser : chrome;
    const service = M.createLookupService({ storage: M.storage });
    async function handle(request, sender) {
        if (sender.id !== api.runtime.id) return { ok: false, error: 'forbidden' };
        if (request.action === 'lookup') {
            if (!sender.tab || !M.isMarstoy(sender.url)) return { ok: false, error: 'forbidden' };
            return service.lookup(request.id);
        }
        // Settings messages are accepted only from our popup, never from page scripts.
        if (sender.tab || sender.url !== api.runtime.getURL('popup.html')) return { ok: false, error: 'forbidden' };
        if (request.action === 'settings') {
            const values = await M.storage.get('apiKey');
            return { ok: true, configured: Boolean(values.apiKey) };
        }
        if (request.action === 'saveKey') {
            const key = typeof request.key === 'string' ? request.key.trim() : '';
            if (!/^[a-zA-Z0-9]{16,128}$/.test(key)) return { ok: false, error: 'Enter a valid Rebrickable API key.' };
            await M.storage.set({ apiKey: key });
            return { ok: true };
        }
        if (request.action === 'clearCache') {
            const items = await M.storage.get(null);
            const keys = Object.keys(items).filter(key => key.startsWith('set:') || /^[MN]\d+$/.test(key));
            if (keys.length) await M.storage.remove(keys);
            return { ok: true };
        }
        return { ok: false, error: 'unknown_action' };
    }
    api.runtime.onMessage.addListener((request, sender, respond) => {
        if (!request || !['lookup', 'settings', 'saveKey', 'clearCache'].includes(request.action)) return;
        handle(request, sender).then(respond, () => respond({ ok: false, error: 'storage' }));
        return true;
    });
})();
