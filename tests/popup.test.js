const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
const tick = () => new Promise(resolve => setImmediate(resolve));
async function popup(t, url, result = {}) {
    const dom = new JSDOM(fs.readFileSync('src/popup.html', 'utf8'), { runScripts: 'outside-only', url: 'https://extension.test/popup.html' });
    t.after(() => dom.window.close());
    let sends = 0;
    dom.window.browser = {
        runtime: { sendMessage: async () => ({ ok: true, configured: true }) },
        tabs: { query: async () => [{ id: 1, url }], sendMessage: async () => { sends++; return result; } }
    };
    dom.window.eval(fs.readFileSync('Chrome/MV3/popup.js', 'utf8'));
    await tick();
    dom.window.document.getElementById('convert-btn').click();
    await tick();
    return { text: dom.window.document.getElementById('status-text').textContent, sends,
        disabled: dom.window.document.getElementById('convert-btn').disabled };
}
test('unsupported pages never become success messages', async t => {
    const result = await popup(t, 'https://evil.test/?marstoy.com');
    assert.match(result.text, /Open an HTTPS Marstoy/);
    assert.equal(result.sends, 0);
    assert.equal(result.disabled, false);
});
test('zero products is explained', async t => {
    const result = await popup(t, 'https://marstoy.com', { total: 0 });
    assert.match(result.text, /No supported M\/N/);
});
test('partial failure includes counts and actionable error', async t => {
    const result = await popup(t, 'https://marstoy.com', { total: 4, converted: 2, skipped: 1, failed: 1, errors: ['auth'] });
    assert.match(result.text, /2 converted/);
    assert.match(result.text, /1 failed/);
    assert.match(result.text, /rejected the API key/);
});
