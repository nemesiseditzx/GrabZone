/*!
 * GrabZone price sync.
 *
 * Bug this fixes: the product page printed products.price while the variation picker
 * charged the selected variation's sale_price/regular_price (cart.js reads exactly
 * that). 13 published products had the two disagree - one by 1,030 taka - so the
 * customer was charged something other than the price they were shown.
 *
 * The variation rows are the source of truth here, because that is what checkout
 * charges. We show their range ("2,300 - 2,450") when they disagree, and the exact
 * price of the current picker selection as soon as every option is chosen.
 */
(function () {
  "use strict";

  var state = { productId: null, variations: [], product: null, ready: false };

  function money(n) {
    return "\u09F3" + Number(n || 0).toLocaleString("en-BD");
  }
  function priceOf(v) {
    var n = Number(v && (v.sale_price != null && v.sale_price !== "" ? v.sale_price : v.regular_price));
    return Number.isFinite(n) && n > 0 ? n : 0;
  }
  function productId() {
    var p = new URLSearchParams(location.search);
    return p.get("id") || p.get("product_id") || p.get("product") || "";
  }

  /* ---- replace the headline price, keeping .old and the savings badge ---- */
  function setHeadline(priceBox, text) {
    if (!priceBox) return;
    var span = priceBox.querySelector(".gz-price-now");
    if (!span) {
      span = document.createElement("span");
      span.className = "gz-price-now";
      priceBox.insertBefore(span, priceBox.firstChild);
      // blank the original raw price text nodes (leave .old / .gzp-savings alone)
      Array.prototype.slice.call(priceBox.childNodes).forEach(function (n) {
        if (n.nodeType === 3 && /\d/.test(n.nodeValue || "") && n !== span) n.nodeValue = "";
      });
    }
    if (span.textContent !== text) span.textContent = text;

    // keep the SAVE badge honest: it was computed from the old headline price
    var oldEl = priceBox.querySelector(".old");
    var badge = priceBox.querySelector(".gzp-savings");
    if (oldEl && badge) {
      var was = Number(String(oldEl.textContent || "").replace(/[^\d.]/g, ""));
      var now = Number(String(text).replace(/[^\d.]/g, "").split("-")[0]) || 0;
      if (was > 0 && now > 0 && was > now) {
        var save = was - now;
        var pct = Math.round((save / was) * 100);
        badge.textContent = "SAVE \u09F3" + save.toLocaleString("en-BD") + " \u00B7 " + pct + "%";
      } else if (now >= was && was > 0) {
        badge.remove();
      }
    }
    priceBox.dataset.gzPriceSynced = "1";
  }

  function headlineFor(prices) {
    if (!prices.length) return null;
    var min = Math.min.apply(null, prices);
    var max = Math.max.apply(null, prices);
    return min === max ? money(min) : money(min) + " \u2013 " + money(max);
  }

  /* ---- picker: show the price of the exact combination being chosen ---- */
  function selectedOptions(card) {
    var out = {};
    card.querySelectorAll("button.selected[data-n]").forEach(function (b) {
      out[b.dataset.n] = b.dataset.v;
    });
    return out;
  }

  function matchVariation(sel) {
    var keys = Object.keys(sel);
    if (!keys.length) return null;
    return (
      state.variations.find(function (v) {
        var opts = v.options || {};
        return Object.keys(opts).length === keys.length && keys.every(function (k) {
          return String(opts[k]) === String(sel[k]);
        });
      }) || null
    );
  }

  function paintPickerPrice(card) {
    var go = card.querySelector(".gz-vp-go");
    if (!go) return;
    var sel = selectedOptions(card);
    var total = Object.keys(sel).length;
    var expected = 0;
    (state.variations[0] && state.variations[0].options ? Object.keys(state.variations[0].options) : []).forEach(function () {
      expected++;
    });
    var v = matchVariation(sel);
    var box = card.querySelector(".gz-vp-price");
    if (!v) {
      if (box) box.remove();
      return;
    }
    if (!box) {
      box = document.createElement("p");
      box.className = "gz-vp-price";
      go.parentNode.insertBefore(box, go);
    }
    box.textContent = money(priceOf(v));
    var detail = document.querySelector("#productDetail .detail-price");
    if (detail) setHeadline(detail, money(priceOf(v)));
    var bar = document.getElementById("gzpBuyBar");
    if (bar) {
      var target = bar.querySelector(".gzp-bb-price, .gz-price-now, strong");
      if (target) target.textContent = money(priceOf(v));
    }
  }

  function watchPickers() {
    var seen = new WeakSet();
    var scan = function () {
      document.querySelectorAll(".gz-vp-card").forEach(function (card) {
        if (seen.has(card)) return;
        seen.add(card);
        paintPickerPrice(card);
        new MutationObserver(function () {
          paintPickerPrice(card);
        }).observe(card, { subtree: true, attributes: true, attributeFilter: ["class"] });
      });
    };
    scan();
    new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
  }

  /* ---- r2.dev public URLs -> same-origin media proxy ---- */
  function normaliseImages(root) {
    (root || document).querySelectorAll("img[src*='.r2.dev/']").forEach(function (img) {
      var url = img.getAttribute("src") || "";
      var at = url.indexOf(".r2.dev/");
      if (at < 0) return;
      img.src = "/api/marketplace/media/" + encodeURIComponent(url.slice(at + 8));
    });
  }

  function paintHeadlineWhenReady(label, tries) {
    var detail = document.querySelector("#productDetail .detail-price");
    if (detail) { setHeadline(detail, label); return; }
    if ((tries || 0) > 40) return;
    setTimeout(function () { paintHeadlineWhenReady(label, (tries || 0) + 1); }, 120);
  }

  function load() {
    state.productId = productId();
    if (!state.productId) return;
    fetch("/api/marketplace/variations?product_id=" + encodeURIComponent(state.productId), { cache: "no-store", credentials: "include" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d) return;
        state.product = d.product || null;
        state.variations = (d.variations || []).filter(function (v) { return v && v.status !== "Disabled"; });
        state.ready = true;
        var prices = state.variations.map(priceOf).filter(function (n) { return n > 0; });
        var label = headlineFor(prices);
        if (label) paintHeadlineWhenReady(label, 0);
        normaliseImages(document);
        watchPickers();
      })
      .catch(function () { /* keep the server-rendered price */ });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", load);
  else load();

  // images injected later by the card renderers
  new MutationObserver(function (muts) {
    muts.forEach(function (m) {
      m.addedNodes && m.addedNodes.forEach && m.addedNodes.forEach(function (n) {
        if (n.nodeType === 1) normaliseImages(n);
      });
    });
  }).observe(document.documentElement, { childList: true, subtree: true });

  window.GrabZonePriceSync = { reload: load, normaliseImages: normaliseImages, state: state };
})();
