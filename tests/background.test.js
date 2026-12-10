const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function background() {
    let listener;
    let lookups = 0;
    const values = { apiKey: 'private-key', 'set:M12345': { name: 'Set' }, M12345: {}, apiCooldown: 123456 };
    const context = vm.createContext({ browser: { runtime: {
        id: 'extension', getURL: file => 'moz-extension://extension/' + file,
        onMessage: { addListener: fn => { listener = fn; } }
    } } });
    context.MST = {
        isMarstoy: url => url === 'https://marstoy.com/products/m12345',
        createLookupService: () => ({ lookup: async () => { lookups++; return { ok: true }; } }),
        storage: {
            async get(key) { return key === null ? { ...values } : { [key]: values[key] }; },
            async set(items) { Object.assign(values, items); },
            async remove(keys) { keys.forEach(key => delete values[key]); }
        }
    };
    vm.runInContext(fs.readFileSync('src/background.js', 'utf8'), context);
    return { values, lookups: () => lookups,
        send: (action, sender, extra = {}) => new Promise(resolve => listener({ action, ...extra }, sender, resolve)) };
}
const popup = { id: 'extension', url: 'moz-extension://extension/popup.html' };
const content = { id: 'extension', tab: { id: 1 }, url: 'https://marstoy.com/products/m12345' };

test('only the popup may read configuration status or write settings', async () => {
    const b = background();
    assert.equal((await b.send('settings', content)).error, 'forbidden');
    assert.equal((await b.send('saveKey', content, { key: 'a'.repeat(32) })).error, 'forbidden');
    const status = await b.send('settings', popup);
    assert.equal(status.configured, true);
    assert.equal(status.apiKey, undefined);
    assert.equal((await b.send('saveKey', popup, { key: 'a'.repeat(32) })).ok, true);
    assert.equal(b.values.apiKey, 'a'.repeat(32));
});
test('lookup requires an own-extension message from a Marstoy tab', async () => {
    const b = background();
    assert.equal((await b.send('lookup', popup)).error, 'forbidden');
    assert.equal((await b.send('lookup', { ...content, id: 'other' })).error, 'forbidden');
    assert.equal((await b.send('lookup', { ...content, url: 'https://evil.test' })).error, 'forbidden');
    assert.equal((await b.send('lookup', content, { id: 'M12345' })).ok, true);
    assert.equal(b.lookups(), 1);
});
test('clearing current and legacy cache preserves API key and cooldown', async () => {
    const b = background();
    assert.equal((await b.send('clearCache', popup)).ok, true);
    assert.equal(b.values['set:M12345'], undefined);
    assert.equal(b.values.M12345, undefined);
    assert.equal(b.values.apiKey, 'private-key');
    assert.equal(b.values.apiCooldown, 123456);
});
