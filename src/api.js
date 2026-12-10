(() => {
    'use strict';
    const M = globalThis.MST;
    M.createLookupService = ({ storage, fetcher = fetch, now = Date.now,
        sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) }) => {
        const pending = new Map();
        let queue = Promise.resolve();
        const ttl = 7 * 24 * 60 * 60 * 1000;
        async function perform(id) {
            const settings = await storage.get(['apiKey', 'apiNextRequest', 'apiCooldown']);
            if (!settings.apiKey) return { ok: false, error: 'missing_key' };
            const key = 'set:' + id;
            const cached = (await storage.get(key))[key];
            if (cached && cached.expires > now() && typeof cached.name === 'string') {
                return { ok: true, data: cached, cached: true };
            }
            if (settings.apiCooldown > now()) {
                return { ok: false, error: 'rate_limit', retryAt: settings.apiCooldown };
            }
            await sleep(Math.max(0, (settings.apiNextRequest || 0) - now()));
            // Persist pacing and cooldown so a restarted MV3 worker respects them.
            await storage.set({ apiNextRequest: now() + 1100 });
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 12000);
            let response;
            let data;
            try {
                const setNumber = id.slice(1).split('').reverse().join('');
                response = await fetcher(`https://rebrickable.com/api/v3/lego/sets/${setNumber}-1/`, {
                    headers: { Accept: 'application/json', Authorization: `key ${settings.apiKey}` },
                    signal: controller.signal,
                    credentials: 'omit',
                    redirect: 'error'
                });
                if (response.ok) data = await response.json();
            } catch { return { ok: false, error: 'network' }; }
            finally { clearTimeout(timeout); }
            if (response.status === 429) {
                const header = response.headers.get('Retry-After');
                const seconds = header && /^\d+(\.\d+)?$/.test(header) ? Number(header) : NaN;
                const retryAt = Math.max(now() + 2000,
                    Number.isFinite(seconds) ? now() + seconds * 1000 : Date.parse(header) || now() + 60000);
                await storage.set({ apiCooldown: retryAt });
                return { ok: false, error: 'rate_limit', retryAt };
            }
            if (response.status === 401 || response.status === 403) return { ok: false, error: 'auth' };
            if (response.status === 404) return { ok: false, error: 'not_found' };
            if (!response.ok) return { ok: false, error: 'server' };
            if (!data || typeof data.name !== 'string' || !data.name.trim() ||
                (data.set_num && data.set_num !== id.slice(1).split('').reverse().join('') + '-1')) {
                return { ok: false, error: 'invalid_data' };
            }
            const payload = { name: data.name.trim(), imageUrl: '', expires: now() + ttl };
            try {
                const image = new URL(data.set_img_url);
                if (image.protocol === 'https:') payload.imageUrl = image.href;
            } catch { /* A set can have a title without an image. */ }
            // A full cache must not prevent otherwise successful conversion.
            try {
                const items = await storage.get(null);
                const keys = Object.keys(items).filter(k => k.startsWith('set:'))
                    .sort((a, b) => (items[a].expires || 0) - (items[b].expires || 0));
                const stale = keys.filter(k => items[k].expires <= now());
                const oldest = keys.filter(k => !stale.includes(k)).slice(0, Math.max(0, keys.length - stale.length - 499));
                if (stale.length || oldest.length) await storage.remove([...stale, ...oldest]);
                await storage.set({ [key]: payload });
            } catch { /* Retry caching on a later request. */ }
            return { ok: true, data: payload };
        }
        return {
            lookup(id) {
                if (typeof id !== 'string' || !/^[MN]\d{3,8}$/.test(id)) {
                    return Promise.resolve({ ok: false, error: 'invalid_id' });
                }
                if (pending.has(id)) return pending.get(id);
                const result = queue.then(() => perform(id)).catch(() => ({ ok: false, error: 'storage' }));
                pending.set(id, result);
                queue = result.then(() => { pending.delete(id); });
                return result;
            }
        };
    };
})();
