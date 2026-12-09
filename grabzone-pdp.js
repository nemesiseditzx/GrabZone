/*!
 * GrabZone — PDP patterns (Amazon / Walmart / Home Depot derived)
 *
 * Builds the commerce furniture the big sites all share, without touching the
 * existing renderer:
 *   - breadcrumb (Home › Category › Product)
 *   - "SAVE ৳x (y%)" badge next to the price
 *   - three-item trust/delivery row
 *   - "About this item" bullet list from the description
 *   - sticky mobile buy bar with price + Add to Cart
 *
 * Only claims the store actually makes are used (Cash on Delivery, delivery
 * across Bangladesh, published return policy) — no invented delivery dates.
 */
(function () {
  "use strict";

  if (window.__gzpLoaded) return;
  window.__gzpLoaded = true;

  var root = null;
  var built = false;

  function money(n) {
    return "৳" + Number(n || 0).toLocaleString("en-BD", { maximumFractionDigits: 0 });
  }

  function num(text) {
    var m = String(text || "").replace(/[^\d.]/g, "");
    return m ? Number(m) : 0;
  }

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* ------------------------------------------------------------ breadcrumb */
  function addBreadcrumb(detail) {
    if (document.querySelector(".gzp-breadcrumb")) return;

    var eyebrow = detail.querySelector(".eyebrow");
    var h1 = detail.querySelector("h1");
    var category = eyebrow ? (eyebrow.textContent || "").trim() : "";
    var name = h1 ? (h1.textContent || "").trim() : "";

    var bar = document.createElement("nav");
    bar.className = "gzp-breadcrumb";
    bar.setAttribute("aria-label", "Breadcrumb");

    var html = '<a href="/">Home</a><span class="sep">›</span>';
    html += '<a href="/#shop">Shop</a>';
    if (category) {
      html += '<span class="sep">›</span><a href="/#shop">' + esc(category) + "</a>";
    }
    html += '<span class="sep">›</span><span class="here">' + esc(name) + "</span>";
    bar.innerHTML = html;

    detail.parentElement.insertBefore(bar, detail);
  }

  /* ------------------------------------------------------- savings + trust */
  function addPriceExtras(detail) {
    var priceBox = detail.querySelector(".detail-price");
    if (!priceBox || priceBox.dataset.gzpDone === "1") return;
    priceBox.dataset.gzpDone = "1";

    var oldEl = priceBox.querySelector(".old");
    var oldPrice = oldEl ? num(oldEl.textContent) : 0;
    var priceText = (priceBox.textContent || "").replace(oldEl ? oldEl.textContent : "", "");
    var current = num(priceText);

    if (oldPrice > current && current > 0) {
      var save = oldPrice - current;
      var pct = Math.round((save / oldPrice) * 100);
      var badge = document.createElement("span");
      badge.className = "gzp-savings";
      badge.textContent = "SAVE " + money(save) + " · " + pct + "%";
      priceBox.appendChild(badge);
    }

    /* trust row — only claims the store already publishes */
    if (!detail.querySelector(".gzp-trust")) {
      var trust = document.createElement("div");
      trust.className = "gzp-trust";
      trust.innerHTML =
        '<div class="gzp-trust-item"><span aria-hidden="true">🚚</span><span>সারা বাংলাদেশে ডেলিভারি<small>৬৪ জেলা · কুরিয়ার</small></span></div>' +
        '<div class="gzp-trust-item"><span aria-hidden="true">💵</span><span>ক্যাশ অন ডেলিভারি<small>পণ্য হাতে পেয়ে পেমেন্ট</small></span></div>' +
        '<div class="gzp-trust-item"><span aria-hidden="true">🛡️</span><span>রিটার্ন ও রিফান্ড<small><a href="/policies" style="color:inherit">নীতিমালা দেখুন</a></small></span></div>';
      priceBox.insertAdjacentElement("afterend", trust);
    }
  }

  /* --------------------------------------------------- "about this item" list */
  function addAbout(detail) {
    var desc = detail.querySelector(".detail-desc");
    if (!desc || desc.dataset.gzpDone === "1") return;
    desc.dataset.gzpDone = "1";

    var raw = (desc.textContent || "").trim();
    if (!raw) return;

    var lines = raw.split(/\r?\n/).map(function (l) {
      return l.replace(/^[-•*\s]+/, "").trim();
    }).filter(function (l) { return l.length > 1; });

    /* prose stays prose; only structured text becomes a bullet list */
    if (lines.length < 3) return;

    var wrap = document.createElement("div");
    wrap.className = "gzp-about";
    wrap.innerHTML =
      "<h2>About this item</h2><ul>" +
      lines.map(function (l) { return "<li>" + esc(l) + "</li>"; }).join("") +
      "</ul>";

    desc.style.display = "none";
    desc.parentElement.insertBefore(wrap, desc);
  }

  /* current price = price box text minus the strike-through and the badge we
     inserted, otherwise the bar shows "৳500,550,509" */
  function currentPrice(priceBox) {
    if (!priceBox) return 0;
    var clone = priceBox.cloneNode(true);
    var junk = clone.querySelectorAll(".old, .gzp-savings");
    for (var i = 0; i < junk.length; i++) junk[i].remove();
    return num(clone.textContent);
  }

  /* ------------------------------------------------------- sticky buy bar */
  function addBuyBar(detail) {
    if (document.getElementById("gzpBuyBar")) return;

    var priceBox = detail.querySelector(".detail-price");
    var current = money(currentPrice(priceBox));
    var oldEl = priceBox ? priceBox.querySelector(".old") : null;

    var bar = document.createElement("div");
    bar.id = "gzpBuyBar";
    bar.innerHTML =
      '<div class="gzp-bar-price"><b>' + esc(current) + "</b>" +
      (oldEl ? "<s>" + esc(oldEl.textContent.replace(/\s+/g, " ").trim()) + "</s>" : "") +
      "</div><button type=\"button\">Add to Cart</button>";
    document.body.appendChild(bar);

    /* resolve the real add button at click time: cart.js decorates
       .dm-box after this layer runs */
    function findAddButton() {
      var el = document.getElementById("gzProductAdd");
      if (el) return el;

      var inBox = detail.querySelectorAll(".dm-box button");
      for (var i = 0; i < inBox.length; i++) {
        if (/add to cart|কার্ট/i.test(inBox[i].textContent || "")) return inBox[i];
      }

      var all = document.querySelectorAll("button");
      for (var j = 0; j < all.length; j++) {
        if (/^\s*add to cart\s*$/i.test(all[j].textContent || "")) return all[j];
      }
      return null;
    }

    bar.querySelector("button").addEventListener("click", function () {
      var target = findAddButton();
      if (target) {
        target.click();
        return;
      }
      /* nothing to click yet — take the reader to the buy box */
      var box = detail.querySelector(".dm-box");
      if (box) box.scrollIntoView({ behavior: "smooth", block: "center" });
    });

    var show = function () {
      var y = window.scrollY || 0;
      bar.classList.toggle("show", y > 260);
    };
    window.addEventListener("scroll", show, { passive: true });
    show();
  }

  /* ------------------------------------------------------------------ boot */
  function build() {
    root = document.getElementById("productDetail");
    if (!root || built) return;
    if (!root.querySelector("h1")) return; /* still rendering */

    document.body.classList.add("gz-pdp");
    addBreadcrumb(root);
    addPriceExtras(root);
    addAbout(root);
    addBuyBar(root);
    built = true;
  }

  function start() {
    build();
    if (built) return;

    var tries = 0;
    var timer = setInterval(function () {
      build();
      if (built || ++tries > 40) clearInterval(timer);
    }, 250);

    if ("MutationObserver" in window) {
      var mo = new MutationObserver(function () {
        build();
        if (built) mo.disconnect();
      });
      mo.observe(document.body, { childList: true, subtree: true });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
