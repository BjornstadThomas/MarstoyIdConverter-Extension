# Changelog

## 2.2.0 — 2026-12-10

- Support current Marstoy product, collection and search layouts, M/N identifiers, responsive images and dynamically inserted product cards.
- Configure your own Rebrickable API key in Settings. The key stays in local extension storage and is sent only to Rebrickable.
- Move lookups to the background, serialize requests, respect rate limits and reuse successful results for seven days. Add a cache-clear control.
- Report completed conversions, skipped products and failures accurately, including rejected keys and missing sets.
- Generate Chrome and Firefox builds from shared source, with 29 automated tests and GitHub Actions validation.
- Provide separate Chrome MV3 and unsigned Firefox MV2 ZIP packages with SHA-256 checksums. Chrome MV2 remains in the repository for legacy use.

### Installation

Download the ZIP for your browser and extract it. For Chrome, enable Developer mode at `chrome://extensions`, choose **Load unpacked**, and select the extracted directory. For Firefox, use **Load Temporary Add-on** at `about:debugging#/runtime/this-firefox` and select the extracted `manifest.json` (or the ZIP itself). Firefox must load the temporary add-on again after a browser restart. No signed Firefox package is supplied.

Open Settings and save your own Rebrickable API key, then reload open Marstoy tabs. If upgrading from a version with the key edited into `content.js`, enter it in Settings once.

### Validation and known limitations

Product details, collections, search results, dynamic sorting, cache clearing, manual status and invalid-key recovery were tested in actual browsers; see the README for browser-specific evidence. All 29 automated tests pass.

Some Marstoy IDs have no matching Rebrickable set, and the reverse-number convention does not guarantee a correct match. A populated live wishlist remains unverified: Marstoy showed an empty guest wishlist after saving a product, both with the extension and in a separate browser session without it. Automated tests cover dynamically inserted wishlist cards and legacy layouts.
