/*!
 * GrabZone image guard
 * Every product/brand image gets: async decoding, a shimmer while loading, one
 * cache-busting retry on error, and a branded placeholder if it still fails.
 * A slow or blocked network can no longer show a broken-image icon.
 */
(function () {
  if (window.__gzImgGuard) return;
  window.__gzImgGuard = 1;

  var PLACEHOLDER =
    'data:image/svg+xml;charset=UTF-8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">' +
        '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
        '<stop offset="0" stop-color="#fdf3e8"/><stop offset="1" stop-color="#f0e7da"/>' +
        '</linearGradient></defs>' +
        '<rect width="400" height="400" fill="url(#g)"/>' +
        '<g fill="none" stroke="#c9b9a4" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">' +
        '<path d="M132 148h136l-14 132H146z"/><path d="M168 148a32 32 0 0 1 64 0"/>' +
        '</g>' +
        '<text x="200" y="330" font-family="system-ui,sans-serif" font-size="20" font-weight="700" ' +
        'fill="#a08c72" text-anchor="middle">GrabZone</text>' +
      '</svg>'
    );

  var WATCH = '.product-image img, .gallery-main img, .mp-product-image img, ' +
    '.gz-product-card img, .mp-brand-banner img, .mp-brand-logo img, .gallery-thumbs img, ' +
    '.gz-billboard img, .gz-home-brand-banner img';

  function wrapOf(img) {
    return img.closest('.product-image, .gallery-main, .mp-product-image, .gallery-thumbs, .mp-brand-banner, .mp-brand-logo');
  }

  function settle(img) {
    img.classList.add('gzi-loaded');
    var w = wrapOf(img);
    if (w) w.classList.remove('gzi-pending');
  }

  function failed(img) {
    if (img.dataset.gziRetried !== '1') {
      img.dataset.gziRetried = '1';
      var src = img.getAttribute('src') || '';
      if (src) {
        var bust = src + (src.indexOf('?') > -1 ? '&' : '?') + 'gzr=' + Date.now();
        var probe = new Image();
        probe.onload = function () { img.src = bust; };
        probe.onerror = function () { img.src = PLACEHOLDER; settle(img); };
        probe.src = bust;
        return;
      }
    }
    img.src = PLACEHOLDER;
    settle(img);
  }

  function guard(img) {
    if (!img || img.dataset.gziBound === '1') return;
    img.dataset.gziBound = '1';
    /* the product renderer ships onerror="this.src='/favicon.png'", which is why
       a failed product photo showed the tiny horse logo instead of a real
       placeholder. Drop that inline handler so this layer decides. */
    img.removeAttribute('onerror');
    img.onerror = null;
    img.decoding = 'async';
    if (!img.getAttribute('loading')) img.setAttribute('loading', 'lazy');
    img.classList.add('gzi-img');

    img.addEventListener('load', function () { settle(img); });
    img.addEventListener('error', function () { failed(img); });

    var w = wrapOf(img);
    if (w) w.classList.add('gzi-wrap');

    if (img.complete) {
      if (img.naturalWidth > 0) settle(img);
      else failed(img);
    } else if (w) {
      w.classList.add('gzi-pending');
    }
  }

  function scan(root) {
    (root || document).querySelectorAll(WATCH).forEach(guard);
  }

  function boot() {
    scan(document);
    /* the grids are re-rendered after every filter/page change */
    var mo = new MutationObserver(function (records) {
      for (var i = 0; i < records.length; i++) {
        var added = records[i].addedNodes;
        for (var j = 0; j < added.length; j++) {
          var n = added[j];
          if (n.nodeType !== 1) continue;
          if (n.tagName === 'IMG') guard(n);
          else scan(n);
        }
      }
    });
    mo.observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
