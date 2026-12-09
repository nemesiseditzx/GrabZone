/*!
 * GrabZone Admin v2 — client
 * Reuses the existing Cloudflare Worker auth (/api/admin-auth) and the D1
 * client, but renders an entirely new console.
 */
(function () {
  "use strict";

  var AUTH = (window.grabzoneD1 && window.grabzoneD1.auth) || null;
  var DB = window.grabzoneD1 || null;

  var state = {
    user: null,
    view: "dashboard",
    data: { products: null, orders: null, vendors: null, customers: null },
    loading: {},
    query: ""
  };

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function money(n) {
    var v = Number(n || 0);
    return "৳" + v.toLocaleString("en-BD", { maximumFractionDigits: 0 });
  }

  function when(v) {
    if (!v) return "—";
    var d = new Date(v);
    if (isNaN(d.getTime())) return String(v).slice(0, 10);
    return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  }

  var toastTimer = null;
  function toast(msg) {
    var el = $("#toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 2600);
  }

  /* ---------------------------------------------------------------- auth */
  function showGate(msg) {
    $("#gate").hidden = false;
    $("#app").hidden = true;
    if (msg) $("#gateMsg").textContent = msg;
  }

  function showApp() {
    $("#gate").hidden = true;
    $("#app").hidden = false;
    if (state.user) {
      $("#userChip").textContent = state.user.email || state.user.name || "Admin";
    }
  }

  async function bootAuth() {
    if (!AUTH) {
      showGate("Authentication client did not load. Check config.js and d1-client.js.");
      return;
    }
    try {
      var s = await AUTH.getSession();
      if (s && s.data && s.data.session) {
        state.user = (s.data.session.user) || {};
        showApp();
        route();
        return;
      }
    } catch (e) { /* fall through to the gate */ }
    showGate("");
  }

  $("#gateForm").addEventListener("submit", async function (ev) {
    ev.preventDefault();
    var btn = $("#gateSubmit");
    var msg = $("#gateMsg");
    msg.textContent = "";
    btn.disabled = true;
    btn.textContent = "Signing in…";
    try {
      var r = await AUTH.signInWithPassword({
        email: $("#gateEmail").value.trim(),
        password: $("#gatePassword").value
      });
      if (r && r.error) throw new Error(r.error.message || "Sign in failed.");
      state.user = (r.data && r.data.user) || {};
      showApp();
      await route();
    } catch (e) {
      msg.textContent = e && e.message ? e.message : "Sign in failed.";
    } finally {
      btn.disabled = false;
      btn.textContent = "Sign in";
    }
  });

  var signOutBtn = $("#signOut");
  if (signOutBtn) {
    signOutBtn.addEventListener("click", async function () {
      try { await AUTH.signOut(); } catch (e) {}
      state.user = null;
      state.data = { products: null, orders: null, vendors: null, customers: null };
      showGate("Signed out.");
    });
  }

  /* ---------------------------------------------------------------- data */
  async function fetchRows(table, columns) {
    if (!DB) throw new Error("D1 client not available.");
    var res = await DB.from(table).select(columns);
    if (res && res.error) throw new Error(res.error.message || "Query failed: " + table);
    return (res && res.data) || [];
  }

  async function ensure(name) {
    if (state.data[name]) return state.data[name];
    if (state.loading[name]) return state.loading[name];
    var spec = {
      products: ["id,name,category,price,old_price,image_url,published,stock,updated_at", "*"],
      orders: ["id,order_number,customer_name,phone,total,status,created_at,payment_method", "*"],
      vendors: ["id,brand_name,business_name,slug,status,shipping_fee,logo_url", "*"],
      customers: ["clerk_user_id,email,phone,created_at", "*"]
    }[name] || ["*"];

    state.loading[name] = (async function () {
      var rows;
      try {
        rows = await fetchRows(name, spec[0]);
      } catch (e) {
        rows = await fetchRows(name, spec[1] || "*");
      }
      state.data[name] = Array.isArray(rows) ? rows : [];
      return state.data[name];
    })().finally(function () { delete state.loading[name]; });

    return state.loading[name];
  }

  /* ---------------------------------------------------------------- views */
  function loadingBlock(label) {
    return '<div class="loading">Loading ' + esc(label) + "…</div>";
  }

  function errorBlock(e) {
    return '<div class="error-box">' + esc((e && e.message) || "Something went wrong.") + "</div>";
  }

  function statusPill(status) {
    var s = String(status || "").toLowerCase();
    var cls = "ok";
    if (/cancel|fail|suspend|disable|out of stock/.test(s)) cls = "off";
    else if (/pending|process|draft|low/.test(s)) cls = "warn";
    return '<span class="pill ' + cls + '">' + esc(status || "—") + "</span>";
  }

  /* ---- dashboard */
  async function viewDashboard(root) {
    root.innerHTML =
      '<div class="kpis">' +
      kpiShell("Orders", "—", "all time") +
      kpiShell("Revenue", "—", "gross, COD included", true) +
      kpiShell("Products", "—", "in catalogue") +
      kpiShell("Vendors", "—", "active stores") +
      "</div>" +
      '<div class="card"><div class="card-head"><h2>Recent orders</h2><span class="muted" id="dOrdersMeta"></span></div><div class="card-body" id="dOrders">' +
      loadingBlock("orders") + "</div></div>" +
      '<div class="card"><div class="card-head"><h2>Needs attention</h2><span class="muted">low stock · unpublished</span></div><div class="card-body" id="dStock">' +
      loadingBlock("products") + "</div></div>";

    try {
      var results = await Promise.all([ensure("orders"), ensure("products"), ensure("vendors")]);
      var orders = results[0], products = results[1], vendors = results[2];

      var revenue = orders.reduce(function (sum, o) { return sum + Number(o.total || 0); }, 0);
      var kpis = $$(".kpi strong", root);
      if (kpis[0]) kpis[0].textContent = orders.length.toLocaleString("en-BD");
      if (kpis[1]) kpis[1].textContent = money(revenue);
      if (kpis[2]) kpis[2].textContent = products.length.toLocaleString("en-BD");
      if (kpis[3]) kpis[3].textContent = vendors.length.toLocaleString("en-BD");

      var recent = orders.slice().sort(function (a, b) {
        return String(b.created_at || "").localeCompare(String(a.created_at || ""));
      }).slice(0, 8);

      var meta = $("#dOrdersMeta");
      if (meta) meta.textContent = recent.length + " of " + orders.length;

      $("#dOrders").innerHTML = recent.length
        ? '<table class="data"><thead><tr><th>Order</th><th>Customer</th><th>Total</th><th>Status</th><th>Date</th></tr></thead><tbody>' +
          recent.map(function (o) {
            return "<tr><td><b>" + esc(o.order_number || o.id) + "</b></td><td>" + esc(o.customer_name || "—") +
              "<br><small class='muted'>" + esc(o.phone || "") + "</small></td><td><b>" + money(o.total) +
              "</b></td><td>" + statusPill(o.status) + "</td><td>" + esc(when(o.created_at)) + "</td></tr>";
          }).join("") + "</tbody></table>"
        : '<div class="empty-state">No orders yet.</div>';

      var low = products.filter(function (p) {
        var stock = Number(p.stock || 0);
        return Number(p.published) === 0 || (stock > 0 && stock <= 5);
      }).slice(0, 8);

      $("#dStock").innerHTML = low.length
        ? '<table class="data"><thead><tr><th>Product</th><th>Stock</th><th>State</th><th>Updated</th></tr></thead><tbody>' +
          low.map(function (p) {
            return '<tr><td><div class="cell-name">' + (p.image_url ? '<img class="thumb" src="' + esc(p.image_url) + '" alt="" loading="lazy">' : "") +
              '<div class="t"><b>' + esc(p.name) + "</b><small>" + esc(p.category || "") + "</small></div></div></td><td>" +
              esc(p.stock || 0) + "</td><td>" + statusPill(Number(p.published) === 0 ? "Unpublished" : "Low stock") +
              "</td><td>" + esc(when(p.updated_at)) + "</td></tr>";
          }).join("") + "</tbody></table>"
        : '<div class="empty-state">Nothing needs attention.</div>';
    } catch (e) {
      root.querySelectorAll(".loading").forEach(function (n) { n.outerHTML = errorBlock(e); });
    }
  }

  function kpiShell(label, value, sub, accent) {
    return '<div class="kpi' + (accent ? " accent" : "") + '"><small>' + esc(label) +
      "</small><strong>" + esc(value) + "</strong><em>" + esc(sub) + "</em></div>";
  }

  /* ---- generic table view */
  function tableShell(id, head, note) {
    return '<div class="card"><div class="card-head"><h2>' + esc(head) + '</h2><span class="muted" id="' +
      id + 'Meta">' + esc(note || "") + '</span></div><div class="card-body" id="' + id + '">' +
      loadingBlock(head.toLowerCase()) + "</div></div>";
  }

  async function viewOrders(root) {
    root.innerHTML = tableShell("tOrders", "Orders", "newest first");
    try {
      var rows = (await ensure("orders")).slice().sort(function (a, b) {
        return String(b.created_at || "").localeCompare(String(a.created_at || ""));
      });
      var q = state.query.toLowerCase();
      if (q) {
        rows = rows.filter(function (o) {
          return [o.order_number, o.customer_name, o.phone, o.status, o.id].join(" ").toLowerCase().indexOf(q) !== -1;
        });
      }
      var meta = $("#tOrdersMeta");
      if (meta) meta.textContent = rows.length + " orders";
      $("#tOrders").innerHTML = rows.length
        ? '<table class="data"><thead><tr><th>Order</th><th>Customer</th><th>Phone</th><th>Total</th><th>Payment</th><th>Status</th><th>Date</th></tr></thead><tbody>' +
          rows.slice(0, 200).map(function (o) {
            return "<tr><td><b>" + esc(o.order_number || o.id) + "</b></td><td>" + esc(o.customer_name || "—") +
              "</td><td>" + esc(o.phone || "—") + "</td><td><b>" + money(o.total) + "</b></td><td>" +
              esc(o.payment_method || "COD") + "</td><td>" + statusPill(o.status) + "</td><td>" +
              esc(when(o.created_at)) + "</td></tr>";
          }).join("") + "</tbody></table>"
        : '<div class="empty-state">No orders match.</div>';
    } catch (e) {
      $("#tOrders").innerHTML = errorBlock(e);
    }
  }

  async function viewProducts(root) {
    root.innerHTML = tableShell("tProducts", "Products", "catalogue");
    try {
      var rows = (await ensure("products")).slice().sort(function (a, b) {
        return String(b.updated_at || "").localeCompare(String(a.updated_at || ""));
      });
      var q = state.query.toLowerCase();
      if (q) {
        rows = rows.filter(function (p) {
          return [p.name, p.category, p.id].join(" ").toLowerCase().indexOf(q) !== -1;
        });
      }
      var meta = $("#tProductsMeta");
      if (meta) meta.textContent = rows.length + " products";

      $("#tProducts").innerHTML = rows.length
        ? '<table class="data"><thead><tr><th>Product</th><th>Category</th><th>Price</th><th>Stock</th><th>State</th><th>Updated</th></tr></thead><tbody>' +
          rows.slice(0, 300).map(function (p) {
            return '<tr><td><div class="cell-name">' +
              (p.image_url ? '<img class="thumb" src="' + esc(p.image_url) + '" alt="" loading="lazy">' : '<div class="thumb"></div>') +
              '<div class="t"><b>' + esc(p.name) + "</b><small>" + esc(String(p.id).slice(0, 8)) + "</small></div></div></td><td>" +
              esc(p.category || "—") + "</td><td><b>" + money(p.price) +
              "</b>" + (Number(p.old_price) > Number(p.price) ? " <s class='muted'>" + money(p.old_price) + "</s>" : "") +
              "</td><td>" + esc(p.stock || 0) + "</td><td>" +
              statusPill(Number(p.published) === 0 ? "Unpublished" : "Published") + "</td><td>" +
              esc(when(p.updated_at)) + "</td></tr>";
          }).join("") + "</tbody></table>"
        : '<div class="empty-state">No products match.</div>';
    } catch (e) {
      $("#tProducts").innerHTML = errorBlock(e);
    }
  }

  async function viewVendors(root) {
    root.innerHTML = tableShell("tVendors", "Vendors", "marketplace stores");
    try {
      var rows = await ensure("vendors");
      $("#tVendorsMeta").textContent = rows.length + " vendors";
      $("#tVendors").innerHTML = rows.length
        ? '<table class="data"><thead><tr><th>Store</th><th>Slug</th><th>Shipping</th><th>Status</th></tr></thead><tbody>' +
          rows.map(function (v) {
            var name = v.brand_name || v.business_name || v.slug;
            return '<tr><td><div class="cell-name">' +
              (v.logo_url ? '<img class="thumb" src="' + esc(v.logo_url) + '" alt="" loading="lazy">' : '<div class="thumb"></div>') +
              '<div class="t"><b>' + esc(name) + "</b></div></div></td><td>" + esc(v.slug || "—") +
              "</td><td>" + money(v.shipping_fee) + "</td><td>" + statusPill(v.status) + "</td></tr>";
          }).join("") + "</tbody></table>"
        : '<div class="empty-state">No vendors.</div>';
    } catch (e) {
      $("#tVendors").innerHTML = errorBlock(e);
    }
  }

  async function viewCustomers(root) {
    root.innerHTML = tableShell("tCustomers", "Customers", "Clerk accounts");
    try {
      var rows = await ensure("customers");
      $("#tCustomersMeta").textContent = rows.length + " accounts";
      $("#tCustomers").innerHTML = rows.length
        ? '<table class="data"><thead><tr><th>Email</th><th>Phone</th><th>Joined</th></tr></thead><tbody>' +
          rows.slice(0, 300).map(function (c) {
            return "<tr><td><b>" + esc(c.email || "—") + "</b></td><td>" + esc(c.phone || "—") +
              "</td><td>" + esc(when(c.created_at)) + "</td></tr>";
          }).join("") + "</tbody></table>"
        : '<div class="empty-state">No customer accounts yet.</div>';
    } catch (e) {
      $("#tCustomers").innerHTML = errorBlock(e);
    }
  }

  function viewContent(root) {
    root.innerHTML =
      '<div class="card"><div class="card-head"><h2>Content &amp; marketing</h2><span class="muted">existing tools, same auth</span></div>' +
      '<div class="card-body pad"><p class="muted" style="margin:0 0 14px;line-height:1.6">These screens are still served by the original admin pages while this console is rebuilt. Each opens with the same admin session.</p>' +
      '<div style="display:flex;flex-wrap:wrap;gap:10px">' +
      link("/admin", "Full admin") +
      link("/policy-admin", "Policies") +
      link("/rewards-control", "GrabPoints") +
      link("/product-control", "Product control") +
      link("/marketplace-admin-orders", "Marketplace orders") +
      link("/vendor-admin", "Vendors") +
      link("/survey-admin", "Surveys") +
      "</div></div></div>";
  }

  function link(href, label) {
    return '<a class="btn" href="' + esc(href) + '">' + esc(label) + "</a>";
  }

  function viewSettings(root) {
    root.innerHTML =
      '<div class="card"><div class="card-head"><h2>Store settings</h2><span class="muted">coming in the next pass</span></div>' +
      '<div class="card-body pad"><p class="muted" style="margin:0;line-height:1.6">Store name, logo, hero, delivery fees, GrabPoints rates and policy text will be edited here. Until then the original settings screens are linked from Content.</p></div></div>';
  }

  /* ---------------------------------------------------------------- router */
  var VIEWS = {
    dashboard: { title: "Dashboard", fn: viewDashboard },
    orders: { title: "Orders", fn: viewOrders },
    products: { title: "Products", fn: viewProducts },
    vendors: { title: "Vendors", fn: viewVendors },
    customers: { title: "Customers", fn: viewCustomers },
    content: { title: "Content", fn: viewContent },
    settings: { title: "Settings", fn: viewSettings }
  };

  async function route() {
    if (!state.user) return;
    var hash = (location.hash || "").replace(/^#\/?/, "") || "dashboard";
    var name = VIEWS[hash] ? hash : "dashboard";
    state.view = name;

    $$("#sideNav a").forEach(function (a) {
      a.classList.toggle("active", a.getAttribute("data-view") === name);
    });
    $("#viewTitle").textContent = VIEWS[name].title;
    var side = $(".side");
    if (side) side.classList.remove("open");

    var root = $("#view");
    root.innerHTML = loadingBlock(VIEWS[name].title.toLowerCase());
    try {
      await VIEWS[name].fn(root);
      updateNavCounts();
    } catch (e) {
      root.innerHTML = errorBlock(e);
    }
  }

  function updateNavCounts() {
    var map = { navOrders: "orders", navProducts: "products", navVendors: "vendors", navCustomers: "customers" };
    Object.keys(map).forEach(function (id) {
      var el = document.getElementById(id);
      var rows = state.data[map[id]];
      if (el) el.textContent = rows ? rows.length : "";
    });
  }

  window.addEventListener("hashchange", function () { route(); });

  var toggle = $("#sideToggle");
  if (toggle) {
    toggle.addEventListener("click", function () { $(".side").classList.toggle("open"); });
  }

  var search = $("#globalSearch");
  if (search) {
    var t = null;
    search.addEventListener("input", function () {
      clearTimeout(t);
      t = setTimeout(function () {
        state.query = search.value.trim();
        route();
      }, 220);
    });
  }

  bootAuth();
})();
