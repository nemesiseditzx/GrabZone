import googleOAuth from './google-oauth.mjs';
import { gzApplyCors, gzPreflight } from './cors-policy.mjs'
import { gzSecure, gzHttpsRedirect, gzRateLimit } from './gz-security.mjs';
import { bazaarApi } from './bazaar-compat.mjs';
import legacyApiBridge from './legacy-api-bridge.mjs';
import legacyWorker from './worker.mjs';
import app from './admin-vendor-capabilities-wrapper.mjs';
import vendorFinalizer from './vendor-system-finalizer.mjs';
import vendorV2 from './vendor-system-v2.mjs';
import vendorGenerator from './vendor-system-generator.mjs';
import vendorStore from './vendor-store-v2.mjs';
import adminVariations from './marketplace-admin-variations.mjs';
import marketplaceComplete from './vendor-marketplace-complete.mjs';
import surveySystem from './survey-system.mjs';
import customerAccount from './clerk-customer-account.mjs';
const json=(x,s=200,h={})=>new Response(JSON.stringify(x),{status:s,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, must-revalidate',...h}});const now=()=>new Date().toISOString();function cookie(req,n){for(const p of(req.headers.get('Cookie')||'').split(';')){const a=p.trim().split('=');if(a[0]===n)return decodeURIComponent(a.slice(1).join('='))}return ''}async function sha(v){return[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(String(v))))].map(x=>x.toString(16).padStart(2,'0')).join('')}async function one(e,s,p=[]){return(await e.DB.prepare(s).bind(...p).all()).results?.[0]||null}async function admin(req,e){const t=cookie(req,'gz_admin_session');return t?one(e,"SELECT u.id,u.email FROM admin_sessions s JOIN admin_users u ON u.id=s.admin_user_id WHERE s.token_hash=? AND s.expires_at>?",[await sha(t),now()]):null}async function vendor(req,e){const t=cookie(req,'gz_vendor_session');return t?one(e,"SELECT vu.id,vu.vendor_id,vu.email,v.slug,v.brand_name FROM vendor_sessions s JOIN vendor_users vu ON vu.id=s.vendor_user_id JOIN vendors v ON v.id=vu.vendor_id WHERE s.token_hash=? AND s.expires_at>? AND LOWER(COALESCE(vu.status,'active'))='active' AND LOWER(COALESCE(v.status,'active'))='active'",[await sha(t),now()]):null}
const marketplaceSecret=e=>String(e.MARKETPLACE_AUTH_SECRET||e.D1_AUTH_SECRET||e.GRABZONE_ADMIN_PASSWORD||'');async function verifyUploadToken(t,e){try{const parts=String(t||'').split('.');if(parts.length!==2)return null;const sec=marketplaceSecret(e);if(!sec)return null;const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(sec),{name:'HMAC',hash:'SHA-256'},false,['verify']);const sig=Uint8Array.from(atob(parts[1].replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));const ok=await crypto.subtle.verify('HMAC',k,sig,new TextEncoder().encode(parts[0]));if(!ok)return null;const b64=parts[0].replace(/-/g,'+').replace(/_/g,'/');const payload=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64+'='.repeat((4-b64.length%4)%4)),c=>c.charCodeAt(0))));if(payload.scope!=='vendor-upload'||Number(payload.exp||0)<Date.now()/1000)return null;const u=await one(e,"SELECT vu.id,vu.vendor_id,vu.email,v.slug,v.brand_name FROM vendor_sessions s JOIN vendor_users vu ON vu.id=s.vendor_user_id JOIN vendors v ON v.id=vu.vendor_id WHERE vu.id=? AND LOWER(COALESCE(vu.status,'active'))='active' AND LOWER(COALESCE(v.status,'active'))='active' LIMIT 1",[payload.sub]);return u&&String(u.vendor_id)===String(payload.vendor_id)?u:null}catch{return null}}
const publicVariationSchemaSetup = new WeakMap();
async function ensurePublicVariationSchema(e){
 let setup=publicVariationSchemaSetup.get(e.DB);
 if(!setup){
  setup=(async()=>{for(const sql of [
   `CREATE TABLE IF NOT EXISTS product_options(id TEXT PRIMARY KEY,product_id TEXT NOT NULL,name TEXT NOT NULL,sort_order INTEGER DEFAULT 0,created_at TEXT NOT NULL,updated_at TEXT NOT NULL)`,
   `CREATE TABLE IF NOT EXISTS option_values(id TEXT PRIMARY KEY,option_id TEXT NOT NULL,value TEXT NOT NULL,sort_order INTEGER DEFAULT 0,created_at TEXT NOT NULL,updated_at TEXT NOT NULL)`,
   `CREATE TABLE IF NOT EXISTS product_variations(id TEXT PRIMARY KEY,product_id TEXT NOT NULL,options TEXT,sku TEXT,regular_price REAL NOT NULL DEFAULT 0,sale_price REAL,old_price REAL,stock INTEGER NOT NULL DEFAULT 0,stock_mode TEXT NOT NULL DEFAULT 'untracked',low_stock_threshold INTEGER NOT NULL DEFAULT 0,image_url TEXT,status TEXT NOT NULL DEFAULT 'Available',min_qty INTEGER NOT NULL DEFAULT 1,max_qty INTEGER,options_key TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL)`,
   `CREATE TABLE IF NOT EXISTS variation_options(variation_id TEXT NOT NULL,option_id TEXT NOT NULL,option_value_id TEXT NOT NULL,PRIMARY KEY(variation_id,option_id))`,
   `CREATE TABLE IF NOT EXISTS variation_images(id TEXT PRIMARY KEY,variation_id TEXT NOT NULL,image_url TEXT NOT NULL,sort_order INTEGER DEFAULT 0,created_at TEXT NOT NULL)`,
   `CREATE TABLE IF NOT EXISTS product_images(id TEXT PRIMARY KEY,product_id TEXT NOT NULL,image_url TEXT NOT NULL,sort_order INTEGER NOT NULL DEFAULT 0,is_main INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL)`,
   `CREATE TABLE IF NOT EXISTS vendor_product_images(id TEXT PRIMARY KEY,product_id TEXT NOT NULL,vendor_id TEXT NOT NULL,image_url TEXT NOT NULL,sort_order INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL)`
  ])await e.DB.prepare(sql).run()})().catch(err=>{publicVariationSchemaSetup.delete(e.DB);throw err});
  publicVariationSchemaSetup.set(e.DB,setup);
 }
 return setup;
}
async function publicVariations(req,e){
 const u=new URL(req.url);
 if(u.pathname!=='/api/marketplace/variations'||req.method!=='GET')return null;
 const pid=String(u.searchParams.get('product_id')||'').trim();
 if(!pid)return json({error:'product_id is required.'},400);
 try{
  // Cached per D1 binding to avoid repeated DDL on every product detail request.\n  await ensurePublicVariationSchema(e);\n
  const product=await one(e,'SELECT * FROM products WHERE id=? LIMIT 1',[pid]);
  if(!product)return json({error:'Product not found.'},404);
  if(Number(product.published??1)!==1)return json({error:'Product not found.'},404);
  try {
   await e.DB.prepare('CREATE TABLE IF NOT EXISTS product_images(id TEXT PRIMARY KEY,product_id TEXT NOT NULL,image_url TEXT NOT NULL,sort_order INTEGER NOT NULL DEFAULT 0,is_main INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL)').run().catch(()=>{});
   const imageRows=(await e.DB.prepare('SELECT image_url FROM product_images WHERE product_id=? ORDER BY sort_order,id').bind(pid).all()).results||[];
   await e.DB.prepare('CREATE TABLE IF NOT EXISTS vendor_product_images(id TEXT PRIMARY KEY,product_id TEXT NOT NULL,vendor_id TEXT NOT NULL,image_url TEXT NOT NULL,sort_order INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL)').run().catch(()=>{});
   const vendorImageRows=(await e.DB.prepare('SELECT image_url FROM vendor_product_images WHERE product_id=? ORDER BY sort_order,id').bind(pid).all()).results||[];
   const dbUrls=[...imageRows,...vendorImageRows].map(x=>String(x.image_url||'').trim()).filter(Boolean);
   let storedUrls=[];
   const rawStored=product.image_urls;
   if(Array.isArray(rawStored)) storedUrls=rawStored.map(x=>String(x||'').trim()).filter(Boolean);
   else if(typeof rawStored==='string'){try{const parsed=JSON.parse(rawStored);if(Array.isArray(parsed))storedUrls=parsed.map(x=>String(x||'').trim()).filter(Boolean)}catch{}}
   const all=[...dbUrls,...storedUrls,String(product.image_url||'').trim()].filter(Boolean);
   product.image_urls=[...new Set(all)].slice(0,10);
  } catch {
   product.image_urls=String(product.image_url||'').trim()?[String(product.image_url).trim()]:[];
  }

  const options=(await e.DB.prepare('SELECT * FROM product_options WHERE product_id=?').bind(pid).all()).results||[];
  options.sort((a,b)=>Number(a.sort_order||0)-Number(b.sort_order||0)||String(a.id||'').localeCompare(String(b.id||'')));
  const optionIds=options.map(o=>o.id).filter(Boolean),valuesByOption=new Map();
  for(let offset=0;offset<optionIds.length;offset+=80){
   const ids=optionIds.slice(offset,offset+80),marks=ids.map(()=>'?').join(',');
   const values=(await e.DB.prepare('SELECT * FROM option_values WHERE option_id IN ('+marks+') ORDER BY sort_order,id').bind(...ids).all()).results||[];
   for(const value of values){const list=valuesByOption.get(value.option_id)||[];list.push(value);valuesByOption.set(value.option_id,list)}
  }
  for(const o of options)o.values=valuesByOption.get(o.id)||[];

  const rawVariations=(await e.DB.prepare('SELECT * FROM product_variations WHERE product_id=?').bind(pid).all()).results||[];
  const activeVariations=rawVariations.filter(v=>String(v.status||'Available').toLowerCase()!=='disabled');
  const variationIds=activeVariations.map(v=>v.id).filter(Boolean);
  let normalizedRows=[],imageRows=[];
  for(let offset=0;offset<variationIds.length;offset+=80){
   const ids=variationIds.slice(offset,offset+80),marks=ids.map(()=>'?').join(',');
   try{
    normalizedRows.push(...((await e.DB.prepare('SELECT vo.variation_id,vo.option_id,vo.option_value_id,po.name,ov.value FROM variation_options vo LEFT JOIN product_options po ON po.id=vo.option_id LEFT JOIN option_values ov ON ov.id=vo.option_value_id WHERE vo.variation_id IN ('+marks+')').bind(...ids).all()).results||[]));
   }catch{}
   try{
    imageRows.push(...((await e.DB.prepare('SELECT variation_id,image_url FROM variation_images WHERE variation_id IN ('+marks+') ORDER BY sort_order,id').bind(...ids).all()).results||[]));
   }catch{}
  }
  const optionsByVariation=new Map(),imagesByVariation=new Map();
  for(const row of normalizedRows){if(!row.name||!row.value)continue;const obj=optionsByVariation.get(row.variation_id)||{};obj[row.name]=row.value;optionsByVariation.set(row.variation_id,obj)}
  for(const row of imageRows){if(!row.image_url)continue;const list=imagesByVariation.get(row.variation_id)||[];list.push(row.image_url);imagesByVariation.set(row.variation_id,list)}
  const variations=[];
  for(const v of activeVariations){
   v.status=v.status||'Available';
   const legacyOptions=v.options;
   v.options=optionsByVariation.get(v.id)||{};

   // Legacy source: JSON options stored directly on the variation.
   if(!Object.keys(v.options).length&&legacyOptions){
    try{
     const parsed=typeof legacyOptions==='string'?JSON.parse(legacyOptions):legacyOptions;
     if(parsed&&typeof parsed==='object')for(const [k,val] of Object.entries(parsed))if(String(k).trim()&&String(val).trim())v.options[String(k).trim()]=String(val).trim();
    }catch{}
   }

   // Last source: the generated options_key.
   if(!Object.keys(v.options).length&&v.options_key){
    for(const pair of String(v.options_key).split('|')){
     const n=pair.indexOf('=');
     if(n>0)v.options[pair.slice(0,n)]=pair.slice(n+1);
    }
   }

   v.images=imagesByVariation.get(v.id)||[];
   if(!v.image_url&&v.images[0])v.image_url=v.images[0];
   variations.push(v);
  }

  return json({product,enabled:options.length>0||variations.length>0,options,variations});
 }catch(err){
  console.error('Public marketplace variations failed',err);
  return json({error:'Variations could not be loaded.',detail:String(err?.message||err)},500);
 }
}
const shippingSettingSetup = new WeakMap();
async function shippingSettings(req,e){
 const p=new URL(req.url).pathname;
 if(p!=='/api/marketplace/shipping-settings')return null;
 let setup=shippingSettingSetup.get(e.DB);
 if(!setup){
  setup=(async()=>{
   await e.DB.prepare("ALTER TABLE site_settings ADD COLUMN global_shipping_fee REAL NOT NULL DEFAULT 130").run().catch(()=>{});
   await e.DB.prepare("INSERT OR IGNORE INTO site_settings(id,global_shipping_fee) VALUES(1,130)").run();
  })().catch(err=>{shippingSettingSetup.delete(e.DB);throw err});
  shippingSettingSetup.set(e.DB,setup);
 }
 try{await setup}catch(err){console.error('Shipping settings schema initialization failed',err);return json({error:'Shipping settings could not be initialized.'},500)}
 if(req.method==='GET'){
  const row=(await e.DB.prepare("SELECT global_shipping_fee FROM site_settings WHERE id=1 LIMIT 1").all()).results?.[0];
  const fee=Number(row?.global_shipping_fee);
  return json({ok:true,global_shipping_fee:Number.isFinite(fee)&&fee>=0?fee:130});
 }
 if(req.method!=='PATCH')return json({error:'Method not allowed.'},405);
 if(!await admin(req,e))return json({error:'Unauthorized'},401);
 const b=await req.json().catch(()=>({})),fee=Number(b.global_shipping_fee);
 if(!Number.isFinite(fee)||fee<0||fee>100000)return json({error:'Enter a valid shipping fee.'},400);
 await e.DB.prepare("UPDATE site_settings SET global_shipping_fee=?,updated_at=? WHERE id=1").bind(fee,now()).run();
 return json({ok:true,global_shipping_fee:fee});
}
async function upload(req,e){if(new URL(req.url).pathname!=='/api/vendor/upload'||req.method!=='POST')return null;const f=await req.formData().catch(()=>null),file=f?.get('file');if(!(file instanceof File))return json({error:'Image file is required.'},400);const a=await admin(req,e);let u=a?null:await vendor(req,e);if(!a&&!u){const bearer=(req.headers.get('Authorization')||'').replace(/^Bearer\s+/i,'').trim();u=await verifyUploadToken(bearer,e)}if(!a&&!u)return json({error:'Vendor not found or unauthorized.'},401);const vendorId=a?String(f.get('vendor_id')||''):u.vendor_id;if(!vendorId)return json({error:'Vendor not found or unauthorized.'},401);const v=await one(e,'SELECT id FROM vendors WHERE id=? OR slug=?',[vendorId,vendorId]);if(!v)return json({error:'Vendor not found.'},404);const types={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','image/avif':'avif'},type=String(file.type||'').toLowerCase();if(!types[type])return json({error:'Only JPG, PNG, WEBP, GIF or AVIF images are allowed.'},415);if(file.size>10*1024*1024)return json({error:'Maximum image size is 10 MB.'},413);if(!e.ASSETS_BUCKET)return json({error:'R2 image storage is not configured.'},500);const kind=String(f.get('kind')||'image').replace(/[^a-z0-9_-]/gi,'').toLowerCase()||'image',key=`vendors/${v.id}/${kind}-${crypto.randomUUID()}.${types[type]}`;await e.ASSETS_BUCKET.put(key,file.stream(),{httpMetadata:{contentType:type,cacheControl:'public,max-age=31536000,immutable'},customMetadata:{vendor_id:v.id,uploaded_by:a?'admin':'vendor'}});return json({ok:true,url:'/api/vendor/media/'+encodeURIComponent(key),key})}async function marketplaceMedia(req,e){const pre='/api/marketplace/media/',p=new URL(req.url).pathname;if(!p.startsWith(pre)||req.method!=='GET')return null;const key=decodeURIComponent(p.slice(pre.length));if(!key||key.includes('..'))return new Response('Not found',{status:404});const o=await e.ASSETS_BUCKET?.get(key);if(!o)return new Response('Not found',{status:404});const h=new Headers();o.writeHttpMetadata(h);h.set('Cache-Control','public,max-age=31536000,immutable');return new Response(o.body,{headers:h})}
async function media(req,e){const pre='/api/vendor/media/',p=new URL(req.url).pathname;if(!p.startsWith(pre)||req.method!=='GET')return null;const key=decodeURIComponent(p.slice(pre.length));if(!key.startsWith('vendors/')||key.includes('..'))return new Response('Not found',{status:404});const o=await e.ASSETS_BUCKET?.get(key);if(!o)return new Response('Not found',{status:404});const h=new Headers();o.writeHttpMetadata(h);h.set('Cache-Control','public,max-age=31536000,immutable');return new Response(o.body,{headers:h})}
const UPLOAD_UI=`<script data-gz-upload-ui>(()=>{if(window.__gzUploadUI)return;window.__gzUploadUI=1;const q=s=>document.querySelector(s);function toast(message){let root=document.getElementById('gzUploadToastRoot');if(!root){root=document.createElement('div');root.id='gzUploadToastRoot';root.setAttribute('aria-live','polite');root.style.cssText='position:fixed;right:18px;top:18px;z-index:100001;display:grid;gap:8px;width:min(380px,calc(100vw - 36px));pointer-events:none';document.body.appendChild(root)}const item=document.createElement('div');item.setAttribute('role','alert');item.textContent=String(message||'Upload failed.');item.style.cssText='padding:13px 15px;border-radius:12px;background:#991b1b;color:#fff;box-shadow:0 12px 30px rgba(0,0,0,.18);font:600 13px/1.45 system-ui,sans-serif;pointer-events:auto';root.appendChild(item);window.setTimeout(()=>item.remove(),4500)}async function upload(input,kind,vendor){const f=input.files?.[0];if(!f)return '';const fd=new FormData();fd.append('file',f);fd.append('kind',kind);if(vendor)fd.append('vendor_id',vendor);const r=await fetch('/api/vendor/upload',{method:'POST',credentials:'include',body:fd});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||'Upload failed');return d.url}function add(field,label,kind,vendor){if(!field||field.parentElement.querySelector('[data-gz-pick="'+kind+'"]'))return null;const w=document.createElement('div');w.setAttribute('data-gz-pick',kind);w.style='margin-top:8px';w.innerHTML='<label style="display:block;font-size:11px;font-weight:800;color:#666;margin-bottom:5px">'+label+' from PC</label><input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" style="width:100%;padding:8px;border:1px solid #ddd;border-radius:10px;background:#fff">';field.parentElement.appendChild(w);return w.querySelector('input')}async function setup(){const path=location.pathname,v=new URLSearchParams(location.search).get('vendor')||'';if(path.includes('marketplace-vendor-control-v2')){const l=q('#logoUrl'),b=q('#bannerUrl'),p=q('#productImage');if(l&&p){const li=add(l,'Logo','vendor-logo',v),bi=add(b,'Banner','vendor-banner',v),pi=add(p,'Product image','product-image',v);const pf=q('#profileForm'),pr=q('#productForm');if(pf&&!pf.__gz){pf.__gz=1;const old=pf.onsubmit;pf.onsubmit=async e=>{e.preventDefault();try{if(li?.files?.length)l.value=await upload(li,'vendor-logo',v);if(bi?.files?.length)b.value=await upload(bi,'vendor-banner',v);if(typeof old==='function')return old.call(pf,e)}catch(x){toast(x.message)}}}if(pr&&!pr.__gz){pr.__gz=1;const old=pr.onsubmit;pr.onsubmit=async e=>{e.preventDefault();try{if(pi?.files?.length)p.value=await upload(pi,'product-image',v);if(typeof old==='function')return old.call(pr,e)}catch(x){toast(x.message)}}}}}else if(path==='/vendor-dashboard.html'){const l=q('#v_logo_url'),b=q('#v_banner_url'),p=q('#p_image_url');if(l&&p){const li=add(l,'Logo','vendor-logo',''),bi=add(b,'Banner','vendor-banner',''),pi=add(p,'Product image','product-image',''),pf=q('#profileForm'),pr=q('#productForm');if(pf&&!pf.__gz){pf.__gz=1;const old=pf.onsubmit;pf.onsubmit=async e=>{e.preventDefault();try{if(li?.files?.length)l.value=await upload(li,'vendor-logo','');if(bi?.files?.length)b.value=await upload(bi,'vendor-banner','');if(typeof old==='function')return old.call(pf,e)}catch(x){toast(x.message)}}}if(pr&&!pr.__gz){pr.__gz=1;const old=pr.onsubmit;pr.onsubmit=async e=>{e.preventDefault();try{if(pi?.files?.length)p.value=await upload(pi,'product-image','');if(typeof old==='function')return old.call(pr,e)}catch(x){toast(x.message)}}}}}else if(path==='/vendor-admin.html'){const l=q('#logo_url'),b=q('#banner_url'),f=q('#form');if(l&&b&&f&&!f.__gz){f.__gz=1;const li=add(l,'Logo','vendor-logo',''),bi=add(b,'Banner','vendor-banner',''),old=f.onsubmit;f.onsubmit=async e=>{e.preventDefault();try{if(li?.files?.length)l.value=await upload(li,'vendor-logo','');if(bi?.files?.length)b.value=await upload(bi,'vendor-banner','');if(typeof old==='function')return old.call(f,e)}catch(x){toast(x.message)}}}}}let n=0;const t=setInterval(()=>{setup();if(++n>80)clearInterval(t)},150)})();</script>`;
const V2UI='<link rel="stylesheet" href="/vendor-system-v2.css?v=20260916-v5"><link rel="stylesheet" href="/vendor-system-dashboard.css?v=20260916-v5"><script defer src="/vendor-system-v2-ui.js?v=20260920-v26" data-grabzone-vendor-v2-ui></script><script defer src="/vendor-system-dashboard-ui.js?v=20260916-v4" data-grabzone-vendor-dashboard-ui></script><script defer src="/vendor-system-final-ui.js?v=20260916-v3" data-grabzone-vendor-final-ui></script><script defer src="/vendor-cart-variation-fix.js?v=20260916-v3" data-grabzone-cart-variation-fix></script><script defer src="/vendor-checkout-variation-bridge.js?v=20260916-v3" data-grabzone-checkout-variation-bridge></script>';
const ADMIN_VAR_UI='<link rel="stylesheet" href="/grabzone-dialogs.css?v=20261210-d3"><script src="/grabzone-dialogs.js?v=20261210-d3"></script><script src="/marketplace-admin-variations-ui.js?v=20261210-gzd1" data-grabzone-admin-variations-ui></script>';
const CHECKOUT_CLERK='<script defer src="/clerk-checkout-bridge.js?v=20261202-clerk1" data-grabzone-clerk-checkout></script>',ACCOUNT_LINK='<script defer src="/grabzone-customer-account-link.js?v=20261210-neutral2" data-grabzone-customer-account-link></script>',LOADER='<script src="/grabzone-global-loader.js?v=20260916-notice11" data-grabzone-global-loader></script>',CART='<script src="/grabzone-cart-quantity-bridge.js" data-grabzone-cart-bridge></script>',MKT='<script defer src="/marketplace-reference-ui.js?v=20260911-final3" data-grabzone-marketplace-reference-ui></script>',HOME='<link rel="stylesheet" href="/marketplace-home-brand-premium.css?v=20261001-store-grid"><script src="/grabzone-home-reference-marketplace.js?v=20261210-bannerfix1" data-grabzone-home-reference-marketplace></script><script src="/grabzone-home-layout-finalizer.js?v=20261001-layout"></script>',RESP='<link rel="stylesheet" href="/grabzone-site-responsive.css?v=20260912-final2" data-grabzone-final-visual-fix>',CUSTOMER_UI='<link rel="stylesheet" href="/grabzone-customer-ui-final.css?v=20261001-ui-final">',STORE_UI='<link rel="stylesheet" href="/grabzone-store-final-ui.css?v=20261001-store-final">';
async function inject(r,req){if(!r.ok)return r;const type=r.headers.get('content-type')||'';if(!type.includes('text/html'))return r;let b=await r.text();const p=new URL(req.url).pathname,s=[];b=b.replace(/<link[^>]+rel=["'][^"']*(?:icon|apple-touch-icon)[^"']*["'][^>]*>/gi,'');const BRAND_FAVICON='<link rel="icon" type="image/png" href="/favicon.png"><link rel="shortcut icon" type="image/png" href="/favicon.png"><link rel="apple-touch-icon" href="/favicon.png">';if(!b.includes('data-grabzone-global-loader'))s.push(LOADER);if(!/^\/(?:admin|vendor-admin|marketplace-admin-orders|marketplace-vendor-control-v2|vendor-dashboard)(?:\.html)?$/i.test(p)&&!p.startsWith('/api/'))s.push(ACCOUNT_LINK);if(p==='/checkout.html'&&!b.includes('data-grabzone-cart-bridge'))s.push(CART);if(p==='/checkout.html'&&!b.includes('data-grabzone-clerk-checkout'))s.push(CHECKOUT_CLERK);if((p==='/marketplace'||p==='/marketplace.html')&&!b.includes('data-grabzone-marketplace-reference-ui'))s.push(MKT);if(p==='/'||p==='/index.html')s.push(HOME);if(/^\/(admin|vendor-admin|marketplace-admin-orders|marketplace-vendor-control-v2|vendor-dashboard)(?:\.html)?$/i.test(p))s.push(UPLOAD_UI);if(/^\/(vendor-admin|marketplace-vendor-control-v2|product|checkout)(?:\.html)?$/i.test(p))s.push(V2UI);if(p==='/marketplace-vendor-control-v2'||p==='/marketplace-vendor-control-v2.html')s.push(ADMIN_VAR_UI);else{if(!/^\/product(?:\.html)?$/i.test(p))s.push(RESP);s.push(CUSTOMER_UI);if(p==='/marketplace-store'||p==='/marketplace-store.html')s.push(STORE_UI);}const injected=BRAND_FAVICON+'\n'+s.join('\n');const out=/<head[^>]*>/i.test(b)?b.replace(/<head[^>]*>/i,m=>m+'\n'+injected):injected+b;const h=new Headers(r.headers);h.set('Content-Type','text/html; charset=utf-8');h.set('Cache-Control','no-store,must-revalidate');h.delete('Content-Length');return new Response(out,{status:r.status,statusText:r.statusText,headers:h})}
async function gzRoute(req,env,ctx){try{const url=new URL(req.url),p=url.pathname;if(req.method==='OPTIONS')return gzPreflight(req,env);if((p==='/grabpoints'||p==='/grabpoints/'||p==='/grabpoints.html')&&(req.method==='GET'||req.method==='HEAD')){const target=new URL('/account',req.url);for(const[k,v]of url.searchParams)if(k!=='tab')target.searchParams.set(k,v);target.searchParams.set('tab','grabpoints');return new Response(null,{status:302,headers:{Location:target.toString(),'Cache-Control':'no-store'}})}
/*
  Never serve backend source, config or migration files as static assets.
  Defence in depth on top of .assetsignore, which keeps them out of the asset
  upload in the first place. No page loads these paths at runtime.
*/
if(req.method==='GET'||req.method==='HEAD'){
  if(/\.(?:mjs|jsonc|sql|md|log|toml)$/i.test(p)||/^\/\.git(?:\/|$)/i.test(p)||/^\/\.github(?:\/|$)/i.test(p)||/^\/\.wrangler(?:\/|$)/i.test(p)||/^\/(?:\.assetsignore|\.env(?:\.[^/]*)?|package(?:-lock)?\.json|vercel\.json|wrangler[^/]*\.jsonc)$/i.test(p)){
    return new Response('Not found',{status:404,headers:{'Content-Type':'text/plain; charset=utf-8'}});
  }
}
const finish=async x=>inject(x,req);
// Let the Cloudflare Assets binding resolve the root URL itself. Fetching
// "/index.html" explicitly can trigger the asset index canonical redirect
// back to "/", creating ERR_TOO_MANY_REDIRECTS. Internal ASSETS.fetch bypasses
// Worker routing, so use the original URL and keep homepage injection.
if((p==='/'||p==='/index.html')&&(req.method==='GET'||req.method==='HEAD')){
 if(!env.ASSETS)return json({error:'Static assets binding is not configured.'},500);
 try{return finish(await env.ASSETS.fetch(new Request(req.url,req)))}
 catch(err){console.error('Homepage asset fetch failed',err);return json({error:'Homepage asset could not be loaded.'},500)}
}
// /account is served directly by Cloudflare Assets from account.html.
 // Do not redirect it to /customer-account: that path is not the shared buyer dashboard.
if(p.startsWith('/api/customer/account/')){if(p!=='/api/customer/account/config'){const schemaReq=new Request(new URL('/api/d1',req.url).toString(),{method:'GET',headers:{Accept:'application/json'}});const schemaRes=await legacyWorker.fetch(schemaReq,env,ctx);if(!schemaRes.ok)return finish(schemaRes)}return finish(await customerAccount.fetch(req,env));}
const cleanSurveyPath=async()=>{
 const m=/^\/feedback-surveys\/([^/]+)\/?$/i.exec(p);
 if(!m||(req.method!=='GET'&&req.method!=='HEAD'))return null;
 const target=new URL('/feedback-surveys.html',req.url);
 const asset=await env.ASSETS.fetch(new Request(target.toString(),req));
 return inject(asset,req);
};
const cleanSurvey=await cleanSurveyPath();if(cleanSurvey)return cleanSurvey;
if(p.startsWith('/api/surveys')||p.startsWith('/api/admin/surveys'))return finish(await surveySystem.fetch(req,env));
const cleanStorePath=async()=>{
  const m=/^\/store\/([^/]+)\/?$/i.exec(new URL(req.url).pathname);
  if(!m||(req.method!=='GET'&&req.method!=='HEAD'))return null;
  const slug=decodeURIComponent(m[1]);
  const target=new URL('/marketplace-store.html',req.url);target.searchParams.set('slug',slug);
  const rr=new Request(target.toString(),req);
  const asset=await env.ASSETS.fetch(rr);
  return inject(asset,rr);
};
const cleanStore=await cleanStorePath();if(cleanStore)return cleanStore;
// Serve the product detail document directly from Cloudflare Assets.
 // This HTML page is static; its client-side API calls still use the Worker.
if((req.method==='GET'||req.method==='HEAD')&&p==='/product.html'){
  if(!env.ASSETS)return json({error:'Static assets binding is not configured.'},503);
  try{return finish(await env.ASSETS.fetch(new Request(req.url,req)))}
  catch(assetError){
    console.error('Product detail asset fetch failed',assetError);
    return json({error:'Product page is temporarily unavailable.'},503);
  }
}
// Public, read-only checkout humor settings. Admin saves this JSON in a
// managed custom_css marker; only approved text fields are exposed to customers.
if(p==='/api/marketplace/fun-config'&&req.method==='GET'){
 const defaults={enabled:true,title:'অর্ডার দিচ্ছি, কথা দিচ্ছি! 😎',body:'আমি অর্ডারটি নিতে চাই। আমার ঠিকানা ও ফোন নম্বর সঠিক। COD হলে পণ্য হাতে পেয়ে টাকা পরিশোধ করব। ভুল অর্ডার দিয়ে ডেলিভারি ভাইকে ঘোরাব না! 😄',helper:'Order দেওয়ার আগে ঠিকানা ও ফোন নম্বর আরেকবার মিলিয়ে নিন—ভুল হলে parcel-ও confused হয়ে যায়! 😅',paymentLine:'পণ্য নেব, টাকা দেব—ডেলিভারি ভাইকে হাসিমুখে বিদায় দেব! 💸',success:'অর্ডার কনফার্ম! 🎉 এবার ফোনটা কাছে রাখুন—আপনার parcel আসছে! 📦'};
 try{
  const row=(await env.DB.prepare('SELECT custom_css FROM site_settings WHERE id=1 LIMIT 1').all()).results?.[0]||{};
  const marker=String(row.custom_css||'').match(/\/\*\s*GZ_CHECKOUT_HUMOR_CONFIG\s+([\s\S]*?)\*\//);
  let saved={};try{if(marker)saved=JSON.parse(marker[1].trim())}catch{}
  const config={
   enabled:saved.enabled!==false,
   title:String(saved.title||defaults.title).slice(0,120),
   body:String(saved.body||defaults.body).slice(0,500),
   helper:String(saved.helper||defaults.helper).slice(0,240),
   paymentLine:String(saved.paymentLine||defaults.paymentLine).slice(0,180),
   success:String(saved.success||defaults.success).slice(0,180)
  };
  return json({config});
 }catch(error){
  console.error('Checkout humor settings read failed',error);
  return json({config:defaults},200);
 }
}
const go=await googleOAuth(req,env);if(go)return finish(go);let legacy=null;
if(!(p==='/api/d1'&&req.method==='POST')){
  legacy=await legacyApiBridge(req,env,ctx,(r)=>null);
  if(legacy)return finish(legacy);
}else{
  const probe=await req.clone().json().catch(()=>null);
  if(probe?.fn!=='create_public_order'){
    legacy=await legacyApiBridge(req,env,ctx,(r)=>null);
    if(legacy)return finish(legacy);
  }
}if(p==='/api/marketplace/notices'&&req.method==='GET'){const [rows,settings]=await Promise.all([env.DB.prepare('SELECT id,title,message,active,sort_order,created_at FROM notices WHERE active=1 ORDER BY sort_order ASC,created_at ASC').all(),env.DB.prepare('SELECT show_notice FROM site_settings WHERE id=1 LIMIT 1').all()]);const show=Number(settings.results?.[0]?.show_notice??1)!==0;return json({show_notice:show,notices:show?(rows.results||[]):[]})}if(p==='/api/marketplace/brands'&&req.method==='GET'){const rows=(await env.DB.prepare("SELECT id,slug,brand_name,business_name,logo_url,banner_url,description,featured FROM vendors WHERE LOWER(COALESCE(status,'Active'))='active' AND COALESCE(homepage_visible,1)=1 ORDER BY featured DESC,COALESCE(brand_name,business_name,slug) COLLATE NOCASE").all()).results||[];return json({brands:rows.map(v=>({...v,brand_name:v.brand_name||v.business_name||v.slug}))})}const pv=await publicVariations(req,env);if(pv)return finish(pv);const ss=await shippingSettings(req,env);if(ss)return finish(ss);const mm=await media(req,env);if(mm)return finish(mm);const mktm=await marketplaceMedia(req,env);if(mktm)return finish(mktm);const up=await upload(req,env);if(up)return finish(up);const probeOrderEarly=req.method==='POST'&&new URL(req.url).pathname==='/api/d1'?await req.clone().json().catch(()=>null):null;const pathEarly=new URL(req.url).pathname;const adminVariationRoute=pathEarly==='/api/marketplace/admin/variations'||pathEarly.startsWith('/api/marketplace/admin/variations/');if(adminVariationRoute){const avEarly=await adminVariations.fetch(req,env,ctx,(r)=>vendorFinalizer.fetch(r,env,ctx,(x)=>vendorGenerator.fetch(x,env,ctx,(y)=>vendorV2.fetch(y,env,ctx,(z)=>legacyWorker.fetch(z,env,ctx)))));if(avEarly)return finish(avEarly)}const directVariation=/^\/api\/vendor\/variations(?:\/[^/]+)?$/.test(pathEarly)||/^\/api\/vendor\/variation(?:\/[^/]+)?$/.test(pathEarly)||/^\/api\/vendor\/variation_[^/]+$/.test(pathEarly);if(directVariation)return vendorV2.fetch(req,env,ctx,(x)=>legacyWorker.fetch(x,env,ctx));/* Vendor routes that only exist in vendor-system-v2 must be dispatched before marketplaceComplete: that module never returns null for an unmatched path, it delegates straight to the legacy worker, so any v2-only route behind it answers 404. Keep this list to routes v2 alone defines. */if(/^\/api\/vendor\/sales$/.test(pathEarly)||/^\/api\/vendor\/admin\/payouts$/.test(pathEarly)||/^\/api\/vendor\/coupons(?:\/validate)?$/.test(pathEarly))return vendorV2.fetch(req,env,ctx,(x)=>legacyWorker.fetch(x,env,ctx));const marketplace=probeOrderEarly?.fn==='create_public_order'?null:await marketplaceComplete.fetch(req,env,ctx);if(marketplace)return finish(marketplace);const terminal=(r)=>legacyWorker.fetch(r,env,ctx);const probeOrder=req.method==='POST'&&new URL(req.url).pathname==='/api/d1'?await req.clone().json().catch(()=>null):null;if(probeOrder?.fn==='create_public_order'){return vendorFinalizer.fetch(req,env,ctx,(r)=>vendorGenerator.fetch(r,env,ctx,(x)=>vendorV2.fetch(x,env,ctx,(y)=>legacyWorker.fetch(y,env,ctx))))}const av=await adminVariations.fetch(req,env,ctx,(r)=>vendorFinalizer.fetch(r,env,ctx,(x)=>vendorGenerator.fetch(x,env,ctx,(y)=>vendorV2.fetch(y,env,ctx,terminal))));if(av)return finish(av);const fin=await vendorFinalizer.fetch(req,env,ctx,(r)=>vendorGenerator.fetch(r,env,ctx,(x)=>vendorV2.fetch(x,env,ctx,terminal)));if(fin)return finish(fin);const store=await vendorStore.fetch(req,env,ctx,(r)=>app.fetch(r,env,ctx));if(store)return finish(store);const gen=await vendorGenerator.fetch(req,env,ctx,(r)=>vendorV2.fetch(r,env,ctx,(x)=>app.fetch(x,env,ctx)));if(gen)return finish(gen);const v2=await vendorV2.fetch(req,env,ctx,(r)=>app.fetch(r,env,ctx));if(v2)return finish(v2);const r=await app.fetch(req,env,ctx);
return finish(r)}catch(e){return json({error:e?.message||'Marketplace runtime failed'},500)}}

/*
  Branded 404, applied to EVERY response this entry returns.
  Any internal handler can answer 404 for a missing page and an empty body is
  what the customer then sees, so the replacement happens in one place instead
  of inside one branch of the routing chain.
*/
async function gzFinalize(req,env,res){
  try{
    if(!res||res.status!==404)return res;
    const p=new URL(req.url).pathname;
    // An unknown API path must stay machine readable; only pages get HTML.
    if(p.startsWith('/api/'))return json({error:'Not found.'},404);
    if(req.method!=='GET'&&req.method!=='HEAD')return res;
    if(!env||!env.ASSETS)return res;
    const accept=req.headers.get('Accept')||'';
    const wantsHtml=accept.includes('text/html')||!/\.[a-z0-9]{2,5}$/i.test(p);
    if(!wantsHtml)return res;
    const nf=await env.ASSETS.fetch(new Request(new URL('/404.html',req.url).toString(),{headers:req.headers}));
    if(!nf||!nf.ok)return res;
    const h=new Headers(nf.headers);
    h.delete('Content-Length');
    h.set('Content-Type','text/html; charset=utf-8');
    return new Response(nf.body,{status:404,statusText:'Not Found',headers:h});
  }catch(err){
    console.error('404 page fallback failed',err);
    return res;
  }
}
export default{async fetch(req,env,ctx){const url=new URL(req.url);const secureRedirect=gzHttpsRedirect(url);if(secureRedirect)return secureRedirect;if(url.hostname.endsWith('.workers.dev')){url.hostname='grabzone.tech';url.protocol='https:';return Response.redirect(url.toString(),302)}if(url.hostname==='www.grabzone.tech'){url.hostname='grabzone.tech';url.protocol='https:';return Response.redirect(url.toString(),301)}const bazaar=await bazaarApi(req,env);if(bazaar)return gzApplyCors(gzSecure(bazaar),req,env);const limited=await gzRateLimit(req,env);if(limited)return gzApplyCors(gzSecure(limited),req,env);const res=await gzFinalize(req,env,await gzRoute(req,env,ctx));return gzApplyCors(gzSecure(res),req,env)}};
