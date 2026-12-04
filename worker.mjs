/* GrabZone Cloudflare Worker backend: static assets + D1 + R2 + admin auth. */
import { sendCustomerOrderConfirmation } from './grabzone-email.mjs';
import { notifyVendorsForOrder } from './vendor-order-notify.mjs';
import { gzApplyCors, gzPreflight } from './cors-policy.mjs';
import { handleRewardsEligibility } from './rewards-eligibility-api.mjs';
import surveySystem from './survey-system.mjs';
import { verifyClerkSession, ensureCustomerSchema } from './clerk-customer-account.mjs';
const TABLES=new Set(["products","product_images","orders","order_items","billboards","billboard_settings","notices","site_settings","store_policies","customer_points","grabpoints_ledger","vendors","vendor_orders","vendor_order_items","shipments"]);
const PUBLIC_TABLES=new Set(["products","product_images","notices","site_settings","billboards","billboard_settings","store_policies"]);
const BOOLS=new Set(["portal_active","drop_enabled","published","active","is_main","autoplay","show_arrows","show_dots","enabled","animation_enabled","show_notice","show_offer","show_how","animations_enabled","page_load","scroll_reveal","product_hover","button_effects","hero_animation","floating_effects","notice_animation","magnetic_cursor","text_reveal","image_parallax","scroll_velocity","product_stagger","marquee_motion","header_scroll","premium_hover_glow","section_transitions","product_entrance","product_3d_tilt","product_image_zoom","product_image_parallax","product_cursor_spotlight","product_shine","product_hover_lift","product_featured_glow","billboard_animation","rewards_auth_animation","rewards_redeem_animation","rewards_redeem_sound","mobile_nav_animation","store_page_animation","cart_animation","modal_animation","micro_interactions","global_transitions"]);
const AUTO_UPDATED=new Set(["products","orders","billboards","billboard_settings","site_settings","store_policies"]);
const IDENT=/^[A-Za-z_][A-Za-z0-9_]*$/;
const D1_SCHEMA=["PRAGMA foreign_keys = ON","CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY,name TEXT NOT NULL,category TEXT NOT NULL,price REAL NOT NULL DEFAULT 0,old_price REAL,image_url TEXT NOT NULL,tag TEXT,description TEXT,published INTEGER NOT NULL DEFAULT 1,business_koro_product_id TEXT,cost_price REAL NOT NULL DEFAULT 0,additional_cost REAL NOT NULL DEFAULT 0,flash_price REAL,flash_starts_at TEXT,flash_ends_at TEXT,flash_enabled INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL,updated_at TEXT NOT NULL)","CREATE INDEX IF NOT EXISTS products_published_idx ON products(published)","CREATE TABLE IF NOT EXISTS product_images (id TEXT PRIMARY KEY,product_id TEXT NOT NULL,image_url TEXT NOT NULL,sort_order INTEGER NOT NULL DEFAULT 0,is_main INTEGER NOT NULL DEFAULT 0,created_at TEXT)","CREATE INDEX IF NOT EXISTS product_images_product_idx ON product_images(product_id,sort_order)","CREATE TABLE IF NOT EXISTS product_reviews (id TEXT PRIMARY KEY,product_id TEXT NOT NULL,customer_name TEXT NOT NULL,rating INTEGER NOT NULL,review_text TEXT NOT NULL,approved INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL,updated_at TEXT NOT NULL)","CREATE INDEX IF NOT EXISTS product_reviews_product_idx ON product_reviews(product_id,approved,created_at DESC)","CREATE TABLE IF NOT EXISTS notices (id TEXT PRIMARY KEY,title TEXT NOT NULL,message TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,sort_order INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL)","CREATE INDEX IF NOT EXISTS notices_active_idx ON notices(active,sort_order)","CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY,order_no INTEGER NOT NULL UNIQUE,order_number TEXT NOT NULL UNIQUE,customer_name TEXT NOT NULL,email TEXT NOT NULL,phone TEXT NOT NULL,division TEXT NOT NULL,district TEXT NOT NULL,upazila TEXT,address TEXT NOT NULL,discount_amount REAL NOT NULL DEFAULT 0,payment_method TEXT NOT NULL DEFAULT 'Cash on Delivery',shipping_charge REAL NOT NULL DEFAULT 130,subtotal REAL NOT NULL DEFAULT 0,total REAL NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'New',admin_note TEXT,tracking_number TEXT,tracking_url TEXT,tracking_provider TEXT,public_tracking_id TEXT NOT NULL UNIQUE,business_koro_sent_at TEXT,business_koro_order_ids TEXT,grabpoints_opt_in INTEGER NOT NULL DEFAULT 0,grabpoints_redeemed INTEGER NOT NULL DEFAULT 0,grabpoints_discount REAL NOT NULL DEFAULT 0,mystery_discount REAL NOT NULL DEFAULT 0,created_at TEXT NOT NULL,updated_at TEXT NOT NULL)","CREATE INDEX IF NOT EXISTS orders_created_idx ON orders(created_at DESC)","CREATE INDEX IF NOT EXISTS orders_tracking_idx ON orders(tracking_number)","CREATE INDEX IF NOT EXISTS orders_public_tracking_idx ON orders(public_tracking_id)", "CREATE TABLE IF NOT EXISTS customer_points (phone TEXT PRIMARY KEY, points INTEGER NOT NULL DEFAULT 0, total_earned INTEGER NOT NULL DEFAULT 0, total_redeemed INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL)", "CREATE TABLE IF NOT EXISTS grabpoints_ledger (id TEXT PRIMARY KEY, phone TEXT NOT NULL, order_id TEXT, points INTEGER NOT NULL, type TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(order_id,type))", "CREATE INDEX IF NOT EXISTS grabpoints_ledger_phone_idx ON grabpoints_ledger(phone,created_at DESC)", "CREATE TABLE IF NOT EXISTS mystery_claims (token TEXT PRIMARY KEY, discount REAL NOT NULL, expires_at TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)","CREATE TABLE IF NOT EXISTS order_items (id TEXT PRIMARY KEY,order_id TEXT NOT NULL,product_id TEXT,product_name TEXT NOT NULL,image_url TEXT,quantity INTEGER NOT NULL,unit_price REAL NOT NULL DEFAULT 0,line_total REAL NOT NULL DEFAULT 0)","CREATE INDEX IF NOT EXISTS order_items_order_idx ON order_items(order_id,id)","CREATE TABLE IF NOT EXISTS rewards_settings(id INTEGER PRIMARY KEY CHECK(id=1),enabled INTEGER NOT NULL DEFAULT 1,gp_value_bdt REAL,updated_at TEXT NOT NULL)",
"CREATE TABLE IF NOT EXISTS vendor_rewards_settings(vendor_id TEXT PRIMARY KEY,rewards_enabled INTEGER NOT NULL DEFAULT 0,eligible_store_layout INTEGER NOT NULL DEFAULT 0,eligibility_status TEXT NOT NULL DEFAULT 'inactive',updated_by TEXT,updated_at TEXT NOT NULL)",
"CREATE TABLE IF NOT EXISTS product_rewards_eligibility(product_id TEXT PRIMARY KEY,vendor_id TEXT NOT NULL,rewards_eligible INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'not_eligible',updated_by TEXT,updated_at TEXT NOT NULL)",
"CREATE TABLE IF NOT EXISTS rewards_order_allocations(id TEXT PRIMARY KEY,order_id TEXT NOT NULL,order_item_id TEXT,vendor_id TEXT NOT NULL,product_id TEXT NOT NULL,rewards_eligible INTEGER NOT NULL DEFAULT 0,referral_eligible INTEGER NOT NULL DEFAULT 0,qualifying_subtotal REAL NOT NULL DEFAULT 0,cashback_percent REAL NOT NULL DEFAULT 0,cashback_points INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'pending',created_at TEXT NOT NULL,updated_at TEXT NOT NULL,UNIQUE(order_id,order_item_id))",
"CREATE INDEX IF NOT EXISTS rewards_alloc_order_idx ON rewards_order_allocations(order_id,status)",
"CREATE INDEX IF NOT EXISTS rewards_alloc_vendor_idx ON rewards_order_allocations(vendor_id,created_at DESC)",
"CREATE INDEX IF NOT EXISTS product_rewards_vendor_idx ON product_rewards_eligibility(vendor_id,status)",
"CREATE INDEX IF NOT EXISTS vendor_rewards_settings_active_idx ON vendor_rewards_settings(eligibility_status,rewards_enabled)",
"INSERT OR IGNORE INTO rewards_settings(id,enabled,gp_value_bdt,updated_at) VALUES(1,1,NULL,CURRENT_TIMESTAMP)",
"CREATE TABLE IF NOT EXISTS referral_profit_orders (id TEXT PRIMARY KEY,referral_code TEXT NOT NULL,order_id TEXT NOT NULL UNIQUE,order_number TEXT NOT NULL,order_amount REAL NOT NULL DEFAULT 0,eligible_revenue REAL NOT NULL DEFAULT 0,total_cost REAL NOT NULL DEFAULT 0,net_profit REAL NOT NULL DEFAULT 0,referral_percent REAL NOT NULL DEFAULT 50,referral_profit REAL NOT NULL DEFAULT 0,grabzone_profit REAL NOT NULL DEFAULT 0,cost_entered INTEGER NOT NULL DEFAULT 0,profit_status TEXT NOT NULL DEFAULT 'pending',payout_status TEXT NOT NULL DEFAULT 'unpaid',created_at TEXT NOT NULL,updated_at TEXT NOT NULL)", "grabpoints_opt_in","grabpoints_redeemed","grabpoints_discount","rewards_voucher_code","rewards_voucher_discount","mystery_discount","vendor_coupon_code","vendor_coupon_vendor_id","vendor_coupon_discount","created_at","updated_at"
];
const orderValues=[id,clerkUserId,n,orderNumber,String(p.customer_name).trim(),String(p.email||"").trim().toLowerCase(),normalizedPhone,String(p.division).trim(),String(p.district).trim(),String(p.upazila).trim(),String(p.address).trim(),code,discount,discount+voucherDiscount+mysteryDiscount+vendorCoupon.discount,admin,"Cash on Delivery",shipping,subtotal,total,"New",tracking,Number(p.grabpoints_opt_in||0)===1?1:0,0,0,voucherCode||null,voucherDiscount,mysteryDiscount,vendorCoupon.code,vendorCoupon.vendor_id,vendorCoupon.discount,t,t];
await env.DB.prepare("INSERT INTO orders("+orderFields.join(",")+") VALUES("+orderFields.map(()=>"?" ).join(",")+")").bind(...orderValues).run();

