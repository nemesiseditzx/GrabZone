/* ==========================================================================
   GrabBazar Admin — views part 1: dashboard, orders, products
   ========================================================================== */
(function () {
  'use strict';
  const A = window.A;
  const { $, $$, esc, money, num, api, toast, modal, closeModal, fmtDate, fmtDT } = A;
  window.VIEWS = window.VIEWS || {};

  /* ------------------------------------------------------------------ chart */
  function drawRevenueChart(canvas, series) {
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.parentElement.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const W = rect.width, H = rect.height;
    ctx.clearRect(0, 0, W, H);

    const pad = { t: 14, r: 8, b: 24, l: 40 };
    const cw = W - pad.l - pad.r, ch = H - pad.t - pad.b;
    const max = Math.max(1000, ...series.map((s) => s.revenue));
    const step = Math.pow(10, Math.floor(Math.log10(max))) || 1000;
    const top = Math.ceil(max / step) * step;

    // grid
    ctx.strokeStyle = 'rgba(18,16,14,.08)';
    ctx.lineWidth = 1;
    ctx.font = '10px Inter, sans-serif';
    ctx.fillStyle = '#8a8175';
    const rows = 4;
    for (let i = 0; i <= rows; i++) {
      const y = pad.t + (ch / rows) * i;
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(pad.l + cw, y); ctx.stroke();
      const val = top - (top / rows) * i;
      ctx.textAlign = 'right';
      ctx.fillText(val >= 1000 ? (val / 1000).toFixed(val % 1000 === 0 ? 0 : 1) + 'k' : Math.round(val), pad.l - 7, y + 3);
    }

    const n = series.length;
    const gap = cw / n;
    const bw = Math.min(26, gap * 0.56);

    series.forEach((s, i) => {
      const x = pad.l + gap * i + (gap - bw) / 2;
      const h = Math.max(2, (s.revenue / top) * ch);
      const y = pad.t + ch - h;
      const g = ctx.createLinearGradient(0, y, 0, pad.t + ch);
      g.addColorStop(0, '#FF6B00');
      g.addColorStop(1, 'rgba(255,107,0,.22)');
      ctx.fillStyle = g;
      const r = Math.min(5, bw / 2);
      ctx.beginPath();
      ctx.moveTo(x, pad.t + ch);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.lineTo(x + bw - r, y);
      ctx.quadraticCurveTo(x + bw, y, x + bw, y + r);
      ctx.lineTo(x + bw, pad.t + ch);
      ctx.closePath();
      ctx.fill();

      // orders line dot
      if (s.orders > 0) {
        const oy = pad.t + ch - Math.min(1, s.orders / Math.max(1, Math.max(...series.map((z) => z.orders)))) * ch * 0.85;
        ctx.fillStyle = '#12100E';
        ctx.beginPath(); ctx.arc(x + bw / 2, oy, 2.2, 0, Math.PI * 2); ctx.fill();
      }

      if (i % Math.ceil(n / 7) === 0 || i === n - 1) {
        ctx.fillStyle = '#8a8175';
        ctx.textAlign = 'center';
        const d = new Date(s.day + 'T00:00:00');
        ctx.fillText(d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }), x + bw / 2, H - 6);
      }
    });
  }

  /* -------------------------------------------------------------- dashboard */
  window.VIEWS.dashboard = async function (host) {
    const data = await api('/api/admin/stats');
    const k = data.kpis;
    A.counts.pending = k.pending;
    const nb = $('#nav-pending'); if (nb) nb.textContent = k.pending;

    host.innerHTML = `
      <div class="stack">
        <div class="kpi-grid">
          <div class="kpi accent">
            <span class="label">Total revenue</span>
            <span class="val">${money(k.revenue_all)}</span>
            <span class="delta" style="color:rgba(255,255,255,.55)">${money(k.revenue_month)} this month</span>
            <span class="ico">৳</span>
          </div>
          <div class="kpi">
            <span class="label">Orders</span>
            <span class="val">${num(k.orders)}</span>
            <span class="delta" style="color:${k.pending ? 'var(--amber)' : 'var(--ink-3)'}">${k.pending} pending confirmation</span>
            <span class="ico">▤</span>
          </div>
          <div class="kpi">
            <span class="label">Customers</span>
            <span class="val">${num(k.customers)}</span>
            <span class="delta" style="color:var(--ink-3)">Avg order ${money(k.avg_order)}</span>
            <span class="ico">◉</span>
          </div>
          <div class="kpi">
            <span class="label">Today</span>
            <span class="val">${money(k.revenue_today)}</span>
            <span class="delta" style="color:var(--ink-3)">${k.products} live products</span>
            <span class="ico">◧</span>
          </div>
        </div>

        <div class="grid-2">
          <div class="panel">
            <div class="panel-head">
              <div><h3>Revenue — last 14 days</h3><div class="hint">Bars = revenue · dots = orders</div></div>
              <div class="chip-row">
                <span class="chip">${money(data.series.reduce((s, x) => s + x.revenue, 0))} total</span>
              </div>
            </div>
            <div class="chart-box"><canvas id="rev-chart"></canvas></div>
          </div>

          <div class="panel">
            <div class="panel-head"><h3>Orders by status</h3></div>
            ${['pending', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled'].map((s) => {
              const c = (data.by_status.find((x) => x.status === s) || {}).c || 0;
              const max = Math.max(1, ...data.by_status.map((x) => x.c));
              return `<div class="bar-row"><span class="status st-${s}">${s}</span>
                <div class="bar-track"><div class="bar-fill" style="width:${(c / max) * 100}%"></div></div>
                <b style="text-align:right">${c}</b></div>`;
            }).join('')}
            <div style="margin-top:14px;border-top:1px solid var(--line);padding-top:12px">
              <div class="panel-head" style="margin-bottom:8px"><h3 style="font-size:12.5px">Low stock alerts</h3>
                <button class="btn btn-ghost btn-sm" data-goto="products">View all</button></div>
              ${data.low_stock.length ? data.low_stock.slice(0, 4).map((p) => `
                <div class="detail-row"><span style="display:flex;gap:8px;align-items:center">
                  <img src="${esc(p.image)}" style="width:26px;height:26px;border-radius:6px;object-fit:cover" alt="">
                  <span style="max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(p.name)}</span></span>
                  <b style="color:${p.stock <= 5 ? 'var(--red)' : 'var(--amber)'}">${p.stock} left</b></div>`).join('')
                : '<p class="small muted">All products are well stocked.</p>'}
            </div>
          </div>
        </div>

        <div class="grid-2">
          <div class="panel">
            <div class="panel-head"><h3>Recent orders</h3><button class="btn btn-ghost btn-sm" data-goto="orders">All orders →</button></div>
            <div class="tbl-wrap">
              <table class="tbl">
                <thead><tr><th>Order</th><th>Customer</th><th class="num">Total</th><th>Status</th><th>Placed</th></tr></thead>
                <tbody>${data.recent_orders.map((o) => `
                  <tr data-order="${o.id}" style="cursor:pointer">
                    <td><b>${esc(o.order_no)}</b></td>
                    <td>${esc(o.customer_name)}<br><span class="small muted">${esc(o.phone)}</span></td>
                    <td class="num">${money(o.total)}</td>
                    <td><span class="status st-${esc(o.status)}">${esc(o.status)}</span></td>
                    <td class="small muted">${fmtDT(o.created_at)}</td>
                  </tr>`).join('') || '<tr><td colspan="5"><div class="empty">No orders yet</div></td></tr>'}</tbody>
              </table>
            </div>
          </div>

          <div class="panel">
            <div class="panel-head"><h3>Best sellers</h3></div>
            ${data.top_products.length ? data.top_products.map((p, i) => `
              <div class="detail-row"><span><b style="color:var(--orange-deep)">#${i + 1}</b> ${esc(p.name).slice(0, 30)}</span>
              <b>${p.qty} sold · ${money(p.revenue)}</b></div>`).join('')
              : '<p class="small muted">No sales data yet.</p>'}
          </div>
        </div>
      </div>`;

    const canvas = $('#rev-chart');
    const draw = () => {
      const c = document.querySelector('#rev-chart');
      if (!c || !c.parentElement || !c.parentElement.getBoundingClientRect().width) return;
      try { drawRevenueChart(c, data.series); } catch (e) { console.error('chart', e); }
    };
    requestAnimationFrame(draw);
    setTimeout(draw, 120);
    setTimeout(draw, 420);
    if (window.ResizeObserver) {
      const box = document.querySelector('.chart-box');
      if (box) new ResizeObserver(() => draw()).observe(box);
    }
    window.addEventListener('resize', draw);

    $$('[data-goto]').forEach((b) => b.addEventListener('click', () => A.nav(b.dataset.goto)));
    $$('[data-order]').forEach((tr) => tr.addEventListener('click', () => openOrder(Number(tr.dataset.order))));
  };

  /* ----------------------------------------------------------------- orders */
  const STATUSES = ['pending', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled', 'returned'];

  async function openOrder(id) {
    const d = await api('/api/admin/orders/' + id);
    const o = d.order;
    const next = { pending: 'confirmed', confirmed: 'packed', packed: 'shipped', shipped: 'delivered' }[o.status];
    const back = modal({
      wide: true,
      title: 'Order ' + o.order_no,
      body: `
        <div class="frow">
          <div>
            <div class="panel" style="box-shadow:none">
              <h3 style="font-size:12.5px;margin-bottom:10px">Customer</h3>
              <div class="detail-row"><span>Name</span><b>${esc(o.customer_name)}</b></div>
              <div class="detail-row"><span>Phone</span><b><a href="tel:${esc(o.phone)}" style="text-decoration:underline">${esc(o.phone)}</a></b></div>
              <div class="detail-row"><span>Email</span><b>${esc(o.email || '—')}</b></div>
              <div class="detail-row"><span>Address</span><b style="max-width:180px">${esc(o.address)}<br>${esc(o.upazila ? o.upazila + ', ' : '')}${esc(o.district)}, ${esc(o.division)}</b></div>
              ${o.note ? `<div class="detail-row"><span>Note</span><b style="color:var(--amber)">${esc(o.note)}</b></div>` : ''}
              <div class="detail-row"><span>Placed</span><b>${fmtDT(o.created_at)}</b></div>
              <div class="detail-row"><span>Payment</span><b>${esc(o.payment_method.toUpperCase())}</b></div>
            </div>
            <div class="panel" style="box-shadow:none;margin-top:12px">
              <h3 style="font-size:12.5px;margin-bottom:8px">Timeline</h3>
              <div class="timeline">
                ${o.events.slice().reverse().map((e) => `<div class="tl"><b>${esc(e.status)}</b>
                  <div class="small muted">${esc(e.note || '')}</div><div class="when">${fmtDT(e.created_at)}</div></div>`).join('')}
              </div>
            </div>
          </div>
          <div>
            <div class="panel" style="box-shadow:none">
              <h3 style="font-size:12.5px;margin-bottom:10px">Items</h3>
              ${o.items.map((i) => `<div style="display:flex;gap:9px;align-items:center;padding:7px 0;border-bottom:1px solid var(--line)">
                <img src="${esc(i.image)}" style="width:34px;height:34px;border-radius:7px;object-fit:cover" alt="">
                <div style="flex:1;min-width:0"><b style="font-size:11.5px;display:block">${esc(i.name)}</b>
                  ${i.variant ? `<span class="small muted">${esc(i.variant)}</span>` : ''}</div>
                <div style="text-align:right;font-size:11.5px">${money(i.price)}<br><span class="muted">×${i.qty}</span></div>
              </div>`).join('')}
              <div style="margin-top:10px">
                <div class="detail-row"><span>Subtotal</span><b>${money(o.subtotal)}</b></div>
                <div class="detail-row"><span>Delivery</span><b>${o.delivery_charge ? money(o.delivery_charge) : 'FREE'}</b></div>
                ${o.discount ? `<div class="detail-row"><span>Discount ${o.coupon_code ? '(' + esc(o.coupon_code) + ')' : ''}</span><b style="color:var(--green)">−${money(o.discount)}</b></div>` : ''}
                ${o.points_used ? `<div class="detail-row"><span>Points used</span><b>${o.points_used} pts</b></div>` : ''}
                <div class="detail-row" style="border-top:1px solid var(--line);margin-top:6px"><span><b>Total</b></span><b style="font-size:15px">${money(o.total)}</b></div>
                ${o.points_earned ? `<div class="detail-row"><span>Points earned</span><b style="color:var(--green)">+${o.points_earned}</b></div>` : ''}
              </div>
            </div>
            <div class="panel" style="box-shadow:none;margin-top:12px">
              <h3 style="font-size:12.5px;margin-bottom:9px">Update status</h3>
              <div class="chip-row">
                ${STATUSES.map((s) => `<button class="chip ${s === o.status ? 'on' : ''}" data-set="${s}">${s}</button>`).join('')}
              </div>
              <div class="field" style="margin-top:10px">
                <label>Optional note for the timeline</label>
                <input id="st-note" placeholder="e.g. verified by phone">
              </div>
              ${next ? `<button class="btn btn-accent btn-block btn-sm" style="margin-top:10px" id="advance">Advance → ${next}</button>` : ''}
              ${o.status === 'delivered' ? `<p class="small" style="color:var(--green);margin-top:9px">✓ Delivered — GrabPoints credited to the customer.</p>` : ''}
            </div>
          </div>
        </div>`,
      footer: `<button class="btn btn-ghost" data-close>Close</button>`
    });

    const setStatus = async (status) => {
      try {
        await api(`/api/admin/orders/${o.id}/status`, { method: 'PUT', body: { status, note: $('#st-note')?.value || '' } });
        toast('Status → ' + status, 'ok');
        closeModal();
        A.nav(A.view);
      } catch (e) { toast(e.message, 'err'); }
    };
    $$('[data-set]', back).forEach((b) => b.addEventListener('click', () => setStatus(b.dataset.set)));
    $('#advance', back)?.addEventListener('click', () => setStatus(next));
  }
  window.openOrder = openOrder;

  window.VIEWS.orders = async function (host, params) {
    let state = { status: 'all', q: params.q || '', page: 1 };
    host.innerHTML = `
      <div class="stack">
        <div class="panel">
          <div class="panel-head">
            <div class="chip-row" id="o-filters"></div>
            <div style="display:flex;gap:8px;align-items:center">
              <div class="search" style="width:230px">
                <input id="o-search" placeholder="Order no, name or phone" value="${esc(state.q)}">
              </div>
              <button class="btn btn-ghost btn-sm" id="o-export">⬇ CSV</button>
            </div>
          </div>
          <div id="o-table"><div class="skeleton" style="height:200px"></div></div>
        </div>
      </div>`;

    async function load() {
      const p = new URLSearchParams({ status: state.status, q: state.q, page: state.page, limit: 50 });
      const d = await api('/api/admin/orders?' + p.toString());
      A.counts.pending = d.counts.pending || 0;
      const nb = $('#nav-pending'); if (nb) nb.textContent = A.counts.pending;

      $('#o-filters').innerHTML = [['all', 'All'], ...STATUSES.map((s) => [s, s])].map(([k, l]) =>
        `<button class="chip ${state.status === k ? 'on' : ''}" data-status="${k}">${l}${k !== 'all' && d.counts[k] ? ` (${d.counts[k]})` : ''}</button>`).join('');
      $$('[data-status]').forEach((b) => b.addEventListener('click', () => { state.status = b.dataset.status; state.page = 1; load(); }));

      $('#o-table').innerHTML = d.items.length ? `
        <div class="tbl-wrap"><table class="tbl">
          <thead><tr><th>Order</th><th>Customer</th><th>Items</th><th class="num">Total</th><th>Payment</th><th>Status</th><th>Date</th><th></th></tr></thead>
          <tbody>${d.items.map((o) => `<tr>
            <td><b>${esc(o.order_no)}</b></td>
            <td>${esc(o.customer_name)}<br><span class="small muted">${esc(o.phone)}</span></td>
            <td class="small muted">${esc(o.district)}</td>
            <td class="num"><b>${money(o.total)}</b>${o.discount ? `<br><span class="small" style="color:var(--green)">−${money(o.discount)}</span>` : ''}</td>
            <td><span class="small">${esc(o.payment_method.toUpperCase())}</span></td>
            <td><span class="status st-${esc(o.status)}">${esc(o.status)}</span></td>
            <td class="small muted">${fmtDT(o.created_at)}</td>
            <td><button class="btn btn-ghost btn-sm" data-order="${o.id}">Open</button></td>
          </tr>`).join('')}</tbody>
        </table></div>
        <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 14px 0;border-top:1px solid var(--line);margin-top:6px">
          <span class="small muted">${d.total} orders · page ${d.page} of ${d.pages}</span>
          <div style="display:flex;gap:6px">
            <button class="btn btn-ghost btn-sm" ${d.page <= 1 ? 'disabled' : ''} data-page="${d.page - 1}">‹ Prev</button>
            <button class="btn btn-ghost btn-sm" ${d.page >= d.pages ? 'disabled' : ''} data-page="${d.page + 1}">Next ›</button>
          </div>
        </div>`
        : `<div class="empty"><div class="ico">📦</div>No orders match this filter.</div>`;

      $$('[data-order]').forEach((b) => b.addEventListener('click', () => openOrder(Number(b.dataset.order))));
      $$('[data-page]').forEach((b) => b.addEventListener('click', () => { state.page = Number(b.dataset.page); load(); }));
    }

    let t;
    $('#o-search').addEventListener('input', (e) => {
      clearTimeout(t);
      t = setTimeout(() => { state.q = e.target.value.trim(); state.page = 1; load(); }, 320);
    });
    $('#o-export').addEventListener('click', async () => {
      const res = await fetch('/api/admin/export/orders.csv', { headers: { Authorization: 'Bearer ' + A.token } });
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'orders.csv';
      a.click();
      URL.revokeObjectURL(a.href);
      toast('CSV exported', 'ok');
    });

    await load();
  };

  /* --------------------------------------------------------------- products */
  function productForm(p) {
    const cat = A.categories;
    const br = A.brands;
    p = p || {};
    return `
      <div class="frow">
        <div class="field"><label>Product name *</label><input name="name" required value="${esc(p.name || '')}" placeholder="e.g. Premium Polo Shirt"></div>
        <div class="field"><label>Bangla name</label><input name="name_bn" value="${esc(p.name_bn || '')}" placeholder="প্রিমিয়াম পোলো"></div>
      </div>
      <div class="frow-3">
        <div class="field"><label>Category</label><select name="category_id">
          <option value="">— none —</option>
          ${cat.map((c) => `<option value="${c.id}" ${p.category_id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
        </select></div>
        <div class="field"><label>Brand</label><select name="brand_id">
          <option value="">— none —</option>
          ${br.map((b) => `<option value="${b.id}" ${p.brand_id === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}
        </select></div>
        <div class="field"><label>SKU</label><input name="sku" value="${esc(p.sku || '')}" placeholder="GB-1042"></div>
      </div>
      <div class="frow-3">
        <div class="field"><label>Price (৳) *</label><input name="price" type="number" step="0.01" required value="${p.price || ''}"></div>
        <div class="field"><label>Compare-at price (৳)</label><input name="compare_price" type="number" step="0.01" value="${p.compare_price || ''}">
          <span class="hint">Strike-through price. Leave 0 to hide discount.</span></div>
        <div class="field"><label>Stock</label><input name="stock" type="number" value="${p.stock ?? 0}"></div>
      </div>
      <div class="frow">
        <div class="field"><label>Badge</label><input name="badge" value="${esc(p.badge || '')}" placeholder="Hot / New / 🔥Hot Deal"></div>
        <div class="field"><label>Image URL</label><input name="image" value="${esc(p.image || '')}" placeholder="/img/my-product.svg">
          <span class="hint">Leave blank to auto-generate placeholder art.</span></div>
      </div>
      <div class="field"><label>Description</label><textarea name="description" rows="4">${esc(p.description || '')}</textarea></div>
      <div class="field"><label>Variants (JSON)</label>
        <textarea name="variants" rows="4" placeholder='[{"name":"Size","options":[{"label":"M","stock":5},{"label":"L","stock":8}]}]'>${esc(JSON.stringify(p.variants || [], null, 1))}</textarea>
        <span class="hint">Optional. Each group renders as selectable pills on the product page.</span>
      </div>
      <div class="frow">
        <label style="display:flex;gap:8px;align-items:center;font-size:12.5px"><input type="checkbox" name="is_active" ${p.is_active === 0 ? '' : 'checked'}> Published (visible in store)</label>
        <label style="display:flex;gap:8px;align-items:center;font-size:12.5px"><input type="checkbox" name="is_featured" ${p.is_featured ? 'checked' : ''}> Featured on homepage</label>
      </div>`;
  }

  function readProductForm(form) {
    const f = new FormData(form);
    let variants = [];
    try { variants = JSON.parse(f.get('variants') || '[]'); } catch (_) { throw new Error('Variants must be valid JSON.'); }
    return {
      name: f.get('name'), name_bn: f.get('name_bn'), category_id: f.get('category_id') ? Number(f.get('category_id')) : null,
      brand_id: f.get('brand_id') ? Number(f.get('brand_id')) : null,
      sku: f.get('sku'), price: Number(f.get('price')), compare_price: Number(f.get('compare_price') || 0),
      stock: Number(f.get('stock') || 0), badge: f.get('badge'), image: f.get('image'),
      description: f.get('description'), variants,
      is_active: f.get('is_active') ? 1 : 0, is_featured: f.get('is_featured') ? 1 : 0
    };
  }

  window.VIEWS.products = async function (host, params) {
    const state = { q: params.q || '', status: '', page: 1 };
    host.innerHTML = `
      <div class="stack">
        <div class="panel">
          <div class="panel-head">
            <div class="chip-row" id="p-filters"></div>
            <div style="display:flex;gap:8px">
              <div class="search" style="width:220px"><input id="p-search" placeholder="Search name or SKU" value="${esc(state.q)}"></div>
              <button class="btn btn-accent btn-sm" id="p-add">+ Add product</button>
            </div>
          </div>
          <div id="p-table"><div class="skeleton" style="height:220px"></div></div>
        </div>
      </div>`;

    async function load() {
      const qs = new URLSearchParams({ q: state.q, status: state.status, page: state.page, limit: 50 });
      const d = await api('/api/admin/products?' + qs.toString());

      $('#p-filters').innerHTML = [['', 'All'], ['active', 'Published'], ['inactive', 'Hidden'], ['low', 'Low stock']]
        .map(([k, l]) => `<button class="chip ${state.status === k ? 'on' : ''}" data-st="${k}">${l}</button>`).join('');
      $$('[data-st]').forEach((b) => b.addEventListener('click', () => { state.status = b.dataset.st; state.page = 1; load(); }));

      $('#p-table').innerHTML = d.items.length ? `
        <div class="tbl-wrap"><table class="tbl">
          <thead><tr><th>Product</th><th>Category</th><th class="num">Price</th><th class="num">Stock</th><th>Status</th><th></th></tr></thead>
          <tbody>${d.items.map((p) => `<tr>
            <td><div class="prod"><img src="${esc(p.image)}" alt="">
              <div><b>${esc(p.name)}</b><span>${esc(p.sku || '—')} · ${esc(p.brand_name || 'no brand')}</span></div></div></td>
            <td class="small">${esc(p.category_name || '—')}</td>
            <td class="num"><b>${money(p.price)}</b>${p.compare_price > p.price ? `<br><span class="small muted" style="text-decoration:line-through">${money(p.compare_price)}</span>` : ''}</td>
            <td class="num"><b style="color:${p.stock <= 0 ? 'var(--red)' : p.stock <= 10 ? 'var(--amber)' : 'var(--ink)'}">${p.stock}</b></td>
            <td>${p.is_active ? '<span class="status st-delivered">Live</span>' : '<span class="status st-cancelled">Hidden</span>'}
              ${p.is_featured ? '<span class="chip" style="margin-left:4px;font-size:9.5px;padding:2px 7px">Featured</span>' : ''}</td>
            <td style="white-space:nowrap">
              <button class="btn btn-ghost btn-sm" data-edit="${p.id}">Edit</button>
              <button class="btn btn-danger btn-sm" data-del="${p.id}">Del</button>
            </td>
          </tr>`).join('')}</tbody>
        </table></div>
        <div style="padding:12px 14px 0;border-top:1px solid var(--line);margin-top:6px" class="small muted">
          ${d.total} products · page ${d.page} of ${d.pages}
        </div>`
        : `<div class="empty"><div class="ico">▣</div>No products match this filter.</div>`;

      const cache = {};
      d.items.forEach((p) => { cache[p.id] = p; });

      $$('[data-edit]').forEach((b) => b.addEventListener('click', () => {
        const p = cache[b.dataset.edit];
        const back = modal({
          wide: true, title: 'Edit product',
          body: `<form id="pf" style="display:grid;gap:12px">${productForm(p)}</form>`,
          footer: `<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="pf-save">Save changes</button>`
        });
        $('#pf-save', back).addEventListener('click', async () => {
          try {
            await api('/api/admin/products/' + p.id, { method: 'PUT', body: readProductForm($('#pf', back)) });
            toast('Product updated', 'ok'); closeModal(); load();
          } catch (e) { toast(e.message, 'err'); }
        });
      }));

      $$('[data-del]').forEach((b) => b.addEventListener('click', () => {
        const p = cache[b.dataset.del];
        A.confirmAction(`Delete “${p.name}”? This removes it from the storefront.`, async () => {
          await api('/api/admin/products/' + p.id, { method: 'DELETE' });
          toast('Product deleted', 'ok'); load();
        });
      }));
    }

    let t;
    $('#p-search').addEventListener('input', (e) => {
      clearTimeout(t);
      t = setTimeout(() => { state.q = e.target.value.trim(); state.page = 1; load(); }, 320);
    });

    $('#p-add').addEventListener('click', () => {
      const back = modal({
        wide: true, title: 'Add product',
        body: `<form id="pf" style="display:grid;gap:12px">${productForm({ is_active: 1, stock: 10 })}</form>`,
        footer: `<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-accent" id="pf-save">Create product</button>`
      });
      $('#pf-save', back).addEventListener('click', async () => {
        try {
          await api('/api/admin/products', { method: 'POST', body: readProductForm($('#pf', back)) });
          toast('Product created', 'ok'); closeModal(); load();
        } catch (e) { toast(e.message, 'err'); }
      });
    });

    await load();
  };
})();
