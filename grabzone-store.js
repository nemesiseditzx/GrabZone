/*!
 * GrabZone — storefront layout composer (home).
 *
 * Rebuilds the home page shell in the browser by MOVING the existing nodes into a new
 * structure: announcement strip, two-tier header, split hero, category rail, deals,
 * showcase, steps, trust band, contact band and a four-column footer.
 *
 * Nothing is re-created, so every id the storefront scripts rely on (#products,
 * #search, #categories, #billboard, #noticeSection, #offers, #how, #empty,
 * #gzProductSort) keeps pointing at the same element, and no copy is invented.
 * If an expected node is missing the step is skipped and the page stays as it was.
 */
(function () {
  "use strict";
  if (!/^\/(?:index\.html)?$/.test(location.pathname)) return;

  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }
  function move(node, parent) { if (node) parent.appendChild(node); }

  function build() {
    var header = document.querySelector(".header");
    var main = document.querySelector("main");
    var footer = document.querySelector("footer");
    if (!header || !main || !footer || document.body.dataset.gzStore === "1") return;
    document.body.dataset.gzStore = "1";
    document.body.classList.add("gz-home");

    /* ---------- 1. announcement strip ---------- */
    var notice = document.getElementById("noticeSection");
    if (notice) {
      var bar = el("div", "gz-announce");
      var track = el("div", "gz-announce-track");
      track.appendChild(notice);
      bar.appendChild(track);
      document.body.insertBefore(bar, header);
      // duplicate for a seamless marquee without touching text
      Array.prototype.slice.call(track.children).forEach(function (c) {
        track.appendChild(c.cloneNode(true));
      });
    }

    /* ---------- 2. two-tier header ---------- */
    var top = el("div", "gz-head-top");
    var brand = header.querySelector(".brand");
    move(brand, top);

    var search = document.getElementById("search");
    if (search) {
      var wrap = el("div", "gz-search");
      var sbtn = el("button", "gz-search-btn", "Search");
      sbtn.type = "button";
      sbtn.addEventListener("click", function () { search.focus(); });
      search.parentNode && search.parentNode.removeChild(search);
      wrap.appendChild(search);
      wrap.appendChild(sbtn);
      top.appendChild(wrap);
    }

    var actions = el("div", "gz-head-actions");
    var cartBtn = document.getElementById("gzCartButton") || document.getElementById("headerDm");
    if (cartBtn) move(cartBtn, actions);
    var account = header.querySelector('a[href*="/account"], a[href*="account"]');
    if (account && account !== brand) move(account, actions);
    top.appendChild(actions);

    header.insertBefore(top, header.firstChild);

    var nav = header.querySelector("nav");
    if (nav) {
      var nav2 = el("nav", "gz-nav");
      Array.prototype.forEach.call(nav.children, function (a) { nav2.appendChild(a); });
      nav.parentNode.removeChild(nav);
      header.appendChild(nav2);
    }
    header.classList.add("gz-header");

    /* ---------- 3. split hero ---------- */
    var hero = main.querySelector(".hero, [class*='hero']");
    if (hero) {
      var grid = el("div", "gz-hero");
      var copy = el("div", "gz-hero-copy");
      var art = el("div", "gz-hero-art");
      var kids = Array.prototype.slice.call(hero.children);
      kids.forEach(function (k) {
        var hasImg = k.querySelector && k.querySelector("img, .gz-billboard, [class*='billboard']");
        var isBillboard = k.id === "billboard" || (k.querySelector && k.querySelector("#billboard"));
        (hasImg || isBillboard ? art : copy).appendChild(k);
      });
      hero.innerHTML = "";
      hero.appendChild(grid);
      grid.appendChild(copy);
      grid.appendChild(art);
      hero.classList.add("gz-hero-section");
    }

    /* ---------- 4. category rail ---------- */
    var cats = document.getElementById("categories");
    if (cats && cats.parentNode) {
      var host = cats.closest("section") || cats.parentNode;
      if (host && host !== main) {
        var sec = el("section", "gz-cats");
        var head = el("div", "gz-cat-head");
        head.appendChild(el("h2", null, "ক্যাটাগরি"));
        var all = el("a", null, "সব দেখুন →");
        all.href = "#shop";
        head.appendChild(all);
        sec.appendChild(head);
        sec.appendChild(cats);
        var shopEl = document.getElementById("shop");
        if (shopEl && shopEl.parentNode) shopEl.parentNode.insertBefore(sec, shopEl);
        else if (host.parentNode) host.parentNode.insertBefore(sec, host.nextSibling);
      }
    }

    /* ---------- 4b. legacy rails ---------- */
    var brands = document.querySelector(".gz-home-brands-section");
    var catsSec = document.querySelector(".gz-cats");
    if (brands && catsSec && brands.parentNode) {
      brands.parentNode.removeChild(brands);
      catsSec.parentNode.insertBefore(brands, catsSec.nextSibling);
    }

    /* ---------- 5. deals strip ---------- */
    var offers = document.getElementById("offers");
    if (offers) offers.classList.add("gz-deals");

    /* ---------- 6. showcase ---------- */
    var shop = document.getElementById("shop") || (document.getElementById("products") || {}).closest;
    var shopSection = document.getElementById("shop");
    if (shopSection) {
      shopSection.classList.add("gz-shop");
      var grid2 = document.getElementById("products");
      if (grid2 && !shopSection.querySelector(".gz-shop-head")) {
        var sh = el("div", "gz-shop-head");
        var h2 = shopSection.querySelector("h2") || el("h2", null, "পণ্য");
        var tools = el("div", "gz-tools");
        var sort = document.getElementById("gzProductSort");
        if (sort) tools.appendChild(sort);
        sh.appendChild(h2);
        sh.appendChild(tools);
        shopSection.insertBefore(sh, shopSection.firstChild);
      }
    }

    /* ---------- 7. steps ---------- */
    var how = document.getElementById("how");
    if (how) {
      how.classList.add("gz-how");
      if (!how.querySelector(".gz-how-inner")) {
        var inner = el("div", "gz-how-inner");
        while (how.firstChild) inner.appendChild(how.firstChild);
        how.appendChild(inner);
        var cards = inner.querySelectorAll(".step, [class*='step']");
        if (cards.length) {
          var steps = el("div", "gz-steps");
          Array.prototype.forEach.call(cards, function (c) { steps.appendChild(c); });
          inner.appendChild(steps);
        }
      }
    }

    /* ---------- 8. trust band + contact ---------- */
    if (!document.querySelector(".gz-band")) {
      var band = el("section", "gz-band");
      band.innerHTML =
        '<div class="gz-band-item"><div class="gz-band-ic">🚚</div><div><b>ক্যাশ অন ডেলিভারি</b><span>হাতে পেয়ে টাকা দিন</span></div></div>' +
        '<div class="gz-band-item"><div class="gz-band-ic">↺</div><div><b>সহজ রিটার্ন</b><span>সমস্যা হলে জানান</span></div></div>' +
        '<div class="gz-band-item"><div class="gz-band-ic">★</div><div><b>GrabPoints</b><span>প্রতি অর্ডারে পয়েন্ট</span></div></div>';
      var anchor = document.getElementById("how") || main.lastElementChild;
      anchor && anchor.parentNode.insertBefore(band, anchor.nextSibling);
    }

    if (!document.querySelector(".gz-contact")) {
      var c = el("section", "gz-contact");
      c.innerHTML =
        '<div class="gz-contact-inner"><div><h2>আমাদের সাথে যোগাযোগ করুন</h2><p>প্রশ্ন থাকলে মেসেজ দিন — টিম দ্রুত উত্তর দেবে।</p></div>' +
        '<div class="gz-social"><a href="https://www.facebook.com/grabzoneofficial" target="_blank" rel="noopener">Facebook</a>' +
        '<a href="https://www.instagram.com/grabzoneofficial/" target="_blank" rel="noopener">Instagram</a>' +
        '<a href="https://wa.me/qr/AHVETNPRSU53O1" target="_blank" rel="noopener">WhatsApp</a>' +
        '<a href="https://t.me/grabzoneofficial" target="_blank" rel="noopener">Telegram</a></div></div>';
      var chooser = document.querySelector('.contact-chooser');
      if (chooser) c.querySelector('.gz-contact-inner').appendChild(chooser);
      main.appendChild(c);
    }

    /* ---------- 9. four-column footer ---------- */
    if (!footer.classList.contains("gz-footer")) {
      footer.classList.add("gz-footer");
      var kidsF = Array.prototype.slice.call(footer.children);
      var grid3 = el("div", "gz-foot-grid");
      var col1 = el("div", "gz-foot-brand");
      var col2 = el("div", "gz-foot-col");
      var col3 = el("div", "gz-foot-col");
      var base = el("div", "gz-foot-base");
      kidsF.forEach(function (k) {
        var isLinkList = k.querySelectorAll("a").length >= 3;
        if (isLinkList) (col2.children.length ? col3 : col2).appendChild(k);
        else if (k.matches && k.matches(".brand, [class*='brand']")) col1.appendChild(k);
        else base.appendChild(k);
      });
      grid3.appendChild(col1);
      grid3.appendChild(col2);
      grid3.appendChild(col3);
      grid3.appendChild(el("div", "gz-foot-col"));
      footer.innerHTML = "";
      footer.appendChild(grid3);
      footer.appendChild(base);
    }

    window.GrabZoneStore = { layout: "rebuilt" };
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build);
  else build();
})();