const itemCols=new Set(((await q(env,"PRAGMA table_info(order_items)")).results||[]).map(x=>String(x.name)));
for(const i of items){
 const row={id:i.id,order_id:id,product_id:i.product_id,product_name:i.product_name,image_url:i.image_url,quantity:i.quantity,unit_price:i.unit_price,line_total:i.line_total,variation_id:i.variation_id||null,variation_options:JSON.stringify(i.variation_options||{}),variation_sku:i.variation_sku||null,vendor_id:i.vendor_id||null};
 const fields=Object.keys(row).filter(k=>itemCols.has(k));
 await env.DB.prepare("INSERT INTO order_items("+fields.join(",")+") VALUES("+fields.map(()=>"?" ).join(",")+")").bind(...fields.map(k=>row[k])).run();
}
 // Snapshot reward eligibility at checkout so later vendor setting changes do not
 // rewrite the qualification of an already placed order. Allocate referral discounts
 // only across referral-eligible items, not across the full cart.
 const allocationRows=[];
 for(const item of items){
   const vendorId=String(item.vendor_id||"");
   let rewardsEligible=vendorId?0:1,referralEligible=vendorId?0:1;
   if(vendorId){
     const eligibility=(await q(env,`SELECT COALESCE(vrs.rewards_enabled,0) rewards_enabled,COALESCE(vrs.referral_enabled,0) referral_enabled FROM products p LEFT JOIN vendor_rewards_settings vrs ON vrs.vendor_id=p.vendor_id WHERE p.id=? LIMIT 1`,[String(item.product_id||"")])).results?.[0];
     const global=(await q(env,"SELECT enabled FROM rewards_settings WHERE id=1 LIMIT 1")).results?.[0];
     const globallyEnabled=Number(global?.enabled??1)===1;
     // Independent store-level flags apply to all current and future products.
     rewardsEligible=globallyEnabled&&Number(eligibility?.rewards_enabled)===1?1:0;
     referralEligible=globallyEnabled&&Number(eligibility?.referral_enabled)===1?1:0;
   }
   allocationRows.push({item,vendorId,rewardsEligible,referralEligible,lineSubtotal:Math.max(0,Number(item.line_total||0))});
 }
 const referralEligibleSubtotal=allocationRows.reduce((sum,row)=>sum+(row.referralEligible?row.lineSubtotal:0),0);
 const allocatableReferralDiscount=Math.min(Math.max(0,Number(discount||0)),referralEligibleSubtotal);
 let allocatedReferralDiscount=0;
 const lastReferralIndex=allocationRows.reduce((last,row,index)=>row.referralEligible&&row.lineSubtotal>0?index:last,-1);
 for(let index=0;index<allocationRows.length;index++){
   const row=allocationRows[index],{item,vendorId,rewardsEligible,referralEligible,lineSubtotal}=row;
   let lineReferralDiscount=0;
   if(referralEligible&&lineSubtotal>0&&referralEligibleSubtotal>0){
     lineReferralDiscount=index===lastReferralIndex
       ?Math.max(0,Math.round((allocatableReferralDiscount-allocatedReferralDiscount)*100)/100)
       :Math.min(lineSubtotal,Math.round((allocatableReferralDiscount*lineSubtotal/referralEligibleSubtotal)*100)/100);
     allocatedReferralDiscount+=lineReferralDiscount;
   }
   const t0=now();
   await env.DB.prepare("INSERT OR IGNORE INTO rewards_order_allocations(id,order_id,order_item_id,vendor_id,product_id,rewards_eligible,referral_eligible,qualifying_subtotal,referral_discount,cashback_percent,cashback_points,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,0,0,'pending',?,?)")
    .bind(crypto.randomUUID(),id,String(item.id),vendorId||"grabzone",String(item.product_id||""),rewardsEligible,referralEligible,rewardsEligible?lineSubtotal:0,lineReferralDiscount,t0,t0).run();
 }

