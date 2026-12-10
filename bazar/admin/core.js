/* ==========================================================================
   GrabBazar Admin — core (api, auth, shell, nav, modal, toast)
   ========================================================================== */
(function () {
  'use strict';

  const A = {
    token: localStorage.getItem('gb_admin_token') || '',
    user: null,
    settings: {},
    categories: [],
    brands: [],
    view: 'dashboard',
    counts: {}
  };
  window.A = A;

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => (A.settings.currency_symbol || '৳') + Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 0 });
  const num = (n) => Number(n || 0).toLocaleString('en-US');

  async function api(path, { method = 'GET', body, raw = false } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (A.token) headers.Authorization = 'Bearer ' + A.token;
    const res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    if (raw) return res;
    let data = null;
    try { data = await res.json(); } catch (_) {}
    if (res.status === 401 || res.status === 403) {
      if (!path.includes('/auth/login')) { A.logout(true); }
    }
    if (!res.ok) {
      const e = new Error((data && data.error) || 'Request failed');
      e.status = res.status; e.data = data;
      throw e;
    }
    return data;
  }

  /* ----------------------------------------------------------------- toast */
  let th;
  function toast(msg, type = '', ms = 2600) {
    if (!th) { th = document.createElement('div'); th.className = 'toast-host'; document.body.appendChild(th); }
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.innerHTML = `<span>${type === 'ok' ? '✓' : type === 'err' ? '!' : 'ℹ'}</span><span>${esc(msg)}</span>`;
    th.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .2s'; setTimeout(() => el.remove(), 220); }, ms);
  }

  /* ----------------------------------------------------------------- modal */
  function modal({ title, body, footer, wide }) {
    closeModal();
    const back = document.createElement('div');
    back.className = 'modal-back on';
    back.id = 'modal-back';
    back.innerHTML = `
      <div class="modal" style="${wide ? 'width:min(880px,100%)' : ''}" role="dialog" aria-modal="true">
        <div class="modal-head"><h3>${esc(title)}</h3><button class="x" data-close>×</button></div>
        <div class="modal-body">${body}</div>
        ${footer ? `<div class="modal-foot">${footer}</div>` : ''}
      </div>`;
    document.body.appendChild(back);
    back.addEventListener('click', (e) => {
      if (e.target === back || e.target.closest('[data-close]')) closeModal();
    });
    document.addEventListener('keydown', escClose);
    return back;
  }
  function escClose(e) { if (e.key === 'Escape') closeModal(); }
  function closeModal() {
    $('#modal-back')?.remove();
    document.removeEventListener('keydown', escClose);
  }

  function confirmAction(msg, onOk) {
    const back = modal({
      title: 'Please confirm',
      body: `<p style="font-size:13px">${esc(msg)}</p>`,
      footer: `<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-danger" id="cf-ok">Yes, continue</button>`
    });
    $('#cf-ok').addEventListener('click', async () => { closeModal(); await onOk(); });
    return back;
  }

  /* ----------------------------------------------------------------- dates */
  function fmtDate(s) {
    if (!s) return '—';
    const d = new Date(s.replace(' ', 'T') + (s.includes('Z') ? '' : 'Z'));
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }
  function fmtDT(s) {
    if (!s) return '—';
    const d = new Date(s.replace(' ', 'T') + (s.includes('Z') ? '' : 'Z'));
    return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  }
  const initials = (n) => String(n || 'A').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

  /* ------------------------------------------------------------------ auth */
  function renderLogin() {
    $('#app').innerHTML = `
      <div class="login-wrap">
        <div class="login-card">
          <div class="login-brand">
            <span class="mark">G</span>
            <div><b style="font-size:15px;letter-spacing:-.03em">GrabBazar</b>
              <div style="font-size:9.5px;letter-spacing:.16em;text-transform:uppercase;color:var(--ink-3)">Admin panel</div></div>
          </div>
          <h1>Sign in to manage your store</h1>
          <p class="sub">Orders, products, customers, GrabPoints and settings — all in one place.</p>
          <form id="login-form">
            <div class="field"><label>Email or phone</label><input name="identifier" required autocomplete="username" value="admin@grabbazar.tech"></div>
            <div class="field"><label>Password</label><input name="password" type="password" required autocomplete="current-password" value="admin123"></div>
            <button class="btn btn-primary btn-block" style="height:42px" id="login-btn">Sign in →</button>
          </form>
          <p class="small muted" style="margin-top:16px;text-align:center">Demo credentials pre-filled · admin@grabbazar.tech / admin123</p>
          <p class="small" style="margin-top:10px;text-align:center"><a href="/" style="text-decoration:underline">← Back to storefront</a></p>
        </div>
      </div>`;

    $('#login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('#login-btn');
      const f = new FormData(e.target);
      btn.disabled = true; btn.textContent = 'Signing in…';
      try {
        const d = await api('/api/auth/login', { method: 'POST', body: { identifier: f.get('identifier'), password: f.get('password') } });
        if (d.user.role !== 'admin') throw new Error('This account is not an administrator.');
        A.token = d.token;
        A.user = d.user;
        localStorage.setItem('gb_admin_token', d.token);
        toast('Welcome back, ' + d.user.name, 'ok');
        start();
      } catch (err) {
        toast(err.message, 'err');
        btn.disabled = false; btn.textContent = 'Sign in →';
      }
    });
  }

  function logout(silent) {
    localStorage.removeItem('gb_admin_token');
    A.token = ''; A.user = null;
    if (silent) toast('Session expired — please sign in again', 'err');
    renderLogin();
  }

  /* ------------------------------------------------------------------ shell */
  const NAV = [
    ['dashboard', 'Dashboard', '◧'],
    ['orders', 'Orders', '▤'],
    ['products', 'Products', '▣'],
    ['catalog', 'Categories & brands', '◈'],
    ['customers', 'Customers', '◉'],
    ['coupons', 'Coupons', '✧'],
    ['reviews', 'Reviews', '★'],
    ['feedback', 'Feedback', '✉'],
    ['settings', 'Settings', '⚙']
  ];

  function renderShell() {
    const u = A.user;
    $('#app').innerHTML = `
      <div class="adm">
        <aside class="side">
          <div class="brand">
            <span class="mark">G</span>
            <div><div class="brand-name">GrabBazar</div><div class="brand-tag">Admin</div></div>
          </div>
          <nav>
            <div class="side-label">Manage</div>
            ${NAV.slice(0, 6).map(([k, l, i]) => `
              <button class="nav-item ${k === A.view ? 'on' : ''}" data-nav="${k}">
                <span class="ico">${i}</span><span class="txt">${l}</span>
                ${k === 'orders' ? `<span class="badge" id="nav-pending">${A.counts.pending || 0}</span>` : ''}
              </button>`).join('')}
            <div class="side-label">Engage</div>
            ${NAV.slice(6).map(([k, l, i]) => `
              <button class="nav-item ${k === A.view ? 'on' : ''}" data-nav="${k}">
                <span class="ico">${i}</span><span class="txt">${l}</span></button>`).join('')}
          </nav>
          <div class="side-foot">
            <a class="nav-item" href="/" target="_blank"><span class="ico">↗</span><span class="txt">View storefront</span></a>
            <div class="side-user">
              <div class="av">${esc(initials(u.name))}</div>
              <div style="min-width:0"><b>${esc(u.name)}</b><span>${esc(u.email || u.phone || '')}</span></div>
            </div>
            <button class="nav-item" id="logout-btn"><span class="ico">⏻</span><span class="txt">Sign out</span></button>
          </div>
        </aside>
        <div class="main">
          <div class="topbar">
            <div>
              <h1 id="page-title">Dashboard</h1>
              <div class="sub" id="page-sub">Store overview</div>
            </div>
            <div class="spacer"></div>
            <div class="search">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" style="opacity:.4"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
              <input placeholder="Search orders, products…" id="global-search">
            </div>
            <button class="btn btn-ghost btn-sm" id="refresh-btn">↻ Refresh</button>
          </div>
          <div class="view" id="view"></div>
        </div>
      </div>`;

    $$('[data-nav]').forEach((b) => b.addEventListener('click', () => nav(b.dataset.nav)));
    $('#logout-btn').addEventListener('click', () => logout());
    $('#refresh-btn').addEventListener('click', () => nav(A.view, true));
    $('#global-search').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const q = e.target.value.trim();
      if (!q) return;
      nav('orders', true, { q });
    });
  }

  const TITLES = {
    dashboard: ['Dashboard', 'Live store overview'],
    orders: ['Orders', 'Verify, pack, ship and deliver'],
    products: ['Products', 'Catalog, stock and pricing'],
    catalog: ['Categories & brands', 'Organise your catalog'],
    customers: ['Customers', 'Accounts, tiers and GrabPoints'],
    coupons: ['Coupons', 'Discount codes and limits'],
    reviews: ['Reviews', 'Moderate customer feedback'],
    feedback: ['Feedback', 'Surveys and complaints'],
    settings: ['Settings', 'Store, delivery and rewards']
  };

  async function nav(view, force, params) {
    A.view = view;
    const [title, sub] = TITLES[view] || ['Admin', ''];
    $('#page-title').textContent = title;
    $('#page-sub').textContent = sub;
    $$('.nav-item[data-nav]').forEach((b) => b.classList.toggle('on', b.dataset.nav === view));
    const host = $('#view');
    host.innerHTML = `<div class="stack"><div class="skeleton" style="height:90px"></div><div class="skeleton" style="height:240px"></div></div>`;
    try {
      const fn = (window.VIEWS || {})[view];
      if (!fn) { host.innerHTML = `<div class="empty">View not found</div>`; return; }
      await fn(host, params || {});
    } catch (e) {
      host.innerHTML = `<div class="panel"><div class="empty"><div class="ico">⚠️</div>${esc(e.message)}</div></div>`;
      if (e.status === 401 || e.status === 403) logout(true);
    }
  }

  /* ------------------------------------------------------------------ start */
  async function start() {
    if (!A.token) { renderLogin(); return; }
    try {
      const me = await api('/api/auth/me');
      if (me.user.role !== 'admin') throw new Error('Not an admin');
      A.user = me.user;
      const boot = await api('/api/bootstrap');
      A.settings = boot.settings;
      A.categories = boot.categories;
      A.brands = boot.brands;
      A.tiers = boot.tiers;
      try { const st = await api('/api/admin/stats'); A.counts.pending = st.kpis.pending; } catch (_) {}
      renderShell();
      const hash = (location.hash || '#dashboard').slice(1);
      nav(TITLES[hash] ? hash : 'dashboard');
    } catch (e) {
      A.token = '';
      localStorage.removeItem('gb_admin_token');
      renderLogin();
    }
  }

  Object.assign(A, {
    api, $, $$, esc, money, num, toast, modal, closeModal, confirmAction,
    fmtDate, fmtDT, initials, nav, start, logout, renderLogin
  });
})();
