const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
const tick = () => new Promise(resolve => setImmediate(resolve));
const success = { ok: true, data: { name: 'Converted Set', imageUrl: 'https://cdn.rebrickable.com/set.png' } };
const card = (id = 'M51213') => `<product-item data-product-handle="moc-${id.toLowerCase()}-parts-kit"><theme-product-card>
  <a href="/products/moc-${id.toLowerCase()}-parts-kit"></a>
  <picture><source srcset="old.webp"><img class="block-product-image__image" src="old.jpg" data-src="old.jpg"></picture>
  <div class="block-product-card-info"><a class="block-product-title" href="/products/moc-${id.toLowerCase()}-parts-kit"><span>MOC ${id} Parts Kit</span></a></div>
</theme-product-card></product-item>`;
function page(t, html, { url = 'https://marstoy.com/collections/brick-kits', lookup = async () => success, firefox = false } = {}) {
    const dom = new JSDOM(html, { url, runScripts: 'outside-only' });
    t.after(() => dom.window.close());
    const calls = [], listeners = [];
    const runtime = { id: 'test-extension', onMessage: { addListener: fn => listeners.push(fn) } };
    const send = message => { calls.push(message); return lookup(message.id); };
    if (firefox) dom.window.browser = { runtime: { ...runtime, sendMessage: send } };
    else dom.window.chrome = { runtime: { ...runtime, sendMessage: (message, callback) => { Promise.resolve(send(message)).then(callback); } } };
    const code = fs.readFileSync('Chrome/MV3/content.js', 'utf8');
    dom.window.eval(code);
    return { window: dom.window, document: dom.window.document, calls, listeners,
        reinject: () => dom.window.eval(code),
        convert: () => new Promise(resolve => listeners[0]({ action: 'convert' }, { id: 'test-extension' }, resolve)) };
}

for (const firefox of [false, true]) {
    test(`${firefox ? 'Firefox' : 'Chrome'} listing preserves link, updates responsive/lazy images and prevents reinjection`, async t => {
        const p = page(t, card(), { firefox });
        const result = await p.convert();
        assert.equal(result.converted, 1);
        assert.equal(p.document.querySelector('a.block-product-title span').textContent, 'Converted Set');
        assert.ok(p.document.querySelector('a.block-product-title').href.endsWith('/products/moc-m51213-parts-kit'));
        assert.equal(p.document.querySelector('img').dataset.src, success.data.imageUrl);
        assert.equal(p.document.querySelector('source').srcset, success.data.imageUrl);
        p.reinject();
        assert.equal(p.listeners.length, 1);
        assert.equal((await p.convert()).skipped, 1);
        assert.equal(p.calls.length, 1);
    });
}

test('zero supported IDs is reported without API requests', async t => {
    const p = page(t, '<h1>Ordinary product</h1><a href="/products/123456789">Other</a>');
    assert.equal((await p.convert()).total, 0);
    assert.equal(p.calls.length, 0);
});

test('completion waits for lookup and overlapping runs share work', async t => {
    let finish;
    const p = page(t, card(), { lookup: () => new Promise(resolve => { finish = resolve; }) });
    let completed = false;
    const result = p.convert().then(value => { completed = true; return value; });
    const second = p.convert();
    await tick();
    assert.equal(completed, false);
    assert.equal(p.calls.length, 1);
    finish(success);
    assert.equal((await result).converted, 1);
    assert.equal((await second).converted, 1);
});

test('failed lookup is reported and manual retry can succeed', async t => {
    let ok = false;
    const p = page(t, card(), { lookup: async () => ok ? success : { ok: false, error: 'auth' } });
    assert.equal((await p.convert()).failed, 1);
    assert.match(p.document.querySelector('span').textContent, /M51213/);
    ok = true;
    const result = await p.convert();
    assert.equal(result.converted, 1);
    assert.equal(result.failed, 0);
});

test('product detail uses SKU fallback without picking up recommendation IDs; preserves other gallery photos', async t => {
    const p = page(t, `<h1 class="product-detail__title">Parts</h1><theme-product-variant-sku>N09311</theme-product-variant-sku>
        <img class="media-gallery__image" src="first.jpg"><img class="media-gallery__image" src="second.jpg">
        <img class="media-gallery__thumbnail-image" src="thumb.jpg">`, { url: 'https://marstoy.com/products/123456789' });
    assert.equal((await p.convert()).converted, 1);
    assert.equal(p.calls[0].id, 'N09311');
    assert.equal(p.document.querySelectorAll('img')[0].src, success.data.imageUrl);
    assert.ok(p.document.querySelectorAll('img')[1].src.endsWith('second.jpg'));
    assert.equal(p.document.querySelectorAll('img')[2].src, success.data.imageUrl);
});

test('missing SKU does not crash or use unrelated body text', async t => {
    const p = page(t, '<h1 class="product-detail__title">Parts</h1><p>Recommended M12345</p>', { url: 'https://marstoy.com/products/123456789' });
    assert.equal((await p.convert()).total, 0);
    assert.equal(p.calls.length, 0);
});

test('dynamically inserted wishlist cards convert; numeric URL falls back to N prefix in title', async t => {
    const p = page(t, '<main></main>', { url: 'https://marstoy.com/pages/wishlist' });
    await p.convert();
    p.document.querySelector('main').innerHTML = '<a class="product-item" href="/products/123456"><div title="MOC N09311 Parts Kit">Parts Kit</div><img class="lozad" data-src="old.jpg"></a>';
    await new Promise(resolve => setTimeout(resolve, 350));
    assert.equal(p.calls.length, 1);
    assert.equal(p.calls[0].id, 'N09311');
    assert.equal(p.document.querySelector('div[title]').title, 'Converted Set');
    assert.equal(p.document.querySelector('img').dataset.src, success.data.imageUrl);
    assert.equal((await p.convert()).skipped, 1);
});

test('legacy listing, wishlist and cart variants convert', async t => {
    const p = page(t, `<li class="product-block"><a href="/products/m12345"><h3 class="product__title">M12345</h3></a><img></li>
        <div class="p-cursor-pointer"><p class="p-text-wish_desc">M54321</p><img></div>
        <div class="cart-item"><div class="cart-item__title"><a href="/products/n09311">N09311</a></div><img></div>`);
    assert.equal((await p.convert()).converted, 3);
});

test('decorative tooltips and images do not override explicit product selectors', async t => {
    const p = page(t, card().replace('<theme-product-card>', '<theme-product-card><div title="Decoration">Badge</div><img class="badge" src="badge.jpg">'));
    assert.equal((await p.convert()).converted, 1);
    assert.equal(p.document.querySelector('.block-product-title span').textContent, 'Converted Set');
    assert.equal(p.document.querySelector('div[title]').textContent, 'Badge');
    assert.ok(p.document.querySelector('.badge').src.endsWith('badge.jpg'));
    assert.equal(p.document.querySelector('.block-product-image__image').src, success.data.imageUrl);
});

test('recycled product card can convert a different product', async t => {
    const p = page(t, card());
    await p.convert();
    p.document.querySelector('product-item').setAttribute('data-product-handle', 'moc-n09311');
    p.document.querySelectorAll('a').forEach(a => a.href = '/products/moc-n09311');
    assert.equal((await p.convert()).converted, 1);
    assert.equal(p.calls.at(-1).id, 'N09311');
});
