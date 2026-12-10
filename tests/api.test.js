const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function service(responses = [], seed = {}) {
    const context = vm.createContext({ URL, AbortController, setTimeout, clearTimeout, fetch });
    for (const file of ['core', 'api']) vm.runInContext(fs.readFileSync(`src/${file}.js`, 'utf8'), context);
    let time = 100000;
    const values = { apiKey: 'test-key-not-a-real-credential', ...seed };
    const calls = [];
    const storage = {
        async get(keys) {
            if (keys === null) return { ...values };
            return Object.fromEntries((Array.isArray(keys) ? keys : [keys]).map(key => [key, values[key]]));
        },
        async set(items) { Object.assign(values, items); },
        async remove(keys) { for (const key of keys) delete values[key]; }
    };
    const create = () => context.MST.createLookupService({
        storage, now: () => time, sleep: async delay => { time += delay; },
        fetcher: async (url, options) => {
            calls.push({ url, options, time });
            const next = responses.shift() || { status: 200 };
            if (next.throw) throw new Error('Offline');
            return {
                ok: next.status === 200, status: next.status,
                headers: { get: () => next.retryAfter || null },
                json: async () => next.data || { name: 'Test Set', set_img_url: 'https://cdn.rebrickable.com/set.png' }
            };
        }
    });
    return { M: context.MST, lookup: create().lookup, create, values, calls, advance: ms => { time += ms; } };
}

test('IDs preserve prefix and leading zeros; URL parsing does not accept arbitrary numeric handles', () => {
    const { M } = service();
    assert.equal(M.productId('MOC n 09311 Parts'), 'N09311');
    assert.equal(M.productId('something12345'), null);
    assert.equal(M.idFromUrl('/products/moc-m51213-parts-kit'), 'M51213');
    assert.equal(M.idFromUrl('/products/123456789'), null);
    assert.equal(M.isMarstoy('https://marstoy.com.evil.test'), false);
    assert.equal(M.isMarstoy('https://evil.test/?marstoy.com'), false);
    assert.equal(M.isMarstoy('https://www.marstoy.net/products/m12345'), true);
});

test('deduplicates pending requests and reuses cached results', async () => {
    const s = service();
    const [a, b] = await Promise.all([s.lookup('M09311'), s.lookup('M09311')]);
    assert.equal(a.ok, true);
    assert.equal(b.ok, true);
    assert.equal(s.calls.length, 1);
    assert.equal(s.calls[0].url, 'https://rebrickable.com/api/v3/lego/sets/11390-1/');
    assert.equal(s.calls[0].options.credentials, 'omit');
    assert.equal((await s.lookup('M09311')).cached, true);
    assert.equal(s.calls.length, 1);
    s.advance(8 * 86400000);
    await s.lookup('M09311');
    assert.equal(s.calls.length, 2);
});

test('serializes different IDs with at least 1100 ms between network calls', async () => {
    const s = service();
    await Promise.all([s.lookup('M12345'), s.lookup('N12345'), s.lookup('M54321')]);
    assert.equal(s.calls.length, 3);
    assert.ok(s.calls[1].time - s.calls[0].time >= 1100);
    assert.ok(s.calls[2].time - s.calls[1].time >= 1100);
});

test('429 cooldown persists across worker restarts and allows a later retry', async () => {
    const s = service([{ status: 429, retryAfter: '30' }]);
    assert.equal((await s.lookup('M12345')).retryAt, 130000);
    const restarted = s.create();
    assert.equal((await restarted.lookup('M54321')).error, 'rate_limit');
    assert.equal(s.calls.length, 1);
    s.advance(30000);
    assert.equal((await restarted.lookup('M12345')).ok, true);
    assert.equal(s.calls.length, 2);
});

test('HTTP-date Retry-After is respected', async () => {
    const s = service([{ status: 429, retryAfter: new Date(200000).toUTCString() }]);
    assert.equal((await s.lookup('M12345')).retryAt, 200000);
});

for (const [status, error] of [[401, 'auth'], [403, 'auth'], [404, 'not_found'], [500, 'server']]) {
    test(`HTTP ${status} is reported accurately and not cached`, async () => {
        const s = service([{ status }]);
        assert.equal((await s.lookup('M12345')).error, error);
        assert.equal(s.values['set:M12345'], undefined);
        assert.equal((await s.lookup('M12345')).ok, true);
    });
}

test('missing key and invalid ID do not access the network', async () => {
    const s = service([], { apiKey: '' });
    assert.equal((await s.lookup('M12345')).error, 'missing_key');
    assert.equal((await s.lookup('https://evil.test')).error, 'invalid_id');
    assert.equal(s.calls.length, 0);
});

test('network failures can be retried; cache stays within 500 entries', async () => {
    const seed = {};
    for (let i = 0; i < 500; i++) seed['set:M' + i] = { name: 'Old', expires: 999999 };
    const s = service([{ throw: true }], seed);
    assert.equal((await s.lookup('M12345')).error, 'network');
    assert.equal((await s.lookup('M12345')).ok, true);
    assert.equal(Object.keys(s.values).filter(k => k.startsWith('set:')).length, 500);
});

test('rejects mismatched set IDs and unsafe image URLs', async () => {
    const s = service([{ status: 200, data: { name: 'Wrong set', set_num: '99999-1' } },
        { status: 200, data: { name: 'Set', set_img_url: 'javascript:alert(1)' } }]);
    assert.equal((await s.lookup('M12345')).error, 'invalid_data');
    assert.equal((await s.lookup('M12345')).data.imageUrl, '');
});
