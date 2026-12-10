(() => {
    'use strict';
    if (globalThis.mstConverterLoaded) return;
    globalThis.mstConverterLoaded = true;
    const M = globalThis.MST;
    const api = typeof browser !== 'undefined' ? browser : chrome;
    const cards = 'product-item, a.product-item, .product-card-wrapper, li.product-block, .cart-item';
    const titleSelector = 'a.block-product-title, h3.product__title, .full-unstyled-link .visually-hidden, .cart-item__title a, div[title]';
    const detailSelector = 'h1.product-detail__title, h1.product__title, div.product__title, h1.product-title, h1.product-info__header_title';
    const states = new WeakMap();
    let running;
    let scheduled;
    let retryTimer;
    let dirty = false;
    const first = (root, selectors) => selectors.split(',').map(selector => root.querySelector(selector.trim())).find(Boolean);

    function candidates() {
        const found = new Map();
        function add(title, root, detail = false) {
            if (!title) return;
            title = title.querySelector('span, h1') || title;
            const previous = states.get(title);
            const link = root.matches('a[href]') ? root : root.querySelector('a[href*="/products/"]');
            const identity = detail ? location.pathname : `${link?.href || ''}|${root.getAttribute('data-product-handle') || ''}`;
            const sku = detail ? document.querySelector('theme-product-variant-sku, .product-variant-sku, #variant_sku_no_main-product-info') : null;
            const id = (detail ? M.idFromUrl(location.href) : M.idFromUrl(link && link.href)) ||
                M.productId(root.getAttribute('data-product-handle')) ||
                M.productId(sku && sku.textContent) ||
                M.productId(title.getAttribute('title')) || M.productId(title.textContent) ||
                (previous?.identity === identity && previous.data?.name === title.textContent ? previous.id : null);
            if (id) found.set(title, { title, root, id, detail, identity });
        }
        if (location.pathname.startsWith('/products/')) {
            add(document.querySelector(detailSelector), document.body, true);
        }
        document.querySelectorAll(cards).forEach(card => add(first(card, titleSelector), card));
        // Legacy wishlist rows are not wrapped in a product card.
        document.querySelectorAll('p.p-text-wish_desc').forEach(title => {
            add(title, title.closest('.p-cursor-pointer') || title.parentElement);
        });
        return [...found.values()];
    }

    function replaceImage(image, data) {
        if (!image || !data.imageUrl) return false;
        image.src = data.imageUrl;
        image.srcset = data.imageUrl;
        image.alt = data.name;
        for (const attr of ['data-src', 'data-srcset', 'data-original']) {
            if (image.hasAttribute(attr)) image.setAttribute(attr, data.imageUrl);
        }
        const picture = image.closest('picture');
        if (picture) picture.querySelectorAll('source').forEach(source => {
            source.srcset = data.imageUrl;
            if (source.hasAttribute('data-srcset')) source.setAttribute('data-srcset', data.imageUrl);
        });
        return true;
    }

    function apply(item, data) {
        item.title.textContent = data.name;
        if (item.title.hasAttribute('title')) item.title.setAttribute('title', data.name);
        const image = item.detail
            ? first(document, 'img.media-gallery__image, img.product__media-image, img.collection-hero__image, .product__media img')
            : first(item.root, 'img.block-product-image__image, .cart-item__picture img, img.lozad, img');
        const updated = replaceImage(image, data);
        if (item.detail && updated) {
            // Keep secondary product photos intact; only replace the main thumbnail.
            replaceImage(document.querySelector('img.media-gallery__thumbnail-image'), data);
        }
        return updated;
    }

    async function convert(manual = false) {
        if (running) return running;
        running = (async () => {
            const items = candidates();
            const summary = { converted: 0, skipped: 0, failed: 0, missingImages: 0, errors: [] };
            let index = 0;
            async function worker() {
                while (index < items.length) {
                    const item = items[index++];
                    const old = states.get(item.title);
                    if (old && old.id === item.id && old.status === 'done') {
                        // A lazy-loaded image may appear after the successful title update.
                        apply(item, old.data);
                        summary.skipped++;
                        continue;
                    }
                    if (!manual && old && old.id === item.id && old.status === 'failed' &&
                        (!old.retryAt || old.retryAt > Date.now() || old.attempts >= 3)) {
                        summary.failed++;
                        summary.errors.push(old.error);
                        continue;
                    }
                    const state = { id: item.id, identity: item.identity, status: 'pending', attempts: manual || old?.id !== item.id ? 1 : (old?.attempts || 0) + 1 };
                    states.set(item.title, state);
                    let result;
                    try { result = await M.message({ action: 'lookup', id: item.id }); }
                    catch { result = { ok: false, error: 'disconnected' }; }
                    if (!result || !result.ok) {
                        state.status = 'failed';
                        state.error = result?.error || 'disconnected';
                        state.retryAt = result?.retryAt || (['network', 'server'].includes(state.error) ? Date.now() + 15000 : 0);
                        summary.failed++;
                        summary.errors.push(state.error);
                    } else if (item.title.isConnected) {
                        if (!apply(item, result.data)) summary.missingImages++;
                        state.status = 'done';
                        state.data = result.data;
                        summary.converted++;
                    } else {
                        states.delete(item.title);
                        summary.skipped++;
                    }
                }
            }
            await Promise.all([worker(), worker()]);
            clearTimeout(retryTimer);
            const retries = items.map(item => states.get(item.title))
                .filter(state => state?.status === 'failed' && state.retryAt && state.attempts < 3);
            if (retries.length) {
                const delay = Math.min(...retries.map(state => state.retryAt)) - Date.now();
                retryTimer = setTimeout(() => void run(), Math.min(2147483647, Math.max(300, delay)));
            }
            summary.errors = [...new Set(summary.errors)];
            summary.total = items.length;
            return summary;
        })();
        try { return await running; }
        finally {
            running = null;
            if (dirty) { dirty = false; schedule(); }
        }
    }
    function run(manual) { return convert(manual).catch(() => ({ error: 'disconnected' })); }
    function schedule() {
        clearTimeout(scheduled);
        scheduled = setTimeout(() => { if (running) dirty = true; else void run(); }, 250);
    }
    const observer = new MutationObserver(records => {
        // Ignore our own text/image updates. React only to inserted/removed elements.
        if (records.some(record => [...record.addedNodes, ...record.removedNodes].some(node => node.nodeType === 1))) schedule();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    api.runtime.onMessage.addListener((request, sender, respond) => {
        if (sender.id !== api.runtime.id || request?.action !== 'convert') return;
        run(true).then(respond);
        return true;
    });
    void run();
})();
