/*!
 * GrabZone storefront — one script. Renders the catalogue from the existing
 * Worker API (/api/marketplace/products, /api/marketplace/categories) and keeps
 * a local cart in localStorage.
 */
(function () {
  "use strict";

  var CART_KEY = "grabzone_cart_v2";
  var state = { products: [], categories: [], q: "", cat: "", sort: "relevance", cart: [] };

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var money = function (n) { return "৳" + Number(n || 0).toLocaleString("en-US"); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]; }); };

  function priceOf(p) {
    var now = p.sale_price != null && Number(p.sale_price) > 0 ? Number(p.sale_price) : Number(p.price || 0);
    var was = p.sale_price != null && Number(p.sale_price) > 0 ? Number(p.price || 0) : Number(p.old_price || 0);
    return { now: now, was: was > now ? was : 0 };
  }
  function imgOf(p) {
    var u = p.image_url || "";
    if (!u) return "";
    if (u.indexOf("http") === 0) return u;
    return u.charAt(0) === "/" ? u : "/" + u;
  }

  /* ---------------- cart ---------------- */
  function loadCart() {
    try { state.cart = JSON.parse(localStorage.getItem(CART_KEY) || "[]") || []; } catch (e) { state.cart = []; }
    if (!Array.isArray(state.cart)) state.cart = [];
  }
  function saveCart() {
    try { localStorage.setItem(CART_KEY, JSON.stringify(state.cart)); } catch (e) {}
    paintCart();
  }
  function addToCart(id) {
    var p = state.products.filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    var line = state.cart.filter(function (l) { return l.id === id; })[0];
    if (line) line.qty += 1;
    else state.cart.push({ id: id, product_id: id, name: p.name, price: priceOf(p).now, image: imgOf(p), qty: 1, vendor: p.vendor_name || "" });
    saveCart();
    openDrawer();
  }
  function setQty(id, d) {
    state.cart = state.cart.map(function (l) {
      if (l.id !== id) return l;
      l.qty += d;
      return l;
    }).filter(function (l) { return l.qty > 0; });
    saveCart();
  }
  function cartCount() { return state.cart.reduce(function (n, l) { return n + l.qty; }, 0); }
  function cartTotal() { return state.cart.reduce(function (n, l) { return n + l.qty * l.price; }, 0); }

  function paintCart() {
    var n = cartCount();
    $$(".cart-count").forEach(function (e) { e.textContent = n; e.style.display = n ? "" : "none"; });
    var body = $("#drawerBody");
    if (body) {
      body.innerHTML = state.cart.length
        ? state.cart.map(function (l) {
            return '<div class="line-item">' +
              '<img src="' + esc(l.image) + '" alt="" loading="lazy" onerror="this.style.visibility=\'hidden\'">' +
              '<div><div class="li-name">' + esc(l.name) + '</div><div class="li-price">' + money(l.price) + '</div>' +
              '<div class="qty"><button data-dec="' + esc(l.id) + '">−</button><span>' + l.qty + '</span><button data-inc="' + esc(l.id) + '">+</button></div></div>' +
              '<button class="li-remove" data-del="' + esc(l.id) + '">✕</button></div>';
          }).join("")
        : '<div class="empty"><b>কার্ট খালি</b>পছন্দের পণ্য যোগ করুন</div>';
    }
    var sub = $("#drawerSub"), tot = $("#drawerTotal");
    if (sub) sub.textContent = money(cartTotal());
    if (tot) tot.textContent = money(cartTotal());
  }

  function openDrawer() { $("#drawer").classList.add("on"); $("#drawerBackdrop").classList.add("on"); document.body.style.overflow = "hidden"; }
  function closeDrawer() { $("#drawer").classList.remove("on"); $("#drawerBackdrop").classList.remove("on"); document.body.style.overflow = ""; }

  /* ---------------- render ---------------- */
  function visible() {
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

  function card(p) {
    var pr = priceOf(p), img = imgOf(p);
    var off = pr.was ? Math.round((1 - pr.now / pr.was) * 100) : 0;
    return '<article class="card">' +
      '<a class="card-media" href="/product?id=' + encodeURIComponent(p.id) + '">' +
        (img ? '<img src="' + esc(img) + '" alt="' + esc(p.name) + '" loading="lazy">' : "") +
        (off > 0 ? '<span class="badge">-' + off + '%</span>' : "") +
        (!img ? '<span class="badge sold">No image</span>' : "") +
      '</a>' +
      '<div class="card-body">' +
        (p.category ? '<span class="card-cat">' + esc(p.category) + '</span>' : "") +
        '<a class="card-name" href="/product?id=' + encodeURIComponent(p.id) + '">' + esc(p.name) + '</a>' +
        '<div class="card-price"><b>' + money(pr.now) + '</b>' + (pr.was ? "<s>" + money(pr.was) + "</s>" : "") + '</div>' +
        (p.vendor_name ? '<span class="card-vendor">' + esc(p.vendor_name) + '</span>' : "") +
        '<button class="card-add" data-add="' + esc(p.id) + '">Add to cart</button>' +
      '</div></article>';
  }

  function paintGrid() {
    var grid = $("#grid");
    if (!grid) return;
    var list = visible();
    grid.innerHTML = list.length ? list.map(card).join("") : '<div class="empty" style="grid-column:1/-1"><b>কিছু পাওয়া যায়নি</b>অন্য ক্যাটাগরি বা সার্চ চেষ্টা করুন</div>';
    var c = $("#resultCount");
    if (c) c.innerHTML = "<b>" + list.length + "</b> টি পণ্য";
  }

  function paintChips() {
    var box = $("#chips");
    if (!box) return;
    var all = '<button class="chip' + (state.cat ? "" : " on") + '" data-cat="">সব <em>' + state.products.length + '</em></button>';
    box.innerHTML = all + state.categories.map(function (c) {
      return '<button class="chip' + (state.cat === c.name ? " on" : "") + '" data-cat="' + esc(c.name) + '">' + esc(c.name) + ' <em>' + (c.product_count || 0) + '</em></button>';
    }).join("");
  }

  function paintHero() {
    var art = $("#heroArt");
    if (!art) return;
    var picks = state.products.filter(function (p) { return imgOf(p); }).slice(0, 2);
    if (picks.length < 2) return;
    art.innerHTML = picks.map(function (p) {
      return '<figure><img src="' + esc(imgOf(p)) + '" alt="' + esc(p.name) + '" loading="lazy"></figure>';
    }).join("");
  }

  /* ---------------- data ---------------- */
  function getJSON(url) {
    return fetch(url, { headers: { Accept: "application/json" } }).then(function (r) {
      if (!r.ok) throw new Error(url + " → " + r.status);
      return r.json();
    });
  }

  function boot() {
    loadCart(); paintCart();

    var grid = $("#grid");
    if (grid) grid.innerHTML = Array.from({ length: 8 }).map(function () { return '<div class="skeleton"></div>'; }).join("");

    Promise.all([
      getJSON("/api/marketplace/products?limit=200").catch(function () { return { products: [] }; }),
      getJSON("/api/marketplace/categories").catch(function () { return { categories: [] }; })
    ]).then(function (res) {
      state.products = (res[0] && res[0].products) || [];
      state.categories = (res[1] && res[1].categories) || [];
      paintChips(); paintGrid(); paintHero();
    }).catch(function () {
      if (grid) grid.innerHTML = '<div class="empty" style="grid-column:1/-1"><b>লোড হয়নি</b>পেজটি রিফ্রেশ করুন</div>';
    });

    document.addEventListener("click", function (e) {
      var t = e.target.closest("[data-add],[data-cat],[data-inc],[data-dec],[data-del],[data-open-cart],#drawerClose,#drawerBackdrop");
      if (!t) return;
      if (t.hasAttribute("data-add")) { e.preventDefault(); addToCart(t.getAttribute("data-add")); }
      else if (t.hasAttribute("data-cat")) { state.cat = t.getAttribute("data-cat"); paintChips(); paintGrid(); }
      else if (t.hasAttribute("data-inc")) { setQty(t.getAttribute("data-inc"), 1); }
      else if (t.hasAttribute("data-dec")) { setQty(t.getAttribute("data-dec"), -1); }
      else if (t.hasAttribute("data-del")) { setQty(t.getAttribute("data-del"), -999); }
      else if (t.hasAttribute("data-open-cart")) { e.preventDefault(); openDrawer(); }
      else if (t.id === "drawerClose" || t.id === "drawerBackdrop") { closeDrawer(); }
    });

    document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeDrawer(); });

    var s = $("#searchInput");
    if (s) {
      var timer;
      s.addEventListener("input", function () {
        clearTimeout(timer);
        timer = setTimeout(function () { state.q = s.value.trim(); paintGrid(); }, 140);
      });
      var f = s.closest("form");
      if (f) f.addEventListener("submit", function (e) { e.preventDefault(); state.q = s.value.trim(); paintGrid(); });
    }
    var so = $("#gzProductSort");
    if (so) so.addEventListener("change", function () { state.sort = so.value; paintGrid(); });
  }

  window.GrabZoneCart = { open: openDrawer, close: closeDrawer, count: cartCount, total: cartTotal };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
