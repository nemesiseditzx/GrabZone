/* ==========================================================================
   GrabBazar Admin — views part 2: catalog, customers, coupons, reviews,
   feedback, settings
   ========================================================================== */
(function () {
  'use strict';
  const A = window.A;
  const { $, $$, esc, money, num, api, toast, modal, closeModal, fmtDate, fmtDT } = A;
  window.VIEWS = window.VIEWS || {};

  /* -------------------------------------------------------- catalog: cats */
  window.VIEWS.catalog = async function (host) {
    const [cats, brands] = await Promise.all([api('/api/admin/categories'), api('/api/admin/brands')]);
    A.categories = cats; A.brands = brands;

    host.innerHTML = `
      <div class="grid-2">
        <div class="panel">
          <div class="panel-head">
            <div><h3>Categories</h3><div class="hint">${cats.length} categories</div></div>
            <button class="btn btn-accent btn-sm" id="c-add">+ Add category</button>
          </div>
          <div class="tbl-wrap"><table class="tbl">
            <thead><tr><th>Name</th><th>Slug</th><th class="num">Products</th><th></th></tr></thead>
            <tbody>${cats.map((c) => `<tr>
              <td><b>${esc(c.icon || '')} ${esc(c.name)}</b>${c.name_bn ? `<br><span class="small muted">${esc(c.name_bn)}</span>` : ''}</td>
              <td class="small muted">${esc(c.slug)}</td>
              <td class="num">${c.product_count}</td>
              <td style="white-space:nowrap">
                <button class="btn btn-ghost btn-sm" data-cedit="${c.id}">Edit</button>
                <button class="btn btn-danger btn-sm" data-cdel="${c.id}">Del</button></td>
            </tr>`).join('')}</tbody>
          </table></div>
        </div>

        <div class="panel">
          <div class="panel-head">
            <div><h3>Brands & stores</h3><div class="hint">${brands.length} brands</div></div>
            <button class="btn btn-accent btn-sm" id="b-add">+ Add brand</button>
          </div>
          <div class="tbl-wrap"><table class="tbl">
            <thead><tr><th>Brand</th><th class="num">Products</th><th></th></tr></thead>
            <tbody>${brands.map((b) => `<tr>
              <td><b>${esc(b.name)}</b><br><span class="small muted">${esc(b.description || b.slug)}</span></td>
              <td class="num">${b.product_count}</td>
              <td style="white-space:nowrap">
                <button class="btn btn-ghost btn-sm" data-bedit="${b.id}">Edit</button>
                <button class="btn btn-danger btn-sm" data-bdel="${b.id}">Del</button></td>
            </tr>`).join('')}</tbody>
          </table></div>
        </div>
      </div>`;

    const reload = () => A.nav('catalog');

    /* categories */
    $('#c-add').addEventListener('click', () => {
      const back = modal({
        title: 'Add category',
        body: `<form id="cf" style="display:grid;gap:12px">
          <div class="frow"><div class="field"><label>Name *</label><input name="name" required placeholder="e.g. Winter Wear"></div>
          <div class="field"><label>Bangla name</label><input name="name_bn" placeholder="শীতের পোশাক"></div></div>
          <div class="frow"><div class="field"><label>Icon (emoji)</label><input name="icon" placeholder="◈" maxlength="4"></div>
          <div class="field"><label>Sort order</label><input name="sort_order" type="number" value="0"></div></div>
        </form>`,
        footer: `<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-accent" id="save">Create</button>`
      });
      $('#save', back).addEventListener('click', async () => {
        const f = new FormData($('#cf', back));
        try {
          await api('/api/admin/categories', { method: 'POST', body: { name: f.get('name'), name_bn: f.get('name_bn'), icon: f.get('icon'), sort_order: Number(f.get('sort_order') || 0) } });
          toast('Category created', 'ok'); closeModal(); reload();
        } catch (e) { toast(e.message, 'err'); }
      });
    });

    $$('[data-cedit]').forEach((b) => b.addEventListener('click', () => {
      const c = cats.find((x) => x.id === Number(b.dataset.cedit));
      const back = modal({
        title: 'Edit category',
        body: `<form id="cf" style="display:grid;gap:12px">
          <div class="frow"><div class="field"><label>Name *</label><input name="name" required value="${esc(c.name)}"></div>
          <div class="field"><label>Bangla name</label><input name="name_bn" value="${esc(c.name_bn)}"></div></div>
          <div class="frow"><div class="field"><label>Icon</label><input name="icon" value="${esc(c.icon)}" maxlength="4"></div>
          <div class="field"><label>Sort order</label><input name="sort_order" type="number" value="${c.sort_order}"></div></div>
          <label style="display:flex;gap:8px;align-items:center;font-size:12.5px"><input type="checkbox" name="is_active" ${c.is_active ? 'checked' : ''}> Active</label>
        </form>`,
        footer: `<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="save">Save</button>`
      });
      $('#save', back).addEventListener('click', async () => {
        const f = new FormData($('#cf', back));
        try {
          await api('/api/admin/categories/' + c.id, { method: 'PUT', body: {
            name: f.get('name'), name_bn: f.get('name_bn'), icon: f.get('icon'),
            sort_order: Number(f.get('sort_order') || 0), is_active: f.get('is_active') ? 1 : 0
          }});
          toast('Category updated', 'ok'); closeModal(); reload();
        } catch (e) { toast(e.message, 'err'); }
      });
    }));

    $$('[data-cdel]').forEach((b) => b.addEventListener('click', () => {
      const c = cats.find((x) => x.id === Number(b.dataset.cdel));
      A.confirmAction(`Delete category “${c.name}”? Products stay but become uncategorised.`, async () => {
        await api('/api/admin/categories/' + c.id, { method: 'DELETE' });
        toast('Category deleted', 'ok'); reload();
      });
    }));

    /* brands */
    const brandModal = (b) => {
      const editing = !!b;
      const back = modal({
        title: editing ? 'Edit brand' : 'Add brand',
        body: `<form id="bf" style="display:grid;gap:12px">
          <div class="field"><label>Brand name *</label><input name="name" required value="${esc(b ? b.name : '')}" placeholder="e.g. Ven-Dens"></div>
          <div class="field"><label>Description</label><textarea name="description" rows="3">${esc(b ? b.description : '')}</textarea></div>
          ${editing ? `<label style="display:flex;gap:8px;align-items:center;font-size:12.5px"><input type="checkbox" name="is_active" ${b.is_active ? 'checked' : ''}> Active</label>` : ''}
        </form>`,
        footer: `<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="save">${editing ? 'Save' : 'Create'}</button>`
      });
      $('#save', back).addEventListener('click', async () => {
        const f = new FormData($('#bf', back));
        const body = { name: f.get('name'), description: f.get('description') };
        if (editing) body.is_active = f.get('is_active') ? 1 : 0;
        try {
          await api('/api/admin/brands' + (editing ? '/' + b.id : ''), { method: editing ? 'PUT' : 'POST', body });
          toast(editing ? 'Brand updated' : 'Brand created', 'ok'); closeModal(); reload();
        } catch (e) { toast(e.message, 'err'); }
      });
    };
    $('#b-add').addEventListener('click', () => brandModal(null));
    $$('[data-bedit]').forEach((b) => b.addEventListener('click', () => brandModal(brands.find((x) => x.id === Number(b.dataset.bedit)))));
    $$('[data-bdel]').forEach((b) => b.addEventListener('click', () => {
      const br = brands.find((x) => x.id === Number(b.dataset.bdel));
      A.confirmAction(`Delete brand “${br.name}”?`, async () => {
        await api('/api/admin/brands/' + br.id, { method: 'DELETE' });
        toast('Brand deleted', 'ok'); reload();
      });
    }));
  };

  /* ------------------------------------------------------------- customers */
  window.VIEWS.customers = async function (host) {
    let q = '';
    host.innerHTML = `
      <div class="panel">
        <div class="panel-head">
          <div><h3>Customer accounts</h3><div class="hint">Members with GrabPoints and order history</div></div>
          <div class="search" style="width:230px"><input id="cu-search" placeholder="Search name, phone, email"></div>
        </div>
        <div id="cu-table"><div class="skeleton" style="height:200px"></div></div>
      </div>`;

    async function load() {
      const rows = await api('/api/admin/customers?q=' + encodeURIComponent(q, ));
      $('#cu-table').innerHTML = rows.length ? `
        <div class="tbl-wrap"><table class="tbl">
          <thead><tr><th>Customer</th><th>Contact</th><th class="num">Orders</th><th class="num">Spent</th><th class="num">Points</th><th>Tier</th><th>Joined</th><th></th></tr></thead>
          <tbody>${rows.map((c) => `<tr>
            <td><b>${esc(c.name)}</b>${c.is_active ? '' : '<br><span class="status st-cancelled">disabled</span>'}</td>
            <td class="small">${esc(c.phone || '—')}<br><span class="muted">${esc(c.email || '—')}</span></td>
            <td class="num">${c.orders}</td>
            <td class="num">${money(c.spent)}</td>
            <td class="num"><b style="color:var(--orange-deep)">${c.points}</b></td>
            <td><span class="chip" style="font-size:10.5px">${esc(c.tier)}</span></td>
            <td class="small muted">${fmtDate(c.created_at)}</td>
            <td><button class="btn btn-ghost btn-sm" data-cust="${c.id}">Manage</button></td>
          </tr>`).join('')}</tbody>
        </table></div>`
        : `<div class="empty"><div class="ico">◉</div>No customers found.</div>`;

      const map = {}; rows.forEach((r) => { map[r.id] = r; });

      $$('[data-cust]').forEach((b) => b.addEventListener('click', () => {
        const c = map[b.dataset.cust];
        const back = modal({
          title: c.name,
          body: `<div class="panel" style="box-shadow:none">
            <div class="detail-row"><span>Phone</span><b>${esc(c.phone || '—')}</b></div>
            <div class="detail-row"><span>Email</span><b>${esc(c.email || '—')}</b></div>
            <div class="detail-row"><span>Orders</span><b>${c.orders}</b></div>
            <div class="detail-row"><span>Total spent</span><b>${money(c.spent)}</b></div>
            <div class="detail-row"><span>GrabPoints</span><b style="color:var(--orange-deep)">${c.points}</b></div>
            <div class="detail-row"><span>Tier</span><b>${esc(c.tier)}</b></div>
            <div class="detail-row"><span>Joined</span><b>${fmtDate(c.created_at)}</b></div>
          </div>
          <div class="frow" style="margin-top:12px">
            <div class="field"><label>Adjust points (+ / −)</label><input id="pt-delta" type="number" placeholder="e.g. 100"></div>
            <div class="field"><label>Reason</label><input id="pt-reason" placeholder="Manual bonus"></div>
          </div>
          <button class="btn btn-accent btn-block btn-sm" style="margin-top:10px" id="pt-save">Apply points change</button>
          <label style="display:flex;gap:8px;align-items:center;font-size:12.5px;margin-top:14px">
            <input type="checkbox" id="ac-active" ${c.is_active ? 'checked' : ''}> Account active (uncheck to block sign-in)</label>`,
          footer: `<button class="btn btn-ghost" data-close>Close</button><button class="btn btn-primary" id="save-cust">Save account</button>`
        });

        $('#pt-save', back).addEventListener('click', async () => {
          const delta = Number($('#pt-delta', back).value || 0);
          if (!delta) return toast('Enter a non-zero point change', 'err');
          try {
            const d = await api(`/api/admin/customers/${c.id}/points`, { method: 'POST', body: { delta, reason: $('#pt-reason', back).value || 'Manual adjustment by admin' } });
            toast(`Points updated → ${d.points}`, 'ok');
            closeModal(); load();
          } catch (e) { toast(e.message, 'err'); }
        });
        $('#save-cust', back).addEventListener('click', async () => {
          try {
            await api('/api/admin/customers/' + c.id, { method: 'PUT', body: { is_active: $('#ac-active', back).checked ? 1 : 0 } });
            toast('Customer updated', 'ok'); closeModal(); load();
          } catch (e) { toast(e.message, 'err'); }
        });
      }));
    }

    let t;
    $('#cu-search').addEventListener('input', (e) => {
      clearTimeout(t);
      t = setTimeout(() => { q = e.target.value.trim(); load(); }, 320);
    });
    await load();
  };

  /* --------------------------------------------------------------- coupons */
  window.VIEWS.coupons = async function (host) {
    const rows = await api('/api/admin/coupons');
    host.innerHTML = `
      <div class="panel">
        <div class="panel-head">
          <div><h3>Discount coupons</h3><div class="hint">${rows.length} codes · percentage or fixed amount</div></div>
          <button class="btn btn-accent btn-sm" id="cp-add">+ New coupon</button>
        </div>
        <div class="tbl-wrap"><table class="tbl">
          <thead><tr><th>Code</th><th>Type</th><th class="num">Value</th><th class="num">Min order</th><th class="num">Cap</th><th class="num">Used</th><th>Status</th><th></th></tr></thead>
          <tbody>${rows.map((c) => `<tr>
            <td><b style="letter-spacing:.04em">${esc(c.code)}</b></td>
            <td class="small">${esc(c.type)}</td>
            <td class="num">${c.type === 'percent' ? c.value + '%' : money(c.value)}</td>
            <td class="num">${money(c.min_order)}</td>
            <td class="num">${c.max_discount ? money(c.max_discount) : '—'}</td>
            <td class="num">${c.used_count}${c.usage_limit ? '/' + c.usage_limit : ''}</td>
            <td>${c.is_active ? '<span class="status st-delivered">active</span>' : '<span class="status st-cancelled">off</span>'}</td>
            <td style="white-space:nowrap">
              <button class="btn btn-ghost btn-sm" data-cedit="${c.id}">Edit</button>
              <button class="btn btn-danger btn-sm" data-cdel="${c.id}">Del</button></td>
          </tr>`).join('') || '<tr><td colspan="8"><div class="empty">No coupons yet</div></td></tr>'}</tbody>
        </table></div>
      </div>`;

    const form = (c) => `
      <div class="frow">
        <div class="field"><label>Code *</label><input name="code" required value="${esc(c ? c.code : '')}" placeholder="GRAB10" style="text-transform:uppercase"></div>
        <div class="field"><label>Type</label><select name="type">
          <option value="percent" ${c && c.type === 'percent' ? 'selected' : ''}>Percentage off</option>
          <option value="fixed" ${c && c.type === 'fixed' ? 'selected' : ''}>Fixed amount off</option>
        </select></div>
      </div>
      <div class="frow-3">
        <div class="field"><label>Value</label><input name="value" type="number" step="0.01" value="${c ? c.value : 10}"></div>
        <div class="field"><label>Min order (৳)</label><input name="min_order" type="number" value="${c ? c.min_order : 0}"></div>
        <div class="field"><label>Max discount (৳)</label><input name="max_discount" type="number" value="${c ? c.max_discount : 0}"></div>
      </div>
      <div class="frow">
        <div class="field"><label>Usage limit (0 = unlimited)</label><input name="usage_limit" type="number" value="${c ? c.usage_limit : 0}"></div>
        <div class="field"><label>Expires (YYYY-MM-DD)</label><input name="expires_at" placeholder="2027-01-01" value="${c ? esc(c.expires_at || '') : ''}"></div>
      </div>
      <label style="display:flex;gap:8px;align-items:center;font-size:12.5px"><input type="checkbox" name="is_active" ${!c || c.is_active ? 'checked' : ''}> Active</label>`;

    const readForm = (back) => {
      const f = new FormData($('#cpf', back));
      return {
        code: f.get('code'), type: f.get('type'), value: Number(f.get('value') || 0),
        min_order: Number(f.get('min_order') || 0), max_discount: Number(f.get('max_discount') || 0),
        usage_limit: Number(f.get('usage_limit') || 0), expires_at: f.get('expires_at') || '',
        is_active: f.get('is_active') ? 1 : 0
      };
    };

    $('#cp-add').addEventListener('click', () => {
      const back = modal({
        title: 'New coupon',
        body: `<form id="cpf" style="display:grid;gap:12px">${form(null)}</form>`,
        footer: `<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-accent" id="save">Create coupon</button>`
      });
      $('#save', back).addEventListener('click', async () => {
        try {
          await api('/api/admin/coupons', { method: 'POST', body: readForm(back) });
          toast('Coupon created', 'ok'); closeModal(); A.nav('coupons');
        } catch (e) { toast(e.message, 'err'); }
      });
    });

    $$('[data-cedit]').forEach((b) => b.addEventListener('click', () => {
      const c = rows.find((x) => x.id === Number(b.dataset.cedit));
      const back = modal({
        title: 'Edit coupon',
        body: `<form id="cpf" style="display:grid;gap:12px">${form(c)}</form>`,
        footer: `<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="save">Save</button>`
      });
      $('#save', back).addEventListener('click', async () => {
        try {
          await api('/api/admin/coupons/' + c.id, { method: 'PUT', body: readForm(back) });
          toast('Coupon updated', 'ok'); closeModal(); A.nav('coupons');
        } catch (e) { toast(e.message, 'err'); }
      });
    }));

    $$('[data-cdel]').forEach((b) => b.addEventListener('click', () => {
      const c = rows.find((x) => x.id === Number(b.dataset.cdel));
      A.confirmAction(`Delete coupon ${c.code}?`, async () => {
        await api('/api/admin/coupons/' + c.id, { method: 'DELETE' });
        toast('Coupon deleted', 'ok'); A.nav('coupons');
      });
    }));
  };

  /* --------------------------------------------------------------- reviews */
  window.VIEWS.reviews = async function (host) {
    const rows = await api('/api/admin/reviews');
    host.innerHTML = `
      <div class="panel">
        <div class="panel-head">
          <div><h3>Product reviews</h3><div class="hint">${rows.length} reviews · approval keeps the catalog trustworthy</div></div>
        </div>
        <div class="tbl-wrap"><table class="tbl">
          <thead><tr><th>Product</th><th>Reviewer</th><th>Rating</th><th>Review</th><th>Status</th><th></th></tr></thead>
          <tbody>${rows.map((r) => `<tr>
            <td><a href="/product.html?slug=${encodeURIComponent(r.product_slug)}" target="_blank" style="text-decoration:underline"><b>${esc(r.product_name).slice(0, 34)}</b></a></td>
            <td>${esc(r.name)}<br><span class="small muted">${fmtDate(r.created_at)}</span></td>
            <td><span style="color:var(--orange)">${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</span></td>
            <td class="small" style="max-width:280px">${esc(r.comment).slice(0, 110)}</td>
            <td>${r.is_approved ? '<span class="status st-delivered">live</span>' : '<span class="status st-pending">hidden</span>'}</td>
            <td style="white-space:nowrap">
              <button class="btn btn-ghost btn-sm" data-toggle="${r.id}" data-cur="${r.is_approved}">${r.is_approved ? 'Hide' : 'Approve'}</button>
              <button class="btn btn-danger btn-sm" data-del="${r.id}">Del</button></td>
          </tr>`).join('') || '<tr><td colspan="6"><div class="empty">No reviews yet</div></td></tr>'}</tbody>
        </table></div>
      </div>`;

    $$('[data-toggle]').forEach((b) => b.addEventListener('click', async () => {
      await api('/api/admin/reviews/' + b.dataset.toggle, { method: 'PUT', body: { is_approved: b.dataset.cur === '1' ? 0 : 1 } });
      toast('Review updated', 'ok'); A.nav('reviews');
    }));
    $$('[data-del]').forEach((b) => b.addEventListener('click', () => {
      A.confirmAction('Delete this review permanently?', async () => {
        await api('/api/admin/reviews/' + b.dataset.del, { method: 'DELETE' });
        toast('Review deleted', 'ok'); A.nav('reviews');
      });
    }));
  };

  /* -------------------------------------------------------------- feedback */
  window.VIEWS.feedback = async function (host) {
    const rows = await api('/api/admin/feedback');
    host.innerHTML = `
      <div class="panel">
        <div class="panel-head">
          <div><h3>Feedback & surveys</h3><div class="hint">${rows.filter((r) => !r.is_read).length} unread</div></div>
        </div>
        ${rows.length ? `<div class="stack">${rows.map((f) => `
          <div class="panel" style="box-shadow:none;border-color:${f.is_read ? 'var(--line)' : 'rgba(255,107,0,.35)'}">
            <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:start">
              <div>
                <b>${esc(f.name || 'Anonymous')}</b>
                <span class="chip" style="margin-left:6px;font-size:10px">${esc(f.type)}</span>
                ${f.rating ? `<span style="color:var(--orange);margin-left:6px">${'★'.repeat(f.rating)}</span>` : ''}
                <div class="small muted">${esc(f.phone || 'no phone')} · ${fmtDT(f.created_at)}</div>
              </div>
              <div style="display:flex;gap:6px">
                <button class="btn btn-ghost btn-sm" data-read="${f.id}" data-cur="${f.is_read}">${f.is_read ? 'Mark unread' : 'Mark read'}</button>
                <button class="btn btn-danger btn-sm" data-del="${f.id}">Delete</button>
              </div>
            </div>
            <p class="small" style="margin-top:10px">${esc(f.message)}</p>
          </div>`).join('')}</div>`
        : `<div class="empty"><div class="ico">✉</div>No feedback yet.</div>`}
      </div>`;

    $$('[data-read]').forEach((b) => b.addEventListener('click', async () => {
      await api('/api/admin/feedback/' + b.dataset.read, { method: 'PUT', body: { is_read: b.dataset.cur === '1' ? 0 : 1 } });
      A.nav('feedback');
    }));
    $$('[data-del]').forEach((b) => b.addEventListener('click', () => {
      A.confirmAction('Delete this feedback?', async () => {
        await api('/api/admin/feedback/' + b.dataset.del, { method: 'DELETE' });
        toast('Deleted', 'ok'); A.nav('feedback');
      });
    }));
  };

  /* -------------------------------------------------------------- settings */
  window.VIEWS.settings = async function (host) {
    const s = await api('/api/admin/settings');
    let tiers = [];
    try { tiers = JSON.parse(s.tiers || '[]'); } catch (_) { tiers = []; }

    host.innerHTML = `
      <form id="set-form" class="stack">
        <div class="grid-2">
          <div class="panel">
            <div class="panel-head"><h3>Store identity</h3></div>
            <div class="stack">
              <div class="frow">
                <div class="field"><label>Store name</label><input name="store_name" value="${esc(s.store_name)}"></div>
                <div class="field"><label>Tagline</label><input name="store_tagline" value="${esc(s.store_tagline)}"></div>
              </div>
              <div class="frow">
                <div class="field"><label>Support phone</label><input name="store_phone" value="${esc(s.store_phone)}"></div>
                <div class="field"><label>Support email</label><input name="store_email" value="${esc(s.store_email)}"></div>
              </div>
              <div class="field"><label>Address</label><input name="store_address" value="${esc(s.store_address)}"></div>
              <div class="field"><label>Notice bar text</label><input name="notice" value="${esc(s.notice)}">
                <span class="hint">Shown across the top of the storefront. Leave blank to hide.</span></div>
              <div class="frow-3">
                <div class="field"><label>Facebook</label><input name="facebook" value="${esc(s.facebook)}"></div>
                <div class="field"><label>WhatsApp</label><input name="whatsapp" value="${esc(s.whatsapp)}"></div>
                <div class="field"><label>Instagram</label><input name="instagram" value="${esc(s.instagram)}"></div>
              </div>
            </div>
          </div>

          <div class="panel">
            <div class="panel-head"><h3>Delivery & payment</h3></div>
            <div class="stack">
              <div class="frow-3">
                <div class="field"><label>Currency symbol</label><input name="currency_symbol" value="${esc(s.currency_symbol)}"></div>
                <div class="field"><label>Delivery charge</label><input name="delivery_charge" type="number" value="${esc(s.delivery_charge)}"></div>
                <div class="field"><label>Free delivery over</label><input name="free_delivery_over" type="number" value="${esc(s.free_delivery_over)}"></div>
              </div>
              <div class="field"><label>Return window (days)</label><input name="return_days" type="number" value="${esc(s.return_days)}"></div>
              <label style="display:flex;gap:8px;align-items:center;font-size:12.5px">
                <input type="checkbox" name="cod_enabled" ${s.cod_enabled === '1' ? 'checked' : ''}> Cash on Delivery enabled</label>
              <label style="display:flex;gap:8px;align-items:center;font-size:12.5px">
                <input type="checkbox" name="online_payment_enabled" ${s.online_payment_enabled === '1' ? 'checked' : ''}> Online prepayment enabled</label>
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-head">
            <div><h3>GrabPoints & membership</h3><div class="hint">Points are credited when an order is marked delivered.</div></div>
          </div>
          <div class="frow-3">
            <div class="field"><label>Points per ৳100</label><input name="points_per_100_taka" type="number" value="${esc(s.points_per_100_taka)}">
              <span class="hint">Base earning rate before tier bonus.</span></div>
            <div class="field"><label>1 point = ৳ value</label><input name="point_value_taka" type="number" step="0.01" value="${esc(s.point_value_taka)}"></div>
            <div class="field"><label>Min points to redeem</label><input name="min_redeem_points" type="number" value="${esc(s.min_redeem_points)}"></div>
          </div>
          <div class="field" style="margin-top:14px"><label>Membership tiers (JSON)</label>
            <textarea name="tiers" rows="6" style="font-family:ui-monospace,monospace;font-size:11.5px">${esc(JSON.stringify(tiers, null, 2))}</textarea>
            <span class="hint">Each tier: { name, min (points), cashback (% multiplier bonus) }</span>
          </div>
        </div>

        <div style="display:flex;gap:9px">
          <button class="btn btn-accent" type="submit" id="save-set">Save all settings</button>
          <button class="btn btn-ghost" type="button" id="preview">Preview storefront ↗</button>
        </div>
      </form>`;

    $('#preview').addEventListener('click', () => window.open('/', '_blank'));
    $('#set-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      let tiersJson;
      try { tiersJson = JSON.stringify(JSON.parse(f.get('tiers'))); } catch (_) { return toast('Tiers must be valid JSON', 'err'); }
      const body = {
        store_name: f.get('store_name'), store_tagline: f.get('store_tagline'),
        store_phone: f.get('store_phone'), store_email: f.get('store_email'),
        store_address: f.get('store_address'), notice: f.get('notice'),
        facebook: f.get('facebook'), whatsapp: f.get('whatsapp'), instagram: f.get('instagram'),
        currency_symbol: f.get('currency_symbol'), delivery_charge: f.get('delivery_charge'),
        free_delivery_over: f.get('free_delivery_over'), return_days: f.get('return_days'),
        cod_enabled: f.get('cod_enabled') ? '1' : '0',
        online_payment_enabled: f.get('online_payment_enabled') ? '1' : '0',
        points_per_100_taka: f.get('points_per_100_taka'), point_value_taka: f.get('point_value_taka'),
        min_redeem_points: f.get('min_redeem_points'), tiers: tiersJson
      };
      try {
        await api('/api/admin/settings', { method: 'PUT', body });
        const boot = await api('/api/bootstrap');
        A.settings = boot.settings; A.tiers = boot.tiers;
        toast('Settings saved', 'ok');
      } catch (err) { toast(err.message, 'err'); }
    });
  };
})();