if(code)await env.DB.prepare("UPDATE referral_codes SET used_count=used_count+1,updated_at=? WHERE upper(code)=upper(?)").bind(t,code).run();
if(vendorCoupon.code){
 const cw=await env.DB.prepare("UPDATE vendor_coupons SET used_count=used_count+1,updated_at=? WHERE upper(code)=upper(?) AND vendor_id=? AND active=1 AND (usage_limit IS NULL OR used_count<usage_limit)").bind(t,vendorCoupon.code,vendorCoupon.vendor_id).run();
 if(Number(cw?.meta?.changes||0)!==1)throw new Error("This vendor coupon is no longer available.");
}
if(mysteryToken)await env.DB.prepare("UPDATE mystery_claims SET used=1 WHERE token=? AND used=0").bind(mysteryToken).run();

if(voucherCode){
 const voucherWrite=await env.DB.prepare("UPDATE rewards_vouchers SET status='USED',used_at=?,used_order_id=? WHERE code=? AND phone=? AND status='UNUSED' AND expires_at>?").bind(now(),id,voucherCode,String(p.phone||"").replace(/\D/g,""),now()).run();
 if(Number(voucherWrite?.meta?.changes||0)!==1)throw new Error("This reward voucher is no longer available or has expired.");
}

for(const i of items){
 if(!i.variation_id)continue;
 const stockRow=(await q(env,"SELECT stock_mode FROM product_variations WHERE id=? AND product_id=? LIMIT 1",[String(i.variation_id),String(i.product_id)])).results?.[0];
 if(String(stockRow?.stock_mode||"untracked").toLowerCase()==="tracked"){
   const stockWrite=await env.DB.prepare("UPDATE product_variations SET stock=stock-?,updated_at=? WHERE id=? AND product_id=? AND status='Available' AND stock>=?").bind(i.quantity,t,String(i.variation_id),String(i.product_id),i.quantity).run();
   if(Number(stockWrite?.meta?.changes||0)!==1)throw new Error("Selected variation is no longer available in the requested quantity.");
 }
}

