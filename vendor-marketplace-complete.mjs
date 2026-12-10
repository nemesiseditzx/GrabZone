import legacy from './worker.mjs';
import { VO_EARNED, VO_EARNED_ORDERS, VO_CANCELLED_ORDERS } from './vendor-order-scope.mjs';
import { gzApplyCors, gzPreflight } from './cors-policy.mjs';

const now=()=>new Date().toISOString();
const clean=(v,n=10000)=>String(v??'').trim().slice(0,n);
const json=(x,s=200,h={})=>new Response(JSON.stringify(x),{status:s,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...h}});
async function q(env,sql,p=[]){return env.DB.prepare(sql).bind(...p).all()}
async function one(env,sql,p=[]){return (await q(env,sql,p)).results?.[0]||null}
const vendorVariationSchemaCache=new WeakMap();
async function applyVendorVariationSchemaStatement(e,sql){
 try{return await e.DB.prepare(sql).run()}
 catch(err){if(/duplicate column name|already exists/i.test(String(err?.message||err)))return null;throw err}
}
async function ensureVendorVariationSchema(e){
 if(!e?.DB)throw new Error('Cloudflare D1 binding DB is missing.');
 let pending=vendorVariationSchemaCache.get(e.DB);
 if(!pending){
  pending=(async()=>{
   const statements=[
    'CREATE TABLE IF NOT EXISTS product_options(id TEXT PRIMARY KEY,product_id TEXT NOT NULL,name TEXT NOT NULL,sort_order INTEGER DEFAULT 0,created_at TEXT NOT NULL,updated_at TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS option_values(id TEXT PRIMARY KEY,option_id TEXT NOT NULL,value TEXT NOT NULL,sort_order INTEGER DEFAULT 0,created_at TEXT NOT NULL,updated_at TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS variation_options(variation_id TEXT NOT NULL,option_id TEXT NOT NULL,option_value_id TEXT NOT NULL,PRIMARY KEY(variation_id,option_id))',
    'CREATE TABLE IF NOT EXISTS variation_images(id TEXT PRIMARY KEY,variation_id TEXT NOT NULL,image_url TEXT NOT NULL,sort_order INTEGER DEFAULT 0,created_at TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS product_variations(id TEXT PRIMARY KEY,product_id TEXT NOT NULL,sku TEXT,regular_price REAL NOT NULL DEFAULT 0,sale_price REAL,old_price REAL,stock INTEGER NOT NULL DEFAULT 0,stock_mode TEXT NOT NULL DEFAULT "untracked",low_stock_threshold INTEGER NOT NULL DEFAULT 0,image_url TEXT,status TEXT NOT NULL DEFAULT "Available",min_qty INTEGER NOT NULL DEFAULT 1,max_qty INTEGER,options_key TEXT NOT NULL DEFAULT "",created_at TEXT NOT NULL,updated_at TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS product_images(id TEXT PRIMARY KEY,product_id TEXT NOT NULL,image_url TEXT NOT NULL,sort_order INTEGER NOT NULL DEFAULT 0,is_main INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS vendor_product_images(id TEXT PRIMARY KEY,product_id TEXT NOT NULL,vendor_id TEXT NOT NULL,image_url TEXT NOT NULL,sort_order INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL)',
    'CREATE INDEX IF NOT EXISTS product_variations_product_status_idx ON product_variations(product_id,status)',
    'CREATE INDEX IF NOT EXISTS option_values_option_sort_idx ON option_values(option_id,sort_order,id)',
    'CREATE INDEX IF NOT EXISTS variation_options_variation_idx ON variation_options(variation_id)',
    'CREATE INDEX IF NOT EXISTS variation_images_variation_sort_idx ON variation_images(variation_id,sort_order,id)',
    'CREATE INDEX IF NOT EXISTS vendor_product_images_product_idx ON vendor_product_images(product_id,vendor_id,sort_order)',
    'ALTER TABLE product_variations ADD COLUMN regular_price REAL NOT NULL DEFAULT 0',
    'ALTER TABLE product_variations ADD COLUMN sale_price REAL',
    'ALTER TABLE product_variations ADD COLUMN old_price REAL',
    'ALTER TABLE product_variations ADD COLUMN stock_mode TEXT NOT NULL DEFAULT "untracked"',
    'ALTER TABLE product_variations ADD COLUMN low_stock_threshold INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE product_variations ADD COLUMN min_qty INTEGER NOT NULL DEFAULT 1',
    'ALTER TABLE product_variations ADD COLUMN max_qty INTEGER',
    'ALTER TABLE product_variations ADD COLUMN options_key TEXT NOT NULL DEFAULT ""'
   ];
   for(const sql of statements)await applyVendorVariationSchemaStatement(e,sql);
  })().catch(err=>{vendorVariationSchemaCache.delete(e.DB);console.error('Vendor variation schema setup failed:',err);throw err});
  vendorVariationSchemaCache.set(e.DB,pending);
 }
 return pending;
}
async function ensureVariationOptionLinks(e, productId, variation) {
 const parts=String(variation?.options_key||'').split('|').filter(Boolean).map(part=>{const at=part.indexOf('=');return at>0?[part.slice(0,at).trim(),part.slice(at+1).trim()]:null});
 if(!parts.length||parts.some(x=>!x)||new Set(parts.map(x=>x[0])).size!==parts.length)return false;
 const rows=(await q(e,'SELECT po.id option_id,po.name,ov.id value_id,ov.value FROM product_options po LEFT JOIN option_values ov ON ov.option_id=po.id WHERE po.product_id=? ORDER BY po.sort_order,ov.sort_order',[productId])).results||[];
 const names=[...new Set(rows.map(x=>String(x.name)))];
 if(!names.length||names.length!==parts.length||names.some(name=>!parts.some(x=>x[0]===name)))return false;
 const mapped=[];
 for(const [name,value] of parts){const matches=rows.filter(x=>x.name===name&&x.value===value&&x.value_id);if(matches.length!==1)return false;mapped.push({option_id:matches[0].option_id,option_value_id:matches[0].value_id})}
 const current=(await q(e,'SELECT option_id,option_value_id FROM variation_options WHERE variation_id=?',[variation.id])).results||[];
 if(current.length===mapped.length&&mapped.every(m=>current.some(c=>String(c.option_id)===String(m.option_id)&&String(c.option_value_id)===String(m.option_value_id))))return true;
 await e.DB.batch([e.DB.prepare('DELETE FROM variation_options WHERE variation_id=?').bind(variation.id),...mapped.map(m=>e.DB.prepare('INSERT INTO variation_options(variation_id,option_id,option_value_id) VALUES(?,?,?)').bind(variation.id,m.option_id,m.option_value_id))]);
 return true;
}
async function sha(v){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(String(v))))].map(x=>x.toString(16).padStart(2,'0')).join('')}
async function pbkdf(p,s){const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(p),'PBKDF2',false,['deriveBits']);const b=await crypto.subtle.deriveBits({name:'PBKDF2',salt:new TextEncoder().encode(s),iterations:100000,hash:'SHA-256'},k,256);return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('')}
function cookie(req,n){for(const p of (req.headers.get('Cookie')||'').split(';')){const a=p.trim().split('=');if(a[0]===n)return decodeURIComponent(a.slice(1).join('='))}return ''}
async function hmac(secret,data){const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(String(secret)),{name:'HMAC',hash:'SHA-256'},false,['sign']);return new Uint8Array(await crypto.subtle.sign('HMAC',k,new TextEncoder().encode(data)))}
function b64(b){let s='';for(const x of b)s+=String.fromCharCode(x);return btoa(s).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_')}
function ub64(s){s=String(s).replace(/-/g,'+').replace(/_/g,'/');while(s.length%4)s+='=';return Uint8Array.from(atob(s),c=>c.charCodeAt(0))}
async function sign(p,sec){const a=b64(new TextEncoder().encode(JSON.stringify(p)));return a+'.'+b64(await hmac(sec,a))}
async function verify(t,sec){if(!t||!sec)return null;const a=String(t).split('.');if(a.length!==2)return null;const e=await hmac(sec,a[0]),g=ub64(a[1]);if(e.length!==g.length)return null;let d=0;for(let i=0;i<e.length;i++)d|=e[i]^g[i];if(d)return null;try{const p=JSON.parse(new TextDecoder().decode(ub64(a[0])));return p.exp>Date.now()/1000?p:null}catch{return null}}
const secret=e=>String(e.MARKETPLACE_AUTH_SECRET||e.D1_AUTH_SECRET||e.GRABZONE_ADMIN_PASSWORD||'');

let authReady;
async function authSchema(env){
 if(authReady)return authReady;
 authReady=(async()=>{
  const statements=[
   `CREATE TABLE IF NOT EXISTS vendors(id TEXT PRIMARY KEY,slug TEXT UNIQUE NOT NULL,business_name TEXT NOT NULL DEFAULT 'Vendor',brand_name TEXT NOT NULL DEFAULT 'Vendor',email TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'Active',created_at TEXT NOT NULL DEFAULT '',updated_at TEXT NOT NULL DEFAULT '')`,
   `CREATE TABLE IF NOT EXISTS vendor_users(id TEXT PRIMARY KEY,vendor_id TEXT NOT NULL,email TEXT UNIQUE NOT NULL,password_hash TEXT NOT NULL,password_salt TEXT NOT NULL,role TEXT NOT NULL DEFAULT 'vendor_admin',status TEXT NOT NULL DEFAULT 'Active',created_at TEXT NOT NULL DEFAULT '',updated_at TEXT NOT NULL DEFAULT '')`,
   `CREATE TABLE IF NOT EXISTS vendor_sessions(token_hash TEXT PRIMARY KEY,vendor_user_id TEXT NOT NULL,expires_at TEXT NOT NULL,created_at TEXT NOT NULL)`
  ];
  for(const sql of statements)await env.DB.prepare(sql).run();
  // Existing main-site databases can have older auth tables. Add every column
  // used by vendor login/session verification before running those queries.
  const migrations=[
   `ALTER TABLE vendors ADD COLUMN slug TEXT`,
   `ALTER TABLE vendors ADD COLUMN brand_name TEXT NOT NULL DEFAULT 'Vendor'`,
   `ALTER TABLE vendors ADD COLUMN status TEXT NOT NULL DEFAULT 'Active'`,
   `ALTER TABLE vendor_users ADD COLUMN vendor_id TEXT`,
   `ALTER TABLE vendor_users ADD COLUMN email TEXT`,
   `ALTER TABLE vendor_users ADD COLUMN password_hash TEXT`,
   `ALTER TABLE vendor_users ADD COLUMN password_salt TEXT`,
   `ALTER TABLE vendor_users ADD COLUMN role TEXT NOT NULL DEFAULT 'vendor_admin'`,
   `ALTER TABLE vendor_users ADD COLUMN status TEXT NOT NULL DEFAULT 'Active'`,
   `ALTER TABLE vendor_sessions ADD COLUMN token_hash TEXT`,
   `ALTER TABLE vendor_sessions ADD COLUMN vendor_user_id TEXT`,
   `ALTER TABLE vendor_sessions ADD COLUMN expires_at TEXT`,
   `ALTER TABLE vendor_sessions ADD COLUMN created_at TEXT NOT NULL DEFAULT ''`
  ];
  for(const sql of migrations){try{await env.DB.prepare(sql).run()}catch{}}
 })();
 authReady=authReady.catch(err=>{authReady=null;console.error('GrabZone vendor auth schema initialization failed:',err);throw err});
 return authReady;
}
let ready;
async function schema(env){
 if(ready)return ready;
 ready=(async()=>{
  const base=[
   `CREATE TABLE IF NOT EXISTS vendors(id TEXT PRIMARY KEY,slug TEXT UNIQUE NOT NULL,business_name TEXT NOT NULL,brand_name TEXT NOT NULL,email TEXT NOT NULL,phone TEXT,logo_url TEXT,banner_url TEXT,description TEXT,tagline TEXT,accent_color TEXT DEFAULT '#ff6b00',status TEXT NOT NULL DEFAULT 'Active',shipping_fee REAL NOT NULL DEFAULT 130,commission_type TEXT NOT NULL DEFAULT 'percentage',commission_value REAL NOT NULL DEFAULT 10,homepage_visible INTEGER NOT NULL DEFAULT 1,featured INTEGER NOT NULL DEFAULT 0,social_links TEXT DEFAULT '{}',contact_info TEXT DEFAULT '{}',announcement TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL)`,
   `CREATE TABLE IF NOT EXISTS vendor_users(id TEXT PRIMARY KEY,vendor_id TEXT NOT NULL,email TEXT UNIQUE NOT NULL,password_hash TEXT NOT NULL,password_salt TEXT NOT NULL,role TEXT NOT NULL DEFAULT 'vendor_admin',status TEXT NOT NULL DEFAULT 'Active',created_at TEXT NOT NULL,updated_at TEXT NOT NULL)`,
   `CREATE TABLE IF NOT EXISTS vendor_sessions(token_hash TEXT PRIMARY KEY,vendor_user_id TEXT NOT NULL,expires_at TEXT NOT NULL,created_at TEXT NOT NULL)`,
   `CREATE TABLE IF NOT EXISTS vendor_products(product_id TEXT PRIMARY KEY,vendor_id TEXT NOT NULL,category TEXT,status TEXT DEFAULT 'Active',created_at TEXT NOT NULL,updated_at TEXT NOT NULL)`,
   `CREATE TABLE IF NOT EXISTS vendor_product_images(id TEXT PRIMARY KEY,product_id TEXT NOT NULL,vendor_id TEXT NOT NULL,image_url TEXT NOT NULL,sort_order INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL)`,
   `CREATE TABLE IF NOT EXISTS vendor_orders(id TEXT PRIMARY KEY,order_id TEXT NOT NULL,vendor_id TEXT NOT NULL,subtotal REAL DEFAULT 0,shipping_fee REAL DEFAULT 0,commission_amount REAL DEFAULT 0,vendor_earnings REAL DEFAULT 0,status TEXT DEFAULT 'Processing',created_at TEXT NOT NULL,updated_at TEXT NOT NULL,UNIQUE(order_id,vendor_id))`,
   `CREATE TABLE IF NOT EXISTS vendor_order_items(id TEXT PRIMARY KEY,vendor_order_id TEXT NOT NULL,order_item_id TEXT NOT NULL,product_id TEXT,variation_id TEXT,variation_options TEXT,variation_sku TEXT,sku TEXT,quantity INTEGER NOT NULL,unit_price REAL DEFAULT 0,line_total REAL DEFAULT 0)`,
   `CREATE TABLE IF NOT EXISTS shipments(id TEXT PRIMARY KEY,order_id TEXT NOT NULL,vendor_id TEXT NOT NULL,courier TEXT,tracking_id TEXT,tracking_url TEXT,status TEXT DEFAULT 'Pending',note TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL)`,
   `CREATE TABLE IF NOT EXISTS shipment_items(id TEXT PRIMARY KEY,shipment_id TEXT NOT NULL,order_item_id TEXT NOT NULL,quantity INTEGER NOT NULL)`,
   `CREATE TABLE IF NOT EXISTS vendor_store_sections(id TEXT PRIMARY KEY,vendor_id TEXT NOT NULL,section_type TEXT NOT NULL,title TEXT,body TEXT,sort_order INTEGER DEFAULT 0,enabled INTEGER DEFAULT 1,data_json TEXT DEFAULT '{}',created_at TEXT NOT NULL,updated_at TEXT NOT NULL)`,
   `CREATE TABLE IF NOT EXISTS marketplace_audit_log(id TEXT PRIMARY KEY,actor_type TEXT NOT NULL,actor_id TEXT,action TEXT NOT NULL,vendor_id TEXT,details TEXT,created_at TEXT NOT NULL)`,
   `CREATE TABLE IF NOT EXISTS marketplace_settings(id INTEGER PRIMARY KEY,enabled INTEGER DEFAULT 1,default_shipping REAL DEFAULT 130,show_brands INTEGER DEFAULT 1,show_vendor_badges INTEGER DEFAULT 1,updated_at TEXT NOT NULL)`,
   `CREATE TABLE IF NOT EXISTS marketplace_categories(id TEXT PRIMARY KEY,name TEXT NOT NULL,slug TEXT UNIQUE NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL)`,
   `CREATE TABLE IF NOT EXISTS product_variations(id TEXT PRIMARY KEY,product_id TEXT NOT NULL,sku TEXT,regular_price REAL NOT NULL DEFAULT 0,sale_price REAL,old_price REAL,stock INTEGER NOT NULL DEFAULT 0,stock_mode TEXT NOT NULL DEFAULT 'untracked',low_stock_threshold INTEGER NOT NULL DEFAULT 0,image_url TEXT,status TEXT NOT NULL DEFAULT 'Available',min_qty INTEGER NOT NULL DEFAULT 1,max_qty INTEGER,options_key TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,updated_at TEXT NOT NULL)`,
   "CREATE INDEX IF NOT EXISTS product_variations_product_idx ON product_variations(product_id)",
   "CREATE TABLE IF NOT EXISTS schema_migrations(name TEXT PRIMARY KEY,applied_at TEXT NOT NULL)",
   "INSERT OR IGNORE INTO marketplace_settings(id,enabled,default_shipping,show_brands,show_vendor_badges,updated_at) VALUES(1,1,130,1,1,?)"
  ];
  await env.DB.batch(base.map((sql,index)=>index===base.length-1?env.DB.prepare(sql).bind(now()):env.DB.prepare(sql)));

  const migrations=[
   ["vendor_users","role","ALTER TABLE vendor_users ADD COLUMN role TEXT NOT NULL DEFAULT 'vendor_admin'"],
   ["product_variations","regular_price","ALTER TABLE product_variations ADD COLUMN regular_price REAL NOT NULL DEFAULT 0"],
   ["product_variations","sale_price","ALTER TABLE product_variations ADD COLUMN sale_price REAL"],
   ["product_variations","old_price","ALTER TABLE product_variations ADD COLUMN old_price REAL"],
   ["product_variations","stock_mode","ALTER TABLE product_variations ADD COLUMN stock_mode TEXT NOT NULL DEFAULT 'untracked'"],
   ["product_variations","low_stock_threshold","ALTER TABLE product_variations ADD COLUMN low_stock_threshold INTEGER NOT NULL DEFAULT 0"],
   ["product_variations","min_qty","ALTER TABLE product_variations ADD COLUMN min_qty INTEGER NOT NULL DEFAULT 1"],
   ["product_variations","max_qty","ALTER TABLE product_variations ADD COLUMN max_qty INTEGER"],
   ["product_variations","options_key","ALTER TABLE product_variations ADD COLUMN options_key TEXT NOT NULL DEFAULT ''"],
   ["vendor_order_items","variation_id","ALTER TABLE vendor_order_items ADD COLUMN variation_id TEXT"],
   ["vendor_order_items","variation_options","ALTER TABLE vendor_order_items ADD COLUMN variation_options TEXT"],
   ["vendor_order_items","variation_sku","ALTER TABLE vendor_order_items ADD COLUMN variation_sku TEXT"],
   ["vendor_order_items","sku","ALTER TABLE vendor_order_items ADD COLUMN sku TEXT"],
   ["products","vendor_id","ALTER TABLE products ADD COLUMN vendor_id TEXT"],
   ["products","stock","ALTER TABLE products ADD COLUMN stock INTEGER DEFAULT 0"],
   ["products","stock_mode","ALTER TABLE products ADD COLUMN stock_mode TEXT NOT NULL DEFAULT 'untracked'"],
   ["products","sku","ALTER TABLE products ADD COLUMN sku TEXT"],
   ["products","sale_price","ALTER TABLE products ADD COLUMN sale_price REAL"],
   ["products","low_stock_threshold","ALTER TABLE products ADD COLUMN low_stock_threshold INTEGER NOT NULL DEFAULT 0"],
   ["products","min_qty","ALTER TABLE products ADD COLUMN min_qty INTEGER NOT NULL DEFAULT 1"],
   ["products","max_qty","ALTER TABLE products ADD COLUMN max_qty INTEGER"],
   ["products","product_type","ALTER TABLE products ADD COLUMN product_type TEXT NOT NULL DEFAULT 'simple'"],
   ["products","category_id","ALTER TABLE products ADD COLUMN category_id TEXT"],
   ["order_items","vendor_id","ALTER TABLE order_items ADD COLUMN vendor_id TEXT"],
   ["order_items","variation_id","ALTER TABLE order_items ADD COLUMN variation_id TEXT"],
   ["order_items","variation_options","ALTER TABLE order_items ADD COLUMN variation_options TEXT"],
   ["order_items","variation_sku","ALTER TABLE order_items ADD COLUMN variation_sku TEXT"]
  ];
  const tables=[...new Set(migrations.map(row=>row[0]))];
  const info=await Promise.all(tables.map(table=>env.DB.prepare("PRAGMA table_info("+table+")").all()));
  const columns=new Map();
  for(let i=0;i<tables.length;i++)columns.set(tables[i],new Set((info[i]?.results||[]).map(row=>String(row.name))));
  const pending=migrations.filter(([table,column])=>!columns.get(table)?.has(column)).map(row=>env.DB.prepare(row[2]));
  if(pending.length)await env.DB.batch(pending);

  const gz=await one(env,"SELECT id FROM vendors WHERE slug='grabzone' LIMIT 1");
  let defaultVendor=gz;
  if(!defaultVendor){
   const id=crypto.randomUUID(),t=now();
   await env.DB.prepare(`INSERT INTO vendors(id,slug,business_name,brand_name,email,status,shipping_fee,commission_value,featured,homepage_visible,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id,'grabzone','GrabZone','GrabZone',String(env.GMAIL_FROM_EMAIL||'support@grabzone.tech'),'Active',130,0,1,1,t,t).run();
   defaultVendor={id};
  }
  const t=now();
  await env.DB.batch([
   env.DB.prepare("INSERT OR IGNORE INTO schema_migrations(name,applied_at) VALUES('products-default-vendor-backfill',?)").bind(t),
   env.DB.prepare("UPDATE products SET vendor_id=? WHERE vendor_id IS NULL AND changes()=1").bind(defaultVendor.id)
  ]);
 })().catch(err=>{ready=null;console.error('GrabZone marketplace schema initialization failed; next request may retry:',err);throw err});
 return ready;
}
async function admin(req,e){const raw=cookie(req,'gz_admin_session');if(raw){const x=await one(e,"SELECT u.id,u.email FROM admin_sessions s JOIN admin_users u ON u.id=s.admin_user_id WHERE s.token_hash=? AND s.expires_at>?",[await sha(raw),now()]);if(x)return x}const b=(req.headers.get('Authorization')||'').replace(/^Bearer\s+/i,'');const p=await verify(b,secret(e));return p?.sub?{id:p.sub,email:p.email}:null}
async function vu(req,e){const cookieToken=cookie(req,'gz_vendor_session'),bearer=(req.headers.get('Authorization')||'').replace(/^Bearer\s+/i,'').trim();for(const raw of [...new Set([cookieToken,bearer].filter(Boolean))]){const u=await one(e,"SELECT vu.id,vu.email,vu.vendor_id,vu.role,v.brand_name,v.slug,v.status vendor_status FROM vendor_sessions s JOIN vendor_users vu ON vu.id=s.vendor_user_id JOIN vendors v ON v.id=vu.vendor_id WHERE s.token_hash=? AND s.expires_at>? AND LOWER(COALESCE(vu.status,'active'))='active' AND LOWER(COALESCE(v.status,'active'))='active'",[await sha(raw),now()]);if(u)return u}return null}
async function audit(e,t,a,action,v,d){await e.DB.prepare('INSERT INTO marketplace_audit_log(id,actor_type,actor_id,action,vendor_id,details,created_at) VALUES(?,?,?,?,?,?,?)').bind(crypto.randomUUID(),t,a,action,v,d?JSON.stringify(d):null,now()).run().catch(()=>{})}
async function syncOrder(e,orderId){
await e.DB.prepare('UPDATE order_items SET vendor_id=(SELECT vendor_id FROM products WHERE products.id=order_items.product_id) WHERE order_id=? AND vendor_id IS NULL').bind(orderId).run();
const items=(await q(e,'SELECT * FROM order_items WHERE order_id=?',[orderId])).results||[];const groups=new Map();
for(const i of items){if(!i.vendor_id)continue;if(!groups.has(i.vendor_id))groups.set(i.vendor_id,[]);groups.get(i.vendor_id).push(i)}
for(const [vid,is] of groups){const v=await one(e,'SELECT * FROM vendors WHERE id=?',[vid]);if(!v)continue;const subtotal=is.reduce((n,i)=>n+Number(i.line_total||0),0),comm=v.commission_type==='fixed'?Number(v.commission_value||0):subtotal*Number(v.commission_value||0)/100;let vo=await one(e,'SELECT id FROM vendor_orders WHERE order_id=? AND vendor_id=?',[orderId,vid]);const id=vo?.id||crypto.randomUUID();if(vo)await e.DB.prepare('UPDATE vendor_orders SET subtotal=?,shipping_fee=?,commission_amount=?,vendor_earnings=?,updated_at=? WHERE id=?').bind(subtotal,Number(v.shipping_fee||130),comm,Math.max(0,subtotal-comm),now(),id).run();else await e.DB.prepare('INSERT INTO vendor_orders(id,order_id,vendor_id,subtotal,shipping_fee,commission_amount,vendor_earnings,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id,orderId,vid,subtotal,Number(v.shipping_fee||130),comm,Math.max(0,subtotal-comm),'Processing',now(),now()).run();for(const i of is){const exists=await one(e,'SELECT id FROM vendor_order_items WHERE vendor_order_id=? AND order_item_id=?',[id,i.id]);if(!exists)await e.DB.prepare('INSERT INTO vendor_order_items(id,vendor_order_id,order_item_id,product_id,variation_id,variation_options,variation_sku,sku,quantity,unit_price,line_total) VALUES(?,?,?,?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),id,i.id,i.product_id,i.variation_id||null,i.variation_options||null,i.variation_sku||null,i.variation_sku||i.sku||null,i.quantity,i.unit_price,i.line_total).run()}}
}
async function email(e,num){try{const a=await one(e,'SELECT id,email FROM admin_users ORDER BY created_at LIMIT 1');if(!a)return;const tok=await sign({sub:a.id,email:a.email,exp:Math.floor(Date.now()/1000)+300},secret(e));const u=new URL('/api/send-order-email',e.PUBLIC_BASE_URL||'http://internal');await legacy.fetch(new Request(u,{method:'POST',headers:{'Content-Type':'application/json','X-GrabZone-Token':tok},body:JSON.stringify({orderNumber:num})}),e)}catch{}}
async function vendorAccount(req,e){const p=new URL(req.url).pathname;if(p!=='/api/vendor/account/password')return null;const u=await vu(req,e);if(!u)return json({error:'Unauthorized'},401);if(req.method!=='PATCH')return json({error:'Method not allowed'},405);const b=await req.json().catch(()=>null);if(!b)return json({error:'Invalid JSON'},400);const current=String(b.current_password||''),next=String(b.new_password||'');if(next.length<8)return json({error:'New password must be at least 8 characters.'},400);const row=await one(e,'SELECT id,password_hash,password_salt FROM vendor_users WHERE id=? LIMIT 1',[u.id]);if(!row)return json({error:'Vendor account not found.'},404);const hash=await pbkdf(current,row.password_salt);if(hash!==row.password_hash)return json({error:'Current password is incorrect.'},401);const salt=crypto.randomUUID(),newHash=await pbkdf(next,salt);await e.DB.prepare('UPDATE vendor_users SET password_hash=?,password_salt=?,updated_at=? WHERE id=?').bind(newHash,salt,now(),u.id).run();await e.DB.prepare('DELETE FROM vendor_sessions WHERE vendor_user_id=?').bind(u.id).run().catch(()=>{});return json({ok:true});}
async function vendorSettings(req,e){const p=new URL(req.url).pathname;if(p!=='/api/vendor/settings')return null;const u=await vu(req,e);if(!u)return json({error:'Unauthorized'},401);await e.DB.prepare('CREATE TABLE IF NOT EXISTS vendor_settings(vendor_id TEXT PRIMARY KEY,show_phone INTEGER NOT NULL DEFAULT 1,show_announcement INTEGER NOT NULL DEFAULT 1,show_contact INTEGER NOT NULL DEFAULT 1,updated_at TEXT NOT NULL)').run();if(req.method==='GET'){const s=await one(e,'SELECT * FROM vendor_settings WHERE vendor_id=?',[u.vendor_id]);return json({settings:s||{vendor_id:u.vendor_id,show_phone:1,show_announcement:1,show_contact:1}})}if(req.method!=='PATCH')return json({error:'Method not allowed'},405);const b=await req.json().catch(()=>({})),t=now();await e.DB.prepare('INSERT INTO vendor_settings(vendor_id,show_phone,show_announcement,show_contact,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(vendor_id) DO UPDATE SET show_phone=excluded.show_phone,show_announcement=excluded.show_announcement,show_contact=excluded.show_contact,updated_at=excluded.updated_at').bind(u.vendor_id,b.show_phone?1:0,b.show_announcement?1:0,b.show_contact?1:0,t).run();return json({ok:true,settings:await one(e,'SELECT * FROM vendor_settings WHERE vendor_id=?',[u.vendor_id])});}
async function api(req,e){const p=new URL(req.url).pathname;
/* D1 storefront reads must reach the legacy D1 adapter directly. The full vendor schema()
   runs many sequential DDL/compatibility checks and must not run for every product/settings
   read; it can make the page render while the catalogue request stalls or times out. */
if(p==='/api/d1'){
 let b={};
 if(req.method==='POST'){try{b=await req.clone().json()}catch{}}
 if(req.method==='POST'&&b.fn==='create_public_order'){
  await schema(e);
  const r=await legacy.fetch(req,e);
  if(r.ok){try{const d=await r.clone().json();const o=d?.data||d?.order;if(o?.id){await syncOrder(e,o.id);await audit(e,'customer',o.id,'ORDER_SPLIT',null,{})}}catch(err){console.error('Order split sync deferred',err)}}
  return r;
 }
 if(req.method==='POST'&&b.fn==='track_public_order'){
  const id=clean(b.args?.p_tracking_id||b.p_tracking_id,120);
  try{const o=await one(e,'SELECT id FROM orders WHERE upper(public_tracking_id)=upper(?) OR upper(order_number)=upper(?)',[id,id]);if(o&&await one(e,'SELECT id FROM vendor_orders WHERE order_id=?',[o.id]))return track(req,e,id)}catch(err){console.warn('Vendor split tracking fallback',err)}
 }
 return legacy.fetch(req,e);
}
if(p==='/api/health')return legacy.fetch(req,e);
if(p==='/api/vendor-auth')await authSchema(e);else await schema(e);
if(p==='/api/vendor/account/password'){const r=await vendorAccount(req,e);if(r)return r}if(p==='/api/vendor/settings'){const r=await vendorSettings(req,e);if(r)return r}if(p==='/api/vendor-auth'){if(req.method==='GET'){const u=await vu(req,e);if(!u)return json({authenticated:false,user:null});const candidates=[cookie(req,'gz_vendor_session'),(req.headers.get('Authorization')||'').replace(/^Bearer\s+/i,'').trim()].filter(Boolean);let sessionToken='';for(const t of [...new Set(candidates)]){const valid=await one(e,'SELECT token_hash FROM vendor_sessions WHERE token_hash=? AND vendor_user_id=? AND expires_at>?',[await sha(t),u.id,now()]);if(valid){sessionToken=t;break}}const authSecret=secret(e);const upload_token=sessionToken&&authSecret?await sign({sub:u.id,vendor_id:u.vendor_id,session_hash:await sha(sessionToken),scope:'vendor-upload',exp:Math.floor(Date.now()/1000)+300},authSecret):'';if(sessionToken&&!authSecret)console.error('GrabZone vendor upload token unavailable: configure MARKETPLACE_AUTH_SECRET or D1_AUTH_SECRET for this Worker');return json({authenticated:true,user:u,upload_token})}let b={};try{b=await req.json()}catch{return json({error:'Invalid JSON'},400)}if(b.action==='logout'){const raw=cookie(req,'gz_vendor_session');if(raw)await e.DB.prepare('DELETE FROM vendor_sessions WHERE token_hash=?').bind(await sha(raw)).run();return json({ok:true},200,{'Set-Cookie':'gz_vendor_session=;Path=/;Max-Age=0;HttpOnly;Secure;SameSite=None'})}const id=clean(b.identifier,200).toLowerCase(),pass=String(b.password||'');const u=await one(e,"SELECT vu.*,v.status vendor_status,v.brand_name,v.slug FROM vendor_users vu JOIN vendors v ON v.id=vu.vendor_id WHERE lower(vu.email)=lower(?)",[id]);if(!u||u.status!=='Active'||u.vendor_status!=='Active'||await pbkdf(pass,u.password_salt)!==u.password_hash)return json({error:'Invalid vendor email or password.'},401);const raw=crypto.randomUUID()+crypto.randomUUID(),exp=new Date(Date.now()+7*86400000).toISOString();await e.DB.prepare('INSERT INTO vendor_sessions(token_hash,vendor_user_id,expires_at,created_at) VALUES(?,?,?,?)').bind(await sha(raw),u.id,exp,now()).run();return json({ok:true,user:{id:u.id,email:u.email,vendor_id:u.vendor_id,brand_name:u.brand_name,slug:u.slug},session_token:raw},200,{'Set-Cookie':'gz_vendor_session='+encodeURIComponent(raw)+';Path=/;Max-Age=604800;HttpOnly;Secure;SameSite=None'})}
if(p==='/api/vendor/admin/vendor-data'&&req.method==='GET'){
const a=await admin(req,e);if(!a)return json({error:'Unauthorized'},401);
const vid=clean(new URL(req.url).searchParams.get('vendor_id'),100);if(!vid)return json({error:'Vendor ID required'},400);
const v=await one(e,'SELECT * FROM vendors WHERE id=?',[vid]);if(!v)return json({error:'Vendor not found'},404);await e.DB.prepare('CREATE TABLE IF NOT EXISTS vendor_settings(vendor_id TEXT PRIMARY KEY,show_phone INTEGER NOT NULL DEFAULT 1,show_announcement INTEGER NOT NULL DEFAULT 1,show_contact INTEGER NOT NULL DEFAULT 1,updated_at TEXT NOT NULL)').run().catch(()=>{});const vs=await one(e,'SELECT * FROM vendor_settings WHERE vendor_id=?',[v.id]);v.vendor_settings=vs||{vendor_id:v.id,show_phone:1,show_announcement:1,show_contact:1};
const login=await one(e,'SELECT email,status,role FROM vendor_users WHERE vendor_id=? ORDER BY created_at LIMIT 1',[v.id]);v.login_email=login?.email||'';v.login_status=login?.status||'';v.login_role=login?.role||'vendor_admin';v.login_exists=!!login;
const products=(await q(e,'SELECT p.*,v.brand_name vendor_name FROM products p LEFT JOIN vendors v ON v.id=p.vendor_id WHERE p.vendor_id=? ORDER BY p.created_at DESC',[vid])).results||[];
const orders=(await q(e,`SELECT vo.*,o.order_number,o.public_tracking_id,o.customer_name,o.email,o.phone,o.division,o.district,o.upazila,o.address,o.payment_method,o.subtotal order_subtotal,o.shipping_charge,o.total,o.status order_status,o.created_at order_created_at,v.brand_name FROM vendor_orders vo JOIN orders o ON o.id=vo.order_id JOIN vendors v ON v.id=vo.vendor_id WHERE vo.vendor_id=? ORDER BY vo.created_at DESC`,[vid])).results||[];
for(const o of orders){
await parentStatus(e,o.order_id);
const coupon=await one(e,'SELECT vendor_coupon_code,vendor_coupon_vendor_id,vendor_coupon_discount FROM orders WHERE id=? LIMIT 1',[o.order_id]);
const couponDiscount=String(coupon?.vendor_coupon_vendor_id||"")===String(vid)?Math.min(Number(o.subtotal||0),Math.max(0,Number(coupon?.vendor_coupon_discount||0))):0;
const currentCommission=Math.max(0,Number(o.commission_amount||0));
if(couponDiscount>0||Number(o.discount_amount||0)>0){
 await e.DB.prepare("UPDATE vendor_orders SET discount_amount=?,coupon_code=?,vendor_earnings=?,updated_at=? WHERE id=? AND vendor_id=?").bind(couponDiscount,couponDiscount?String(coupon?.vendor_coupon_code||""):null,Math.max(0,Number(o.subtotal||0)-couponDiscount-currentCommission),now(),o.id,vid).run().catch(()=>{});
}
o.discount_amount=couponDiscount;o.coupon_code=couponDiscount?String(coupon?.vendor_coupon_code||""):null;o.vendor_total=Math.max(0,Number(o.subtotal||0)-couponDiscount)+Number(o.delivery_charge??o.shipping_fee??o.shipping_charge??0);
const canonical=await one(e,'SELECT status FROM orders WHERE id=?',[o.order_id]);if(canonical)o.order_status=canonical.status;o.status=o.order_status||o.status;
let items=(await q(e,`SELECT voi.*,oi.product_name,oi.image_url,oi.variation_id oi_variation_id,oi.variation_options oi_variation_options,oi.variation_sku oi_variation_sku,p.name product_name_current,p.image_url product_image,p.sku product_sku,COALESCE(NULLIF(voi.variation_sku,''),NULLIF(oi.variation_sku,''),NULLIF(pv.sku,''),NULLIF(p.sku,'')) sku,COALESCE(voi.variation_options,oi.variation_options) options_json,pv.image_url variation_image FROM vendor_order_items voi JOIN order_items oi ON oi.id=voi.order_item_id LEFT JOIN products p ON p.id=voi.product_id LEFT JOIN product_variations pv ON pv.id=COALESCE(voi.variation_id,oi.variation_id) WHERE voi.vendor_order_id=? ORDER BY voi.rowid`,[o.id])).results||[];
for(const x of items){try{x.variation_options=x.options_json?JSON.parse(x.options_json):{}}catch{x.variation_options={}}x.sku=x.sku||'';x.product_details={name:x.product_name_current||x.product_name||'Product',image_url:x.variation_image||x.image_url||x.product_image||null,sku:x.sku||x.product_sku||null};delete x.options_json}
o.items=items;o.item_count=items.reduce((n,x)=>n+Number(x.quantity||1),0);o.status=o.order_status||o.status;o.shipments=(await q(e,'SELECT * FROM shipments WHERE order_id=? AND vendor_id=? ORDER BY created_at DESC',[o.order_id,vid])).results||[];for(const sh of o.shipments)sh.status=o.status;
}
return json({vendor:v,products,orders});
}
if(p==='/api/vendor/admin/vendor-settings'){
const a=await admin(req,e);if(!a)return json({error:'Unauthorized'},401);
const vid=clean(new URL(req.url).searchParams.get('vendor_id'),100);if(!vid)return json({error:'Vendor ID required'},400);
if(!(await one(e,'SELECT id FROM vendors WHERE id=?',[vid])))return json({error:'Vendor not found'},404);
await e.DB.prepare('CREATE TABLE IF NOT EXISTS vendor_settings(vendor_id TEXT PRIMARY KEY,show_phone INTEGER NOT NULL DEFAULT 1,show_announcement INTEGER NOT NULL DEFAULT 1,show_contact INTEGER NOT NULL DEFAULT 1,updated_at TEXT NOT NULL)').run();
if(req.method==='GET'){const s=await one(e,'SELECT * FROM vendor_settings WHERE vendor_id=?',[vid]);return json({settings:s||{vendor_id:vid,show_phone:1,show_announcement:1,show_contact:1}})}
if(req.method!=='PATCH')return json({error:'Method not allowed'},405);
const b=await req.json().catch(()=>({}));await e.DB.prepare('INSERT INTO vendor_settings(vendor_id,show_phone,show_announcement,show_contact,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(vendor_id) DO UPDATE SET show_phone=excluded.show_phone,show_announcement=excluded.show_announcement,show_contact=excluded.show_contact,updated_at=excluded.updated_at').bind(vid,b.show_phone?1:0,b.show_announcement?1:0,b.show_contact?1:0,now()).run();return json({ok:true,settings:await one(e,'SELECT * FROM vendor_settings WHERE vendor_id=?',[vid])});
}
if(p==='/api/vendor/admin/settings'){
const a=await admin(req,e);if(!a)return json({error:'Unauthorized'},401);
if(req.method==='GET'){
 const s=await one(e,'SELECT * FROM marketplace_settings WHERE id=1');
 return json({settings:s||{id:1,enabled:1,default_shipping:130,show_brands:1,show_vendor_badges:1}});
}
if(req.method!=='PATCH')return json({error:'Method not allowed'},405);
let b={};try{b=await req.json()}catch{return json({error:'Invalid JSON'},400)}
const enabled=b.enabled?1:0,showBrands=b.show_brands===false?0:1,showBadges=b.show_vendor_badges===false?0:1,fee=Math.max(0,Number(b.default_shipping??130));
if(!Number.isFinite(fee))return json({error:'Invalid default shipping fee'},400);
await e.DB.prepare('UPDATE marketplace_settings SET enabled=?,default_shipping=?,show_brands=?,show_vendor_badges=?,updated_at=? WHERE id=1').bind(enabled,fee,showBrands,showBadges,now()).run();
return json({ok:true,settings:await one(e,'SELECT * FROM marketplace_settings WHERE id=1')});
}
if(p==='/api/marketplace/shipping-settings'){
if(req.method==='GET'){
 const s=await one(e,'SELECT default_shipping FROM marketplace_settings WHERE id=1');
 return json({ok:true,global_shipping_fee:Number(s?.default_shipping??130)});
}
const a=await admin(req,e);if(!a)return json({error:'Unauthorized'},401);
if(req.method!=='PATCH')return json({error:'Method not allowed'},405);
let b={};try{b=await req.json()}catch{return json({error:'Invalid JSON'},400)}
const fee=Number(b.global_shipping_fee);
if(!Number.isFinite(fee)||fee<0||fee>100000)return json({error:'Enter a valid shipping fee.'},400);
await e.DB.prepare('UPDATE marketplace_settings SET default_shipping=?,updated_at=? WHERE id=1').bind(fee,now()).run();
return json({ok:true,global_shipping_fee:fee});
}
if(p==='/api/vendor/admin/categories'){
const a=await admin(req,e);if(!a)return json({error:'Unauthorized'},401);
if(req.method==='GET'){
 try{
  const rows=(await q(e,"SELECT id,name,slug FROM marketplace_categories ORDER BY name COLLATE NOCASE",[])).results||[];
  return json({categories:rows});
 }catch(err){
  console.error('marketplace categories GET failed',err);
  return json({categories:[],error:'Categories could not be loaded.'},200);
 }
}
if(req.method==='POST'){
 let b={};try{b=await req.json()}catch{return json({error:'Invalid JSON'},400)}
 const name=String(b.name||'').trim().slice(0,120);
 const slug=(String(b.slug||name).trim().toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'')).slice(0,120);
 if(!name)return json({error:'Category name is required'},400);
 if(!slug)return json({error:'Valid slug is required'},400);
 try{
  const exists=await one(e,'SELECT id FROM marketplace_categories WHERE slug=? OR lower(name)=lower(?)',[slug,name]);
  if(exists)return json({error:'Category already exists'},409);
  const id=crypto.randomUUID();
  await e.DB.prepare('INSERT INTO marketplace_categories(id,name,slug,created_at,updated_at) VALUES(?,?,?,?,?)').bind(id,name,slug,now(),now()).run();
  return json({ok:true,category:{id,name,slug}},201);
 }catch(err){
  console.error('marketplace categories POST failed',err);
  return json({error:'Category could not be saved.'},500);
 }
}
if(req.method==='DELETE'){
 let b={};try{b=await req.json().catch(()=>({}))}catch{}
 const id=clean(new URL(req.url).searchParams.get('id')||b.id,100);
 if(!id)return json({error:'Category ID is required'},400);
 const cat=await one(e,'SELECT id,name FROM marketplace_categories WHERE id=?',[id]);
 if(!cat)return json({error:'Category not found'},404);
 const used=Number((await one(e,'SELECT COUNT(*) n FROM products WHERE category_id=?',[id]))?.n||0);
 if(used>0 && b.reassign_category_id){
  const target=clean(b.reassign_category_id,100);
  if(target===id)return json({error:'Choose a different category.'},400);
  if(!(await one(e,'SELECT id FROM marketplace_categories WHERE id=?',[target])))return json({error:'Replacement category not found.'},400);
  await e.DB.prepare('UPDATE products SET category_id=?,category=(SELECT name FROM marketplace_categories WHERE id=?),updated_at=? WHERE category_id=?').bind(target,target,now(),id).run();
 }else if(used>0){
  await e.DB.prepare("UPDATE products SET category_id=NULL,category='General',updated_at=? WHERE category_id=?").bind(now(),id).run();
 }
 await e.DB.prepare('DELETE FROM marketplace_categories WHERE id=?').bind(id).run();
 return json({ok:true,deleted_id:id,reassigned_products:used});
}
return json({error:'Method not allowed'},405);
}
if(p==='/api/vendor/admin/order-data'&&req.method==='GET'){
const a=await admin(req,e);if(!a)return json({error:'Unauthorized'},401);
const oid=clean(new URL(req.url).searchParams.get('order_id'),100);const o=await one(e,'SELECT * FROM orders WHERE id=? OR order_number=? OR public_tracking_id=?',[oid,oid,oid]);if(!o)return json({error:'Order not found'},404);
await parentStatus(e,o.id);const freshOrder=await one(e,'SELECT * FROM orders WHERE id=?',[o.id]);if(freshOrder)Object.assign(o,freshOrder);
const vs=(await q(e,'SELECT vo.*,v.brand_name,v.slug,v.logo_url FROM vendor_orders vo JOIN vendors v ON v.id=vo.vendor_id WHERE vo.order_id=?',[o.id])).results||[];
for(const v of vs){v.status=o.status;v.items=(await q(e,`SELECT voi.*,oi.product_name,oi.image_url,oi.variation_options,oi.variation_sku,p.name product_name_current,p.sku product_sku,pv.sku variation_sku,pv.image_url variation_image FROM vendor_order_items voi JOIN order_items oi ON oi.id=voi.order_item_id LEFT JOIN products p ON p.id=voi.product_id LEFT JOIN product_variations pv ON pv.id=COALESCE(voi.variation_id,oi.variation_id) WHERE voi.vendor_order_id=? ORDER BY voi.rowid`,[v.id])).results||[];for(const x of v.items){try{x.variation_options=x.variation_options?JSON.parse(x.variation_options):{}}catch{x.variation_options={}}x.sku=x.variation_sku||x.variation_sku||x.product_sku||'';x.product_details={name:x.product_name_current||x.product_name||'Product',image_url:x.variation_image||x.image_url||null,sku:x.sku||null}}v.shipments=(await q(e,'SELECT * FROM shipments WHERE order_id=? AND vendor_id=? ORDER BY created_at DESC',[o.id,v.vendor_id])).results||[];for(const sh of v.shipments)sh.status=o.status;}
return json({order:o,vendors:vs});
}
if(p==='/api/vendor/admin/order-status'&&req.method==='PATCH'){
const a=await admin(req,e);if(!a)return json({error:'Unauthorized'},401);let b={};try{b=await req.json()}catch{return json({error:'Invalid JSON'},400)}
const oid=clean(b.order_id||b.vendor_order_id,100),st=clean(b.status,40);
const allowed=['New','Contacting','Confirmed','Processing','Shipped','Delivered','Cancelled'];if(!allowed.includes(st))return json({error:'Invalid status'},400);
const vo=await one(e,'SELECT id,order_id,vendor_id FROM vendor_orders WHERE id=? OR order_id=? LIMIT 1',[oid,oid]);if(!vo)return json({error:'Vendor order not found'},404);
const t=now();
await parentStatus(e,vo.order_id,st,vo.vendor_id);
return json({ok:true,order_id:vo.order_id,status:st});
}
if(p==='/api/vendor/admin/shipment'&&(req.method==='POST'||req.method==='PATCH')){
const a=await admin(req,e);if(!a)return json({error:'Unauthorized'},401);let b={};try{b=await req.json()}catch{return json({error:'Invalid JSON'},400)}
const vo=await one(e,'SELECT vo.*,ord.order_number FROM vendor_orders vo JOIN orders ord ON ord.id=vo.order_id WHERE vo.id=?',[clean(b.vendor_order_id,100)]);
if(!vo)return json({error:'Vendor order not found'},404);
const allowed=['New','Contacting','Confirmed','Processing','Shipped','Delivered','Cancelled'];const st=clean(b.status,40)||'Processing';if(!allowed.includes(st))return json({error:'Invalid shipment status'},400);
const courier=clean(b.courier,100),tracking=clean(b.tracking_id,200);if(!courier||!tracking)return json({error:'Courier and tracking ID required'},400);
if(req.method==='POST'){await e.DB.prepare('ALTER TABLE shipments ADD COLUMN vendor_order_id TEXT').run().catch(()=>{});const id=crypto.randomUUID(),t=now();await e.DB.prepare('INSERT INTO shipments(id,order_id,vendor_id,vendor_order_id,courier,shipment_tracking_id,tracking_id,tracking_url,status,note,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,vo.order_id,vo.vendor_id,vo.id,courier,tracking,tracking,clean(b.tracking_url,1000),st,clean(b.note,1000),t,t).run();await e.DB.prepare('UPDATE vendor_orders SET status=?,updated_at=? WHERE id=?').bind(st,t,vo.id).run();await parentStatus(e,vo.order_id,st);const parent=await one(e,'SELECT status FROM orders WHERE id=?',[vo.order_id]);await e.DB.prepare('UPDATE orders SET tracking_provider=?,tracking_number=?,tracking_url=?,updated_at=? WHERE id=?').bind(courier,tracking,clean(b.tracking_url,1000),now(),vo.order_id).run().catch(()=>{});await email(e,vo.order_number);return json({ok:true,shipment_id:id,parent_status:parent?.status||st},201)}
const sid=clean(b.shipment_id,100);const sh=await one(e,'SELECT * FROM shipments WHERE id=? AND vendor_id=? AND order_id=?',[sid,vo.vendor_id,vo.order_id]);if(!sh)return json({error:'Shipment not found'},404);await e.DB.prepare('UPDATE shipments SET courier=?,tracking_id=?,tracking_url=?,status=?,note=?,updated_at=? WHERE id=?').bind(courier,tracking,clean(b.tracking_url,1000),st,clean(b.note,1000),now(),sid).run();await e.DB.prepare('UPDATE vendor_orders SET status=?,updated_at=? WHERE id=?').bind(st,now(),vo.id).run();await parentStatus(e,vo.order_id,st);const parent=await one(e,'SELECT status FROM orders WHERE id=?',[vo.order_id]);await e.DB.prepare('UPDATE orders SET tracking_provider=?,tracking_number=?,tracking_url=?,updated_at=? WHERE id=?').bind(courier,tracking,clean(b.tracking_url,1000),now(),vo.order_id).run().catch(()=>{});await email(e,vo.order_number);return json({ok:true,parent_status:parent?.status||st});
}
if(p==='/api/vendor/admin/store-sections'&&(req.method==='GET'||req.method==='POST'||req.method==='PATCH'||req.method==='DELETE')){
const a=await admin(req,e);if(!a)return json({error:'Unauthorized'},401);const vid=clean(new URL(req.url).searchParams.get('vendor_id'),100);if(!vid)return json({error:'Vendor ID required'},400);if(!(await one(e,'SELECT id FROM vendors WHERE id=?',[vid])))return json({error:'Vendor not found'},404);
if(req.method==='GET')return json({sections:(await q(e,'SELECT * FROM vendor_store_sections WHERE vendor_id=? ORDER BY sort_order,id',[vid])).results||[]});
let b={};try{b=await req.json()}catch{return json({error:'Invalid JSON'},400)}
if(req.method==='POST'){const id=crypto.randomUUID(),t=now();await e.DB.prepare('INSERT INTO vendor_store_sections(id,vendor_id,section_type,title,body,sort_order,enabled,data_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id,vid,clean(b.section_type,50)||'custom',clean(b.title,300),clean(b.body,10000),Number(b.sort_order||0),b.enabled===false?0:1,JSON.stringify(b.data_json||{}),t,t).run();return json({ok:true,id})}
const id=clean(b.id,100);if(req.method==='PATCH'){await e.DB.prepare('UPDATE vendor_store_sections SET section_type=?,title=?,body=?,sort_order=?,enabled=?,data_json=?,updated_at=? WHERE id=? AND vendor_id=?').bind(clean(b.section_type,50)||'custom',clean(b.title,300),clean(b.body,10000),Number(b.sort_order||0),b.enabled?1:0,JSON.stringify(b.data_json||{}),now(),id,vid).run();return json({ok:true})}
await e.DB.prepare('DELETE FROM vendor_store_sections WHERE id=? AND vendor_id=?').bind(id,vid).run();return json({ok:true});
}
if(p==='/api/vendor/admin/product-images'&&req.method==='GET'){
 const a=await admin(req,e);if(!a)return json({error:'Unauthorized'},401);
 const vid=clean(new URL(req.url).searchParams.get('vendor_id'),100),pid=clean(new URL(req.url).searchParams.get('product_id'),100);
 if(!vid||!pid)return json({error:'vendor_id and product_id are required'},400);
 const owner=await one(e,'SELECT id FROM products WHERE id=? AND vendor_id=?',[pid,vid]);if(!owner)return json({error:'Product not found'},404);
 const urls=[];
 try{const rows=(await q(e,'SELECT image_url FROM product_images WHERE product_id=? ORDER BY sort_order,id',[pid])).results||[];urls.push(...rows.map(x=>x.image_url))}catch{}
 try{const rows=(await q(e,'SELECT image_url FROM vendor_product_images WHERE product_id=? AND vendor_id=? ORDER BY sort_order,id',[pid,vid])).results||[];urls.push(...rows.map(x=>x.image_url))}catch{}
 const p0=await one(e,'SELECT image_url FROM products WHERE id=?',[pid]);
 let legacy=[];try{legacy=Array.isArray(p0?.image_urls)?p0.image_urls:(typeof p0?.image_urls==='string'?JSON.parse(p0.image_urls||'[]'):[])}catch{}
 return json({images:[...new Set([...urls,...legacy,p0?.image_url||''].map(x=>String(x||'').trim()).filter(Boolean))].slice(0,30)});
}
if(p==='/api/vendor/admin/reset-password'&&req.method==='GET'){
const a=await admin(req,e);if(!a)return json({error:'Unauthorized'},401);
const vidGet=clean(new URL(req.url).searchParams.get('vendor_id'),100);if(!vidGet)return json({error:'Vendor ID required'},400);
const vGet=await one(e,'SELECT id FROM vendors WHERE id=? OR slug=? LIMIT 1',[vidGet,vidGet]);if(!vGet)return json({error:'Vendor not found'},404);
const uGet=await one(e,'SELECT email,status,role FROM vendor_users WHERE vendor_id=? ORDER BY created_at LIMIT 1',[vGet.id]);
return json({email:uGet?.email||'',status:uGet?.status||'',role:uGet?.role||'vendor_admin'});
}
if(p==='/api/vendor/admin/reset-password'&&req.method==='POST'){
const a=await admin(req,e);if(!a)return json({error:'Unauthorized'},401);let b={};try{b=await req.json()}catch{return json({error:'Invalid JSON'},400)}
const vid=clean(b.vendor_id,100),pass=String(b.password||''),loginEmail=clean(b.login_email||b.email,200).toLowerCase();
if(!vid||pass.length<8)return json({error:'Vendor ID and password of 8+ characters required.'},400);
if(loginEmail&&!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(loginEmail))return json({error:'Valid login email is required.'},400);
const v=await one(e,'SELECT id FROM vendors WHERE id=? OR slug=? LIMIT 1',[vid,vid]);if(!v)return json({error:'Vendor not found'},404);
const clash=loginEmail?await one(e,'SELECT id,vendor_id FROM vendor_users WHERE lower(email)=lower(?) AND vendor_id<>? LIMIT 1',[loginEmail,v.id]):null;
if(clash)return json({error:'That login email is already used by another vendor account.'},409);
const u=await one(e,'SELECT id,email FROM vendor_users WHERE vendor_id=? ORDER BY created_at LIMIT 1',[v.id]);
const salt=crypto.randomUUID(),hash=await pbkdf(pass,salt);
if(u){
 await e.DB.prepare('UPDATE vendor_users SET email=?,password_hash=?,password_salt=?,status=\'Active\',updated_at=? WHERE id=?').bind(loginEmail||u.email,hash,salt,now(),u.id).run();
 return json({ok:true,login_email:loginEmail||u.email,login_created:false});
}
if(!loginEmail)return json({error:'Login email is required to create a vendor login.'},400);
const uid=crypto.randomUUID(),t=now();
await e.DB.prepare('INSERT INTO vendor_users(id,vendor_id,email,password_hash,password_salt,status,role,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').bind(uid,v.id,loginEmail,hash,salt,'Active','vendor_admin',t,t).run();
return json({ok:true,login_email:loginEmail,login_created:true});
}

if(p==='/api/vendor/variations'){
 const u=await vu(req,e); if(!u)return json({error:'Unauthorized'},401);
 const url=new URL(req.url),pid=clean(url.searchParams.get('product_id')||'',120);
 if(!pid)return json({error:'product_id is required.'},400);
 const owner=await one(e,'SELECT id,name,price,product_type FROM products WHERE id=? AND vendor_id=?',[pid,u.vendor_id]);
 if(!owner)return json({error:'Product not found.'},404);
 await ensureVendorVariationSchema(e);
 if(req.method==='GET'){
  const chunks=(arr,size=80)=>{const out=[];for(let i=0;i<arr.length;i+=size)out.push(arr.slice(i,i+size));return out};
  const options=(await q(e,'SELECT * FROM product_options WHERE product_id=? ORDER BY sort_order,id',[pid])).results||[];
  const optionIds=options.map(o=>String(o.id)),valueMap=new Map();
  for(const ids of chunks(optionIds)){if(!ids.length)continue;const vals=(await q(e,`SELECT * FROM option_values WHERE option_id IN (${ids.map(()=>'?').join(',')}) ORDER BY option_id,sort_order,id`,ids)).results||[];for(const x of vals){if(!valueMap.has(String(x.option_id)))valueMap.set(String(x.option_id),[]);valueMap.get(String(x.option_id)).push(x)}}
  for(const o of options)o.values=valueMap.get(String(o.id))||[];
  const variations=(await q(e,"SELECT * FROM product_variations WHERE product_id=? AND status!='Disabled' ORDER BY created_at,id",[pid])).results||[];
  const variationMap=new Map(variations.map(v=>[String(v.id),v]));for(const v of variations){v.options={};v.images=[]}
  const variationIds=variations.map(v=>String(v.id));
  for(const ids of chunks(variationIds)){
   if(!ids.length)continue;
   const links=(await q(e,`SELECT vo.variation_id,po.name,ov.value FROM variation_options vo JOIN product_options po ON po.id=vo.option_id JOIN option_values ov ON ov.id=vo.option_value_id WHERE vo.variation_id IN (${ids.map(()=>'?').join(',')}) ORDER BY vo.variation_id,po.sort_order,ov.sort_order`,ids)).results||[];
   for(const x of links){const v=variationMap.get(String(x.variation_id));if(v)v.options[x.name]=x.value}
   const imgs=(await q(e,`SELECT variation_id,image_url FROM variation_images WHERE variation_id IN (${ids.map(()=>'?').join(',')}) ORDER BY variation_id,sort_order,id`,ids)).results||[];
   for(const x of imgs){const v=variationMap.get(String(x.variation_id));if(v&&x.image_url)v.images.push(x.image_url)}
  }
  return json({product:owner,enabled:options.length>0||variations.length>0,options,variations});
 }
 let b={};try{b=await req.json()}catch{return json({error:'Invalid JSON'},400)};
 if(req.method==='POST'){
  const os=(Array.isArray(b.options)?b.options:[]).map((o,i)=>({name:clean(o?.name,80),values:[...new Set((Array.isArray(o?.values)?o.values:[]).map(v=>clean(v,120)).filter(Boolean))],sort_order:i})).filter(o=>o.name&&o.values.length);
  const seen=new Set();
  for(const o of os){const normalized=o.name.toLocaleLowerCase();if(/[=|]/.test(o.name)||o.values.some(v=>/[=|]/.test(v)))return json({error:'Option names and values cannot contain = or |.'},400);if(seen.has(normalized))return json({error:'Option names must be unique.'},400);seen.add(normalized)}
  if(!os.length)return json({error:'Add at least one option with values.'},400);
  let combos=[{}];
  for(const o of os){if(combos.length*o.values.length>200)return json({error:'Maximum 200 generated variations per product.'},400);const next=[];for(const base of combos)for(const value of o.values)next.push({...base,[o.name]:value});combos=next}
  const keys=combos.map(selected=>Object.entries(selected).sort((a,b)=>a[0].localeCompare(b[0])).map(([name,value])=>name+'='+value).join('|'));
  if(keys.some(k=>!k||k.length>1000)||new Set(keys).size!==keys.length)return json({error:'Generated variation keys are invalid or duplicated.'},400);
  const existing=(await q(e,'SELECT id,options_key,status,created_at FROM product_variations WHERE product_id=? ORDER BY created_at,id',[pid])).results||[];
  const byKey=new Map(),duplicateIds=new Set();
  for(const row of existing){
   const key=String(row.options_key||'');if(!key){duplicateIds.add(row.id);continue}
   const prior=byKey.get(key);if(!prior){byKey.set(key,row);continue}
   const keep=row.status!=='Disabled'&&prior.status==='Disabled'?row:prior;
   duplicateIds.add(keep===row?prior.id:row.id);byKey.set(key,keep);
  }
  const t=now(),statements=[];
  statements.push(e.DB.prepare('DELETE FROM variation_options WHERE variation_id IN (SELECT id FROM product_variations WHERE product_id=?)').bind(pid));
  statements.push(e.DB.prepare('DELETE FROM option_values WHERE option_id IN (SELECT id FROM product_options WHERE product_id=?)').bind(pid));
  statements.push(e.DB.prepare('DELETE FROM product_options WHERE product_id=?').bind(pid));
  const optionValueMap=new Map();
  for(const o of os){
   const optionId=crypto.randomUUID();
   statements.push(e.DB.prepare('INSERT INTO product_options(id,product_id,name,sort_order,created_at,updated_at) VALUES(?,?,?,?,?,?)').bind(optionId,pid,o.name,o.sort_order,t,t));
   for(let i=0;i<o.values.length;i++){
    const value=o.values[i],valueId=crypto.randomUUID();
    optionValueMap.set(o.name+'\\u0000'+value,{option_id:optionId,value_id:valueId});
    statements.push(e.DB.prepare('INSERT INTO option_values(id,option_id,value,sort_order,created_at,updated_at) VALUES(?,?,?,?,?,?)').bind(valueId,optionId,value,i,t,t));
   }
  }
  const keep=new Set();
  for(let i=0;i<combos.length;i++){
   const selected=combos[i],key=keys[i];keep.add(key);
   const old=byKey.get(key),id=old?.id||crypto.randomUUID();
   if(old)statements.push(e.DB.prepare('UPDATE product_variations SET updated_at=? WHERE id=?').bind(t,id));
   else statements.push(e.DB.prepare('INSERT INTO product_variations(id,product_id,sku,regular_price,sale_price,old_price,stock,stock_mode,low_stock_threshold,image_url,status,min_qty,max_qty,options_key,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,pid,'',Number(owner.price||0),null,null,0,'untracked',5,'','Available',1,null,key,t,t));
   for(const o of os){
    const link=optionValueMap.get(o.name+'\\u0000'+selected[o.name]);
    if(!link)return json({error:'Generated variation references an unknown option value.'},409);
    statements.push(e.DB.prepare('INSERT INTO variation_options(variation_id,option_id,option_value_id) VALUES(?,?,?)').bind(id,link.option_id,link.value_id));
   }
  }
  for(const old of existing)if(duplicateIds.has(old.id)||!keep.has(String(old.options_key||'')))statements.push(e.DB.prepare("UPDATE product_variations SET status='Disabled',updated_at=? WHERE id=?").bind(t,old.id));
  if(statements.length>900)return json({error:'This option matrix is too large for one safe database update. Reduce the number of option values.'},400);
  await e.DB.batch(statements);
  const rows=(await q(e,"SELECT * FROM product_variations WHERE product_id=? AND status!='Disabled' ORDER BY created_at,id",[pid])).results||[];
  const ids=rows.map(v=>String(v.id)),map=new Map(rows.map(v=>[String(v.id),v]));
  for(const v of rows){v.options={};v.images=[]}
  for(let offset=0;offset<ids.length;offset+=80){
   const chunk=ids.slice(offset,offset+80),marks=chunk.map(()=>'?').join(',');
   const [links,images]=await Promise.all([
    q(e,'SELECT vo.variation_id,po.name,ov.value FROM variation_options vo JOIN product_options po ON po.id=vo.option_id JOIN option_values ov ON ov.id=vo.option_value_id WHERE vo.variation_id IN ('+marks+') ORDER BY vo.variation_id,po.sort_order,ov.sort_order',chunk),
    q(e,'SELECT variation_id,image_url FROM variation_images WHERE variation_id IN ('+marks+') ORDER BY variation_id,sort_order,id',chunk)
   ]);
   for(const x of links.results||[]){const v=map.get(String(x.variation_id));if(v)v.options[x.name]=x.value}
   for(const x of images.results||[]){const v=map.get(String(x.variation_id));if(v&&x.image_url)v.images.push(x.image_url)}
  }
  return json({ok:true,count:combos.length,options:os,variations:rows});
 }
 if(req.method==='PATCH'){
  const id=clean(url.pathname.split('/').pop(),120),v=await one(e,'SELECT * FROM product_variations WHERE id=? AND product_id=?',[id,pid]);if(!v)return json({error:'Variation not found.'},404);
  const status=['Available','Out of Stock','Disabled'].includes(b.status)?b.status:v.status;
  if(status==='Available'&&!(await ensureVariationOptionLinks(e,pid,v)))return json({error:'Cannot mark variation Available: its option links do not match the current product options.'},409);
  const hasStock=b.stock!==undefined&&b.stock!==null&&b.stock!=='',stock=hasStock?Math.max(0,Math.floor(Number(b.stock))):Number(v.stock||0);
  const regular=b.regular_price===undefined?Number(v.regular_price||0):Math.max(0,Number(b.regular_price));
  const sale=b.sale_price===null||b.sale_price===''?null:(b.sale_price===undefined?v.sale_price:Math.max(0,Number(b.sale_price)));
  const old=b.old_price===null||b.old_price===''?null:(b.old_price===undefined?v.old_price:Math.max(0,Number(b.old_price)));
  await e.DB.prepare('UPDATE product_variations SET sku=?,regular_price=?,sale_price=?,old_price=?,stock=?,image_url=?,status=?,stock_mode=?,low_stock_threshold=?,updated_at=? WHERE id=?').bind(clean(b.sku??v.sku,120),regular, sale, old, stock, clean(b.image_url??v.image_url,2000),status,(status==='Out of Stock'||stock>0)?'tracked':'untracked',Math.max(0,Math.floor(Number(b.low_stock_threshold??v.low_stock_threshold??0))),now(),id).run();
  if(Array.isArray(b.images)){const images=[...new Set(b.images.map(x=>clean(x,2000)).filter(Boolean))].slice(0,30),t=now(),statements=[e.DB.prepare('DELETE FROM variation_images WHERE variation_id=?').bind(id)];for(let i=0;i<images.length;i++)statements.push(e.DB.prepare('INSERT INTO variation_images(id,variation_id,image_url,sort_order,created_at) VALUES(?,?,?,?,?)').bind(crypto.randomUUID(),id,images[i],i,t));await e.DB.batch(statements);}
  return json({ok:true});
 }
 if(req.method==='DELETE'){const id=clean(url.pathname.split('/').pop(),120);await e.DB.prepare('UPDATE product_variations SET status="Disabled",updated_at=? WHERE id=? AND product_id=?').bind(now(),id,pid).run();return json({ok:true});}
 return json({error:'Method not allowed'},405);
}
if(p==='/api/admin/product-audit'&&req.method==='GET'){
 const a=await admin(req,e);if(!a)return json({error:'Unauthorized'},401);
 const url=new URL(req.url);
 const vid=clean(url.searchParams.get('vendor_id')||'',100);
 const requested=Math.max(1,Math.min(200,Number(url.searchParams.get('limit')||200)));
 const products=(await q(e,`SELECT p.*,COALESCE(c.name,c2.name) category_name,COALESCE(c.slug,c2.slug) category_slug,v.brand_name vendor_name FROM products p LEFT JOIN marketplace_categories c ON c.id=p.category_id LEFT JOIN marketplace_categories c2 ON lower(trim(c2.name))=lower(trim(p.category)) LEFT JOIN vendors v ON v.id=p.vendor_id WHERE (?='' OR p.vendor_id=?) ORDER BY p.created_at DESC LIMIT ?`,[vid,vid,requested])).results||[];
 if(!products.length)return json({ok:true,products:[],count:0,limit:requested});
 const chunks=(arr,size=80)=>{const out=[];for(let i=0;i<arr.length;i+=size)out.push(arr.slice(i,i+size));return out};
 const productMap=new Map(products.map(x=>[String(x.id),x]));
 const productIds=products.map(x=>String(x.id));
 for(const p0 of products){p0.images=[];p0.variations=[];p0.options=[];p0.category=p0.category_name||p0.category||'';delete p0.category_name}
 const variationMap=new Map(),variationIds=[];
 for(const ids of chunks(productIds)){
  const list=(await q(e,`SELECT * FROM product_variations WHERE product_id IN (${ids.map(()=>'?').join(',')}) ORDER BY product_id,created_at,id`,ids)).results||[];
  for(const v of list){v.options={};v.images=[];variationIds.push(String(v.id));variationMap.set(String(v.id),v);const p0=productMap.get(String(v.product_id));if(p0)p0.variations.push(v)}
 }
 for(const ids of chunks(productIds)){
  const [modern,legacy,opts]=await Promise.all([
   q(e,`SELECT product_id,image_url,sort_order FROM vendor_product_images WHERE product_id IN (${ids.map(()=>'?').join(',')}) ORDER BY product_id,sort_order,id`,ids).catch(()=>({results:[]})),
   q(e,`SELECT product_id,image_url,sort_order FROM product_images WHERE product_id IN (${ids.map(()=>'?').join(',')}) ORDER BY product_id,sort_order,id`,ids).catch(()=>({results:[]})),
   q(e,`SELECT * FROM product_options WHERE product_id IN (${ids.map(()=>'?').join(',')}) ORDER BY product_id,sort_order,id`,ids).catch(()=>({results:[]}))
  ]);
  for(const x of [...(modern.results||[]),...(legacy.results||[])]){const p0=productMap.get(String(x.product_id));if(p0&&x.image_url)p0.images.push(String(x.image_url).trim())}
  for(const o of (opts.results||[])){const p0=productMap.get(String(o.product_id));if(p0)p0.options.push({...o,values:[]})}
 }
 const optionIds=products.flatMap(p0=>p0.options.map(o=>String(o.id)));
 const optionMap=new Map(products.flatMap(p0=>p0.options.map(o=>[String(o.id),o])));
 for(const ids of chunks(optionIds)){if(!ids.length)continue;const vals=(await q(e,`SELECT * FROM option_values WHERE option_id IN (${ids.map(()=>'?').join(',')}) ORDER BY option_id,sort_order,id`,ids)).results||[];for(const v of vals){const o=optionMap.get(String(v.option_id));if(o)o.values.push(v)}}
 for(const ids of chunks(variationIds)){if(!ids.length)continue;
  const [links,imgs]=await Promise.all([
   q(e,`SELECT vo.variation_id,vo.option_id,vo.option_value_id,po.name,ov.value FROM variation_options vo JOIN product_options po ON po.id=vo.option_id JOIN option_values ov ON ov.id=vo.option_value_id WHERE vo.variation_id IN (${ids.map(()=>'?').join(',')}) ORDER BY vo.variation_id,po.sort_order,ov.sort_order`,ids).catch(()=>({results:[]})),
   q(e,`SELECT variation_id,image_url,sort_order FROM variation_images WHERE variation_id IN (${ids.map(()=>'?').join(',')}) ORDER BY variation_id,sort_order,id`,ids).catch(()=>({results:[]}))
  ]);
  for(const x of (links.results||[])){const v=variationMap.get(String(x.variation_id));if(v)v.options[x.name]=x.value}
  for(const x of (imgs.results||[])){const v=variationMap.get(String(x.variation_id));if(v&&x.image_url)v.images.push(String(x.image_url).trim())}
 }
 for(const p0 of products){p0.images=[...new Set([...(p0.image_url?[p0.image_url]:[]),...p0.images].map(x=>String(x||'').trim()).filter(Boolean))].slice(0,30);p0.variations=p0.variations.map(v=>({...v,images:[...new Set(v.images)].slice(0,10)}))}
 return json({ok:true,count:products.length,limit:requested,vendor_id:vid||null,products});
}
if(p==='/api/vendor/admin/products'&&(req.method==='GET'||req.method==='POST'||req.method==='PATCH'||req.method==='DELETE')){
const a=await admin(req,e);if(!a)return json({error:'Unauthorized'},401);
const u=new URL(req.url),vid=clean(u.searchParams.get('vendor_id'),100);
if(req.method==='GET'){
 const pageValue=Number(u.searchParams.get('page')||1),limitValue=Number(u.searchParams.get('limit')||50);
 const page=Number.isFinite(pageValue)?Math.max(1,Math.floor(pageValue)):1;
 const limit=Number.isFinite(limitValue)?Math.max(10,Math.min(100,Math.floor(limitValue))):50;
 const search=clean(u.searchParams.get('search')||'',120);
 const like='%'+search+'%';
 const where="(?='' OR p.vendor_id=?) AND (?='' OR p.name LIKE ? OR COALESCE(p.sku,'') LIKE ?)";
 const count=Number((await one(e,'SELECT COUNT(*) n FROM products p WHERE '+where,[vid||'',vid||'',search,like,like]))?.n||0);
 const rows=(await q(e,`SELECT p.*,COALESCE(c.name,c2.name) category_name,COALESCE(c.slug,c2.slug) category_slug,COALESCE(p.category_id,c2.id) resolved_category_id,v.brand_name vendor_name FROM products p LEFT JOIN marketplace_categories c ON c.id=p.category_id LEFT JOIN marketplace_categories c2 ON lower(trim(c2.name))=lower(trim(p.category)) LEFT JOIN vendors v ON v.id=p.vendor_id WHERE ${where} ORDER BY p.created_at DESC,p.id DESC LIMIT ? OFFSET ?`,[vid||'',vid||'',search,like,like,limit,(page-1)*limit])).results||[];
 if(!rows.length)return json({products:[],page,limit,total:count,pages:Math.max(1,Math.ceil(count/limit))});
 // Main Admin's all-products view only needs summary fields. Avoid loading every
 // product's variation and image tables in this unfiltered request.
 if(!vid){
  for(const p0 of rows){
   p0.category_id=p0.resolved_category_id||p0.category_id||null;
   delete p0.resolved_category_id;
   p0.image_urls=p0.image_url?[p0.image_url]:[];
  }
  return json({products:rows,page,limit,total:count,pages:Math.max(1,Math.ceil(count/limit))});
 }
 // This endpoint powers the product table. Keep it intentionally light:
 // the editor loads full images and variations only when a product is opened.
 for(const p0 of rows){
  p0.category_id=p0.resolved_category_id||p0.category_id||null;
  delete p0.resolved_category_id;
  p0.image_urls=p0.image_url?[p0.image_url]:[];
 }
 return json({products:rows,page,limit,total:count,pages:Math.max(1,Math.ceil(count/limit))});
}
let b={};try{b=await req.json()}catch{return json({error:'Invalid JSON'},400)}
const productId=clean(b.id,100);
if(req.method==='DELETE'){if(!productId)return json({error:'Product ID required'},400);const target=await one(e,'SELECT id,vendor_id FROM products WHERE id=?',[productId]);if(!target)return json({error:'Product not found'},404);if(vid&&String(target.vendor_id)!==String(vid))return json({error:'Product does not belong to this vendor.'},403);await ensureVendorVariationSchema(e);const statements=[e.DB.prepare('DELETE FROM variation_images WHERE variation_id IN (SELECT id FROM product_variations WHERE product_id=?)').bind(productId),e.DB.prepare('DELETE FROM variation_options WHERE variation_id IN (SELECT id FROM product_variations WHERE product_id=?)').bind(productId),e.DB.prepare('DELETE FROM product_variations WHERE product_id=?').bind(productId),e.DB.prepare('DELETE FROM option_values WHERE option_id IN (SELECT id FROM product_options WHERE product_id=?)').bind(productId),e.DB.prepare('DELETE FROM product_options WHERE product_id=?').bind(productId),e.DB.prepare('DELETE FROM product_images WHERE product_id=?').bind(productId),e.DB.prepare('DELETE FROM vendor_product_images WHERE product_id=?').bind(productId),e.DB.prepare('DELETE FROM products WHERE id=? AND vendor_id=?').bind(productId,target.vendor_id)];await e.DB.batch(statements);return json({ok:true,deleted_product_id:productId});}
if(req.method==='PATCH'){
 const p0=await one(e,'SELECT * FROM products WHERE id=?',[productId]);if(!p0)return json({error:'Product not found'},404);
 if(b.category_id!==undefined){const cid=clean(b.category_id,100);if(cid){const cc=await one(e,'SELECT id,name,slug FROM marketplace_categories WHERE id=?',[cid]);if(!cc)return json({error:'Selected category does not exist.'},400);b.category_id=cc.id;b.category=cc.name;}else{b.category_id=null;b.category='General';}}
 const fields=['name','category','category_id','price','sale_price','old_price','image_url','tag','description','published','vendor_id','stock','sku','low_stock_threshold','min_qty','max_qty','product_type'];
 const ss=[],pp=[];for(const k of fields)if(b[k]!==undefined){let v=b[k];if(['price','sale_price','old_price'].includes(k))v=v===null||v===''?null:Number(v);if(['stock','low_stock_threshold','min_qty','max_qty'].includes(k))v=v===null||v===''?null:Math.max(0,Math.floor(Number(v)));if(k==='published')v=b[k]?1:0;if(k==='product_type')v=v==='variable'?'variable':'simple';ss.push(k+'=?');pp.push(v)}
 const statements=[];
 if(ss.length){ss.push('updated_at=?');pp.push(now(),productId);statements.push(e.DB.prepare('UPDATE products SET '+ss.join(',')+' WHERE id=?').bind(...pp))}
 if(Array.isArray(b.image_urls)){
  await ensureVendorVariationSchema(e);
  const imageUrls=[...new Set(b.image_urls.map(x=>clean(x,2000)).filter(Boolean))].slice(0,30),t=now();
  statements.push(e.DB.prepare('DELETE FROM product_images WHERE product_id=?').bind(productId));
  for(let i=0;i<imageUrls.length;i++)statements.push(e.DB.prepare('INSERT INTO product_images(id,product_id,image_url,sort_order,is_main,created_at) VALUES(?,?,?,?,?,?)').bind(crypto.randomUUID(),productId,imageUrls[i],i,i===0?1:0,t));
  statements.push(e.DB.prepare('UPDATE products SET image_url=?,updated_at=? WHERE id=?').bind(imageUrls[0]||'',t,productId));
 }
 if(statements.length)await e.DB.batch(statements);
if(Array.isArray(b.variations))await saveVariations(e,productId,b.variations);
return json({ok:true,product:await one(e,'SELECT * FROM products WHERE id=?',[productId]),variations:(await q(e,'SELECT * FROM product_variations WHERE product_id=? ORDER BY created_at,id',[productId])).results||[]});
}
const vId=clean(b.vendor_id||vid,100);if(!vId)return json({error:'Vendor ID required'},400);if(!(await one(e,'SELECT id FROM vendors WHERE id=?',[vId])))return json({error:'Vendor not found'},404);
const name=clean(b.name,300);const price=Number(b.price),stockValue=b.stock===undefined||b.stock===''?0:Number(b.stock);if(!name||!Number.isFinite(price)||price<0)return json({error:'Product name and valid price are required.'},400);if(!Number.isFinite(stockValue)||stockValue<0)return json({error:'Enter a valid stock quantity.'},400);
const id=crypto.randomUUID(),t=now(),type=b.product_type==='variable'?'variable':'simple',stock=Math.max(0,Math.floor(stockValue)),stockMode=String(b.stock_mode||(stock>0?'tracked':'untracked')).toLowerCase()==='tracked'?'tracked':'untracked',imageUrls=Array.isArray(b.image_urls)?[...new Set(b.image_urls.map(x=>clean(x,2000)).filter(Boolean))].slice(0,30):[];
let categoryId=clean(b.category_id,100),categoryName='General';
if(categoryId){const cc=await one(e,'SELECT id,name FROM marketplace_categories WHERE id=?',[categoryId]);if(!cc)return json({error:'Selected category does not exist.'},400);categoryId=cc.id;categoryName=cc.name;}else if(clean(b.category,120)){const cc=await one(e,'SELECT id,name FROM marketplace_categories WHERE lower(trim(name))=lower(trim(?)) LIMIT 1',[clean(b.category,120)]);if(cc){categoryId=cc.id;categoryName=cc.name;}else categoryName=clean(b.category,120);}
await ensureVendorVariationSchema(e);
const productStatements=[e.DB.prepare('INSERT INTO products(id,name,category,category_id,price,sale_price,old_price,image_url,tag,description,published,vendor_id,stock,stock_mode,sku,low_stock_threshold,min_qty,max_qty,product_type,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,name,categoryName,categoryId,price,b.sale_price===null||b.sale_price===''?null:Number(b.sale_price??null),b.old_price===null||b.old_price===''?null:Number(b.old_price??null),clean(b.image_url||imageUrls[0],2000),clean(b.tag,100),clean(b.description,10000),b.published===false?0:1,vId,stock,stockMode,clean(b.sku,100),Math.max(0,Math.floor(Number(b.low_stock_threshold??5))),Math.max(1,Math.floor(Number(b.min_qty??1))),b.max_qty===null||b.max_qty===''?null:Math.max(1,Math.floor(Number(b.max_qty))),type,t,t)];
for(let i=0;i<imageUrls.length;i++)productStatements.push(e.DB.prepare('INSERT INTO product_images(id,product_id,image_url,sort_order,is_main,created_at) VALUES(?,?,?,?,?,?)').bind(crypto.randomUUID(),id,imageUrls[i],i,i===0?1:0,t));
await e.DB.batch(productStatements);
if(Array.isArray(b.variations)&&b.variations.length)await saveVariations(e,id,b.variations);
return json({ok:true,id,product:await one(e,'SELECT * FROM products WHERE id=?',[id]),variations:(await q(e,'SELECT * FROM product_variations WHERE product_id=? ORDER BY created_at,id',[id])).results||[]},201);
}
async function saveVariations(e,productId,rows){
 if(!Array.isArray(rows))return;
 if(rows.length>200)throw new Error('Maximum 200 variations per product.');
 if(rows.length===0){
  await ensureVendorVariationSchema(e);
  await e.DB.batch([
   e.DB.prepare('DELETE FROM variation_options WHERE variation_id IN (SELECT id FROM product_variations WHERE product_id=?)').bind(productId),
   e.DB.prepare('DELETE FROM option_values WHERE option_id IN (SELECT id FROM product_options WHERE product_id=?)').bind(productId),
   e.DB.prepare('DELETE FROM product_options WHERE product_id=?').bind(productId),
   e.DB.prepare("UPDATE product_variations SET status='Disabled',updated_at=? WHERE product_id=? AND status!='Disabled'").bind(now(),productId)
  ]);
  return;
 }
 const normalized=[];
 const groups=new Map();
 for(const row of rows){
  const raw=row?.options??row?.variation_options??row?.attributes??{};
  const options={};
  for(const [rawName,rawValue] of Object.entries(raw||{})){
   const name=clean(rawName,80),value=clean(rawValue,120);
   if(!name||!value||/[=|]/.test(name)||/[=|]/.test(value))throw new Error('Variation option names and values cannot contain = or |.');
   options[name]=value;
   if(!groups.has(name))groups.set(name,new Set());
   groups.get(name).add(value);
  }
  normalized.push({source:row,options});
 }
 if(!groups.size)return;
 const optionNames=[...groups.keys()];
 if(normalized.some(x=>optionNames.some(name=>!x.options[name])))throw new Error('Every variation must contain a value for every product option.');
 const keys=normalized.map(x=>Object.entries(x.options).sort((a,b)=>a[0].localeCompare(b[0])).map(([name,value])=>name+'='+value).join('|'));
 if(keys.some(key=>!key||key.length>1000)||new Set(keys).size!==keys.length)throw new Error('Variation option keys are invalid or duplicated.');
 await ensureVendorVariationSchema(e);
 const existing=(await q(e,'SELECT id,options_key,status,created_at,sku,regular_price,sale_price,old_price,stock,stock_mode,low_stock_threshold,image_url,min_qty,max_qty FROM product_variations WHERE product_id=? ORDER BY created_at,id',[productId])).results||[];
 const byKey=new Map(),byId=new Map(existing.map(row=>[String(row.id),row])),duplicateIds=new Set();
 for(const row of existing){
  const key=String(row.options_key||'');
  if(!key){duplicateIds.add(row.id);continue}
  const prior=byKey.get(key);
  if(!prior){byKey.set(key,row);continue}
  const keep=row.status!=='Disabled'&&prior.status==='Disabled'?row:prior;
  duplicateIds.add(keep===row?prior.id:row.id);byKey.set(key,keep);
 }
 const t=now(),statements=[];
 statements.push(e.DB.prepare('DELETE FROM variation_options WHERE variation_id IN (SELECT id FROM product_variations WHERE product_id=?)').bind(productId));
 statements.push(e.DB.prepare('DELETE FROM option_values WHERE option_id IN (SELECT id FROM product_options WHERE product_id=?)').bind(productId));
 statements.push(e.DB.prepare('DELETE FROM product_options WHERE product_id=?').bind(productId));
 const optionValueMap=new Map();
 for(let order=0;order<optionNames.length;order++){
  const name=optionNames[order],optionId=crypto.randomUUID();
  statements.push(e.DB.prepare('INSERT INTO product_options(id,product_id,name,sort_order,created_at,updated_at) VALUES(?,?,?,?,?,?)').bind(optionId,productId,name,order,t,t));
  let sort=0;
  for(const value of groups.get(name)){
   const valueId=crypto.randomUUID();
   optionValueMap.set(name+'\\u0000'+value,{option_id:optionId,value_id:valueId});
   statements.push(e.DB.prepare('INSERT INTO option_values(id,option_id,value,sort_order,created_at,updated_at) VALUES(?,?,?,?,?,?)').bind(valueId,optionId,value,sort++,t,t));
  }
 }
 const keep=new Set(),usedVariationIds=new Set();
 for(let index=0;index<normalized.length;index++){
  const item=normalized[index],source=item.source,key=keys[index],requestedId=clean(source.id,100),keyMatch=byKey.get(key),idMatch=requestedId?byId.get(requestedId):null;
  if(keyMatch&&idMatch&&keyMatch.id!==idMatch.id)throw new Error('Variation ID does not match its existing option combination.');
  const old=keyMatch||idMatch,id=old?.id||crypto.randomUUID();
  if(usedVariationIds.has(id))throw new Error('A variation cannot be submitted more than once.');
  usedVariationIds.add(id);
  const sku=clean(source.sku??source.variation_sku??old?.sku??'',100);
  const regular=Number(source.price??source.regular_price??old?.regular_price??0);
  const saleRaw=source.sale_price===undefined?old?.sale_price:source.sale_price;
  const sale=saleRaw===null||saleRaw===''?null:Number(saleRaw);
  const oldRaw=source.old_price===undefined?old?.old_price:source.old_price;
  const oldPrice=oldRaw===null||oldRaw===''?null:Number(oldRaw);
  const stock=Number(source.stock??old?.stock??0);
  if(!Number.isFinite(regular)||regular<0||sale!==null&&(!Number.isFinite(sale)||sale<0)||oldPrice!==null&&(!Number.isFinite(oldPrice)||oldPrice<0)||!Number.isFinite(stock)||stock<0)throw new Error('Variation price and stock values must be valid non-negative numbers.');
  const status=['Available','Out of Stock','Disabled'].includes(source.status)?source.status:(old?.status||'Available');
  const stockMode=String(source.stock_mode??old?.stock_mode??(status==='Out of Stock'||stock>0?'tracked':'untracked')).toLowerCase()==='tracked'?'tracked':'untracked';
  const threshold=Math.max(0,Math.floor(Number(source.low_stock_threshold??old?.low_stock_threshold??5)));
  const image=clean(source.image_url??old?.image_url??'',2000);
  const minQty=Math.max(1,Math.floor(Number(source.min_qty??old?.min_qty??1)));
  const maxRaw=source.max_qty===undefined?old?.max_qty:source.max_qty;
  const maxQty=maxRaw===null||maxRaw===''?null:Math.max(1,Math.floor(Number(maxRaw)));
  if(maxQty!==null&&maxQty<minQty)throw new Error('Variation maximum quantity cannot be below minimum quantity.');
  if(old){
   statements.push(e.DB.prepare('UPDATE product_variations SET sku=?,regular_price=?,sale_price=?,old_price=?,stock=?,stock_mode=?,low_stock_threshold=?,image_url=?,status=?,min_qty=?,max_qty=?,options_key=?,updated_at=? WHERE id=?').bind(sku,regular,sale,oldPrice,Math.floor(stock),stockMode,threshold,image,status,minQty,maxQty,key,t,id));
  }else{
   statements.push(e.DB.prepare('INSERT INTO product_variations(id,product_id,sku,regular_price,sale_price,old_price,stock,stock_mode,low_stock_threshold,image_url,status,min_qty,max_qty,options_key,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,productId,sku,regular,sale,oldPrice,Math.floor(stock),stockMode,threshold,image,status,minQty,maxQty,key,t,t));
  }
  keep.add(key);
  for(const [name,value] of Object.entries(item.options)){
   const link=optionValueMap.get(name+'\\u0000'+value);
   if(!link)throw new Error('Variation references an unknown option value.');
   statements.push(e.DB.prepare('INSERT INTO variation_options(variation_id,option_id,option_value_id) VALUES(?,?,?)').bind(id,link.option_id,link.value_id));
  }
 }
 for(const old of existing)if(duplicateIds.has(old.id)||!keep.has(String(old.options_key||'')))statements.push(e.DB.prepare("UPDATE product_variations SET status='Disabled',updated_at=? WHERE id=?").bind(t,old.id));
 if(statements.length>900)throw new Error('This variation matrix is too large for one safe database update. Reduce the number of option values.');
 await e.DB.batch(statements);
}
if(p==='/api/vendor/admin/order-delete'&&req.method==='POST'){
 const a=await admin(req,e);if(!a)return json({error:'Unauthorized'},401);
 const b=await req.json().catch(()=>null);if(!b)return json({error:'Invalid JSON'},400);
 const oid=clean(b.order_id,120);if(!oid)return json({error:'Order ID required'},400);
 const order=await one(e,'SELECT id FROM orders WHERE id=? OR order_number=? OR public_tracking_id=? LIMIT 1',[oid,oid,oid]);
 const orderId=order?.id||oid;
 const vendorOrders=(await q(e,'SELECT id FROM vendor_orders WHERE order_id=?',[orderId])).results||[];
 const voIds=vendorOrders.map(x=>x.id).filter(Boolean);
 const shipments=(await q(e,'SELECT id FROM shipments WHERE order_id=?',[orderId])).results||[];
 const shIds=shipments.map(x=>x.id).filter(Boolean);
 if(shIds.length)await e.DB.prepare('DELETE FROM shipment_items WHERE shipment_id IN ('+shIds.map(()=>'?').join(',')+')').bind(...shIds).run();
 await e.DB.prepare('DELETE FROM shipments WHERE order_id=?').bind(orderId).run();
 if(voIds.length)await e.DB.prepare('DELETE FROM vendor_order_items WHERE vendor_order_id IN ('+voIds.map(()=>'?').join(',')+')').bind(...voIds).run();
 await e.DB.prepare('DELETE FROM vendor_orders WHERE order_id=?').bind(orderId).run();
 await e.DB.prepare('DELETE FROM order_items WHERE order_id=?').bind(orderId).run().catch(()=>{});
 await e.DB.prepare('DELETE FROM orders WHERE id=?').bind(orderId).run().catch(()=>{});
 return json({ok:true,deleted_order_id:orderId,deleted_vendor_orders:voIds.length});
}
if(p==='/api/vendor/admin/overview'){
 const a=await admin(req,e);if(!a)return json({error:'Unauthorized'},401);
 if(req.method!=='GET')return json({error:'Method not allowed'},405);
 const totals=await one(e,'SELECT COALESCE(SUM(CASE WHEN ' + VO_EARNED + ' THEN vo.subtotal ELSE 0 END),0) sales,COUNT(DISTINCT vo.order_id) orders,' + VO_EARNED_ORDERS + ' earned_orders,' + VO_CANCELLED_ORDERS + ' cancelled_orders,COALESCE(SUM(CASE WHEN ' + VO_EARNED + ' THEN vo.commission_amount ELSE 0 END),0) commission,COALESCE(SUM(CASE WHEN ' + VO_EARNED + ' THEN vo.vendor_earnings ELSE 0 END),0) earnings FROM vendor_orders vo JOIN orders o ON o.id=vo.order_id')||{sales:0,orders:0,commission:0,earnings:0};
 const vendors=(await q(e,'SELECT v.id,v.slug,v.brand_name,v.business_name,v.status,COALESCE((SELECT COUNT(*) FROM products p WHERE p.vendor_id=v.id),0) products,COALESCE((SELECT COUNT(DISTINCT vo.order_id) FROM vendor_orders vo JOIN orders o ON o.id=vo.order_id WHERE vo.vendor_id=v.id),0) orders,COALESCE((SELECT SUM(CASE WHEN ' + VO_EARNED + ' THEN vo.subtotal ELSE 0 END) FROM vendor_orders vo JOIN orders o ON o.id=vo.order_id WHERE vo.vendor_id=v.id),0) sales,COALESCE((SELECT SUM(CASE WHEN ' + VO_EARNED + ' THEN vo.commission_amount ELSE 0 END) FROM vendor_orders vo JOIN orders o ON o.id=vo.order_id WHERE vo.vendor_id=v.id),0) commission,COALESCE((SELECT SUM(CASE WHEN ' + VO_EARNED + ' THEN vo.vendor_earnings ELSE 0 END) FROM vendor_orders vo JOIN orders o ON o.id=vo.order_id WHERE vo.vendor_id=v.id),0) earnings,(SELECT ' + VO_CANCELLED_ORDERS + ' FROM vendor_orders vo JOIN orders o ON o.id=vo.order_id WHERE vo.vendor_id=v.id) cancelled_orders FROM vendors v ORDER BY v.featured DESC,v.brand_name')).results||[];
 return json({totals,vendors});
}
if(p==='/api/vendor/admin/vendors'){const a=await admin(req,e);if(!a)return json({error:'Unauthorized'},401);if(req.method==='GET'){const vs=(await q(e,`SELECT v.*,COALESCE(pc.product_count,0) product_count,COALESCE(oc.order_count,0) order_count,COALESCE(vu.email,'') login_email,COALESCE(vu.status,'') login_status,CASE WHEN vu.id IS NULL THEN 0 ELSE 1 END login_exists FROM vendors v LEFT JOIN (SELECT vendor_id,COUNT(*) product_count FROM products GROUP BY vendor_id) pc ON pc.vendor_id=v.id LEFT JOIN (SELECT vo.vendor_id,COUNT(DISTINCT vo.order_id) order_count FROM vendor_orders vo JOIN orders o ON o.id=vo.order_id GROUP BY vo.vendor_id) oc ON oc.vendor_id=v.id LEFT JOIN vendor_users vu ON vu.id=(SELECT id FROM vendor_users WHERE vendor_id=v.id ORDER BY created_at,id LIMIT 1) ORDER BY v.featured DESC,v.brand_name`)).results||[];return json({vendors:vs})}let b={};try{b=await req.json()}catch{return json({error:'Invalid JSON'},400)}const name=clean(b.business_name||b.brand_name,120),brand=clean(b.brand_name||name,120),email=clean(b.email,200).toLowerCase(),loginEmail=clean(b.login_email||b.email,200).toLowerCase(),pass=String(b.password||'');if(!name||!brand||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(loginEmail)||pass.length<8)return json({error:'Valid store email, login email and 8+ character password required.'},400);let slug=clean(b.slug||brand.toLowerCase().replace(/[^a-z0-9]+/g,'-'),70)||'vendor';let base=slug,n=1;while(await one(e,'SELECT id FROM vendors WHERE slug=?',[slug]))slug=base+'-'+(++n);const id=crypto.randomUUID(),salt=crypto.randomUUID(),t=now();await e.DB.prepare('INSERT INTO vendors(id,slug,business_name,brand_name,email,phone,logo_url,banner_url,description,tagline,accent_color,status,shipping_fee,commission_type,commission_value,homepage_visible,featured,social_links,contact_info,announcement,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,slug,name,brand,email,clean(b.phone,40),clean(b.logo_url,1000),clean(b.banner_url,1000),clean(b.description,5000),clean(b.tagline,300),clean(b.accent_color,30)||'#ff6b00','Active',Math.max(0,Number(b.shipping_fee??130)),b.commission_type==='fixed'?'fixed':'percentage',Math.max(0,Number(b.commission_value??10)),b.homepage_visible===false?0:1,b.featured?1:0,JSON.stringify(b.social_links||{}),JSON.stringify(b.contact_info||{}),clean(b.announcement,500),t,t).run();const loginClash=await one(e,'SELECT id FROM vendor_users WHERE lower(email)=lower(?) LIMIT 1',[loginEmail]);if(loginClash)return json({error:'That login email is already used by another vendor account.'},409);await e.DB.prepare('INSERT INTO vendor_users(id,vendor_id,email,password_hash,password_salt,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').bind(crypto.randomUUID(),id,loginEmail,await pbkdf(pass,salt),salt,t,t).run();await audit(e,'admin',a.id,'VENDOR_CREATED',id,{brand});return json({ok:true,vendor:{id,slug,brand_name:brand,email}})}
if(p.startsWith('/api/vendor/admin/vendors/')&&req.method==='DELETE'){
const a=await admin(req,e);if(!a)return json({error:'Unauthorized'},401);
const id=clean(p.split('/').pop(),100);const v=await one(e,'SELECT id,brand_name FROM vendors WHERE id=? OR slug=? LIMIT 1',[id,id]);if(!v)return json({error:'Vendor not found'},404);
const pc=Number((await one(e,'SELECT COUNT(*) n FROM products WHERE vendor_id=?',[v.id]))?.n||0),oc=Number((await one(e,'SELECT COUNT(DISTINCT vo.order_id) n FROM vendor_orders vo JOIN orders o ON o.id=vo.order_id WHERE vo.vendor_id=?',[v.id]))?.n||0);
if(pc>0||oc>0)return json({error:`Cannot permanently delete this vendor because it has ${pc} product(s) and ${oc} order(s). Suspend the vendor instead, or remove its products and resolve order history first.`,product_count:pc,order_count:oc},409);
const sh=(await q(e,'SELECT id FROM shipments WHERE vendor_id=?',[v.id])).results||[];
const sess=(await q(e,'SELECT s.token_hash FROM vendor_sessions s JOIN vendor_users u ON u.id=s.vendor_user_id WHERE u.vendor_id=?',[v.id])).results||[];
const ids=sh.map(x=>x.id).filter(Boolean);
if(ids.length)await e.DB.prepare('DELETE FROM shipment_items WHERE shipment_id IN ('+ids.map(()=>'?').join(',')+')').bind(...ids).run().catch(()=>{});
await e.DB.prepare('DELETE FROM shipments WHERE vendor_id=?').bind(v.id).run().catch(()=>{});
await e.DB.prepare('DELETE FROM vendor_sessions WHERE token_hash IN (SELECT s.token_hash FROM vendor_sessions s JOIN vendor_users u ON u.id=s.vendor_user_id WHERE u.vendor_id=?)').bind(v.id).run().catch(()=>{});
await e.DB.prepare('DELETE FROM vendor_users WHERE vendor_id=?').bind(v.id).run().catch(()=>{});
await e.DB.prepare('DELETE FROM vendor_products WHERE vendor_id=?').bind(v.id).run().catch(()=>{});
await e.DB.prepare('DELETE FROM vendor_store_sections WHERE vendor_id=?').bind(v.id).run().catch(()=>{});
await e.DB.prepare('DELETE FROM marketplace_audit_log WHERE vendor_id=?').bind(v.id).run().catch(()=>{});
await e.DB.prepare('DELETE FROM vendors WHERE id=?').bind(v.id).run();
return json({ok:true,deleted:v});
}
if(p.startsWith('/api/vendor/admin/vendors/')&&req.method==='PATCH'){const a=await admin(req,e);if(!a)return json({error:'Unauthorized'},401);const id=p.split('/').pop();let b={};try{b=await req.json()}catch{return json({error:'Invalid JSON'},400)};const current=await one(e,'SELECT id,slug FROM vendors WHERE id=? OR slug=? LIMIT 1',[id,id]);if(!current)return json({error:'Vendor not found'},404);if(b.slug!==undefined){const slug=String(b.slug||'').trim().toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,80);if(!slug)return json({error:'Store URL slug is required.'},400);const conflict=await one(e,'SELECT id FROM vendors WHERE slug=? AND id<>? LIMIT 1',[slug,current.id]);if(conflict)return json({error:'That store URL is already in use. Choose another slug.'},409);b.slug=slug}const fields=['slug','business_name','brand_name','email','phone','logo_url','banner_url','description','tagline','accent_color','status','shipping_fee','commission_type','commission_value','homepage_visible','featured','announcement','social_links','contact_info'];const sets=[],ps=[];for(const k of fields)if(b[k]!==undefined){sets.push(k+'=?');ps.push(['social_links','contact_info'].includes(k)?JSON.stringify(b[k]||{}):['shipping_fee','commission_value'].includes(k)?Math.max(0,Number(b[k])):['homepage_visible','featured'].includes(k)?(b[k]?1:0):clean(b[k],10000))}if(!sets.length)return json({ok:true,vendor:current});sets.push('updated_at=?');ps.push(now());await e.DB.prepare('UPDATE vendors SET '+sets.join(',')+' WHERE id=?').bind(...ps,current.id).run();return json({ok:true,vendor:await one(e,'SELECT * FROM vendors WHERE id=?',[current.id])})}
if(p==='/api/vendor/dashboard'||p==='/api/vendor/products'||p==='/api/vendor/orders'||p==='/api/vendor/profile'||p==='/api/vendor/sections'||p==='/api/vendor/shipments'||p==='/api/vendor/order-status'||p==='/api/vendor/categories'){const u=await vu(req,e);if(!u)return json({error:'Unauthorized'},401);const vid=u.vendor_id;
if(p==='/api/vendor/categories'){
 if(req.method!=='GET')return json({error:'Method not allowed'},405);
 await e.DB.prepare("CREATE TABLE IF NOT EXISTS marketplace_categories(id TEXT PRIMARY KEY,name TEXT NOT NULL,slug TEXT UNIQUE NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL)").run().catch(()=>{});
 const categories=(await q(e,'SELECT id,name,slug FROM marketplace_categories ORDER BY name COLLATE NOCASE')).results||[];
 return json({categories});
}
if(p==='/api/vendor/dashboard')return json({vendor:{id:vid,brand_name:u.brand_name,slug:u.slug},metrics:{products:Number((await one(e,'SELECT COUNT(*) n FROM products WHERE vendor_id=?',[vid]))?.n||0),orders:Number((await one(e,'SELECT COUNT(DISTINCT vo.order_id) n FROM vendor_orders vo JOIN orders o ON o.id=vo.order_id WHERE vo.vendor_id=?',[vid]))?.n||0),sales:Number((await one(e,'SELECT COALESCE(SUM(CASE WHEN ' + VO_EARNED + ' THEN vo.subtotal ELSE 0 END),0) n FROM vendor_orders vo JOIN orders o ON o.id=vo.order_id WHERE vo.vendor_id=?',[vid]))?.n||0),earnings:Number((await one(e,'SELECT COALESCE(SUM(CASE WHEN ' + VO_EARNED + ' THEN vo.vendor_earnings ELSE 0 END),0) n FROM vendor_orders vo JOIN orders o ON o.id=vo.order_id WHERE vo.vendor_id=?',[vid]))?.n||0),commission:Number((await one(e,'SELECT COALESCE(SUM(CASE WHEN ' + VO_EARNED + ' THEN vo.commission_amount ELSE 0 END),0) n FROM vendor_orders vo JOIN orders o ON o.id=vo.order_id WHERE vo.vendor_id=?',[vid]))?.n||0),low_stock:Number((await one(e,'SELECT COUNT(*) n FROM products WHERE vendor_id=? AND stock<=5',[vid]))?.n||0)}});
if(p==='/api/vendor/products'){if(req.method==='GET'){
 const listUrl=new URL(req.url),pageValue=Number(listUrl.searchParams.get('page')||1),limitValue=Number(listUrl.searchParams.get('limit')||50);
 const page=Number.isFinite(pageValue)?Math.max(1,Math.floor(pageValue)):1;
 const limit=Number.isFinite(limitValue)?Math.max(10,Math.min(100,Math.floor(limitValue))):50;
 const search=clean(new URL(req.url).searchParams.get('search')||'',120),filter=String(new URL(req.url).searchParams.get('filter')||'all');
 const like='%'+search+'%';
 const filterSql="(?='all' OR (?='published' AND p.published=1) OR (?='hidden' AND p.published=0) OR (?='low' AND COALESCE(p.stock,0)<=5))";
 const where="p.vendor_id=? AND (?='' OR p.name LIKE ? OR COALESCE(p.sku,'') LIKE ? OR COALESCE(p.category,'') LIKE ? OR COALESCE(p.tag,'') LIKE ?) AND "+filterSql;
 const params=[vid,search,like,like,like,like,filter,filter,filter,filter];
 const total=Number((await one(e,'SELECT COUNT(*) n FROM products p WHERE '+where,params))?.n||0);
 const rows=(await q(e,'SELECT p.*,COALESCE(c.name,c2.name) category_name,COALESCE(p.category_id,c2.id) resolved_category_id,v.brand_name vendor_name FROM products p JOIN vendors v ON v.id=p.vendor_id LEFT JOIN marketplace_categories c ON c.id=p.category_id LEFT JOIN marketplace_categories c2 ON lower(trim(c2.name))=lower(trim(p.category)) WHERE '+where+' ORDER BY p.created_at DESC,p.id DESC LIMIT ? OFFSET ?',[...params,limit,(page-1)*limit])).results||[];
 const chunks=(arr,size=80)=>{const out=[];for(let i=0;i<arr.length;i+=size)out.push(arr.slice(i,i+size));return out};
 const productMap=new Map(rows.map(p=>[String(p.id),p]));
 for(const p of rows){p.category_id=p.resolved_category_id||p.category_id||null;delete p.resolved_category_id;p.category=p.category_name||p.category||'';delete p.category_name;p.image_urls=[]}
 for(const ids of chunks(rows.map(p=>String(p.id)))){if(!ids.length)continue;const imgs=(await q(e,'SELECT product_id,image_url FROM vendor_product_images WHERE vendor_id=? AND product_id IN ('+ids.map(()=>'?').join(',')+') ORDER BY product_id,sort_order,id',[vid,...ids])).results||[];for(const x of imgs){const p=productMap.get(String(x.product_id));if(p&&x.image_url)p.image_urls.push(x.image_url)}}
 for(const p of rows){if(!p.image_urls.length&&p.image_url)p.image_urls=[p.image_url];p.image_urls=[...new Set(p.image_urls.map(x=>String(x||'').trim()).filter(Boolean))].slice(0,30)}
 return json({products:rows,page,limit,total,pages:Math.max(1,Math.ceil(total/limit))});
}let b={};try{b=await req.json()}catch{return json({error:'Invalid JSON'},400)}const validate=async(base={})=>{const categoryId=String(b.category_id||base.category_id||'').trim();if(!categoryId)return'Please select a marketplace category.';const category=await one(e,'SELECT id,name FROM marketplace_categories WHERE id=? LIMIT 1',[categoryId]);if(!category)return'Selected category is not available.';const regular=b.price===undefined?Number(base.price||0):Number(b.price);if(!Number.isFinite(regular)||regular<0)return'Valid regular price is required.';const sale=b.sale_price===undefined||b.sale_price===null||b.sale_price===''?null:Number(b.sale_price);if(sale!==null&&(!Number.isFinite(sale)||sale<0))return'Valid sale price is required.';const stock=b.stock===undefined?Number(base.stock||0):Number(b.stock);if(!Number.isFinite(stock)||stock<0)return'Valid stock quantity is required.';const min=Math.max(1,Math.floor(Number(b.min_qty??1))),max=b.max_qty===null||b.max_qty===''?null:Math.max(1,Math.floor(Number(b.max_qty)));if(max!==null&&max<min)return'Maximum quantity cannot be below minimum quantity.';return null};if(req.method==='POST'){const err=await validate();if(err)return json({error:err},400);const id=crypto.randomUUID(),t=now(),regular=Number(b.price),sale=b.sale_price===null||b.sale_price===''?null:Number(b.sale_price),stock=Math.max(0,Math.floor(Number(b.stock||0))),stockMode=String(b.stock_mode||(stock>0?'tracked':'untracked')).toLowerCase()==='tracked'?'tracked':'untracked',min=Math.max(1,Math.floor(Number(b.min_qty??1))),max=b.max_qty===null||b.max_qty===''?null:Math.max(1,Math.floor(Number(b.max_qty)));const statements=[e.DB.prepare('INSERT INTO products(id,name,category,category_id,price,sale_price,old_price,image_url,tag,description,published,vendor_id,stock,stock_mode,sku,low_stock_threshold,min_qty,max_qty,product_type,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,clean(b.name,300),clean(b.category,120)||'General',String(b.category_id||''),regular,sale,b.old_price===''?null:Number(b.old_price??null),clean(b.image_url,2000),clean(b.tag,100),clean(b.description,10000),b.published===false?0:1,vid,stock,stockMode,clean(b.sku,100),Math.max(0,Math.floor(Number(b.low_stock_threshold??5))),min,max,b.product_type==='variable'?'variable':'simple',t,t)];const imageUrls=[...new Set((Array.isArray(b.image_urls)?b.image_urls:[]).map(x=>clean(x,2000)).filter(Boolean))].slice(0,30);for(let i=0;i<imageUrls.length;i++)statements.push(e.DB.prepare('INSERT INTO vendor_product_images(id,product_id,vendor_id,image_url,sort_order,created_at) VALUES(?,?,?,?,?,?)').bind(crypto.randomUUID(),id,vid,imageUrls[i],i,t));await e.DB.batch(statements);return json({ok:true,id,product:await one(e,'SELECT * FROM products WHERE id=?',[id])},201)}if(req.method==='PATCH'){const id=clean(b.id,100),p0=await one(e,'SELECT * FROM products WHERE id=? AND vendor_id=?',[id,vid]);if(!p0)return json({error:'Product not found'},404);const err=await validate(p0);if(err)return json({error:err},400);const f=['name','category','category_id','price','sale_price','old_price','image_url','tag','description','published','stock','stock_mode','sku','low_stock_threshold','min_qty','max_qty','product_type'],ss=[],pp=[];for(const k of f)if(b[k]!==undefined){let v=b[k];if(['price','sale_price','old_price'].includes(k))v=v===null||v===''?null:Number(v);if(['stock','low_stock_threshold'].includes(k))v=Math.max(0,Math.floor(Number(v||0)));if(k==='stock_mode')v=String(v).toLowerCase()==='tracked'?'tracked':'untracked';if(k==='min_qty')v=Math.max(1,Math.floor(Number(v||1)));if(k==='max_qty')v=v===null||v===''?null:Math.max(1,Math.floor(Number(v)));if(k==='published')v=b[k]?1:0;if(k==='product_type')v=v==='variable'?'variable':'simple';if(k==='category'&&!String(v||'').trim())v='General';ss.push(k+'=?');pp.push(v)}if(b.stock!==undefined&&b.stock_mode===undefined){ss.push('stock_mode=?');pp.push(p0.stock_mode==='tracked'||Number(b.stock)>0?'tracked':'untracked')}if(!ss.length)return json({error:'No changes supplied'},400);ss.push('updated_at=?');pp.push(now(),id,vid);const statements=[e.DB.prepare('UPDATE products SET '+ss.join(',')+' WHERE id=? AND vendor_id=?').bind(...pp)];if(Array.isArray(b.image_urls)){const imageUrls=[...new Set(b.image_urls.map(x=>clean(x,2000)).filter(Boolean))].slice(0,30);statements.push(e.DB.prepare('DELETE FROM vendor_product_images WHERE product_id=? AND vendor_id=?').bind(id,vid));for(let i=0;i<imageUrls.length;i++)statements.push(e.DB.prepare('INSERT INTO vendor_product_images(id,product_id,vendor_id,image_url,sort_order,created_at) VALUES(?,?,?,?,?,?)').bind(crypto.randomUUID(),id,vid,imageUrls[i],i,now()))}await e.DB.batch(statements);return json({ok:true,product:await one(e,'SELECT * FROM products WHERE id=?',[id])})}return json({error:'Method not allowed'},405)}
if(p==='/api/vendor/profile'){let b={};if(req.method==='GET')return json({vendor:await one(e,'SELECT * FROM vendors WHERE id=?',[vid])});try{b=await req.json()}catch{return json({error:'Invalid JSON'},400)}const allowed=['slug','business_name','brand_name','email','phone','logo_url','banner_url','description','tagline','accent_color','announcement','social_links','contact_info'];const ss=[],pp=[];for(const k of allowed)if(b[k]!==undefined){ss.push(k+'=?');pp.push(['social_links','contact_info'].includes(k)?JSON.stringify(b[k]||{}):clean(b[k],10000))}if(ss.length){ss.push('updated_at=?');pp.push(now(),vid);await e.DB.prepare('UPDATE vendors SET '+ss.join(',')+' WHERE id=?').bind(...pp).run()}return json({ok:true})}
if(p==='/api/vendor/sections'){if(req.method==='GET')return json({sections:(await q(e,'SELECT * FROM vendor_store_sections WHERE vendor_id=? ORDER BY sort_order',[vid])).results||[]});let b={};try{b=await req.json()}catch{return json({error:'Invalid JSON'},400)};if(req.method==='POST'){const id=crypto.randomUUID(),t=now();await e.DB.prepare('INSERT INTO vendor_store_sections(id,vendor_id,section_type,title,body,sort_order,enabled,data_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id,vid,clean(b.section_type,50),clean(b.title,300),clean(b.body,10000),Number(b.sort_order||0),b.enabled===false?0:1,JSON.stringify(b.data_json||{}),t,t).run();return json({ok:true,id})}if(req.method==='DELETE'){const id=clean(b.id,100);if(!id)return json({error:'Section ID required.'},400);await e.DB.prepare('DELETE FROM vendor_store_sections WHERE id=? AND vendor_id=?').bind(id,vid).run();return json({ok:true})}if(req.method==='PATCH'){const id=clean(b.id,100);await e.DB.prepare('UPDATE vendor_store_sections SET title=?,body=?,sort_order=?,enabled=?,data_json=?,updated_at=? WHERE id=? AND vendor_id=?').bind(clean(b.title,300),clean(b.body,10000),Number(b.sort_order||0),b.enabled?1:0,JSON.stringify(b.data_json||{}),now(),id,vid).run();return json({ok:true})}}
if(p==='/api/vendor/orders'){const orders=(await q(e,`SELECT vo.*,o.order_number,o.public_tracking_id,o.customer_name,o.email,o.phone,o.division,o.district,o.upazila,o.address,o.payment_method,o.subtotal order_subtotal,o.shipping_charge,o.total,o.status order_status,o.created_at order_created_at,v.brand_name FROM vendor_orders vo JOIN orders o ON o.id=vo.order_id JOIN vendors v ON v.id=vo.vendor_id WHERE vo.vendor_id=? ORDER BY vo.created_at DESC`,[vid])).results||[];for(const o of orders){let items=(await q(e,`SELECT voi.*,oi.product_name,oi.image_url,oi.variation_id oi_variation_id,oi.variation_options oi_variation_options,oi.variation_sku oi_variation_sku,p.name product_name_current,p.image_url product_image,p.sku product_sku,COALESCE(NULLIF(voi.variation_sku,''),NULLIF(oi.variation_sku,''),NULLIF(pv.sku,''),NULLIF(p.sku,'')) sku,COALESCE(voi.variation_options,oi.variation_options) options_json,pv.image_url variation_image FROM vendor_order_items voi JOIN order_items oi ON oi.id=voi.order_item_id LEFT JOIN products p ON p.id=voi.product_id LEFT JOIN product_variations pv ON pv.id=COALESCE(voi.variation_id,oi.variation_id) WHERE voi.vendor_order_id=? ORDER BY voi.rowid`,[o.id])).results||[];if(!items.length)items=(await q(e,`SELECT oi.*,p.vendor_id,p.image_url product_image,p.sku product_sku,COALESCE(NULLIF(oi.variation_sku,''),NULLIF(pv.sku,''),NULLIF(p.sku,'')) sku,oi.variation_options options_json,pv.image_url variation_image FROM order_items oi JOIN products p ON p.id=oi.product_id LEFT JOIN product_variations pv ON pv.id=oi.variation_id WHERE oi.order_id=? AND p.vendor_id=? ORDER BY oi.rowid`,[o.order_id,vid])).results||[];for(const i of items){try{i.variation_options=i.options_json?JSON.parse(i.options_json):{}}catch{i.variation_options={}}i.sku=i.sku||'';i.product_details={name:i.product_name_current||i.product_name||'Product',image_url:i.variation_image||i.image_url||i.product_image||null,sku:i.sku||i.product_sku||null};delete i.options_json}o.items=items;o.item_count=items.reduce((n,i)=>n+Number(i.quantity||1),0);o.shipments=(await q(e,'SELECT * FROM shipments WHERE order_id=? AND vendor_id=? ORDER BY created_at DESC',[o.order_id,vid])).results||[]}return json({orders})}
if(p==='/api/vendor/order-status'&&req.method==='PATCH'){let b={};try{b=await req.json()}catch{return json({error:'Invalid JSON'},400)};const allowed=['New','Contacting','Confirmed','Processing','Shipped','Delivered','Cancelled'];if(!allowed.includes(b.status))return json({error:'Invalid status'},400);const o=await one(e,'SELECT * FROM vendor_orders WHERE id=? AND vendor_id=?',[clean(b.vendor_order_id,100),vid]);if(!o)return json({error:'Order not found'},404);await e.DB.prepare('UPDATE vendor_orders SET status=?,updated_at=? WHERE id=?').bind(b.status,now(),o.id).run();await parentStatus(e,o.order_id,b.status,vid);await email(e,(await one(e,'SELECT order_number FROM orders WHERE id=?',[o.order_id]))?.order_number);return json({ok:true})}
if(p==='/api/vendor/shipments'&&(req.method==='POST'||req.method==='PATCH'||req.method==='DELETE')){
await e.DB.prepare('ALTER TABLE shipments ADD COLUMN vendor_order_id TEXT').run().catch(()=>{});
let b={};try{b=await req.json()}catch{b={}};
const voId=clean(b.vendor_order_id||b.vendorOrderId,100);
const o=await one(e,'SELECT vo.*,ord.order_number FROM vendor_orders vo JOIN orders ord ON ord.id=vo.order_id WHERE vo.id=? AND vo.vendor_id=?',[voId,vid]);
if(!o)return json({error:'Vendor order not found'},404);
const t=now();
if(req.method==='POST'){
 if(!clean(b.courier,100)||!clean(b.tracking_id,200))return json({error:'Courier and tracking ID required'},400);
 const st=clean(b.status,40)||'Processing';
 const allowed=['New','Contacting','Confirmed','Processing','Picked Up','Shipped','In Transit','Out for Delivery','Delivered','Failed','Returned','Cancelled'];
 if(!allowed.includes(st))return json({error:'Invalid shipment status'},400);
 const id=crypto.randomUUID();
 await e.DB.prepare('INSERT INTO shipments(id,order_id,vendor_id,vendor_order_id,courier,shipment_tracking_id,tracking_id,tracking_url,status,note,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,o.order_id,vid,o.id,clean(b.courier,100),clean(b.tracking_id,200),clean(b.tracking_id,200),clean(b.tracking_url,1000),st,clean(b.note,1000),t,t).run();
 const items=Array.isArray(b.items)?b.items:[];
 for(const item of items){
   const oi=await one(e,'SELECT oi.id,oi.quantity FROM order_items oi JOIN products p ON p.id=oi.product_id WHERE oi.id=? AND oi.order_id=? AND p.vendor_id=? LIMIT 1',[clean(item.order_item_id,120),o.order_id,vid]);
   if(!oi)continue;
   const qty=Math.max(1,Math.min(Number(oi.quantity||1),Math.floor(Number(item.quantity||oi.quantity||1))));
   await e.DB.prepare('INSERT INTO shipment_items(id,shipment_id,order_item_id,quantity) VALUES(?,?,?,?)').bind(crypto.randomUUID(),id,oi.id,qty).run();
 }
 await e.DB.prepare('UPDATE vendor_orders SET status=?,updated_at=? WHERE id=?').bind(st,t,o.id).run();
 await parentStatus(e,o.order_id,st,vid);
 await e.DB.prepare('UPDATE orders SET tracking_provider=?,tracking_number=?,tracking_url=?,updated_at=? WHERE id=?').bind(clean(b.courier,100),clean(b.tracking_id,200),clean(b.tracking_url,1000),t,o.order_id).run().catch(()=>{});
 await email(e,o.order_number);
 return json({ok:true,shipment_id:id},201);
}
const sid=clean(b.shipment_id||b.id,100);
const sh=await one(e,'SELECT * FROM shipments WHERE id=? AND vendor_id=? AND order_id=? AND vendor_order_id=?',[sid,vid,o.order_id,o.id]);
if(!sh)return json({error:'Shipment not found'},404);
if(req.method==='PATCH'){
 const courier=clean(b.courier??sh.courier,100),tracking=clean(b.tracking_id??sh.tracking_id??sh.shipment_tracking_id,200);
 const st=clean(b.status??sh.status,40);
 const allowed=['New','Contacting','Confirmed','Processing','Picked Up','Shipped','In Transit','Out for Delivery','Delivered','Failed','Returned','Cancelled'];
 if(!courier||!tracking)return json({error:'Courier and tracking ID required'},400);
 if(!allowed.includes(st))return json({error:'Invalid shipment status'},400);
 await e.DB.prepare('UPDATE shipments SET courier=?,shipment_tracking_id=?,tracking_id=?,tracking_url=?,status=?,note=?,updated_at=? WHERE id=? AND vendor_id=?').bind(courier,tracking,tracking,clean(b.tracking_url??sh.tracking_url,1000),st,clean(b.note??sh.note,1000),t,sid,vid).run();
 await e.DB.prepare('UPDATE vendor_orders SET status=?,updated_at=? WHERE id=?').bind(st,t,o.id).run();
 await parentStatus(e,o.order_id,st,vid);
 await e.DB.prepare('UPDATE orders SET tracking_provider=?,tracking_number=?,tracking_url=?,updated_at=? WHERE id=?').bind(courier,tracking,clean(b.tracking_url??sh.tracking_url,1000),t,o.order_id).run().catch(()=>{});
 await email(e,o.order_number);
 return json({ok:true});
}
await e.DB.prepare('DELETE FROM shipment_items WHERE shipment_id=?').bind(sid).run();
await e.DB.prepare('DELETE FROM shipments WHERE id=? AND vendor_id=? AND order_id=?').bind(sid,vid,o.order_id).run();
const remaining=(await q(e,'SELECT * FROM shipments WHERE order_id=? AND vendor_id=? ORDER BY created_at DESC LIMIT 1',[o.order_id,vid])).results||[];
const latest=remaining[0];
if(latest){
 await e.DB.prepare('UPDATE vendor_orders SET status=?,updated_at=? WHERE id=?').bind(latest.status,t,o.id).run();
 await parentStatus(e,o.order_id,latest.status,vid);
 await e.DB.prepare('UPDATE orders SET tracking_provider=?,tracking_number=?,tracking_url=?,updated_at=? WHERE id=?').bind(latest.courier,latest.tracking_id,latest.tracking_url,t,o.order_id).run().catch(()=>{});
}else{
 await e.DB.prepare('UPDATE vendor_orders SET status=?,updated_at=? WHERE id=?').bind('Processing',t,o.id).run();
 await parentStatus(e,o.order_id,'Processing',vid);
 await e.DB.prepare('UPDATE orders SET tracking_provider=NULL,tracking_number=NULL,tracking_url=NULL,updated_at=? WHERE id=?').bind(t,o.order_id).run().catch(()=>{});
}
await email(e,o.order_number);
return json({ok:true,deleted:true});
}}
if(p==='/api/marketplace/brands'){const u=new URL(req.url),all=u.searchParams.get('all')==='1';const a=(await q(e,`SELECT id,slug,business_name,brand_name,logo_url,banner_url,description,tagline,accent_color,featured FROM vendors WHERE status='Active' ${all?'':'AND homepage_visible=1'} ORDER BY featured DESC,brand_name`)).results||[];return json({brands:a})}
if(p==='/api/marketplace/categories'&&req.method==='GET'){
 const u=new URL(req.url),vendor=clean(u.searchParams.get('vendor'),100);
 const where=vendor?" WHERE p.published=1 AND v.status='Active' AND (v.slug=? OR v.id=?)":" WHERE p.published=1 AND v.status='Active'";
 const params=vendor?[vendor,vendor]:[];
 const rows=(await q(e,`SELECT COALESCE(NULLIF(TRIM(p.category),''),'Uncategorized') name,LOWER(REPLACE(REPLACE(TRIM(COALESCE(NULLIF(p.category,''),'Uncategorized')),' ','-'),'&','and')) slug,COUNT(*) product_count
   FROM products p JOIN vendors v ON v.id=p.vendor_id${where}
   GROUP BY COALESCE(NULLIF(TRIM(p.category),''),'Uncategorized') ORDER BY name COLLATE NOCASE`,params)).results||[];
 return json({categories:rows});
}
if(p==='/api/marketplace/products'){
 const u=new URL(req.url),v=clean(u.searchParams.get('vendor'),100),category=clean(u.searchParams.get('category'),120),search=clean(u.searchParams.get('q')||u.searchParams.get('search'),120),rawIds=String(u.searchParams.get('ids')||'').split(',').map(x=>clean(x,120)).filter(Boolean).slice(0,500);
 const MAX_LIMIT=500,askedLimit=Number(u.searchParams.get('limit')),limit=Number.isFinite(askedLimit)&&askedLimit>0?Math.min(MAX_LIMIT,Math.floor(askedLimit)):MAX_LIMIT;
 const askedPage=Number(u.searchParams.get('page')),page=Number.isFinite(askedPage)&&askedPage>0?Math.floor(askedPage):1,rawOffset=u.searchParams.get('offset'),askedOffset=rawOffset===null||rawOffset===''?NaN:Number(rawOffset),offset=Number.isFinite(askedOffset)&&askedOffset>=0?Math.floor(askedOffset):(page-1)*limit;
 let where=" FROM products p JOIN vendors v ON v.id=p.vendor_id WHERE p.published=1 AND v.status='Active'",ps=[];
 if(rawIds.length){where+=' AND p.id IN ('+rawIds.map(()=>'?').join(',')+')';ps.push(...rawIds)}
 else{
   if(v){where+=' AND (v.slug=? OR v.id=?)';ps.push(v,v)}
   if(category){where+=" AND (LOWER(TRIM(COALESCE(p.category,'')))=LOWER(?) OR LOWER(REPLACE(REPLACE(TRIM(COALESCE(p.category,'')),' ','-'),'&','and'))=LOWER(?) )";ps.push(category,category)}
   if(search){
     const tokens=search.toLowerCase().split(/\s+/).filter(Boolean).slice(0,5);
     for(const token of tokens){
       const like='%'+token+'%';
       where+=' AND (LOWER(COALESCE(p.name,\'\')) LIKE ? OR LOWER(COALESCE(p.description,\'\')) LIKE ? OR LOWER(COALESCE(p.category,\'\')) LIKE ? OR LOWER(COALESCE(v.brand_name,v.business_name,v.slug,\'\')) LIKE ?)';
       ps.push(like,like,like,like);
     }
   }
 }
 const select="SELECT p.*,v.brand_name vendor_name,v.slug vendor_slug,v.logo_url vendor_logo,v.accent_color vendor_accent,v.shipping_fee vendor_shipping_fee";
 const total=Number((await q(e,'SELECT COUNT(*) n'+where,ps)).results?.[0]?.n||0);
 const order=search
   ?" ORDER BY CASE WHEN LOWER(COALESCE(p.name,''))=LOWER(?) THEN 0 WHEN LOWER(COALESCE(p.name,'')) LIKE ? THEN 1 WHEN LOWER(COALESCE(v.brand_name,v.business_name,v.slug,'')) LIKE ? THEN 2 ELSE 3 END,p.created_at DESC"
   :" ORDER BY p.created_at DESC";
 const orderParams=search?[search,'%'+search.toLowerCase()+'%','%'+search.toLowerCase()+'%']:[];
 const rows=(await q(e,select+where+order+' LIMIT ? OFFSET ?',[...ps,...orderParams,limit,offset])).results||[];
 const pagination={limit,page,offset,total,pages:Math.max(1,Math.ceil(total/limit)),has_more:offset+rows.length<total,count:rows.length};
 const adminScope=u.searchParams.get('scope')==='admin';
 if(adminScope){if(!await admin(req,e))return json({error:'Unauthorized'},401);return json({products:rows,pagination})}
 const PRIVATE_FIELDS=new Set(['business_koro_product_id','sku','stock','stock_mode','low_stock_threshold','vendor_featured']);
 return json({products:rows.map(row=>{const out={};for(const k of Object.keys(row)){if(!PRIVATE_FIELDS.has(k))out[k]=row[k]}return out}),pagination});
}
if(p==='/api/marketplace/store'){
 const u=new URL(req.url),s=clean(u.searchParams.get('slug'),100),v=await one(e,"SELECT * FROM vendors WHERE slug=? AND status='Active'",[s]);
 if(!v)return json({error:'Store not found'},404);
 const products=(await q(e,'SELECT * FROM products WHERE vendor_id=? AND published=1 ORDER BY created_at DESC',[v.id])).results||[];
 const sections=(await q(e,'SELECT * FROM vendor_store_sections WHERE vendor_id=? AND enabled=1 ORDER BY sort_order',[v.id])).results||[];
 return json({vendor:v,products,sections});
}
if(p==='/api/marketplace/track'){return track(req,e,clean(new URL(req.url).searchParams.get('tracking_id'),120))}
if(p==='/api/marketplace/order'&&req.method==='POST'){return json({error:'Use the existing checkout.'},400)}
return null}
async function parentStatus(e,id,forcedStatus,vendorId){
  const t=now();
  let status=forcedStatus;
  if(status){
    if(vendorId){
      await e.DB.prepare('UPDATE vendor_orders SET status=?,updated_at=? WHERE order_id=? AND vendor_id=?').bind(status,t,id,vendorId).run();
      await e.DB.prepare('UPDATE shipments SET status=?,updated_at=? WHERE order_id=? AND vendor_id=?').bind(status,t,id,vendorId).run().catch(()=>{});
    }else{
      await e.DB.prepare('UPDATE vendor_orders SET status=?,updated_at=? WHERE order_id=?').bind(status,t,id).run();
      await e.DB.prepare('UPDATE shipments SET status=?,updated_at=? WHERE order_id=?').bind(status,t,id).run().catch(()=>{});
    }
  }else{
    const s=(await q(e,'SELECT status FROM vendor_orders WHERE order_id=?',[id])).results?.map(x=>String(x.status||''))||[];
    status='New';
    if(!s.length)status='New';
    else if(s.every(a=>a==='Delivered'))status='Delivered';
    else if(s.every(a=>a==='Cancelled'))status='Cancelled';
    else if(s.every(a=>a==='Shipped'))status='Shipped';
    else if(s.every(a=>a==='Processing'))status='Processing';
    else if(s.every(a=>a==='Confirmed'))status='Confirmed';
    else if(s.every(a=>a==='Contacting'))status='Contacting';
    else if(s.some(a=>a==='Shipped'))status='Shipped';
    else if(s.some(a=>a==='Processing'))status='Processing';
    else if(s.some(a=>a==='Confirmed'))status='Confirmed';
    else if(s.some(a=>a==='Contacting'))status='Contacting';
  }
  const agg=(await q(e,'SELECT COUNT(*) n,COALESCE(SUM(shipping_fee),0) shipping FROM vendor_orders WHERE order_id=?',[id])).results?.[0];
  if(Number(agg?.n||0)>0){
    const o=await one(e,'SELECT subtotal,discount_amount,referral_discount,grabpoints_discount,mystery_discount,rewards_voucher_discount,vendor_coupon_discount FROM orders WHERE id=?',[id]);
    const ship=Math.max(0,Number(agg.shipping||0));
    const total=Math.max(0,Number(o?.subtotal||0)+ship-orderDiscountTotal(o));
    await e.DB.prepare('UPDATE orders SET status=?,shipping_charge=?,total=?,updated_at=? WHERE id=?').bind(status,ship,total,t,id).run();
  }else{
    await e.DB.prepare('UPDATE orders SET status=?,updated_at=? WHERE id=?').bind(status,t,id).run();
  }
  return status;
}
async function track(req,e,id){const o=await one(e,'SELECT * FROM orders WHERE upper(public_tracking_id)=upper(?) OR upper(order_number)=upper(?)',[id,id]);if(!o)return json({error:'Order not found'},404);const vs=(await q(e,'SELECT vo.*,v.brand_name,v.slug,v.logo_url,v.shipping_fee vendor_shipping_fee FROM vendor_orders vo JOIN vendors v ON v.id=vo.vendor_id WHERE vo.order_id=?',[o.id])).results||[];for(const v of vs){v.items=(await q(e,"SELECT voi.*,oi.product_name,oi.image_url,oi.unit_price,oi.quantity,oi.line_total,oi.variation_id,oi.variation_options,oi.variation_sku,p.name product_name_current,p.image_url product_image,p.sku product_sku,pv.image_url variation_image,pv.sku variation_sku FROM vendor_order_items voi JOIN order_items oi ON oi.id=voi.order_item_id LEFT JOIN products p ON p.id=voi.product_id LEFT JOIN product_variations pv ON pv.id=COALESCE(voi.variation_id,oi.variation_id) WHERE voi.vendor_order_id=? ORDER BY oi.rowid",[v.id])).results||[];for(const i of v.items){i.product_id=i.product_id||null;i.product_name=i.product_name_current||i.product_name||'Product';i.image_url=i.variation_image||i.image_url||i.product_image||null;i.sku=i.variation_sku||i.product_sku||null;try{i.variation_options=i.variation_options?JSON.parse(i.variation_options):{}}catch{i.variation_options={}}}v.shipments=(await q(e,'SELECT * FROM shipments WHERE order_id=? AND vendor_id=? ORDER BY created_at',[o.id,v.vendor_id])).results||[]}
  const storedShipping=Number(o.shipping_charge);
  const vendorShipping=vs.reduce((sum,v)=>{
    const fee=Number(v.vendor_shipping_fee);
    return sum+Math.max(0,Number.isFinite(fee)?fee:130);
  },0);
  const resolvedShipping=(Number.isFinite(storedShipping)&&storedShipping>0)?storedShipping:(vendorShipping>0?vendorShipping:0);
  if(resolvedShipping!==storedShipping){
    const subtotal=Number(o.subtotal||0);
    const discounts=orderDiscountTotal(o);
    o.shipping_charge=resolvedShipping;
    o.total=Math.max(0,subtotal+resolvedShipping-discounts);
  }
  const statuses=vs.map(v=>String(v.status||'New'));let canonical=o.status||'New';if(statuses.length){if(statuses.every(s=>s==='Delivered'))canonical='Delivered';else if(statuses.every(s=>s==='Cancelled'))canonical='Cancelled';else if(statuses.every(s=>s==='Shipped'))canonical='Shipped';else if(statuses.every(s=>s==='Processing'))canonical='Processing';else if(statuses.every(s=>s==='Confirmed'))canonical='Confirmed';else if(statuses.every(s=>s==='Contacting'))canonical='Contacting';else if(statuses.some(s=>s==='Shipped'))canonical='Shipped';else if(statuses.some(s=>s==='Processing'))canonical='Processing';else if(statuses.some(s=>s==='Confirmed'))canonical='Confirmed';else if(statuses.some(s=>s==='Contacting'))canonical='Contacting';}return json({order:{...o,order_number:o.order_number,tracking_id:o.public_tracking_id,status:canonical},vendors:vs})}
async function handle(req,e){try{if(req.method==='OPTIONS')return gzPreflight(req,e);const r=await api(req,e);if(r)return gzApplyCors(r,req,e);return legacy.fetch(req,e)}catch(err){console.error('GrabZone vendor marketplace request failed',err);return gzApplyCors(json({error:'Internal server error'},500),req,e)}}
/* Canonical discount for an order total.
   discount_amount is the discount that was actually applied at checkout: the live
   create_public_order insert writes vendor coupon + rewards voucher + mystery box into
   it, and the legacy insert wrote the referral discount into it too. GrabPoints are
   stored separately and are not part of discount_amount.

   Deliberately NO fallback to the individual columns. Legacy rows exist where
   referral_discount was recorded but never applied to the total (GZ-0007: ৳500 + ৳120
   = ৳620 with referral_discount 10 and discount_amount 0), so summing the columns
   there would silently drop a payable total by ৳10 on the next status update.
   Recomputation must be a no-op unless shipping actually changed. */
export function orderDiscountTotal(row){
  return Number(row?.discount_amount||0) + Number(row?.grabpoints_discount||0);
}
export default {fetch:handle};