(function () {
    const API_KEY = '5311393c7a28c1d442297a87ecfd4098'; // Replace with your actual Rebrickable API key
    const debugMode = false; // Set to true to enable debug logs

    // -------------------------
    // Logging
    // -------------------------
    function logDebug(message, data = null) {
        if (debugMode) {
            const timestamp = new Date().toISOString();
            console.log(`[${timestamp}] ${message}`, data || '');
        }
    }

    // -------------------------
    // Cache helpers
    // -------------------------
    function getCacheItem(productId) {
        return new Promise((resolve) => {
            if (typeof chrome !== 'undefined' && chrome.storage) {
                chrome.storage.local.get(productId, (result) => {
                    if (chrome.runtime && chrome.runtime.lastError) {
                        logDebug('Error getting cache item from storage:', chrome.runtime.lastError);
                        resolve(null);
                    } else {
                        resolve(result[productId] || null);
                    }
                });
            } else {
                logDebug('chrome.storage.local is not available');
                resolve(null);
            }
        });
    }

    function setCacheItem(productId, data) {
        return new Promise((resolve) => {
            if (typeof chrome !== 'undefined' && chrome.storage) {
                chrome.storage.local.set({ [productId]: data }, () => {
                    if (chrome.runtime && chrome.runtime.lastError) {
                        logDebug('Error setting cache item in storage:', chrome.runtime.lastError);
                    } else {
                        logDebug(`Cache item for ${productId} successfully updated in chrome.storage.local.`);
                    }
                    resolve();
                });
            } else {
                logDebug('chrome.storage.local is not available');
                resolve();
            }
        });
    }

    function logCacheMetrics() {
        if (!(typeof chrome !== 'undefined' && chrome.storage)) return;
        chrome.storage.local.get(null, (items) => {
            const productKeys = Object.keys(items).filter(key => /^[MN]\d+$/.test(key));
            const itemCount = productKeys.length;
            const cacheSizeInBytes = new Blob([JSON.stringify(items)]).size;
            logDebug(`Cache contains ${itemCount} items, size: ${cacheSizeInBytes} bytes`);

            chrome.storage.local.getBytesInUse(null, (bytesInUse) => {
                logDebug(`Storage currently using ${bytesInUse} bytes`);
            });

            if (debugMode) {
                logDebug(`Cached data: ${JSON.stringify(items)}`);
            }
        });
    }

    // -------------------------
    // Rebrickable fetch
    // -------------------------
    async function fetchRebrickableData(productId) {
        const normalizedProductId = productId.toUpperCase();
        logDebug(`Normalized product ID: ${normalizedProductId}`);

        const cachedData = await getCacheItem(normalizedProductId);
        logCacheMetrics();

        if (cachedData) {
            logDebug(`Cache hit for product ID: ${normalizedProductId}`, cachedData);
            return cachedData;
        } else {
            logDebug(`Cache miss for product ID: ${normalizedProductId}`);
        }

        // Reverse the numeric part (M12345 -> 54321)
        const reversedId = productId.slice(1).split('').reverse().join('');
        logDebug(`Reversed ID for Rebrickable lookup: ${reversedId}`);

        const url = `https://rebrickable.com/api/v3/lego/sets/${reversedId}-1/`;
        logDebug(`Rebrickable API URL: ${url}`);

        const startTime = performance.now();

        try {
            const response = await fetch(url, {
                method: 'GET',
                headers: {
                    'Accept': 'application/json',
                    'Authorization': `key ${API_KEY}`
                }
            });

            const endTime = performance.now();
            logDebug(`Network request completed in ${(endTime - startTime).toFixed(2)} ms`);

            if (!response.ok) {
                if (response.status === 429) {
                    logDebug('Rebrickable rate-limited (429). Backing off for this product ID.');
                } else {
                    logDebug(`Failed to fetch data from Rebrickable (${response.status}) for product ID: ${normalizedProductId}`, response.statusText);
                }
                return null;
            }

            const data = await response.json();
            if (data && data.name) {
                const productName = String(data.name || '').trim();
                const productImageUrl = data.set_img_url || '';
                logDebug(`Product name found on Rebrickable: ${productName}`);
                logDebug(`Product image URL: ${productImageUrl}`);

                const payload = { name: productName, imageUrl: productImageUrl };
                await setCacheItem(normalizedProductId, payload);
                return payload;
            } else {
                logDebug(`Product name not found in Rebrickable data for product ID: ${normalizedProductId}`);
            }
        } catch (error) {
            logDebug(`Error fetching data from Rebrickable for product ID: ${normalizedProductId}`, error);
        }

        return null;
    }

    // -------------------------
    // DOM helpers
    // -------------------------
    const CARD_SELECTOR = 'product-item, a.product-item, .product-card-wrapper, li.product-block, .cart-item';

    function findProductImageElementFromTitle(titleEl) {
        const card = titleEl.closest(CARD_SELECTOR);
        if (!card) return null;

        // Shopline theme (current marstoy.com)
        let img = card.querySelector('img.block-product-image__image');
        if (img) return img;

        // Shopline cart line item: <div class="cart-item__picture"><a><img></a></div>
        img = card.querySelector('.cart-item__picture img');
        if (img) return img;

        // Shopline wishlist (lozy-loaded images)
        img = card.querySelector('img.lozad');
        if (img) return img;

        // Shopify Dawn-style theme (legacy marstoy.net)
        img = card.querySelector('a.card__media img');
        if (img) return img;

        img = card.querySelector('img.collection-hero__image')
            || card.querySelector('.card__inner img')
            || card.querySelector('img');
        return img || null;
    }

    // Wishlist rows sit outside any product card, so their thumbnail has to be
    // located from the row's own container.
    function findWishlistImageElement(titleEl) {
        // Guard: product-detail titles must fall through to the media gallery.
        if (!titleEl.matches || !titleEl.matches('p.p-text-wish_desc')) return null;

        let container = titleEl.closest('.p-cursor-pointer');
        if (!container) {
            container = titleEl;
            for (let depth = 0; depth < 4 && container.parentElement; depth++) {
                container = container.parentElement;
                if (container.querySelector('img')) break;
            }
        }
        if (!container) return null;
        return container.querySelector('img.lozad') || container.querySelector('img') || null;
    }

    const MAX_ATTEMPTS = 3;

    function markAsProcessed(node) {
        const card = node.closest(CARD_SELECTOR) || node;
        if (card) card.dataset.mstProcessed = '1';
    }

    // A failed lookup (rate limit, auth error, network blip) must not disqualify a
    // card forever, or the MutationObserver will never retry it. Allow a bounded
    // number of attempts, then give up so we don't loop indefinitely.
    function markAttemptFailed(node) {
        const card = node.closest(CARD_SELECTOR) || node;
        if (!card) return;
        const attempts = parseInt(card.dataset.mstAttempts || '0', 10) + 1;
        card.dataset.mstAttempts = String(attempts);
        if (attempts >= MAX_ATTEMPTS) {
            logDebug(`Giving up on card after ${attempts} failed attempts.`);
            card.dataset.mstProcessed = '1';
        }
    }

    function settleCard(node, ok) {
        if (ok) markAsProcessed(node); else markAttemptFailed(node);
    }

    function isProcessed(node) {
        const card = node.closest(CARD_SELECTOR) || node;
        return !!(card && card.dataset.mstProcessed === '1');
    }

    // -------------------------
    // Update title + image
    // -------------------------
    function applyImage(img, rebrickableData) {
        if (!img || !rebrickableData.imageUrl) return false;
        img.src = rebrickableData.imageUrl;
        img.srcset = [
            `${rebrickableData.imageUrl} 375w`,
            `${rebrickableData.imageUrl} 540w`,
            `${rebrickableData.imageUrl} 720w`,
            `${rebrickableData.imageUrl} 800w`
        ].join(', ');
        img.alt = rebrickableData.name;
        return true;
    }

    async function updateProductTitleAndImage(productTitleElement, productId) {
        logDebug(`Updating product with ID: ${productId}`);

        const rebrickableData = await fetchRebrickableData(productId);
        const invalidKeywords = ["Plates", "Beams", "Bricks", "Miscellaneous"];

        if (!rebrickableData) {
            // Fetch failed (401 / 429 / network). Signal failure so the card stays retryable.
            logDebug('No data returned from Rebrickable; leaving card for a later retry.');
            return false;
        }

        if (invalidKeywords.some(keyword => rebrickableData.name.includes(keyword))) {
            // A valid answer we deliberately ignore - retrying would not change it.
            logDebug('Rebrickable title looks like a parts listing; skipping.');
            return true;
        }

        productTitleElement.textContent = rebrickableData.name.replace(/\s+/g, ' ').trim();
        if (productTitleElement.hasAttribute('title')) {
            productTitleElement.setAttribute('title', productTitleElement.textContent);
        }
        logDebug(`Updated product title to: ${rebrickableData.name}`);

        const insideCard = productTitleElement.closest(CARD_SELECTOR);
        if (!insideCard) {
            // Wishlist rows first: their image lives in the row container, not a card.
            const wishlistImg = findWishlistImageElement(productTitleElement);
            if (applyImage(wishlistImg, rebrickableData)) {
                logDebug(`Updated wishlist image to: ${rebrickableData.imageUrl}`);
                return true;
            }

            // Product detail page: title sits outside any card, so update the gallery.
            const galleryImgs = document.querySelectorAll(
                'img.media-gallery__image, img.media-gallery__thumbnail-image'
            );
            let updated = 0;
            galleryImgs.forEach((img) => { if (applyImage(img, rebrickableData)) updated++; });
            if (!updated) {
                if (applyImage(document.querySelector('img.collection-hero__image'), rebrickableData)) updated++;
            }
            logDebug(`Updated ${updated} detail-page image(s) to: ${rebrickableData.imageUrl}`);
            return true;
        }

        const productImageElement = findProductImageElementFromTitle(productTitleElement);

        if (applyImage(productImageElement, rebrickableData)) {
            logDebug(`Updated product image to: ${rebrickableData.imageUrl}`);
        } else {
            logDebug('Product image element not found or no image URL provided.');
        }
        return true;
    }

    // -------------------------
    // Page processors
    // -------------------------
    function processProductPage() {
        logDebug('Processing product page...');
        const productTitleElement = document.querySelector(
            'h1.product-detail__title, h1.product__title, h1.product-title, h1.product-info__header_title.dj_skin_product_title'
        );
        if (!productTitleElement) {
            logDebug('Product title element not found on product page.');
            return;
        }
        if (isProcessed(productTitleElement)) return;

        // Prefer extracting the ID from the URL (e.g. /products/moc-m87077-parts-kit)
        const urlPath = location.pathname;
        // Marstoy uses both M and N prefixes (e.g. m82367, moc-n40977-parts-packs).
        let match = urlPath.match(/\/products\/(?:moc-)?([mn])(\d+)\b/i);
        let productId = match ? `${match[1].toUpperCase()}${match[2]}` : null;

        // Fallback: scan text on page if needed
        if (!productId) {
            const text = `${productTitleElement.textContent} ${document.body.innerText}`;
            const idMatch = text.match(/\b([MN])\s?(\d+)\b/i);
            if (idMatch) productId = `${idMatch[1].toUpperCase()}${idMatch[2]}`;
        }

        if (productId) {
            logDebug(`Product ID found: ${productId}`);
            Promise.resolve(updateProductTitleAndImage(productTitleElement, productId))
                .then((ok) => settleCard(productTitleElement, ok))
                .catch(() => settleCard(productTitleElement, false));
        } else {
            logDebug('Product ID not found on product page.');
        }
    }

    function findTitleElementInCard(card) {
        // Shopline: <a class="block-product-title"><span>Title</span></a>
        // Target the span so theme clamp styling on the span is preserved.
        return card.querySelector('a.block-product-title span')
            || card.querySelector('a.block-product-title')
            // Legacy Shopify Dawn
            || card.querySelector('h3.product__title')
            || card.querySelector('a.full-unstyled-link .visually-hidden')
            // Shopline cart: <div class="cart-item__title"><a href="/products/moc-m09311-...">Title</a></div>
            || card.querySelector('.cart-item__title a')
            // Shopline wishlist: <div title="MOC Mxxxxx ...">…</div>
            || card.querySelector('div[title]');
    }

    function extractProductIdFromCard(card, titleEl) {
        // Shopline exposes the handle directly, e.g. "moc-m37311-parts-kit"
        const handle = (card.getAttribute && card.getAttribute('data-product-handle')) || '';
        let m = handle.match(/\b([mn])(\d+)/i);
        if (m) return `${m[1].toUpperCase()}${m[2]}`;

        const link = (card.matches && card.matches('a[href*="/products/"]'))
            ? card
            : card.querySelector('a[href*="/products/"]');
        if (link && link.href) {
            // Require an explicit m/n before the digits so Shopline's
            // purely-numeric wishlist URLs don't get mis-identified.
            m = link.href.match(/\/products\/(?:moc-)?([mn])(\d+)\b/i);
            if (m) return `${m[1].toUpperCase()}${m[2]}`;
        }

        if (titleEl) {
            const titleText = `${titleEl.textContent} ${titleEl.getAttribute('title') || ''}`;
            m = titleText.match(/\b([MN])\s?(\d+)\b/i);
            if (m) return `${m[1].toUpperCase()}${m[2]}`;
        }
        return null;
    }

    function processProductListingPage() {
        logDebug('Processing product listing page...');

        const cards = document.querySelectorAll(CARD_SELECTOR);
        cards.forEach((card, index) => {
            if (isProcessed(card)) return;

            const titleEl = findTitleElementInCard(card);
            if (!titleEl) {
                logDebug(`No title element in card ${index}.`);
                return;
            }

            const productId = extractProductIdFromCard(card, titleEl);
            if (!productId) {
                logDebug(`No product ID found for card ${index}.`);
                return;
            }

            logDebug(`Product ID found for card ${index}: ${productId}`);
            Promise.resolve(updateProductTitleAndImage(titleEl, productId))
                .then((ok) => settleCard(titleEl, ok))
                .catch(() => settleCard(titleEl, false));
        });
    }

    function processWishlistPage() {
        logDebug('Processing wishlist page...');
        const productTitleElements = document.querySelectorAll('p.p-text-wish_desc');

        productTitleElements.forEach((element, index) => {
            if (isProcessed(element)) return;

            const productIdText = element.textContent.trim();
            const productIdMatch = productIdText.match(/[MN]\d+/);

            if (productIdMatch) {
                const productId = productIdMatch[0];
                logDebug(`Product ID found for wishlist item ${index}: ${productId}`);
                Promise.resolve(updateProductTitleAndImage(element, productId))
                    .then((ok) => settleCard(element, ok))
                    .catch(() => settleCard(element, false));
            } else {
                logDebug(`No product ID found for wishlist item ${index}.`);
                // element.textContent += ' (No ID found)'; // optional debug
            }
        });
    }

    // -------------------------
    // Page detection
    // -------------------------
    function determineAndProcessPage() {
        if (document.querySelector('h1.product-detail__title, h1.product__title, h1.product-title, h1.product-info__header_title.dj_skin_product_title')) {
            processProductPage();
        } else if (document.querySelector('p.p-text-wish_desc')) {
            processWishlistPage();
        } else if (document.querySelector(CARD_SELECTOR + ', h3.product__title')) {
            processProductListingPage();
        } else {
            logDebug('Page type not recognized; defaulting to listing processing.');
            processProductListingPage();
        }
    }

    // -------------------------
    // MutationObserver for dynamic content
    // -------------------------
    let listingDebounce;
    function debounce(fn, ms) {
        return (...args) => {
            clearTimeout(listingDebounce);
            listingDebounce = setTimeout(() => fn(...args), ms);
        };
    }

    function observeDom() {
        const rerun = debounce(() => {
            if (document.querySelector(CARD_SELECTOR + ', h3.product__title')) {
                logDebug('DOM changed: re-processing listing page');
                processProductListingPage();
            }
        }, 300);

        const obs = new MutationObserver(rerun);
        obs.observe(document.body, { childList: true, subtree: true });
    }

    // -------------------------
    // Runtime message listener
    // -------------------------
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
        chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
            if (request && request.action === 'convert') {
                logDebug('Manual conversion triggered.');
                determineAndProcessPage();
                sendResponse && sendResponse({ status: 'Update complete!' });
            }
        });
    }

    // -------------------------
    // Kickoff
    // -------------------------
    determineAndProcessPage(); // initial pass
    observeDom();              // keep up with lazy-loaded / dynamically injected cards
})();