try{await sendCustomerOrderConfirmation(env,{to:String(p.email||"").trim().toLowerCase(),customerName:String(p.customer_name||"").trim(),orderNumber,items,subtotal,shipping,total,tracking});}catch(e){console.error("Customer order confirmation email skipped:",e)}
// Notify each assigned vendor when the order is placed. Customer and vendor
// emails are separate messages sent through the same Resend API key.
try{
 const groups=new Map();
 for(const item of items){
  const vid=String(item.vendor_id||"").trim();
  if(!vid)continue;
  if(!groups.has(vid))groups.set(vid,[]);
  groups.get(vid).push(item);
 }
 const vendorNotices=[];
 for(const [vendorId,vendorItems] of groups){
  const vendor=(await q(env,"SELECT COALESCE(brand_name,business_name,slug,'GrabZone Vendor') vendor_name,COALESCE(order_notification_email,'') notify_email,COALESCE(email,'') email,COALESCE(shipping_fee,130) shipping_fee FROM vendors WHERE id=? LIMIT 1",[vendorId])).results?.[0];
  const vendorSubtotal=vendorItems.reduce((sum,item)=>sum+Number(item.line_total||0),0);
  const vendorShipping=Math.max(0,Number(vendor?.shipping_fee??130));
  const vendorDiscount=String(vendorCoupon.vendor_id||"")===vendorId?Math.min(vendorSubtotal,Math.max(0,Number(vendorCoupon.discount||0))):0;
  vendorNotices.push({vendorId,vendorName:vendor?.vendor_name||"GrabZone Vendor",recipient:String(vendor?.notify_email||vendor?.email||"").trim(),items:vendorItems,subtotal:vendorSubtotal,discount:vendorDiscount,shipping:vendorShipping,total:Math.max(0,vendorSubtotal-vendorDiscount)+vendorShipping});
 }
 if(vendorNotices.length)await notifyVendorsForOrder(env,{orderId:id,orderNumber,placedAt:now(),orderStatus:"New",customerName:String(p.customer_name||"").trim(),vendors:vendorNotices});
}catch(e){console.error("Vendor new-order notification failed:",e)}
return{data:{id,order_number:orderNumber,public_tracking_id:tracking,subtotal,shipping_charge:shipping,referral_discount:discount,vendor_coupon_code:vendorCoupon.code||null,vendor_coupon_vendor_id:vendorCoupon.vendor_id||null,vendor_coupon_discount:vendorCoupon.discount,rewards_voucher_code:voucherCode||null,rewards_voucher_discount:voucherDiscount,mystery_discount:mysteryDiscount,grabpoints_opt_in:Number(p.grabpoints_opt_in||0)===1?1:0,total,status:"New"}}}
if(fn==="admin_referral_profit_orders"){if(!isAdmin)throw new Error("Unauthorized.");const rows=(await q(env,"SELECT rpo.id,rpo.referral_code,rpo.order_id,rpo.order_number,rpo.order_amount,rpo.total_cost,rpo.referral_percent,rpo.cost_entered,rpo.created_at,o.status AS order_status,rc.admin_name,rc.admin_email FROM referral_profit_orders rpo JOIN orders o ON o.id=rpo.order_id LEFT JOIN referral_codes rc ON upper(rc.code)=upper(rpo.referral_code) ORDER BY rpo.created_at DESC LIMIT 1000")).results||[];return{data:rows}}
if(fn==="admin_referral_profit_order_save"){if(!isAdmin)throw new Error("Unauthorized.");const id=String(a.p_id||""),cost=Number(a.p_total_cost);if(!id||!Number.isFinite(cost)||cost<0)throw new Error("Enter a valid total cost.");const row=(await q(env,"SELECT order_amount,referral_percent FROM referral_profit_orders WHERE id=? LIMIT 1",[id])).results?.[0];if(!row)throw new Error("Referral order record not found.");const net=Math.max(0,Number(row.order_amount||0)-cost),share=net*Math.max(0,Math.min(100,Number(row.referral_percent||50)))/100;await env.DB.prepare("UPDATE referral_profit_orders SET total_cost=?,cost_entered=1,net_profit=?,referral_profit=?,grabzone_profit=?,updated_at=? WHERE id=?").bind(cost,net,share,net-share,now(),id).run();return{data:{ok:true,total_cost:cost,net_profit:net,referral_profit:share,grabzone_profit:net-share}}}
if(!isAdmin)throw new Error("Unauthorized.");throw new Error("Unsupported RPC.")}
async function d1(req,env){if(req.method==="GET"){try{await q(env,"SELECT 1 AS ok");return json({ok:true,d1:true})}catch(e){return json({ok:false,d1:false,error:e.message},500)}}if(req.method!=="POST")return json({error:"Method not allowed."},405);let p={};try{p=await req.json()}catch{return json({error:"Invalid JSON."},400)}try{if(!p.type){if(p.table)p.type="table";else if(p.fn)p.type="rpc";}const pub=p.type==="rpc"&&["get_public_tracking_id","validate_referral_code","track_public_order","create_public_order","grabpoints_balance","validate_rewards_voucher","claim_mystery","rewards_public_settings","rewards_register","rewards_login","rewards_forgot_pin","rewards_verify_reset","rewards_reset_pin","rewards_me","rewards_history","rewards_tier_history","rewards_order_history","rewards_redeem"].includes(String(p.fn||""));const publicTableRead=p.type==="table"&&String(p.action||"select")==="select"&&PUBLIC_TABLES.has(String(p.table||""));/* Public storefront SELECTs use the already-deployed D1 schema. Do not run the full sequential schema bootstrap for every cold Worker isolate before serving products/settings. Admin mutations and other RPCs retain the schema setup path. */if(!publicTableRead)await ensureSchema(env);const needs=p.type==="table"?(!["select"].includes(String(p.action||"select"))||!PUBLIC_TABLES.has(String(p.table||""))):p.type==="rpc"?!pub:true;const s=needs?await session(req,env):null;if(needs&&!s)throw new Error("Unauthorized.");if(p.type==="table")return json(await table(req,env,p,!!s));if(p.type==="rpc")return json(await rpc(env,p.fn,p.args||{},!!s,req));throw new Error("Invalid database request.");}catch(e){console.error("D1 API request failed",e);return json({error:e.message||"Database request failed."},/Unauthorized|authentication/i.test(e.message||"")?401:/Invalid|Unknown|Unsupported/i.test(e.message||"")?400:500)}}
async function track(req,env){const id=new URL(req.url).searchParams.get("trackingId");if(!id)return json({error:"Tracking ID is required."},400);try{return json({success:true,order:(await rpc(env,"track_public_order",{p_tracking_id:id},false)).data})}catch(e){return json({error:e.message},404)}}
async function upload(req,env){const s=await session(req,env);if(!s)return json({error:"Unauthorized."},401);if(!env.ASSETS_BUCKET)return json({error:"R2 binding ASSETS_BUCKET is missing."},500);const f=(await req.formData()).get("file");if(!(f instanceof File))return json({error:"Image file is required."},400);if(!f.type.startsWith("image/"))return json({error:"Only image files are allowed."},400);if(f.size>12*1024*1024)return json({error:"Image is too large (max 12 MB)."},400);const ext=(f.name.split(".").pop()||"bin").toLowerCase().replace(/[^a-z0-9]/g,"");const key="grabzone/"+new Date().toISOString().slice(0,10)+"/"+crypto.randomUUID()+"."+ext;await env.ASSETS_BUCKET.put(key,f.stream(),{httpMetadata:{contentType:f.type,cacheControl:"public, max-age=31536000, immutable"}});const base=String(env.R2_PUBLIC_BASE_URL||"").replace(/\/$/,"");return json({ok:true,key,publicUrl:base?base+"/"+key:new URL(req.url).origin+"/api/r2/"+encodeURIComponent(key)})}
async function r2(req,env){if(!env.ASSETS_BUCKET)return txt("R2 not configured",500);const key=decodeURIComponent(new URL(req.url).pathname.slice("/api/r2/".length)),o=await env.ASSETS_BUCKET.get(key);if(!o)return txt("Not found",404);const h=new Headers();o.writeHttpMetadata(h);h.set("ETag",o.httpEtag);h.set("Cache-Control","public, max-age=31536000, immutable");return new Response(o.body,{headers:h})}
async function productReviewPhoto(req,env){
 await ensureSchema(env);
 if(req.method!=="POST")return json({error:"Method not allowed."},405);
 let form;try{form=await req.formData()}catch{return json({error:"Invalid upload."},400)}
 const productId=String(form.get("product_id")||"").trim(),name=String(form.get("customer_name")||"").trim(),text=String(form.get("review_text")||"").trim(),rating=Math.floor(Number(form.get("rating"))),file=form.get("photo");
 if(!productId||!name||!text||!file||!(file instanceof File))return json({error:"Product, review details and a photo are required."},400);
 if(!file.type.startsWith("image/"))return json({error:"Only image files are allowed."},400);
 if(file.size>5*1024*1024)return json({error:"Photo is too large (max 5 MB)."},400);
 const p=(await q(env,"SELECT id FROM products WHERE id=? AND published=1 LIMIT 1",[productId])).results?.[0];if(!p)return json({error:"Product is not available."},404);
 if(!Number.isInteger(rating)||rating<1||rating>5)return json({error:"Rating must be between 1 and 5."},400);
 if(name.length>80||text.length>1000)return json({error:"Review is too long."},400);
 if(!env.ASSETS_BUCKET)return json({error:"Photo storage is not configured."},500);
 const ext=(file.name.split(".").pop()||"jpg").toLowerCase().replace(/[^a-z0-9]/g,"")||"jpg",key="grabzone/reviews/"+new Date().toISOString().slice(0,10)+"/"+crypto.randomUUID()+"."+ext;
 await env.ASSETS_BUCKET.put(key,file.stream(),{httpMetadata:{contentType:file.type,cacheControl:"public, max-age=31536000, immutable"}});
 const base=String(env.R2_PUBLIC_BASE_URL||"").replace(/\/$/,""),photo=base?base+"/"+key:new URL(req.url).origin+"/api/r2/"+encodeURIComponent(key),t=now(),id=crypto.randomUUID();
 await env.DB.prepare("INSERT INTO product_reviews(id,product_id,customer_name,rating,review_text,photo_url,approved,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)").bind(id,productId,name,rating,text,photo,0,t,t).run();
 return json({ok:true,id,approved:false});
}
async function productReviews(req,env){
 await ensureSchema(env);
 const u=new URL(req.url);
 if(req.method==="GET"){
  const id=String(u.searchParams.get("product_id")||"").trim();
  const admin=u.searchParams.get("admin")==="1";
  if(admin&&!await session(req,env))return json({error:"Unauthorized."},401);
  const where=id?" WHERE product_id=?"+(admin?"":" AND approved=1"):(admin?"":" WHERE approved=1");
  const params=id?[id]:[];
  const rows=(await q(env,"SELECT id,product_id,customer_name,rating,review_text,photo_url,approved,created_at,updated_at FROM product_reviews"+where+" ORDER BY created_at DESC LIMIT 500",params)).results||[];
  return json({reviews:rows});
 }
 if(req.method==="POST"){
  let b={};try{b=await req.json()}catch{return json({error:"Invalid JSON."},400)}
  const id=String(b.product_id||"").trim(),name=String(b.customer_name||"").trim(),text=String(b.review_text||"").trim(),rating=Math.floor(Number(b.rating));
  if(!id||!name||!text)return json({error:"Product, customer name and review are required."},400);
  if(name.length>80)return json({error:"Customer name is too long."},400);
  if(text.length>1000)return json({error:"Review is too long."},400);
  if(!Number.isInteger(rating)||rating<1||rating>5)return json({error:"Rating must be between 1 and 5."},400);
  const p=(await q(env,"SELECT id FROM products WHERE id=? AND published=1 LIMIT 1",[id])).results?.[0];
  if(!p)return json({error:"Product is not available."},404);
  const t=now(),rid=crypto.randomUUID();
  await env.DB.prepare("INSERT INTO product_reviews(id,product_id,customer_name,rating,review_text,approved,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)").bind(rid,id,name,rating,text,0,t,t).run();
  return json({ok:true,id:rid,approved:false});
 }
 if(!await session(req,env))return json({error:"Unauthorized."},401);
 if(req.method==="PATCH"||req.method==="PUT"){
  let b={};try{b=await req.json()}catch{return json({error:"Invalid JSON."},400)}
  const id=String(b.id||"").trim();
  if(!id)return json({error:"Review ID is required."},400);
  const approved=b.approved===true||b.approved===1||b.approved==="1";
  await env.DB.prepare("UPDATE product_reviews SET approved=?,updated_at=? WHERE id=?").bind(approved?1:0,now(),id).run();
  return json({ok:true});
 }
 if(req.method==="DELETE"){
  const id=String(u.searchParams.get("id")||"").trim();
  if(!id)return json({error:"Review ID is required."},400);
  await env.DB.prepare("DELETE FROM product_reviews WHERE id=?").bind(id).run();
  return json({ok:true});
 }
 return json({error:"Method not allowed."},405);
}
async function business(req,env){
 const s=await session(req,env);
 if(!s)return json({error:"Unauthorized."},401);
 if(!env.BUSINESS_KORO_API_KEY)return json({error:"Business Koro integration is not configured."},503);
 let b={};try{b=await req.json()}catch{}
 let order=null,items=[],customer=b.customer||{},orderNumber=String(b.orderNumber||b.order_number||"").trim();
 const requestedId=String(b.orderId||b.order_id||"").trim();
 if(requestedId){
  order=(await q(env,"SELECT * FROM orders WHERE id=? LIMIT 1",[requestedId])).results?.[0]||null;
  if(!order)order=(await q(env,"SELECT * FROM orders WHERE order_number=? LIMIT 1",[requestedId])).results?.[0]||null;
 }
 if(!order&&orderNumber)order=(await q(env,"SELECT * FROM orders WHERE order_number=? LIMIT 1",[orderNumber])).results?.[0]||null;
 if(requestedId||orderNumber){
  if(order){
   if(order.business_koro_sent_at&&!b.force)return json({error:"This order has already been sent to Business Koro."},409);
   items=(await q(env,"SELECT * FROM order_items WHERE order_id=? ORDER BY id",[order.id])).results||[];
   customer={name:order.customer_name,phone:order.phone,address:order.address,division:order.division,district:order.district,area:order.upazila,note:order.admin_note||""};
   orderNumber=order.order_number;
  }else if(!Array.isArray(b.items)||!b.items.length){
   return json({error:"Order not found in GrabZone D1 and no order data was provided."},404);
  }
 }
 if(!items.length)items=Array.isArray(b.items)?b.items:[];
 if(!items.length)return json({error:"This order has no products."},400);
 const pr=await fetch("https://api.businesskoro.com/api/v1/storefront/products",{headers:{"x-api-key":env.BUSINESS_KORO_API_KEY,Accept:"application/json"}});
 const pd=await pr.json().catch(()=>({}));
 if(!pr.ok)return json({error:pd?.message||pd?.error||"Could not load Business Koro products."},502);
 const list=Array.isArray(pd?.data)?pd.data:[];
 const norm=v=>String(v||"").toLowerCase().normalize("NFKC").replace(/[^a-z0-9\u0980-\u09ff]+/g," ").trim().replace(/\s+/g," ");
 const out=[];
 for(const i of items){
  let pid=String(i.business_koro_product_id||i.productId||"").trim();
  if(!pid&&i.product_id){
   const p=(await q(env,"SELECT business_koro_product_id FROM products WHERE id=? LIMIT 1",[String(i.product_id)])).results?.[0];
   pid=String(p?.business_koro_product_id||"").trim();
  }
  if(!pid){
   const m=list.filter(x=>norm(x.name)===norm(i.productName||i.product_name));
   if(m.length===1)pid=String(m[0].id);
  }
  if(!pid)return json({error:'Business Koro product ID is missing for "'+String(i.productName||i.product_name||"Unknown product")+'". Set the Business Koro product ID on this GrabZone product.'},400);
  const quantity=Math.max(1,Number(i.quantity||1));
  for(let n=0;n<quantity;n++){
   const rr=await fetch("https://api.businesskoro.com/api/v1/storefront/orders",{method:"POST",headers:{"x-api-key":env.BUSINESS_KORO_API_KEY,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({
    productId:pid,customerName:customer.name,customerPhone:customer.phone,customerAddress:customer.address,customerDivision:customer.division,customerDistrict:customer.district,customerArea:customer.area||"",sellingPrice:Number(i.sellingPrice??i.unit_price??0),deliveryChargePaidByCustomer:true,customerNote:[orderNumber,customer.note].filter(Boolean).join(" — ")
   })});
   const d=await rr.json().catch(()=>({}));
   if(!rr.ok)return json({error:d?.message||d?.error||d?.errors?.[0]?.message||"Business Koro rejected the order.",businessKoroStatus:rr.status},502);
   out.push({productId:pid,productName:i.productName||i.product_name,unit:n+1,supplierOrderId:d?.id||d?.orderId||d?.order_id||d?.data?.id||null});
  }
 }
 if(order)await env.DB.prepare("UPDATE orders SET business_koro_sent_at=?,business_koro_order_ids=?,updated_at=? WHERE id=?").bind(now(),JSON.stringify(out.map(x=>x.supplierOrderId)),now(),order.id).run();
 return json({success:true,orderNumber,submitted:out.length,orders:out});
}
async function gmailToken(env){
 const missing=["GOOGLE_CLIENT_ID","GOOGLE_CLIENT_SECRET","GOOGLE_REFRESH_TOKEN","GMAIL_FROM_EMAIL"].filter(k=>!String(env[k]||"").trim());
 if(missing.length)throw new Error("Gmail email service is not configured. Missing: "+missing.join(", "));
 const body=new URLSearchParams({client_id:String(env.GOOGLE_CLIENT_ID),client_secret:String(env.GOOGLE_CLIENT_SECRET),refresh_token:String(env.GOOGLE_REFRESH_TOKEN),grant_type:"refresh_token"});
 const r=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body});
 const d=await r.json().catch(()=>({}));
 if(!r.ok||!d.access_token){
   const code=String(d.error||"").trim();
   if(code==="invalid_grant")throw new Error("Gmail authorization has expired or been revoked. Reconnect the GrabZone Gmail account and update GOOGLE_REFRESH_TOKEN.");
   if(code==="unauthorized_client")throw new Error("Google OAuth client is not authorized for this refresh token. Reconnect GrabZone Gmail and use the current Google OAuth client.");
   throw new Error(d.error_description||d.error||("Google OAuth failed ("+r.status+")."));
 }
 return d.access_token
}
function base64UrlUtf8(value){
 const bytes=new TextEncoder().encode(String(value??""));
 let binary="";for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
 return btoa(binary).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"")
}
async function emailStatus(req,env){
 const s=await session(req,env);if(!s)return json({error:"Unauthorized."},401);
 const out={ok:false,sender:String(env.GMAIL_FROM_EMAIL||""),credentials_configured:["GOOGLE_CLIENT_ID","GOOGLE_CLIENT_SECRET","GOOGLE_REFRESH_TOKEN","GMAIL_FROM_EMAIL"].every(k=>!!String(env[k]||"").trim()),gmail:false,sheets:false};
 try{
  const token=await gmailToken(env);
  const pr=await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile",{headers:{Authorization:"Bearer "+token}});
  const pd=await pr.json().catch(()=>({}));
  if(!pr.ok)throw new Error(pd?.error?.message||"Gmail authorization failed.");
  out.gmail=true;out.gmail_account=String(pd.emailAddress||"");
  const sid=String(env.GOOGLE_SHEETS_SPREADSHEET_ID||"").trim();
  if(sid){
   const sr=await fetch("https://sheets.googleapis.com/v4/spreadsheets/"+encodeURIComponent(sid)+"?fields=spreadsheetId,properties.title,sheets.properties.title",{headers:{Authorization:"Bearer "+token}});
   const sd=await sr.json().catch(()=>({}));
   if(!sr.ok)throw new Error(sd?.error?.message||"Google Sheets authorization failed.");
   out.sheets=true;out.spreadsheet_title=String(sd.properties?.title||"");out.orders_sheet=!!sd.sheets?.some(x=>x.properties?.title==="GZ Orders");
  }
  out.ok=out.credentials_configured&&out.gmail&&out.sheets;
  return json(out);
 }catch(e){return json({...out,error:e?.message||"Google email service check failed."},502)}
}
async function email(req,env){
 const b=await req.json().catch(()=>({}));
 const isOrderCreatedEmail=String(b.type||"").trim()==="order_created";
 // create_public_order already sends the customer confirmation. Avoid a second
 // status-update email from checkout for the same order-created event.
 if(isOrderCreatedEmail)return json({ok:true,skipped:true,reason:"confirmation_sent_during_order_creation"});
 const s=await session(req,env);
 if(!s)return json({error:"Unauthorized."},401);
 const num=String(b.orderNumber||"").trim();
 if(!num)return json({error:"Missing order number."},400);
 const o=(await q(env,"SELECT * FROM orders WHERE order_number=? LIMIT 1",[num])).results?.[0];
 if(!o)return json({error:"Order not found."},404);
 if(!String(env.RESEND_API_KEY||"").trim())return json({error:"Resend email service is not configured."},503);
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(o.email||"").trim()))return json({error:"Order does not contain a valid customer email address."},400);
 const items=(await q(env,"SELECT * FROM order_items WHERE order_id=? ORDER BY id",[o.id])).results||[];
 const esc=v=>String(v??"").replace(/[&<>"']/g,m=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[m]));
 const status=String(o.status||"New").trim()||"New";
 const statusBn={New:"নতুন",Contacting:"যোগাযোগ চলছে",Confirmed:"কনফার্মড",Processing:"প্রসেসিং",Shipped:"শিপড",Delivered:"ডেলিভার্ড",Cancelled:"বাতিল"}[status]||status;
 const statusDesc={New:"আপনার অর্ডারটি আমরা পেয়েছি।",Contacting:"আপনার অর্ডারটি কনফার্ম করার জন্য আমাদের টিম যোগাযোগ করছে।",Confirmed:"আপনার অর্ডারটি সফলভাবে কনফার্ম হয়েছে।",Processing:"আপনার অর্ডারটি এখন প্রস্তুত করা হচ্ছে।",Shipped:"আপনার প্যাকেজটি কুরিয়ারে পাঠানো হয়েছে।",Delivered:"আপনার অর্ডারটি ডেলিভারি সম্পন্ন হয়েছে।",Cancelled:"আপনার অর্ডারটি বাতিল করা হয়েছে।"}[status]||"আপনার অর্ডারের স্ট্যাটাস আপডেট হয়েছে।";
 const statusColor=status==="Confirmed"||status==="Delivered"?"#16a34a":status==="Cancelled"?"#dc2626":"#111827";
 const rows=items.map(i=>"<tr><td style='padding:14px 12px;border-bottom:1px solid #ececf1;font-size:14px;color:#16161a'>"+esc(i.product_name)+"</td><td style='padding:14px 8px;border-bottom:1px solid #ececf1;text-align:center;font-size:14px;color:#555'>"+Number(i.quantity||1)+"</td><td style='padding:14px 12px;border-bottom:1px solid #ececf1;text-align:right;font-size:14px;font-weight:800;color:#16161a'>৳"+Number(i.line_total||0).toLocaleString("en-BD")+"</td></tr>").join("");
 const referralDiscount=Number(o.referral_discount||0),voucherDiscount=Number(o.rewards_voucher_discount||0),mysteryDiscount=Number(o.mystery_discount||0);
 const discountTotal=Math.max(0,Number(o.discount_amount||referralDiscount+voucherDiscount+mysteryDiscount));
 const calculatedTotal=Math.max(0,Number(o.subtotal||0)+Number(o.shipping_charge||130)-discountTotal);
 if(Math.abs(Number(o.total||0)-calculatedTotal)>0.009){await env.DB.prepare("UPDATE orders SET discount_amount=?,total=?,updated_at=? WHERE id=?").bind(discountTotal,calculatedTotal,now(),o.id).run();o.discount_amount=discountTotal;o.total=calculatedTotal;}
 const discountRows=(referralDiscount>0?"<tr><td style='padding:5px 0;color:#666'>Referral Discount</td><td style='padding:5px 0;text-align:right;font-weight:800'>-৳"+referralDiscount.toLocaleString("en-BD")+"</td></tr>":"")+(voucherDiscount>0?"<tr><td style='padding:5px 0;color:#666'>GrabPoints Reward</td><td style='padding:5px 0;text-align:right;font-weight:800'>-৳"+voucherDiscount.toLocaleString("en-BD")+"</td></tr>":"")+(mysteryDiscount>0?"<tr><td style='padding:5px 0;color:#666'>Mystery Deal</td><td style='padding:5px 0;text-align:right;font-weight:800'>-৳"+mysteryDiscount.toLocaleString("en-BD")+"</td></tr>":"");
 const tracking=(o.tracking_number||o.tracking_provider||o.tracking_url)?("<div style='margin-top:18px;background:#f6f7f9;border:1px solid #e8e9ed;border-radius:16px;padding:16px'><div style='font-size:11px;font-weight:900;letter-spacing:1.4px;color:#70727a'>📦 DELIVERY TRACKING</div><div style='margin-top:8px;font-size:14px;color:#222'>"+esc(o.tracking_provider||"Courier")+(o.tracking_number?" · <b>"+esc(o.tracking_number)+"</b>":"")+"</div>"+(o.tracking_url?"<a href='"+esc(o.tracking_url)+"' style='display:inline-block;margin-top:10px;padding:10px 14px;background:#111;color:#fff;text-decoration:none;border-radius:10px;font-size:13px;font-weight:800'>Track package →</a>":"")+"</div>"):"";
 const subject="GrabZone | Order "+o.order_number+" | Status Update";
 const html="<!doctype html><html><head><meta charset='UTF-8'></head><body style='margin:0;padding:0;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#16161a'><div style='width:100%;padding:28px 10px;box-sizing:border-box'><div style='max-width:680px;margin:0 auto'><div style='background:#111;border-radius:22px 22px 0 0;padding:26px 28px;color:#fff'><div style='font-size:12px;font-weight:900;letter-spacing:3px'>GRABZONE</div><div style='margin-top:12px;font-size:25px;font-weight:900'>Order "+esc(o.order_number)+"</div><div style='margin-top:7px;font-size:13px;color:#c8c8cc'>অর্ডার আপডেট • GrabZone</div></div><div style='background:#fff;border-radius:0 0 22px 22px;padding:28px;box-shadow:0 12px 40px rgba(0,0,0,.08)'><div style='font-size:13px;color:#6b6d75'>হ্যালো "+esc(o.customer_name||"")+" 👋</div><div style='margin-top:8px;font-size:25px;font-weight:900'>"+esc(statusBn)+"</div><div style='margin-top:7px;font-size:14px;line-height:1.6;color:#555'>"+esc(statusDesc)+"</div><div style='display:inline-block;margin-top:14px;padding:8px 13px;border-radius:999px;background:#f1f2f4;color:"+statusColor+";font-size:12px;font-weight:900'>● "+esc(status)+"</div><div style='margin-top:22px;border:1px solid #e8e9ed;border-radius:16px;padding:16px'><div style='font-size:11px;font-weight:900;letter-spacing:1.4px;color:#70727a'>ORDER INFO</div><div style='margin-top:10px;font-size:14px'>Order ID: <b>"+esc(o.order_number)+"</b></div><div style='margin-top:7px;font-size:14px'>Private Tracking ID: <b>"+esc(o.public_tracking_id||"")+"</b></div></div><div style='margin-top:18px;border:1px solid #e8e9ed;border-radius:16px;overflow:hidden'><table style='width:100%;border-collapse:collapse'><tr style='background:#f8f8fa'><th style='padding:12px;text-align:left;font-size:11px;color:#70727a'>PRODUCT</th><th style='padding:12px;text-align:center;font-size:11px;color:#70727a'>QTY</th><th style='padding:12px;text-align:right;font-size:11px;color:#70727a'>AMOUNT</th></tr>"+rows+"</table></div><div style='margin-top:18px;border:1px solid #e8e9ed;border-radius:16px;padding:16px'><table style='width:100%;border-collapse:collapse;font-size:14px'><tr><td style='padding:5px 0;color:#666'>Subtotal</td><td style='padding:5px 0;text-align:right;font-weight:800'>৳"+Number(o.subtotal||0).toLocaleString("en-BD")+"</td></tr><tr><td style='padding:5px 0;color:#666'>Delivery</td><td style='padding:5px 0;text-align:right;font-weight:800'>৳"+Number(o.shipping_charge||130).toLocaleString("en-BD")+"</td></tr>"+discountRows+"<tr><td style='padding:12px 0 0;border-top:1px solid #ececf1;font-size:18px;font-weight:900'>Total</td><td style='padding:12px 0 0;border-top:1px solid #ececf1;text-align:right;font-size:18px;font-weight:900'>৳"+Number(o.total||0).toLocaleString("en-BD")+"</td></tr></table></div><div style='margin-top:18px;background:#f8f8fa;border-radius:16px;padding:16px'><div style='font-size:11px;font-weight:900;letter-spacing:1.4px;color:#70727a'>DELIVERY ADDRESS</div><div style='margin-top:8px;font-size:14px;line-height:1.7;color:#444'>"+esc(o.address||"")+", "+esc(o.upazila||"")+", "+esc(o.district||"")+", "+esc(o.division||"")+"</div></div>"+tracking+"<div style='margin-top:24px;text-align:center'><a href='https://grabzone.tech/track-order.html?tracking="+encodeURIComponent(o.public_tracking_id||"")+"' style='display:inline-block;padding:12px 18px;background:#111;color:#fff;text-decoration:none;border-radius:12px;font-size:13px;font-weight:900'>View live order status →</a></div><div style='margin-top:24px;padding-top:18px;border-top:1px solid #eee;text-align:center;color:#888;font-size:12px;line-height:1.6'>GrabZone • আপনার অর্ডারের প্রতিটি আপডেট আমরা ইমেইলে জানাব।<br>কোনো সমস্যা হলে <a href='mailto:support@grabzone.tech' style='color:#e2570b;font-weight:800'>support@grabzone.tech</a>-এ যোগাযোগ করুন।<br><a href='https://t.me/grabzoneofficial' style='color:#e2570b;font-weight:800'>Telegram</a> · <a href='https://www.facebook.com/grabzoneofficial/' style='color:#e2570b;font-weight:800'>Facebook</a> · <a href='https://www.instagram.com/grabzoneofficial/' style='color:#e2570b;font-weight:800'>Instagram</a></div></div></div></div></body></html>";
 const plain="GrabZone Order "+o.order_number+"\nStatus: "+statusBn+" ("+status+")\n"+statusDesc+"\nPrivate Tracking ID: "+String(o.public_tracking_id||"")+"\nSubtotal: ৳"+Number(o.subtotal||0).toLocaleString("en-BD")+"\nDelivery: ৳"+Number(o.shipping_charge||130).toLocaleString("en-BD")+"\nTotal Discount: -৳"+discountTotal.toLocaleString("en-BD")+"\nFinal Total: ৳"+Number(o.total||0).toLocaleString("en-BD")+"\n";
 const r=await fetch("https://api.resend.com/emails",{method:"POST",headers:{"Authorization":"Bearer "+env.RESEND_API_KEY,"Content-Type":"application/json"},body:JSON.stringify({from:"GrabZone Orders <support@grabzone.tech>",to:[String(o.email).trim()],subject,html,text:plain})});
 const d=await r.json().catch(()=>({}));
 return r.ok?json({ok:true,id:d.id||null,status}):json({error:d?.message||d?.error||"Resend rejected the request."},r.status);
}
async function sheet(req,env){const missing=["GOOGLE_CLIENT_ID","GOOGLE_CLIENT_SECRET","GOOGLE_REFRESH_TOKEN","GOOGLE_SHEETS_SPREADSHEET_ID"].filter(k=>!env[k]);if(missing.length)return json({ok:false,skipped:true,missing},200);try{const token=await gmailToken(env),sid=env.GOOGLE_SHEETS_SPREADSHEET_ID,base="https://sheets.googleapis.com/v4/spreadsheets/"+encodeURIComponent(sid),headers={Authorization:"Bearer "+token,"Content-Type":"application/json"},orders=(await q(env,"SELECT * FROM orders ORDER BY created_at ASC")).results||[],items=(await q(env,"SELECT * FROM order_items ORDER BY id ASC")).results||[],refs=(await q(env,"SELECT * FROM referral_codes ORDER BY created_at ASC")).results||[],by=new Map(),rm=new Map(refs.map(x=>[String(x.code||"").toUpperCase(),x]));for(const i of items){if(!by.has(i.order_id))by.set(i.order_id,[]);by.get(i.order_id).push(i)}const fmt=v=>v?new Intl.DateTimeFormat("en-US",{timeZone:"Asia/Dhaka",year:"numeric",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}).format(new Date(v)):"",rows=[["Order ID","Order Date (BDT)","Customer Name","Phone","Email","Delivery Address","District","Division","Thana / Upazila","Products","Qty","Subtotal","Discount","Shipping","Total","Payment Method","Status","Admin Code","Admin Name","Admin Email","Admin Benefit Type","Admin Benefit Value","Admin Code Usage","Admin Active","Tracking Provider","Tracking Number","Tracking URL","Updated (BDT)","Admin Note"]];for(const o of orders){const xs=by.get(o.id)||[],code=String(o.referral_code||"").toUpperCase(),a=rm.get(code);rows.push([o.order_number||"",fmt(o.created_at),o.customer_name||"",o.phone||"",o.email||"",o.address||"",o.district||"",o.division||"",o.upazila||"",xs.map(x=>x.product_name).join(" | "),xs.reduce((n,x)=>n+Number(x.quantity||0),0),Number(o.subtotal||0),Number(o.referral_discount||o.discount_amount||0),Number(o.shipping_charge||0),Number(o.total||0),o.payment_method||"Cash on Delivery",o.status||"New",code,a?.admin_name||o.referral_admin_name||"",a?.admin_email||"",a?.benefit_type||"",Number(a?.benefit_value||0),Number(a?.used_count||0),a?.active===false?"Disabled":"Active",o.tracking_provider||"",o.tracking_number||"",o.tracking_url||"",fmt(o.updated_at),o.admin_note||""])}const meta=await fetch(base+"?fields=sheets.properties",{headers}),md=await meta.json();if(!meta.ok)throw new Error(md?.error?.message||"Google Sheets spreadsheet could not be opened.");const sh=md.sheets?.find(x=>x.properties?.title==="GZ Orders");if(!sh)throw new Error('Google Sheets tab "GZ Orders" was not found.');const put=await fetch(base+"/values/"+encodeURIComponent("GZ Orders!A:AC")+"?valueInputOption=USER_ENTERED",{method:"PUT",headers,body:JSON.stringify({range:"GZ Orders!A:AC",majorDimension:"ROWS",values:rows})});const pd=await put.json().catch(()=>({}));if(!put.ok)throw new Error(pd?.error?.message||"Google Sheets update failed.");return json({ok:true,orders:orders.length,updatedRows:rows.length})}catch(e){return json({error:e.message||"Google Sheets sync failed."},500)}}
async function shippingSettings(req,env){
  await ensureShippingSetting(env);
  if(req.method==="GET")return json({ok:true,global_shipping_fee:await getGlobalShipping(env)});
  if(req.method!=="PATCH")return json({error:"Method not allowed."},405);
  const s=await session(req,env);if(!s)return json({error:"Unauthorized."},401);
  const b=await req.json().catch(()=>({})),fee=Number(b.global_shipping_fee);
  if(!Number.isFinite(fee)||fee<0||fee>100000)return json({error:"Enter a valid shipping fee."},400);
  await env.DB.prepare("UPDATE site_settings SET global_shipping_fee=?,updated_at=? WHERE id=1").bind(fee,now()).run();
  return json({ok:true,global_shipping_fee:fee});
}
async function api(req,env){const p=new URL(req.url).pathname;
if(p.startsWith('/api/surveys')||p.startsWith('/api/admin/surveys'))return surveySystem.fetch(req,env);
if(p==="/api/rewards/eligibility")return handleRewardsEligibility(req,env,null);
if(p.startsWith("/api/admin/rewards-eligibility/"))return handleRewardsEligibility(req,env,await session(req,env));
if(p==="/api/marketplace/shipping-settings")return shippingSettings(req,env);
if(p==="/api/admin-auth")return auth(req,env);if(p==="/api/referral-auth")return referralAuth(req,env);if(p==="/api/referral-dashboard")return referralDashboard(req,env);if(p==="/api/d1")return d1(req,env);if(p==="/api/track-order")return track(req,env);if(p==="/api/r2-upload")return upload(req,env);if(p.startsWith("/api/r2/"))return r2(req,env);if(p==="/api/r2-presign")return json({error:"Legacy upload endpoint removed. Use /api/r2-upload."},410);if(p==="/api/business-koro-order")return req.method==="POST"?business(req,env):json({error:"Method not allowed."},405);if(p==="/api/send-order-email"||p==="/send-order-email")return req.method==="POST"?email(req,env):json({error:"Method not allowed."},405);if(p==="/api/email/status")return req.method==="GET"?emailStatus(req,env):json({error:"Method not allowed."},405);if(p==="/api/sync-order-sheet")return req.method==="POST"?sheet(req,env):json({error:"Method not allowed."},405);if(p==="/api/product-reviews")return productReviews(req,env);if(p==="/api/product-review-photo")return productReviewPhoto(req,env);if(p==="/api/health"){try{await q(env,"SELECT 1 AS ok");const listed=(await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('products','product_images','site_settings')").all()).results||[];const names=new Set(listed.map(x=>String(x.name)));let publishedProducts=null,settingsRows=null;let productCountError=false;if(names.has("products")){try{publishedProducts=Number((await q(env,"SELECT COUNT(*) AS n FROM products WHERE published=1")).results?.[0]?.n||0)}catch{productCountError=true}}if(names.has("site_settings")){try{settingsRows=Number((await q(env,"SELECT COUNT(*) AS n FROM site_settings")).results?.[0]?.n||0)}catch{}}const schemaReady=names.has("products")&&names.has("site_settings")&&!productCountError;return json({ok:true,backend:"cloudflare-worker",d1:true,r2:!!env.ASSETS_BUCKET,catalogue_ready:schemaReady,tables:{products:names.has("products"),product_images:names.has("product_images"),site_settings:names.has("site_settings")},published_products:publishedProducts,site_settings_rows:settingsRows})}catch(e){console.error("GrabZone health probe failed",e);return json({ok:false,backend:"cloudflare-worker",d1:false,r2:!!env.ASSETS_BUCKET,error:"D1 health check failed."},503)}}return null}
function cors(r,req,env){
 return gzApplyCors(r,req,env);
}
function utf8AssetResponse(r){
 if(!r||!r.headers)return r;
 const h=new Headers(r.headers);
 const ct=String(h.get("Content-Type")||"").toLowerCase();
 if(ct.startsWith("text/")||ct.includes("javascript")||ct.includes("json")||ct.includes("xml")){
  if(!/charset\s*=/.test(ct))h.set("Content-Type",String(h.get("Content-Type")||"text/plain")+"; charset=utf-8");
 }
 return new Response(r.body,{status:r.status,statusText:r.statusText,headers:h});
}
async function handle(req,env){
 try{
  if(req.method==="OPTIONS")return gzPreflight(req,env);
  const incoming=new URL(req.url);
  // Clean vendor storefront URLs must resolve to the storefront asset while
  // preserving the browser-visible /store/<slug> path for client-side slug lookup.
  if(/^\/store\/[A-Za-z0-9-]+\/?$/.test(incoming.pathname)){
   incoming.pathname='/marketplace-store.html';
   req=new Request(incoming.toString(),req);
  }
  if(/^\/feedback-surveys\/[^/]+\/?$/.test(incoming.pathname)){
   incoming.pathname='/feedback-surveys.html';
   req=new Request(incoming.toString(),req);
  }
  const a=await api(req,env);
  let asset=a||(env.ASSETS?await env.ASSETS.fetch(req):json({ok:true,backend:"cloudflare-worker",d1:!!env.DB,r2:!!env.ASSETS_BUCKET}));
  if(!a && asset?.status===404 && env.DB && /^\/[A-Za-z0-9-]+\/?$/.test(incoming.pathname)){
   const slug=incoming.pathname.replace(/^\//,'').replace(/\/$/,'').toLowerCase();
   const rows=(await env.DB.prepare("SELECT title FROM surveys WHERE published=1 AND active=1").all()).results||[];
   const makeSlug=v=>String(v??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
   if(rows.some(x=>makeSlug(x.title)===slug)){
    const u=new URL(req.url);u.pathname='/feedback-surveys.html';req=new Request(u.toString(),req);
    asset=await env.ASSETS.fetch(req);
   }
  }
  return cors(a?asset:utf8AssetResponse(asset),req,env);
 }catch(e){
  console.error(e);
  return cors(json({error:e?.message||"Internal server error."},500),req,env);
 }
}
export default { fetch: handle };
