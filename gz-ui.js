/*!
 * GrabZone storefront — one script for home, marketplace, product and cart.
 * Page is chosen by <body data-page="...">. Data comes from the live Worker API.
 */
(function () {
  "use strict";
  var CART_KEY = "grabzone_cart_v2";
  var PAGE = document.body.getAttribute("data-page") || "home";
  var HOME_LIMIT = 12;
  var state = { products: [], categories: [], q: "", cat: "", sort: "relevance", cart: [], shown: HOME_LIMIT };

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var money = function (n) { return "\u09f3" + Number(n || 0).toLocaleString("en-US"); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]; }); };
  var qs = function (k) { return new URLSearchParams(location.search).get(k) || ""; };

  function priceOf(p) {
    var sale = p.sale_price != null && Number(p.sale_price) > 0;
    var now = sale ? Number(p.sale_price) : Number(p.price || 0);
    var was = sale ? Number(p.price || 0) : Number(p.old_price || 0);
    return { now: now, was: was > now ? was : 0 };
  }
  function imgOf(p) {
    var u = p.image_url || "";
    if (!u) return "";
    return u.indexOf("http") === 0 ? u : (u.charAt(0) === "/" ? u : "/" + u);
  }

  function loadCart() {
    try { state.cart = JSON.parse(localStorage.getItem(CART_KEY) || "[]") || []; } catch (e) { state.cart = []; }
    if (!Array.isArray(state.cart)) state.cart = [];
    state.cart = state.cart.filter(function (l) { return l && l.id && l.qty > 0; });
  }
  function saveCart() {
    try { localStorage.setItem(CART_KEY, JSON.stringify(state.cart)); } catch (e) {}
    paintCart();
  }
  function addToCart(id, qty) {
    var p = state.products.filter(function (x) { return String(x.id) === String(id); })[0];
    if (!p) return;
    var n = Math.max(1, Number(qty || 1));
    var line = state.cart.filter(function (l) { return String(l.id) === String(id); })[0];
    if (line) line.qty += n;
    else state.cart.push({ id: p.id, product_id: p.id, name: p.name, price: priceOf(p).now, image: imgOf(p), qty: n, vendor: p.vendor_name || "" });
    saveCart(); toast("কার্টে যোগ হয়েছে");
    if (PAGE === "home" || PAGE === "marketplace") openDrawer();
  }
  function setQty(id, d) {
    state.cart = state.cart.map(function (l) {
      if (String(l.id) !== String(id)) return l;
      l.qty = d <= -999 ? 0 : l.qty + d;
      return l;
    }).filter(function (l) { return l.qty > 0; });
    saveCart();
  }
  function cartCount() { return state.cart.reduce(function (n, l) { return n + Number(l.qty || 0); }, 0); }
  function cartTotal() { return state.cart.reduce(function (n, l) { return n + Number(l.qty || 0) * Number(l.price || 0); }, 0); }

  function toast(msg) {
    var t = $("#gzToast");
    if (!t) { t = document.createElement("div"); t.id = "gzToast"; document.body.appendChild(t); }
    t.textContent = msg; t.className = "gz-toast on";
    clearTimeout(t._h); t._h = setTimeout(function () { t.className = "gz-toast"; }, 1900);
  }

  function paintCart() {
    var n = cartCount();
    $$(".cart-count").forEach(function (e) { e.textContent = n; e.style.display = n ? "" : "none"; });
    var body = $("#drawerBody");
    if (body) {
      body.innerHTML = state.cart.length ? state.cart.map(function (l) {
        return '<div class="line-item"><img src="' + esc(l.image) + '" alt="" loading="lazy">' +
          '<div><div class="li-name">' + esc(l.name) + '</div><div class="li-price">' + money(l.price) + '</div>' +
          '<div class="qty"><button data-dec="' + esc(l.id) + '">−</button><span>' + l.qty + '</span><button data-inc="' + esc(l.id) + '">+</button></div></div>' +
          '<button class="li-remove" data-del="' + esc(l.id) + '">✕</button></div>';
      }).join("") : '<div class="empty"><b>কার্ট খালি</b>পছন্দের পণ্য যোগ করুন</div>';
    }
    var sub = $("#drawerSub"), tot = $("#drawerTotal");
    if (sub) sub.textContent = money(cartTotal());
    if (tot) tot.textContent = money(cartTotal());
    var pageCart = $("#cartLines");
    if (pageCart) {
      pageCart.innerHTML = state.cart.length ? state.cart.map(function (l) {
        return '<div class="line-item cart-row"><img src="' + esc(l.image) + '" alt="">' +
          '<div><div class="li-name">' + esc(l.name) + '</div><div class="li-price">' + money(l.price) + '</div>' +
          '<div class="qty"><button data-dec="' + esc(l.id) + '">−</button><span>' + l.qty + '</span><button data-inc="' + esc(l.id) + '">+</button></div></div>' +
          '<div style="text-align:right"><b>' + money(l.price * l.qty) + '</b><br><button class="li-remove" data-del="' + esc(l.id) + '">✕</button></div></div>';
      }).join("") : '<div class="empty"><b>কার্ট খালি</b><a href="/marketplace" style="color:#c2410c;font-weight:700">শপিং শুরু করুন →</a></div>';
      var cs = $("#cartSub"); if (cs) cs.textContent = money(cartTotal());
      var ct = $("#cartTotal"); if (ct) ct.textContent = money(cartTotal());
    }
  }

  function openDrawer() { var d = $("#drawer"); if (!d) return; d.classList.add("on"); var b = $("#drawerBackdrop"); if (b) b.classList.add("on"); document.body.style.overflow = "hidden"; }
  function closeDrawer() { var d = $("#drawer"); if (!d) return; d.classList.remove("on"); var b = $("#drawerBackdrop"); if (b) b.classList.remove("on"); document.body.style.overflow = ""; }

  function filtered() {
    var q = state.q.toLowerCase();
    var out = state.products.filter(function (p) {
      if (state.cat && String(p.category || "") !== state.cat) return false;
      if (q && String(p.name || "").toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
    if (state.sort === "price-low") out.sort(function (a, b) { return priceOf(a).now - priceOf(b).now; });
    else if (state.sort === "price-high") out.sort(function (a, b) { return priceOf(b).now - priceOf(a).now; });
    else if (state.sort === "name") out.sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
    return out;
  }

  function cardHTML(p) {
    var pr = priceOf(p), img = imgOf(p);
    var off = pr.was ? Math.round((1 - pr.now / pr.was) * 100) : 0;
    var href = "/product?id=" + encodeURIComponent(p.id);
    return '<article class="card"><a class="card-media" href="' + href + '">' + (img ? '<img src="' + esc(img) + '" alt="' + esc(p.name) + '" loading="lazy">' : '') +
      (off > 0 ? '<span class="badge">-' + off + '%</span>' : '') + '</a>' +
      '<div class="card-body">' + (p.category ? '<span class="card-cat">' + esc(p.category) + '</span>' : '') +
      '<a class="card-name" href="' + href + '">' + esc(p.name) + '</a>' +
      '<div class="card-price"><b>' + money(pr.now) + '</b>' + (pr.was ? "<s>" + money(pr.was) + "</s>" : "") + '</div>' +
      '<button class="card-add" data-add="' + esc(p.id) + '">Add to cart</button></div></article>';
  }

  function paintGrid() {
    var grid = $("#grid"); if (!grid) return;
    var list = filtered();
    var limit = PAGE === "home" ? state.shown : list.length;
    grid.innerHTML = list.length ? list.slice(0, limit).map(cardHTML).join("")
      : '<div class="empty" style="grid-column:1/-1"><b>কিছু পাওয়া যায়নি</b>অন্য ক্যাটাগরি বা সার্চ চেষ্টা করুন</div>';
    var c = $("#resultCount");
    if (c) c.innerHTML = "<b>" + list.length + "</b> টি পণ্য";
    var more = $("#loadMore");
    if (more) more.style.display = PAGE === "home" && list.length > state.shown ? "" : "none";
  }

  function paintChips() {
    var box = $("#chips"); if (!box) return;
    box.innerHTML = '<button class="chip' + (state.cat ? "" : " on") + '" data-cat="">সব <em>' + state.products.length + '</em></button>' +
      state.categories.map(function (c) {
        return '<button class="chip' + (state.cat === c.name ? " on" : "") + '" data-cat="' + esc(c.name) + '">' + esc(c.name) + ' <em>' + (c.product_count || 0) + '</em></button>';
      }).join("");
  }

  function paintHero() {
    var art = $("#heroArt"); if (!art) return;
    var picks = state.products.filter(function (p) { return imgOf(p); }).slice(0, 2);
    if (picks.length === 2) art.innerHTML = picks.map(function (p) {
      return '<figure><a href="/product?id=' + encodeURIComponent(p.id) + '"><img src="' + esc(imgOf(p)) + '" alt="' + esc(p.name) + '"></a></figure>';
    }).join("");
  }

  function paintProduct() {
    var id = qs("id");
    var host = $("#pdp"); if (!host) return;
    if (!id) { host.innerHTML = '<div class="empty"><b>পণ্য পাওয়া যায়নি</b><a href="/marketplace">সব পণ্য দেখুন →</a></div>'; return; }
    var p = state.products.filter(function (x) { return String(x.id) === String(id); })[0];
    if (!p) { host.innerHTML = '<div class="empty"><b>পণ্যটি পাওয়া যায়নি</b><a href="/marketplace">সব পণ্য দেখুন →</a></div>'; return; }
    var pr = priceOf(p), img = imgOf(p);
    var off = pr.was ? Math.round((1 - pr.now / pr.was) * 100) : 0;
    document.title = p.name + " — GrabZone";
    host.innerHTML = '<div class="pdp"><div class="pdp-media">' + (img ? '<img src="' + esc(img) + '" alt="' + esc(p.name) + '">' : '') +
      (off ? '<span class="badge">-' + off + '%</span>' : '') + '</div><div class="pdp-info">' +
      (p.category ? '<span class="card-cat">' + esc(p.category) + '</span>' : '') +
      '<h1>' + esc(p.name) + '</h1>' +
      (p.vendor_name ? '<div class="pdp-vendor">বিক্রেতা: <b>' + esc(p.vendor_name) + '</b></div>' : '') +
      '<div class="pdp-price"><b>' + money(pr.now) + '</b>' + (pr.was ? '<s>' + money(pr.was) + '</s>' : '') + (off ? '<span class="pill-save">' + off + '% ছাড়</span>' : '') + '</div>' +
      '<div class="pdp-buy"><div class="qty big"><button id="qMinus">−</button><span id="pdpQty">1</span><button id="qPlus">+</button></div>' +
      '<button class="btn btn-primary" id="pdpAdd" style="flex:1">কার্টে যোগ করুন</button></div>' +
      '<a class="btn btn-ghost dark" id="pdpBuy" href="/checkout" style="width:100%;margin-top:8px;border-color:rgba(18,16,14,.2);color:#12100e">এখনই কিনুন</a>' +
      '<div class="pdp-meta">🚚 ক্যাশ অন ডেলিভারি · সারা বাংলাদেশে · সহজ রিটার্ন</div>' +
      (p.description ? '<div class="pdp-desc"><h3>বিবরণ</h3><p>' + esc(p.description).replace(/\n/g, "<br>") + '</p></div>' : '') +
      '</div></div>';
    var q = 1;
    $("#qPlus").onclick = function () { q++; $("#pdpQty").textContent = q; };
    $("#qMinus").onclick = function () { if (q > 1) q--; $("#pdpQty").textContent = q; };
    $("#pdpAdd").onclick = function () { addToCart(p.id, q); };
    $("#pdpBuy").onclick = function (e) { e.preventDefault(); addToCart(p.id, q); setTimeout(function () { location.href = "/checkout"; }, 250); };
    var rel = state.products.filter(function (x) { return x.category === p.category && x.id !== p.id; }).slice(0, 8);
    var relBox = $("#related");
    if (relBox && rel.length) relBox.innerHTML = '<div class="section-head"><div><h2>একই ক্যাটাগরি</h2></div></div><div class="grid">' + rel.map(cardHTML).join("") + '</div>';
  }

  function getJSON(url) {
    return fetch(url, { headers: { Accept: "application/json" } }).then(function (r) {
      if (!r.ok) throw new Error(url + " " + r.status);
      return r.json();
    });
  }

  function boot() {
    loadCart(); paintCart();
    var grid = $("#grid");
    if (grid) grid.innerHTML = Array.from({ length: 8 }).map(function () { return '<div class="skeleton"></div>'; }).join("");
    Promise.all([
      getJSON("/api/marketplace/products?limit=300").catch(function () { return { products: [] }; }),
      getJSON("/api/marketplace/categories").catch(function () { return { categories: [] }; })
    ]).then(function (res) {
      state.products = (res[0] && res[0].products) || [];
      state.categories = (res[1] && res[1].categories) || [];
      var q0 = qs("q"); if (q0) { state.q = q0; if ($("#searchInput")) $("#searchInput").value = q0; }
      paintChips(); paintGrid(); paintHero(); paintProduct();
    }).catch(function () {
      if (grid) grid.innerHTML = '<div class="empty" style="grid-column:1/-1"><b>লোড হয়নি</b>পেজ রিফ্রেশ করুন</div>';
    });

    document.addEventListener("click", function (e) {
      var t = e.target.closest("[data-add],[data-cat],[data-inc],[data-dec],[data-del],[data-open-cart],#drawerClose,#drawerBackdrop,#loadMore");
      if (!t) return;
      if (t.hasAttribute("data-add")) { e.preventDefault(); addToCart(t.getAttribute("data-add"), 1); }
      else if (t.hasAttribute("data-cat")) { state.cat = t.getAttribute("data-cat"); state.shown = HOME_LIMIT; paintChips(); paintGrid(); }
      else if (t.hasAttribute("data-inc")) { setQty(t.getAttribute("data-inc"), 1); }
      else if (t.hasAttribute("data-dec")) { setQty(t.getAttribute("data-dec"), -1); }
      else if (t.hasAttribute("data-del")) { setQty(t.getAttribute("data-del"), -999); }
      else if (t.hasAttribute("data-open-cart")) { e.preventDefault(); openDrawer(); }
      else if (t.id === "drawerClose" || t.id === "drawerBackdrop") { closeDrawer(); }
      else if (t.id === "loadMore") { state.shown += HOME_LIMIT; paintGrid(); }
    });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeDrawer(); });

    var s = $("#searchInput");
    if (s) {
      var timer;
      s.addEventListener("input", function () {
        clearTimeout(timer);
        timer = setTimeout(function () { state.q = s.value.trim(); state.shown = HOME_LIMIT; paintGrid(); }, 140);
      });
      var f = s.closest("form");
      if (f) f.addEventListener("submit", function (e) {
        e.preventDefault();
        var v = s.value.trim();
        if (PAGE === "home") { state.q = v; state.shown = HOME_LIMIT; paintGrid(); }
        else location.href = "/marketplace?q=" + encodeURIComponent(v);
      });
    }
    var so = $("#gzProductSort");
    if (so) so.addEventListener("change", function () { state.sort = so.value; paintGrid(); });
  }

  window.GrabZoneCart = { open: openDrawer, close: closeDrawer, count: cartCount, total: cartTotal, add: addToCart };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
