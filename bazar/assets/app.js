/* ==========================================================================
   GrabBazar — storefront core JS
   API client · cart · auth · i18n · header/footer · product cards · toasts
   ========================================================================== */
(function () {
  'use strict';

  const API = '';
  const state = {
    settings: {}, categories: [], brands: [], banners: [], tiers: [], divisions: [], tree: {},
    user: null, lang: localStorage.getItem('gb_lang') || 'en'
  };
  window.GB = {};

  /* ------------------------------------------------------------------ util */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sym = () => state.settings.currency_symbol || '৳';
  const money = (n) => sym() + Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 0 });
  const token = () => localStorage.getItem('gb_token') || '';

  async function api(path, { method = 'GET', body, auth = true } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    const t = token();
    if (auth && t) headers.Authorization = 'Bearer ' + t;
    const res = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    let data = null;
    try { data = await res.json(); } catch (_) {}
    if (!res.ok) {
      const err = new Error((data && data.error) || `Request failed (${res.status})`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  /* ----------------------------------------------------------------- toast */
  let toastHost;
  function toast(msg, type = '', ms = 2600) {
    if (!toastHost) {
      toastHost = document.createElement('div');
      toastHost.className = 'toast-host';
      document.body.appendChild(toastHost);
    }
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.innerHTML = `<span>${type === 'ok' ? '✓' : type === 'err' ? '!' : 'ℹ'}</span><span>${esc(msg)}</span>`;
    toastHost.appendChild(el);
    setTimeout(() => {
      el.style.transition = 'opacity .2s, transform .2s';
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      setTimeout(() => el.remove(), 220);
    }, ms);
  }

  /* -------------------------------------------------------------- i18n */
  const DICT = {
    en: {
      shop: 'Shop', offers: 'Offers', how: 'How to Order', payment: 'Payment',
      track: 'Track Order', points: 'GrabPoints', account: 'My Account', policies: 'Policies',
      search_ph: 'Search products, brands…', cart: 'Cart', profile: 'Profile',
      add_cart: 'Add to Cart', buy_now: 'Buy Now', quick_view: 'Quick View', quick_add: 'Quick Add',
      out_stock: 'Out of stock', in_stock: 'Available', low_stock: 'Only few left',
      view_all: 'View all', continue_shopping: 'Continue shopping', checkout: 'Checkout',
      empty_cart: 'Your cart is empty', empty_cart_sub: 'Add a product before checking out.',
      browse: 'Browse products', subtotal: 'Subtotal', delivery: 'Delivery charge', total: 'Total',
      order_placed: 'Order confirmed', track_it: 'Track your order',
      sign_in: 'Sign in', sign_out: 'Sign out', register: 'Create account',
      email: 'Email', phone: 'Phone', password: 'Password', full_name: 'Full name'
    },
    bn: {
      shop: 'শপ', offers: 'অফার', how: 'কীভাবে অর্ডার', payment: 'পেমেন্ট',
      track: 'অর্ডার ট্র্যাক', points: 'গ্র্যাবপয়েন্টস', account: 'আমার অ্যাকাউন্ট', policies: 'নীতিমালা',
      search_ph: 'পণ্য বা ব্র্যান্ড খুঁজুন…', cart: 'কার্ট', profile: 'প্রোফাইল',
      add_cart: 'কার্টে যোগ করুন', buy_now: 'এখনই কিনুন', quick_view: 'দ্রুত দেখুন', quick_add: 'দ্রুত যোগ',
      out_stock: 'স্টকে নেই', in_stock: 'স্টকে আছে', low_stock: 'অল্প সংখ্যক বাকি',
      view_all: 'সব দেখুন', continue_shopping: 'শপিং চালিয়ে যান', checkout: 'চেকআউট',
      empty_cart: 'আপনার কার্ট খালি', empty_cart_sub: 'চেকআউটের আগে পণ্য যোগ করুন।',
      browse: 'পণ্য দেখুন', subtotal: 'সাবটোটাল', delivery: 'ডেলিভারি চার্জ', total: 'মোট',
      order_placed: 'অর্ডার নিশ্চিত হয়েছে', track_it: 'অর্ডার ট্র্যাক করুন',
      sign_in: 'সাইন ইন', sign_out: 'সাইন আউট', register: 'অ্যাকাউন্ট খুলুন',
      email: 'ইমেইল', phone: 'ফোন', password: 'পাসওয়ার্ড', full_name: 'পুরো নাম'
    }
  };
  const t = (k) => (DICT[state.lang] && DICT[state.lang][k]) || DICT.en[k] || k;

  function applyLang() {
    document.documentElement.lang = state.lang === 'bn' ? 'bn' : 'en';
    document.documentElement.dataset.lang = state.lang;
    $$('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
    $$('[data-i18n-ph]').forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
    $$('[data-lang-btn]').forEach((b) => b.classList.toggle('on', b.dataset.langBtn === state.lang));
  }
  function setLang(lang) {
    state.lang = lang;
    localStorage.setItem('gb_lang', lang);
    applyLang();
    document.dispatchEvent(new CustomEvent('gb:lang'));
  }

  /* ----------------------------------------------------------------- cart */
  const cart = {
    key: 'gb_cart',
    read() {
      try { return JSON.parse(localStorage.getItem(cart.key) || '[]'); } catch (_) { return []; }
    },
    write(items) {
      localStorage.setItem(cart.key, JSON.stringify(items));
      cart.refresh();
      document.dispatchEvent(new CustomEvent('gb:cart'));
    },
    add(product, qty = 1, variant = '') {
      const items = cart.read();
      const key = product.id + '|' + variant;
      const hit = items.find((i) => i.key === key);
      if (hit) hit.qty += qty;
      else items.push({
        key, id: product.id, slug: product.slug, name: product.name,
        price: product.price, image: product.image, qty, variant
      });
      cart.write(items);
      toast(`${product.name} — ${t('add_cart')}`, 'ok');
      cart.open();
    },
    setQty(key, qty) {
      const items = cart.read();
      const hit = items.find((i) => i.key === key);
      if (!hit) return;
      hit.qty = Math.max(1, Math.min(20, qty));
      cart.write(items);
    },
    remove(key) { cart.write(cart.read().filter((i) => i.key !== key)); },
    clear() { cart.write([]); },
    count() { return cart.read().reduce((s, i) => s + i.qty, 0); },
    subtotal() { return cart.read().reduce((s, i) => s + i.price * i.qty, 0); },
    refresh() {
      const c = cart.count();
      $$('.cart-count').forEach((el) => { el.textContent = c; el.dataset.count = c; });
    },
    open() {
      renderDrawer();
      $('#cart-drawer')?.classList.add('on');
      $('#drawer-backdrop')?.classList.add('on');
    },
    close() {
      $('#cart-drawer')?.classList.remove('on');
      $('#drawer-backdrop')?.classList.remove('on');
    }
  };

  function renderDrawer() {
    const body = $('#drawer-body');
    const foot = $('#drawer-foot');
    if (!body) return;
    const items = cart.read();
    if (!items.length) {
      body.innerHTML = `<div class="empty"><div class="ico">🛍️</div><h3>${t('empty_cart')}</h3>
        <p>${t('empty_cart_sub')}</p><a class="btn btn-primary btn-sm" href="/shop.html" style="margin-top:14px">${t('browse')}</a></div>`;
      foot.innerHTML = '';
      return;
    }
    body.innerHTML = items.map((i) => `
      <div class="drawer-item">
        <img src="${esc(i.image)}" alt="${esc(i.name)}">
        <div>
          <h5>${esc(i.name)}</h5>
          ${i.variant ? `<div class="meta">${esc(i.variant)}</div>` : ''}
          <div class="meta">${money(i.price)} × ${i.qty}</div>
          <div class="qty" style="margin-top:7px;transform:scale(.82);transform-origin:left">
            <button data-dec="${esc(i.key)}">−</button><span>${i.qty}</span><button data-inc="${esc(i.key)}">+</button>
          </div>
        </div>
        <div style="text-align:right">
          <div style="font-weight:800;font-size:13px">${money(i.price * i.qty)}</div>
          <button class="cart-remove" data-del="${esc(i.key)}">Remove</button>
        </div>
      </div>`).join('');
    const sub = cart.subtotal();
    const freeOver = Number(state.settings.free_delivery_over || 0);
    const remain = freeOver - sub;
    foot.innerHTML = `
      <div class="sum-row"><span>${t('subtotal')}</span><b>${money(sub)}</b></div>
      ${remain > 0 && freeOver > 0 ? `<div class="free-ship-note">Add ${money(remain)} more for free delivery.</div>` : `<div class="free-ship-note" style="color:var(--green)">✓ Free delivery unlocked</div>`}
      <a href="/checkout.html" class="btn btn-accent btn-block" style="margin-top:12px">${t('checkout')} →</a>
      <a href="/cart.html" class="btn btn-ghost btn-block btn-sm" style="margin-top:8px">View cart</a>`;

    $$('[data-inc]', foot).forEach(() => {});
    body.onclick = (e) => {
      const inc = e.target.closest('[data-inc]');
      const dec = e.target.closest('[data-dec]');
      const del = e.target.closest('[data-del]');
      if (inc) { const it = cart.read().find((i) => i.key === inc.dataset.inc); cart.setQty(inc.dataset.inc, it.qty + 1); }
      if (dec) { const it = cart.read().find((i) => i.key === dec.dataset.dec); cart.setQty(dec.dataset.dec, it.qty - 1); }
      if (del) { cart.remove(del.dataset.del); }
    };
  }

  /* ------------------------------------------------------------- wishlist */
  const localWish = {
    key: 'gb_wish',
    read() { try { return JSON.parse(localStorage.getItem(localWish.key) || '[]'); } catch (_) { return []; } },
    has(id) { return localWish.read().includes(id); },
    async toggle(id) {
      if (token()) {
        const on = localWish.has(id);
        await api(`/api/my/wishlist/${id}`, { method: on ? 'DELETE' : 'POST' });
        const next = on ? localWish.read().filter((x) => x !== id) : [...localWish.read(), id];
        localStorage.setItem(localWish.key, JSON.stringify(next));
        toast(on ? 'Removed from wishlist' : 'Saved to wishlist', 'ok');
        return !on;
      }
      const on = localWish.has(id);
      const next = on ? localWish.read().filter((x) => x !== id) : [...localWish.read(), id];
      localStorage.setItem(localWish.key, JSON.stringify(next));
      toast(on ? 'Removed from wishlist' : 'Saved to wishlist');
      return !on;
    }
  };

  /* ------------------------------------------------------------- auth */
  const auth = {
    async boot() {
      if (!token()) return null;
      try {
        const d = await api('/api/auth/me');
        state.user = d.user;
        state.tier = d.tier;
        state.nextTier = d.next_tier;
        return d.user;
      } catch (_) {
        localStorage.removeItem('gb_token');
        return null;
      }
    },
    async login(identifier, password) {
      const d = await api('/api/auth/login', { method: 'POST', body: { identifier, password }, auth: false });
      localStorage.setItem('gb_token', d.token);
      state.user = d.user;
      return d;
    },
    async register(payload) {
      const d = await api('/api/auth/register', { method: 'POST', body: payload, auth: false });
      localStorage.setItem('gb_token', d.token);
      state.user = d.user;
      return d;
    },
    logout() {
      localStorage.removeItem('gb_token');
      state.user = null;
      toast('Signed out');
      setTimeout(() => location.reload(), 400);
    }
  };

  /* ------------------------------------------------------------- header */
  const LINKS = [
    ['/shop.html', 'shop'], ['/shop.html?filter=deals', 'offers'], ['/#how', 'how'],
    ['/payment.html', 'payment'], ['/track.html', 'track'], ['/account.html#points', 'points'],
    ['/account.html', 'account'], ['/policies.html', 'policies']
  ];

  function renderHeader(active) {
    const host = $('#site-header');
    if (!host) return;
    const notice = state.settings.notice || '';
    const u = state.user;
    host.innerHTML = `
      ${notice ? `<div class="notice-bar" id="notice-bar">
        <span><b>NOTICE</b> · ${esc(notice)}</span>
        <button class="close" aria-label="Dismiss" onclick="this.parentElement.remove()">×</button>
      </div>` : ''}
      <header class="site-header">
        <div class="wrap header-inner">
          <a class="brand" href="/">
            <span class="brand-mark">G</span>
            <span class="brand-text">
              <span class="brand-name">${esc(state.settings.store_name || 'GrabBazar')}</span>
              <span class="brand-tag">${esc(state.settings.store_tagline || 'Grab it. Love it.')}</span>
            </span>
          </a>
          <nav class="nav">
            ${LINKS.map(([href, key]) => `<a href="${href}" class="${active === key ? 'active' : ''}" data-i18n="${key}">${t(key)}</a>`).join('')}
          </nav>
          <div class="header-actions">
            <form class="search-box" onsubmit="event.preventDefault();GB.search(this.querySelector('input').value)">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
              <input type="search" placeholder="${t('search_ph')}" data-i18n-ph="search_ph" aria-label="Search">
            </form>
            <div class="lang-toggle">
              <button data-lang-btn="en" onclick="GB.setLang('en')">EN</button>
              <button data-lang-btn="bn" onclick="GB.setLang('bn')">বাং</button>
            </div>
            <button class="icon-btn" aria-label="Cart" onclick="GB.cart.open()">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M6 6h15l-1.6 9H7.6L6 3H3"/><circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/></svg>
              <span class="cart-count" data-count="0"></span>
            </button>
            <a class="icon-btn" href="${u ? '/account.html' : '/account.html'}" aria-label="Account" title="${u ? esc(u.name) : t('sign_in')}">
              ${u ? `<span style="font-weight:800;font-size:12.5px">${esc(initials(u.name))}</span>`
                  : `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="8" r="3.6"/><path d="M4.5 20c1.4-3.6 4-5.2 7.5-5.2s6.1 1.6 7.5 5.2"/></svg>`}
            </a>
            <button class="icon-btn menu-toggle" aria-label="Menu" onclick="document.getElementById('mobile-nav').classList.add('on')">
              <svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
            </button>
          </div>
        </div>
      </header>
      <div class="mobile-nav" id="mobile-nav">
        <button class="icon-btn" style="align-self:flex-end;margin-bottom:10px" onclick="this.parentElement.classList.remove('on')">×</button>
        ${LINKS.map(([href, key]) => `<a href="${href}" data-i18n="${key}">${t(key)}</a>`).join('')}
        ${u ? `<a href="/account.html">My Account</a><a href="#" onclick="GB.auth.logout();return false">${t('sign_out')}</a>`
            : `<a href="/account.html#signin">${t('sign_in')}</a>`}
      </div>
      <div class="drawer-backdrop" id="drawer-backdrop" onclick="GB.cart.close()"></div>
      <aside class="drawer" id="cart-drawer" aria-label="Cart">
        <div class="drawer-head">
          <h3>${t('cart')} <span class="muted small" id="drawer-count"></span></h3>
          <button class="icon-btn" style="width:32px;height:32px" onclick="GB.cart.close()" aria-label="Close">×</button>
        </div>
        <div class="drawer-body" id="drawer-body"></div>
        <div class="drawer-foot" id="drawer-foot"></div>
      </aside>`;

    cart.refresh();
    applyLang();
    $$('[data-lang-btn]').forEach((b) => b.addEventListener('click', () => setLang(b.dataset.langBtn)));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cart.close(); });
  }

  function renderFooter() {
    const host = $('#site-footer');
    if (!host) return;
    const s = state.settings;
    host.innerHTML = `
      <footer class="site-footer">
        <div class="wrap">
          <div class="footer-grid">
            <div class="footer-about">
              <a class="brand" href="/"><span class="brand-mark">G</span>
                <span class="brand-text"><span class="brand-name">${esc(s.store_name || 'GrabBazar')}</span>
                <span class="brand-tag">${esc(s.store_tagline || 'Grab it. Love it.')}</span></span></a>
              <p>${esc(s.store_address || '')}<br>${esc(s.store_phone || '')} · ${esc(s.store_email || '')}</p>
              <div class="socials">
                <a href="${esc(s.facebook || '#')}" target="_blank" rel="noopener" title="Facebook">f</a>
                <a href="${esc(s.whatsapp || '#')}" target="_blank" rel="noopener" title="WhatsApp">wa</a>
                <a href="${esc(s.instagram || '#')}" target="_blank" rel="noopener" title="Instagram">ig</a>
              </div>
            </div>
            <div>
              <h5>Shop</h5>
              ${state.categories.slice(0, 6).map((c) => `<a href="/shop.html?category=${c.slug}">${esc(c.name)}</a>`).join('')}
              <a href="/shop.html">All products →</a>
            </div>
            <div>
              <h5>Help</h5>
              <a href="/track.html">Track your order</a>
              <a href="/payment.html">Payment & delivery</a>
              <a href="/policies.html">Return & refund</a>
              <a href="/account.html#points">GrabPoints</a>
              <a href="/feedback.html">Feedback & surveys</a>
            </div>
            <div>
              <h5>Stay in the loop</h5>
              <p class="small muted" style="margin-bottom:10px">New drops and cashback alerts. No spam.</p>
              <form onsubmit="event.preventDefault();GB.subscribe(this)" style="display:flex;gap:8px">
                <input class="input" type="email" placeholder="you@email.com" required style="height:42px">
                <button class="btn btn-primary btn-sm" style="height:42px">Join</button>
              </form>
              <div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap">
                <span class="pill-note">✓ Cash on Delivery</span>
                <span class="pill-note">64 districts</span>
              </div>
            </div>
          </div>
          <div class="footer-bottom">
            <span>© ${new Date().getFullYear()} ${esc(s.store_name || 'GrabBazar')}. All rights reserved.</span>
            <span>Built with Express · SQLite · vanilla JS</span>
          </div>
        </div>
      </footer>`;
  }

  /* ---------------------------------------------------------- components */
  const initials = (name) => String(name || 'GB').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
  const stars = (avg, count) => {
    const full = Math.round(Number(avg) || 0);
    const marks = '★★★★★'.slice(0, full) + '☆☆☆☆☆'.slice(0, 5 - full);
    return `<span class="stars" aria-label="${full} of 5">${marks}</span>
      <span class="muted">${count ? `${Number(avg).toFixed(1)} (${count})` : 'No ratings'}</span>`;
  };

  function stockLine(p) {
    if (p.stock <= 0) return `<span class="stock-line out">● ${t('out_stock')}</span>`;
    if (p.stock <= 10) return `<span class="stock-line low">● ${t('low_stock')} (${p.stock})</span>`;
    return `<span class="stock-line">● ${t('in_stock')}</span>`;
  }

  function productCard(p) {
    const wish = localWish.has(p.id);
    const out = p.stock <= 0;
    return `
    <article class="p-card" data-id="${p.id}">
      <a class="p-media" href="/product.html?slug=${encodeURIComponent(p.slug)}">
        <img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy">
        <div class="p-badges">
          ${p.discount ? `<span class="p-badge save">SAVE ${p.discount}%</span>` : ''}
          ${p.badge ? `<span class="p-badge ${/new/i.test(p.badge) ? 'new' : ''}">${esc(p.badge)}</span>` : ''}
        </div>
      </a>
      <button class="p-fav ${wish ? 'on' : ''}" data-wish="${p.id}" aria-label="Wishlist">♡</button>
      <div class="p-quick">
        <button data-quick="${p.id}">${t('quick_add')}</button>
        <a href="/product.html?slug=${encodeURIComponent(p.slug)}" style="flex:1"><button style="width:100%">${t('quick_view')}</button></a>
      </div>
      <div class="p-body">
        <span class="p-cat">${esc(p.category_name || p.brand_name || 'GrabBazar')}</span>
        <a class="p-name" href="/product.html?slug=${encodeURIComponent(p.slug)}">${esc(p.name)}</a>
        <div class="p-rating">${stars(p.rating_avg, p.rating_count)}</div>
        <div class="p-price">
          <span class="price-now">${money(p.price)}</span>
          ${p.compare_price > p.price ? `<span class="price-was">${money(p.compare_price)}</span>` : ''}
          ${p.discount ? `<span class="price-off">-${p.discount}%</span>` : ''}
        </div>
        ${stockLine(p)}
        <div class="p-actions">
          <button class="btn btn-primary" data-add="${p.id}" ${out ? 'disabled' : ''}>${out ? t('out_stock') : t('add_cart')}</button>
          <a class="btn btn-ghost" href="/product.html?slug=${encodeURIComponent(p.slug)}">→</a>
        </div>
      </div>
    </article>`;
  }

  function bindCards(root = document) {
    root.addEventListener('click', async (e) => {
      const add = e.target.closest('[data-add]');
      const quick = e.target.closest('[data-quick]');
      const wish = e.target.closest('[data-wish]');
      if (add || quick) {
        e.preventDefault();
        const id = (add || quick).dataset.add || (add || quick).dataset.quick;
        const el = add || quick;
        el.disabled = true;
        try {
          const card = el.closest('.p-card');
          const name = card?.querySelector('.p-name')?.textContent || '';
          const slug = (card?.querySelector('.p-media')?.getAttribute('href') || '').split('slug=')[1];
          const p = { id: Number(id), name, slug: decodeURIComponent(slug || ''), price: 0, image: card?.querySelector('.p-media img')?.getAttribute('src') || '' };
          const full = await api('/api/products/' + (decodeURIComponent(slug || '') || ''));
          cart.add(full.product, 1, '');
        } catch (err) {
          toast(err.message, 'err');
        } finally { el.disabled = false; }
      }
      if (wish) {
        e.preventDefault();
        const on = await localWish.toggle(Number(wish.dataset.wish));
        wish.classList.toggle('on', on);
      }
    });
  }

  /* ------------------------------------------------------------- helpers */
  function search(q) {
    q = String(q || '').trim();
    location.href = '/shop.html' + (q ? '?q=' + encodeURIComponent(q) : '');
  }

  async function subscribe(form) {
    const email = form.querySelector('input').value;
    try {
      const d = await api('/api/subscribe', { method: 'POST', body: { email }, auth: false });
      toast(d.message || 'Subscribed!', 'ok');
      form.reset();
    } catch (err) { toast(err.message, 'err'); }
  }

  function skeletonGrid(n = 8) {
    return Array.from({ length: n }, () => `
      <div class="p-card"><div class="p-media skeleton" style="border-radius:0"></div>
      <div class="p-body"><div class="skeleton" style="height:10px;width:40%"></div>
      <div class="skeleton" style="height:14px;width:90%"></div>
      <div class="skeleton" style="height:16px;width:50%;margin-top:auto"></div></div></div>`).join('');
  }

  function fmtDate(s) {
    if (!s) return '';
    const d = new Date(s.replace(' ', 'T') + (s.includes('Z') ? '' : 'Z'));
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }
  function fmtDateTime(s) {
    if (!s) return '';
    const d = new Date(s.replace(' ', 'T') + (s.includes('Z') ? '' : 'Z'));
    return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  /* ----------------------------------------------------------------- boot */
  async function boot(active) {
    try {
      const b = await api('/api/bootstrap', { auth: false });
      Object.assign(state, { settings: b.settings, categories: b.categories, brands: b.brands, banners: b.banners, tiers: b.tiers, divisions: b.divisions });
    } catch (err) {
      console.error('bootstrap failed', err);
    }
    await auth.boot();
    renderHeader(active);
    renderFooter();
    bindCards();
    applyLang();
    document.dispatchEvent(new CustomEvent('gb:ready'));
  }

  /* --------------------------------------------------------------- export */
  Object.assign(window.GB, {
    state, api, $, $$, esc, money, sym, token, toast, t, setLang, applyLang,
    cart, auth, wishlist: localWish, search, subscribe, initials, stars,
    productCard, skeletonGrid, fmtDate, fmtDateTime, bindCards, boot, renderDrawer
  });
  window.GB.commerce = { cart, auth, wishlist: localWish };

  window.addEventListener('DOMContentLoaded', () => {
    cart.refresh();
  });
})();
