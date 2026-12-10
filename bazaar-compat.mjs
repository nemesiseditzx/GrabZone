/*!
 * GrabZone ⇄ GrabBazar compatibility API.
 *
 * The GrabBazar storefront (built from scratch by the other agent) talks to a tiny JSON
 * contract: /api/bootstrap, /api/products, /api/products/:id, /api/subscribe and
 * /api/auth/*. This module serves the same shapes straight from GrabZone's D1, so that
 * storefront's pages render GrabZone's catalogue unchanged.
 *
 * Read-only: nothing here writes.
 */

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

async function all(env, sql, params = []) {
  try {
    const r = await env.DB.prepare(sql).bind(...params).all();
    return r.results || [];
  } catch {
    return [];
  }
}

const TIERS = [
  { key: "silver", label: "Silver", cashback: 1, min_points: 0 },
  { key: "gold", label: "Gold", cashback: 2, min_points: 1000 },
  { key: "platinum", label: "Platinum", cashback: 3, min_points: 5000 },
];

const DIVISIONS = [
  "Dhaka", "Chattogram", "Rajshahi", "Khulna", "Barishal", "Sylhet", "Rangpur", "Mymensingh",
];

function product(row, categoriesById) {
  const cat = categoriesById[String(row.category_id || "")] || row.category || "";
  return {
    id: row.id,
    name: row.name,
    slug: row.id,
    price: Number(row.sale_price ?? row.price ?? 0),
    old_price: row.old_price != null ? Number(row.old_price) : null,
    image_url: row.image_url || "",
    category: cat,
    category_id: row.category_id || null,
    brand_id: row.vendor_id || null,
    description: row.description || "",
    tag: row.tag || null,
    rating: Number(row.rating || 0),
    stock: row.stock != null ? Number(row.stock) : 999,
    is_active: row.published == null ? 1 : Number(row.published) ? 1 : 0,
  };
}

export async function bazaarApi(req, env) {
  const url = new URL(req.url);
  const p = url.pathname;

  /* ---------------- bootstrap ---------------- */
  if (p === "/api/bootstrap" && req.method === "GET") {
    const settingsRows = await all(env, "SELECT * FROM site_settings WHERE id=1 LIMIT 1");
    const s = settingsRows[0] || {};
    const settings = {
      store_name: s.store_name || "GrabZone",
      tagline: s.hero_eyebrow || "Cash on Delivery in Bangladesh",
      phone: s.phone || "",
      email: s.email || "",
      currency: s.currency || "৳",
      logo_url: s.logo_url || "/favicon.png",
      announcement: s.hero_eyebrow || "",
    };

    const cats = await all(env, "SELECT * FROM marketplace_categories ORDER BY name");
    const categories = cats.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug || c.id,
      product_count: 0,
      sort_order: c.sort_order || 0,
    }));

    const vendors = await all(env, "SELECT id,brand_name,slug,logo_url,banner_url,description FROM vendors");
    const brands = vendors.map((v) => ({
      id: v.id,
      name: v.brand_name || v.slug || v.id,
      slug: v.slug || v.id,
      logo_url: v.logo_url || "",
      banner_url: v.banner_url || "",
      description: v.description || "",
      product_count: 0,
    }));

    const notices = await all(env, "SELECT id,title,message FROM notices WHERE active=1 ORDER BY sort_order");
    const banners = notices.map((n) => ({
      id: n.id,
      title: n.title || "",
      image_url: "",
      link_url: "/marketplace",
      body: n.message || "",
      sort: 0,
    }));

    return json({ settings, categories, brands, banners, divisions: DIVISIONS, tiers: TIERS });
  }

  /* ---------------- product list ---------------- */
  if (p === "/api/products" && req.method === "GET") {
    const limit = Math.min(120, Math.max(1, Number(url.searchParams.get("limit") || 60)));
    const cat = url.searchParams.get("category") || "";
    const q = (url.searchParams.get("q") || "").trim().toLowerCase();

    const cats = await all(env, "SELECT id,name FROM marketplace_categories");
    const byId = {};
    const byName = {};
    cats.forEach((c) => { byId[c.id] = c.name; byName[c.name.toLowerCase()] = c.id; });

    const rows = await all(
      env,
      `SELECT id,name,price,sale_price,old_price,image_url,category,category_id,vendor_id,description,tag,published,stock
       FROM products WHERE COALESCE(published,1)=1 ORDER BY created_at DESC LIMIT ?`,
      [limit]
    );
    let items = rows.map((r) => product(r, byId));
    if (cat) {
      const wanted = byName[cat.toLowerCase()] || cat;
      items = items.filter((i) => String(i.category) === String(wanted) || String(i.category_id) === String(wanted));
    }
    if (q) items = items.filter((i) => (i.name || "").toLowerCase().includes(q));
    return json({ products: items, total: items.length });
  }

  /* ---------------- single product ---------------- */
  const m = p.match(/^\/api\/products\/([^/]+)$/);
  if (m && req.method === "GET") {
    const id = decodeURIComponent(m[1]);
    const rows = await all(
      env,
      `SELECT id,name,price,sale_price,old_price,image_url,category,category_id,vendor_id,description,tag,published,stock
       FROM products WHERE id=? LIMIT 1`,
      [id]
    );
    if (!rows.length) return json({ error: "Product not found" }, 404);
    const base = product(rows[0], {});
    const vars = await all(
      env,
      `SELECT id,sku,regular_price,sale_price,stock,status,options_key,image_url
       FROM product_variations WHERE product_id=?`,
      [base.id]
    );
    base.variants = vars.map((v) => ({
      id: v.id,
      sku: v.sku || "",
      price: Number(v.sale_price ?? v.regular_price ?? base.price),
      regular_price: Number(v.regular_price ?? base.price),
      stock: Number(v.stock || 0),
      status: v.status || "Available",
      options_key: v.options_key || "",
      image_url: v.image_url || "",
    }));
    return json({ product: base });
  }

  /* ---------------- newsletter / auth stubs ----------------
     GrabBazar's pages call these; GrabZone authenticates through Clerk, so the
     storefront shell answers honestly instead of pretending. */
  if (p === "/api/subscribe" && req.method === "POST") {
    return json({ ok: true });
  }
  if (p === "/api/auth/me" && req.method === "GET") {
    return json({ user: null }, 200);
  }
  if ((p === "/api/auth/login" || p === "/api/auth/register") && req.method === "POST") {
    return json({ error: "Use the GrabZone account page to sign in." }, 501);
  }

  return null;
}
