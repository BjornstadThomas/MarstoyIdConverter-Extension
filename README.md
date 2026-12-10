# Marstoy Set Converter

A browser extension that replaces supported Marstoy product labels and main images with set information from Rebrickable. Supports M/N product IDs on product, collection, search, wishlist and cart layouts, including dynamically inserted cards.

## Install

Download a browser-specific ZIP from [Releases](https://github.com/BjornstadThomas/MarstoyIdConverter-Extension/releases/latest), or clone this repository. The browser folders already contain the generated extension; Node.js is only needed for development. Release ZIPs contain `manifest.json` at their root: extract the Chrome ZIP and select that directory when loading unpacked. The Firefox ZIP is unsigned and is intended for temporary installation.

### Chrome, Edge and Brave

1. Open `chrome://extensions` (Chrome/Brave) or `edge://extensions` (Edge).
2. Enable **Developer mode** and choose **Load unpacked**.
3. Select **Chrome/MV3**, the folder containing `manifest.json`.
4. Open the extension popup, expand **Settings**, paste your own Rebrickable API key and choose **Save key**.
5. Reload any Marstoy tabs that were already open.

`Chrome/MV2` is a generated legacy variant, not the installation target for current Chrome. Chrome 139 and later no longer support Manifest V2 ([Chrome documentation](https://developer.chrome.com/docs/extensions/develop/migrate/mv2-deprecation-timeline)).

### Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Choose **Load Temporary Add-on** and select **Firefox/MV2/manifest.json**.
3. Save your API key in the extension popup's **Settings** and reload existing Marstoy tabs.

You can also select the unsigned Firefox ZIP directly in **Load Temporary Add-on**. This installation is temporary and must be loaded again after restarting Firefox. The existing extension ID is deliberately preserved to avoid changing the identity of existing installations. This project distributes unsigned packages; no Mozilla developer account is needed for temporary installation.

### Rebrickable API key

Create an account at [Rebrickable](https://rebrickable.com/signup/), sign in, then open your own account settings and its API section. Generate a key and paste it into the extension popup. Do not put keys in source files, commits, issues or PRs.

Upgrading from 2.1.1: a key previously edited into `content.js` must be entered in Settings once. Old cache entries are not reused because they have no expiry; **Clear product cache** removes both old and new entries.

## Use

Visit an HTTPS page on `marstoy.com`, `www.marstoy.com`, `marstoy.net` or `www.marstoy.net`. Conversion runs automatically after the page loads and when new product cards appear. Click **Convert this page** to retry failures or inspect the current page's result.

The popup waits for lookups and reports converted, already processed/removed and failed products. A page without supported IDs is reported explicitly. Titles that lack a matching image are reported separately. Only the main product photo and its first thumbnail are replaced; other gallery photos remain available.

Supported IDs have M or N followed by 3–8 digits. The existing reverse-number mapping is retained (for example, `M09311` becomes Rebrickable set `11390-1`). This is a naming convention, not a guarantee that every Marstoy product has an equivalent Rebrickable set.

## Requests, cache and privacy

- The background process sends validated set IDs to a fixed Rebrickable API endpoint. Content scripts do not perform API requests or receive the API key.
- Requests are serialized with at least 1.1 seconds between network calls. Simultaneous requests for the same ID share one lookup.
- HTTP 429 pauses uncached requests using `Retry-After` (60 seconds if absent). Cooldown and request pacing survive a background-worker restart.
- Transient network/server failures and throttling can trigger up to three automatic attempts per page item. Manual conversion can retry again; it still respects server cooldown.
- Successful results are cached locally for seven days, with up to 500 entries. Failures are not cached. Clear the cache in Settings and reload the page to refresh already converted items.
- The API key is stored in this browser's extension storage, not synced. Set IDs and the key are sent to Rebrickable; image requests go to the HTTPS image URL returned by Rebrickable. There is no analytics service.

## Troubleshooting

- **No supported IDs:** the page may contain other products, or its layout may have changed. Report the page URL and browser/version, never your API key.
- **API key rejected:** verify your own key in Settings. HTTP 403 may also indicate account or IP restrictions.
- **Rate limited:** wait for the cooldown. Clicking repeatedly does not bypass it.
- **Reload the Marstoy tab:** needed after installing or reloading the extension.
- **Title without image:** the set may lack an image, or the site's image layout may have changed.

## Development

Use Node.js 22.22.2+, 24.15.0+ or 26+ in the supported release lines, then:

```sh
npm ci --ignore-scripts
npm test
npm run build
npm run check:build
```

Edit **src/**. `scripts/build.js` generates the three installable browser folders from the same source. Generated files are committed so users can load the extension without a build step. Update the version in `package.json` and rebuild when preparing a release. CI checks tests and detects stale generated files.

Tests use Node's test runner and jsdom, with mocked extension APIs and network responses. They cover URL/ID validation, pending-request deduplication, pacing, cache expiry, 429 cooldown, authentication errors, message authorization, popup status, and DOM conversion for current/legacy layouts. No real API keys or API calls are used by tests.

To prepare release files, install Python 3 and run `npm run package`. This checks that generated builds are current, then writes separate Chrome MV3 and unsigned Firefox MV2 ZIPs plus `SHA256SUMS` under `dist/<version>/`. Packages contain only the six extension files and the license. The script verifies archive contents against the generated files. Release notes are maintained in [CHANGELOG.md](CHANGELOG.md).

Before releasing, load Chrome/MV3 and Firefox/MV2 in actual browsers and test with your own key: collection/search pages, a product detail page, a dynamically loaded wishlist, an invalid key, and a second conversion using cached results.

### Browser verification

The listing and detail selectors were inspected against the live site on 2026-12-09. Chrome MV3 was installed and tested with a real API key: automatic conversion of the product detail title, main image and thumbnail succeeded, and a repeated manual conversion reported one already processed product with zero failures. On the live Brick Kits collection, the popup waited for completion and reported 18 converted products and one missing Rebrickable set (M69113), matching the visible page.

Firefox 162.0 was tested on 2026-12-10 using a temporary ZIP installation of the generated Firefox/MV2 files and a real API key. Verified:

- Saving the key, reopening Settings and reporting an unsupported page correctly.
- Automatic conversion of the M51213 product title, main image and thumbnail; repeating conversion reported one already processed product and zero failures.
- Clearing the product cache and successfully converting again after a page reload, with the saved key retained.
- Automatic conversion of 18 Brick Kits products; manual conversion correctly reported 18 already processed products and one missing set (M69113).
- Changing collection sorting to price ascending loaded different products, including N-prefixed IDs, which converted automatically. The final result was 18 already processed products and one missing set.
- Searching for M51213 converted the result title and image correctly.
- With the product cache cleared and a deliberately invalid key saved, conversion reported zero converted products and one failure with an explicit rejected-key message. Restoring the working key and retrying converted the product successfully without reloading the page.

Firefox initially stalled while loading the temporary extension; restarting Firefox and loading the ZIP resolved it without code changes. A live wishlist test was attempted: Marstoy reported “Saved successfully”, but the wishlist displayed no products and the product's saved count reverted after navigating back. A separate browser session without the extension also showed an empty guest wishlist (0 items) after saving a product. Conversion of a populated wishlist therefore remains unverified in the live browser; dynamically inserted wishlist fixtures are covered by automated tests.

## Screenshots

### Before and After Conversion - Product Search Page
**Before:**
![Before Conversion - Search Page](BeforeConversionSearch.png)

**After:**
![After Conversion - Search Page](AfterConversionSearch.png)

### Before and After Conversion - Specific Product Page
**Before:**
![Before Conversion - Product Page](BeforeConversionProduct.png)

**After:**
![After Conversion - Product Page](AfterConversionProduct.png)

## Contributions

Bug reports and improvements are welcome via [GitHub issues](https://github.com/BjornstadThomas/MarstoyIdConverter-Extension/issues). Include the relevant browser, page URL, observed behavior and expected behavior. Never include credentials.

## License and disclaimer

[MIT License](LICENSE). This project is not affiliated with LEGO, Marstoy or Rebrickable. Product matches rely on Marstoy's naming convention and can be incorrect.
