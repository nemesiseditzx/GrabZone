// Clerk-backed customer identity and GrabPoints account bridge for GrabZone.
// Clerk owns authentication; GrabZone D1 remains authoritative for orders,
// addresses, points, rewards membership and referral business data.
const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, must-revalidate',...headers}});
const now=()=>new Date().toISOString();
const text=(v)=>String(v??'').trim();
const emailNorm=(v)=>text(v).toLowerCase();
const legacyPhone=(v)=>{let s=text(v).replace(/\D/g,'');if(s.startsWith('00880'))s=s.slice(2);if(s.startsWith('880'))s='0'+s.slice(3);if(s.length===10&&s.startsWith('1'))s='0'+s;return s};
const b64url=(s)=>{const t=String(s).replace(/-/g,'+').replace(/_/g,'/');return atob(t+'='.repeat((4-t.length%4)%4))};
const decodePart=(s)=>JSON.parse(new TextDecoder().decode(Uint8Array.from(b64url(s),c=>c.charCodeAt(0))));
const bearer=(req)=>{const h=req.headers.get('Authorization')||'';if(/^Bearer\s+/i.test(h))return h.replace(/^Bearer\s+/i,'').trim();for(const c of(req.headers.get('Cookie')||'').split(';')){const [k,...v]=c.trim().split('=');if(k==='__session')return decodeURIComponent(v.join('='))}return''};
const allowedParties=(env)=>String(env.CLERK_AUTHORIZED_PARTIES||'https://grabzone.tech,https://www.grabzone.tech').split(',').map(x=>x.trim().replace(/\/$/,'')).filter(Boolean);
let jwksCache={expires:0,keys:[],source:''};
const userCache=new Map();
const accountResolutionCache=new Map();
const ACCOUNT_RESOLUTION_CACHE_MS=12000;
const schemaCache=new WeakMap();
class CustomerError extends Error{constructor(message,status=400){super(message);this.status=status}}
export async function verifyClerkSession(req,env){
 const token=bearer(req);if(!token)throw new CustomerError('Sign in required.',401);
 const issuer=text(env.CLERK_ISSUER).replace(/\/$/,'');if(!issuer)throw new CustomerError('Clerk issuer is not configured on the Worker.',503);
 let head,payload,signature;
 try{const parts=token.split('.');if(parts.length!==3)throw Error('bad token');head=decodePart(parts[0]);payload=decodePart(parts[1]);signature=Uint8Array.from(b64url(parts[2]),c=>c.charCodeAt(0))}catch{throw new CustomerError('Invalid session token.',401)}
 if(head.alg!=='RS256'||!head.kid)throw new CustomerError('Unsupported session token.',401);
 const time=Math.floor(Date.now()/1000);
 if(payload.iss!==issuer||!payload.sub||!String(payload.sub).startsWith('user_')||!Number.isFinite(Number(payload.exp))||Number(payload.exp)<=time||Number(payload.nbf||0)>time+30)throw new CustomerError('Session expired or invalid.',401);
 if(payload.azp&&!allowedParties(env).includes(String(payload.azp).replace(/\/$/,'')))throw new CustomerError('Session origin is not allowed.',401);
 let keys=jwksCache.keys;
 const jwksUrl=text(env.CLERK_JWKS_URL)||issuer+'/.well-known/jwks.json';
 if(Date.now()>jwksCache.expires||jwksCache.source!==jwksUrl||!keys.some(k=>k.kid===head.kid)){
  const url=jwksUrl;
  const response=await fetch(url,{headers:{Accept:'application/json'},cf:{cacheTtl:600,cacheEverything:true}});
  if(!response.ok)throw new CustomerError('Could not load Clerk verification keys.',503);
  const data=await response.json();keys=Array.isArray(data.keys)?data.keys:[];
  if(!keys.length)throw new CustomerError('Clerk verification keys are unavailable.',503);
  jwksCache={keys,expires:Date.now()+10*60*1000,source:url};
 }
 const jwk=keys.find(k=>k.kid===head.kid&&k.kty==='RSA'&&k.use!=='enc');
 if(!jwk)throw new CustomerError('Session signing key is not recognized.',401);
 try{
  const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
  const valid=await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,signature,new TextEncoder().encode(token.split('.').slice(0,2).join('.')));
  if(!valid)throw Error('bad signature');
 }catch{throw new CustomerError('Session signature is invalid.',401)}
 return payload;
}
async function clerkProfile(sub,env){
 const cached=userCache.get(sub);if(cached&&cached.until>Date.now())return cached.profile;
 const secret=text(env.CLERK_SECRET_KEY);if(!secret)throw new CustomerError('Clerk backend secret is not configured on the Worker.',503);
 const r=await fetch('https://api.clerk.com/v1/users/'+encodeURIComponent(sub),{headers:{Authorization:'Bearer '+secret,Accept:'application/json'}});
 if(r.status===404)throw new CustomerError('Clerk user was not found.',401);
 if(!r.ok)throw new CustomerError('Clerk profile lookup failed. Check Worker Clerk configuration.',503);
 const u=await r.json();if(u.banned)throw new CustomerError('This customer account is disabled.',403);
 const emails=Array.isArray(u.email_addresses)?u.email_addresses:[];
 const phones=Array.isArray(u.phone_numbers)?u.phone_numbers:[];
 const verifiedEmail=emails.find(x=>x.id===u.primary_email_address_id&&x.verification?.status==='verified')||emails.find(x=>x.verification?.status==='verified');
 const verifiedPhone=phones.find(x=>x.id===u.primary_phone_number_id&&x.verification?.status==='verified')||phones.find(x=>x.verification?.status==='verified');
 const profile={clerk_user_id:sub,first_name:text(u.first_name),last_name:text(u.last_name),name:[text(u.first_name),text(u.last_name)].filter(Boolean).join(' ')||text(u.username)||'GrabZone Customer',image_url:text(u.image_url),email:emailNorm(verifiedEmail?.email_address),phone:legacyPhone(verifiedPhone?.phone_number),email_verified:!!verifiedEmail,phone_verified:!!verifiedPhone};
 userCache.set(sub,{profile,until:Date.now()+30000});return profile;
}
async function q(db,sql,params=[]){return(await db.prepare(sql).bind(...params).all()).results||[]}
async function one(db,sql,params=[]){return(await q(db,sql,params))[0]||null}
export async function ensureCustomerSchema(env){
 if(!env.DB)throw new CustomerError('D1 binding DB is missing.',503);
 let p=schemaCache.get(env.DB);if(!p){p=(async()=>{
  const statements=[
   'CREATE TABLE IF NOT EXISTS customer_accounts(clerk_user_id TEXT PRIMARY KEY,verified_email TEXT,verified_phone TEXT,rewards_member_id TEXT,rewards_phone TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL)',
   'CREATE TABLE IF NOT EXISTS customer_pending_referrals(clerk_user_id TEXT PRIMARY KEY,code TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS customer_wallet_registry(clerk_user_id TEXT PRIMARY KEY,wallet_id TEXT NOT NULL UNIQUE,rewards_phone TEXT,status TEXT NOT NULL DEFAULT \'unlinked\',created_at TEXT NOT NULL,updated_at TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS customer_profile_details(clerk_user_id TEXT PRIMARY KEY,display_name TEXT,preferred_name TEXT,age_range TEXT,gender TEXT,updated_at TEXT NOT NULL)',
   'CREATE UNIQUE INDEX IF NOT EXISTS customer_accounts_email_unique ON customer_accounts(verified_email) WHERE verified_email IS NOT NULL AND verified_email<>\'\'',
   'CREATE UNIQUE INDEX IF NOT EXISTS customer_accounts_phone_unique ON customer_accounts(verified_phone) WHERE verified_phone IS NOT NULL AND verified_phone<>\'\'',
   'CREATE UNIQUE INDEX IF NOT EXISTS customer_accounts_rewards_phone_unique ON customer_accounts(rewards_phone) WHERE rewards_phone IS NOT NULL AND rewards_phone<>\'\'',
   'CREATE TABLE IF NOT EXISTS customer_addresses(id TEXT PRIMARY KEY,clerk_user_id TEXT NOT NULL,label TEXT NOT NULL DEFAULT \'Home\',recipient_name TEXT NOT NULL,phone TEXT NOT NULL,division TEXT NOT NULL,district TEXT NOT NULL,upazila TEXT,address TEXT NOT NULL,is_default INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL,updated_at TEXT NOT NULL)',
   'CREATE INDEX IF NOT EXISTS customer_addresses_owner_idx ON customer_addresses(clerk_user_id,is_default DESC,created_at DESC)',
   'CREATE TABLE IF NOT EXISTS customer_points(phone TEXT PRIMARY KEY,points INTEGER NOT NULL DEFAULT 0,total_earned INTEGER NOT NULL DEFAULT 0,total_redeemed INTEGER NOT NULL DEFAULT 0,updated_at TEXT NOT NULL)',
   'CREATE TABLE IF NOT EXISTS grabpoints_ledger(id TEXT PRIMARY KEY,phone TEXT NOT NULL,order_id TEXT,points INTEGER NOT NULL,type TEXT NOT NULL,created_at TEXT NOT NULL,reference TEXT,reason TEXT,admin_id TEXT,balance_after INTEGER,qualifying_points INTEGER NOT NULL DEFAULT 0,UNIQUE(order_id,type))',
   'CREATE INDEX IF NOT EXISTS grabpoints_ledger_phone_idx ON grabpoints_ledger(phone,created_at DESC)',
   'CREATE TABLE IF NOT EXISTS rewards_members(id TEXT PRIMARY KEY,member_id TEXT NOT NULL UNIQUE,name TEXT NOT NULL,phone TEXT NOT NULL UNIQUE,email TEXT NOT NULL UNIQUE,pin_hash TEXT NOT NULL,pin_salt TEXT NOT NULL,pin_encrypted TEXT NOT NULL,status TEXT NOT NULL DEFAULT \'Active\',tier_override TEXT,tier_override_reason TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,last_login_at TEXT)',
   'CREATE TABLE IF NOT EXISTS membership_tiers(tier TEXT PRIMARY KEY,min_points INTEGER NOT NULL,discount_percent REAL NOT NULL DEFAULT 0,cashback_percent REAL NOT NULL DEFAULT 0,benefits TEXT NOT NULL DEFAULT \'\',updated_at TEXT NOT NULL)',
   'ALTER TABLE orders ADD COLUMN clerk_user_id TEXT',
   'CREATE INDEX IF NOT EXISTS orders_customer_clerk_idx ON orders(clerk_user_id,created_at DESC)'
  ];for(const sql of statements){try{await env.DB.prepare(sql).run()}catch(err){if(!sql.startsWith('ALTER TABLE'))throw err}}
 })().catch(err=>{schemaCache.delete(env.DB);throw err});schemaCache.set(env.DB,p)}return p;
}
async function rewardSecret(env){
 const configured=text(env.REWARDS_AUTH_SECRET||env.D1_AUTH_SECRET||env.GRABZONE_ADMIN_PASSWORD);
 if(configured)return configured;
 await env.DB.prepare('CREATE TABLE IF NOT EXISTS rewards_auth_config(id INTEGER PRIMARY KEY CHECK(id=1),secret TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL)').run();
 const saved=await one(env.DB,'SELECT secret FROM rewards_auth_config WHERE id=1');
 if(saved?.secret)return String(saved.secret);
 const generated=crypto.randomUUID()+crypto.randomUUID()+crypto.randomUUID(),t=now();
 await env.DB.prepare('INSERT OR IGNORE INTO rewards_auth_config(id,secret,created_at,updated_at) VALUES(1,?,?,?)').bind(generated,t,t).run();
 const row=await one(env.DB,'SELECT secret FROM rewards_auth_config WHERE id=1');
 if(row?.secret)return String(row.secret);
 throw new CustomerError('GrabPoints account setup could not initialize.',503);
}
async function digestHex(value){return[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(String(value))))].map(x=>x.toString(16).padStart(2,'0')).join('')}
async function provisionRewardsMember(profile,env){
 if(!profile.email_verified||!profile.email||!profile.phone_verified||!profile.phone||!/^01[3-9]\d{8}$/.test(profile.phone))return null;
 const prior=await one(env.DB,'SELECT id,phone,email,status,tier_override FROM rewards_members WHERE phone=? OR lower(email)=? LIMIT 1',[profile.phone,profile.email]);
 if(prior)return prior;
 const id=crypto.randomUUID(),memberId='GP-'+crypto.randomUUID().replace(/-/g,'').slice(0,8).toUpperCase();
 const salt=crypto.randomUUID()+crypto.randomUUID(),pin=String(crypto.getRandomValues(new Uint32Array(1))[0]%1000000).padStart(6,'0');
 const pinHash=await digestHex(salt+'|'+pin),secret=await rewardSecret(env),raw=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(secret));
 const key=await crypto.subtle.importKey('raw',raw,{name:'AES-GCM'},false,['encrypt']),iv=crypto.getRandomValues(new Uint8Array(12));
 const cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(pin)));
 let binary='';for(const b of new Uint8Array([...iv,...cipher]))binary+=String.fromCharCode(b);
 const encrypted=btoa(binary),t=now(),name=profile.name||'GrabZone Customer';
 await env.DB.prepare("INSERT OR IGNORE INTO rewards_members(id,member_id,name,phone,email,pin_hash,pin_salt,pin_encrypted,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?, 'Active',?,?)").bind(id,memberId,name,profile.phone,profile.email,pinHash,salt,encrypted,t,t).run();
 const member=await one(env.DB,'SELECT id,phone,email,status,tier_override FROM rewards_members WHERE phone=? OR lower(email)=? LIMIT 1',[profile.phone,profile.email]);
 if(!member)return null;
 await env.DB.prepare('CREATE TABLE IF NOT EXISTS member_referral_codes(code TEXT PRIMARY KEY,member_id TEXT NOT NULL UNIQUE,created_at TEXT NOT NULL)').run();
 const code='GZ'+crypto.randomUUID().replace(/-/g,'').slice(0,8).toUpperCase();
 await env.DB.prepare('INSERT OR IGNORE INTO member_referral_codes(code,member_id,created_at) VALUES(?,?,?)').bind(code,member.id,t).run();
 await env.DB.prepare('INSERT OR IGNORE INTO customer_points(phone,points,total_earned,total_redeemed,updated_at) VALUES(?,0,0,0,?)').bind(profile.phone,t).run();
 return member;
}
async function matchLegacyRewards(profile,env){
 const matches=new Map();
 if(profile.email_verified&&profile.email){for(const m of await q(env.DB,'SELECT id,phone,email,status,tier_override FROM rewards_members WHERE lower(email)=? LIMIT 2',[profile.email]))matches.set(m.id,m)}
 if(profile.phone_verified&&profile.phone){for(const m of await q(env.DB,'SELECT id,phone,email,status,tier_override FROM rewards_members WHERE phone=? LIMIT 2',[profile.phone]))matches.set(m.id,m)}
 if(matches.size>1)throw new CustomerError('Your verified email and phone match different GrabPoints accounts. Contact GrabZone support before linking; no points were changed.',409);
 return [...matches.values()][0]||null;
}
async function resolveAccount(req,env,payload){
 await ensureCustomerSchema(env);
 const cached=accountResolutionCache.get(payload.sub);if(cached&&cached.until>Date.now())return cached.value;accountResolutionCache.delete(payload.sub);
 const profile=await clerkProfile(payload.sub,env),db=env.DB;
 const current=await one(db,'SELECT * FROM customer_accounts WHERE clerk_user_id=?',[payload.sub]);
 let member=await matchLegacyRewards(profile,env);if(!member&&current?.rewards_member_id)member=await one(db,'SELECT id,phone,email,status,tier_override FROM rewards_members WHERE id=? LIMIT 1',[current.rewards_member_id]);if(!member)member=await provisionRewardsMember(profile,env);
 if(current?.rewards_member_id&&member&&current.rewards_member_id!==member.id)throw new CustomerError('This Clerk account is already linked to a different GrabPoints member.',409);
 const ownerChecks=[];
 if(profile.email_verified&&profile.email)ownerChecks.push(await one(db,'SELECT clerk_user_id FROM customer_accounts WHERE verified_email=? AND clerk_user_id<>? LIMIT 1',[profile.email,payload.sub]));
 if(profile.phone_verified&&profile.phone)ownerChecks.push(await one(db,'SELECT clerk_user_id FROM customer_accounts WHERE verified_phone=? AND clerk_user_id<>? LIMIT 1',[profile.phone,payload.sub]));
 if(ownerChecks.some(Boolean))throw new CustomerError('This verified email or phone is already linked to another GrabZone customer account.',409);
 if(member){await env.DB.prepare('CREATE TABLE IF NOT EXISTS member_referral_codes(code TEXT PRIMARY KEY,member_id TEXT NOT NULL UNIQUE,created_at TEXT NOT NULL)').run();const existingCode=await one(db,'SELECT code FROM member_referral_codes WHERE member_id=? LIMIT 1',[member.id]);if(!existingCode){const code='GZ'+crypto.randomUUID().replace(/-/g,'').slice(0,8).toUpperCase();await db.prepare('INSERT OR IGNORE INTO member_referral_codes(code,member_id,created_at) VALUES(?,?,?)').bind(code,member.id,now()).run()}}
 const rewardsMemberId=member?.id||current?.rewards_member_id||null;
 const rewardsPhone=legacyPhone(member?.phone||current?.rewards_phone||profile.phone||'')||null;
 if(rewardsPhone){const owner=await one(db,'SELECT clerk_user_id FROM customer_accounts WHERE rewards_phone=? AND clerk_user_id<>? LIMIT 1',[rewardsPhone,payload.sub]);if(owner)throw new CustomerError('This GrabPoints wallet is already linked to another customer account.',409)}
 const t=now();
 await db.prepare('INSERT INTO customer_accounts(clerk_user_id,verified_email,verified_phone,rewards_member_id,rewards_phone,created_at,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(clerk_user_id) DO UPDATE SET verified_email=COALESCE(excluded.verified_email,customer_accounts.verified_email),verified_phone=COALESCE(excluded.verified_phone,customer_accounts.verified_phone),rewards_member_id=COALESCE(excluded.rewards_member_id,customer_accounts.rewards_member_id),rewards_phone=COALESCE(excluded.rewards_phone,customer_accounts.rewards_phone),updated_at=excluded.updated_at').bind(payload.sub,profile.email_verified?profile.email:null,profile.phone_verified?profile.phone:null,rewardsMemberId,rewardsPhone,t,t).run();
 // Claim only legacy orders whose contact identity has been verified by Clerk.
 if(profile.email_verified&&profile.email)await db.prepare('UPDATE orders SET clerk_user_id=? WHERE clerk_user_id IS NULL AND lower(email)=?').bind(payload.sub,profile.email).run();
 if(profile.phone_verified&&profile.phone)await db.prepare('UPDATE orders SET clerk_user_id=? WHERE clerk_user_id IS NULL AND phone=?').bind(payload.sub,profile.phone).run();
 const account=await one(db,'SELECT * FROM customer_accounts WHERE clerk_user_id=?',[payload.sub]);
 const tProfile=now();await db.prepare('INSERT OR IGNORE INTO customer_profile_details(clerk_user_id,display_name,updated_at) VALUES(?,?,?)').bind(payload.sub,profile.name,tProfile).run();
 const walletId='GZW-'+crypto.randomUUID().replace(/-/g,'').slice(0,12).toUpperCase();await db.prepare("INSERT OR IGNORE INTO customer_wallet_registry(clerk_user_id,wallet_id,rewards_phone,status,created_at,updated_at) VALUES(?,?,NULL,'unlinked',?,?)").bind(payload.sub,walletId,tProfile,tProfile).run();
 if(rewardsPhone)await db.prepare("UPDATE customer_wallet_registry SET rewards_phone=?,status='linked',updated_at=? WHERE clerk_user_id=?").bind(rewardsPhone,tProfile,payload.sub).run();
 const walletRecord=await one(db,'SELECT wallet_id,status FROM customer_wallet_registry WHERE clerk_user_id=?',[payload.sub]);
 const value={profile,account:{...account,wallet_id:walletRecord?.wallet_id||null,wallet_status:walletRecord?.status||'unlinked'}};accountResolutionCache.set(payload.sub,{value,until:Date.now()+ACCOUNT_RESOLUTION_CACHE_MS});if(accountResolutionCache.size>500)accountResolutionCache.delete(accountResolutionCache.keys().next().value);
 return value;
}
async function wallet(env,account){
 const phone=legacyPhone(account?.rewards_phone||'');
 const tiers=await q(env.DB,'SELECT tier,min_points,cashback_percent,discount_percent,benefits FROM membership_tiers ORDER BY min_points ASC');
 const tierList=tiers.map(t=>({tier:t.tier,min_points:Number(t.min_points||0),cashback_percent:Number(t.cashback_percent??t.discount_percent??0),benefits:String(t.benefits||'')}));
 if(!phone)return{linked:false,wallet_created:!!account?.wallet_id,wallet_id:account?.wallet_id||null,wallet_status:account?.wallet_status||'unlinked',wallet_message:'Your GrabPoints wallet is reserved for this GrabZone account. Verify your email and Bangladesh phone number to link existing points and activate rewards.',points:0,total_earned:0,total_redeemed:0,tier:'Member',cashback_percent:0,qualifying_points:0,next_tier:tierList[1]?.tier||'Member',points_to_next:tierList[1]?.min_points||0,tiers:tierList,history:[],vouchers:[],referrals:[]};
 const pointsRow=await one(env.DB,'SELECT points,total_earned,total_redeemed,updated_at FROM customer_points WHERE phone=?',[phone]);const points=pointsRow||{points:0,total_earned:0,total_redeemed:0};
 const member=account.rewards_member_id?await one(env.DB,'SELECT id,phone,status,tier_override FROM rewards_members WHERE id=?',[account.rewards_member_id]):await one(env.DB,'SELECT id,phone,status,tier_override FROM rewards_members WHERE phone=?',[phone]);

 const cutoff=new Date(Date.now()-365*24*60*60*1000).toISOString();
 const earnedRow=await one(env.DB,'SELECT COALESCE(SUM(qualifying_points),0) earned FROM grabpoints_ledger WHERE phone=? AND created_at>=?',[phone,cutoff]);
 const earned=Math.max(0,Number(earnedRow?.earned||0));
 let current=tiers[0]||{tier:'Member',min_points:0,cashback_percent:0};
 if(member?.tier_override)current=tiers.find(x=>x.tier===member.tier_override)||{tier:member.tier_override,min_points:0,cashback_percent:0};
 else for(const tier of tiers)if(earned>=Number(tier.min_points||0))current=tier;
 const next=tiers.find(x=>Number(x.min_points)>Number(current.min_points||0));
 const history=await q(env.DB,'SELECT id,order_id,points,type,reference,reason,balance_after,created_at FROM grabpoints_ledger WHERE phone=? ORDER BY created_at DESC LIMIT 10',[phone]);
 const vouchers=member?await q(env.DB,'SELECT code,points_redeemed,value,status,expires_at,used_at,used_order_id,created_at FROM rewards_vouchers WHERE member_id=? ORDER BY created_at DESC LIMIT 30',[member.id]):[];
 const referralCode=member?(await one(env.DB,'SELECT code FROM member_referral_codes WHERE member_id=? LIMIT 1',[member.id]))?.code||null:null;
 const referrals=member?await q(env.DB,'SELECT status,created_at,qualified_at,rewarded_at,reward_points FROM member_referrals WHERE referrer_member_id=? ORDER BY created_at DESC LIMIT 50',[member.id]):[];
 return{linked:!!(pointsRow||member),wallet_created:!!account?.wallet_id,wallet_id:account?.wallet_id||null,wallet_status:account?.wallet_status||'linked',can_redeem:!!member&&String(member.status||'Active').toLowerCase()==='active',points:Number(points.points||0),total_earned:Number(points.total_earned||0),total_redeemed:Number(points.total_redeemed||0),qualifying_points:earned,tier:current.tier||'Member',tier_override:member?.tier_override||null,cashback_percent:Number(current.cashback_percent??current.discount_percent??0),next_tier:next?.tier||current.tier||'Member',points_to_next:next?Math.max(0,Number(next.min_points)-earned):0,tiers:tierList,history,vouchers,referral_code:referralCode,referrals};
}
async function ordersList(env,sub,page=1){
 const limit=20,offset=(page-1)*limit;
 const rows=await q(env.DB,'SELECT o.id,o.order_number,o.order_no,o.subtotal,o.shipping_charge,o.total,o.status,o.created_at,o.public_tracking_id,o.tracking_number,o.tracking_url,(SELECT COUNT(*) FROM order_items i WHERE i.order_id=o.id) item_count FROM orders o WHERE o.clerk_user_id=? ORDER BY o.created_at DESC LIMIT ? OFFSET ?',[sub,limit,offset]);
 const count=await one(env.DB,'SELECT COUNT(*) total FROM orders WHERE clerk_user_id=?',[sub]);
 return{orders:rows,total:Number(count?.total||0),page,per_page:limit};
}
async function profileDetailsRoute(req,env,sub){
 const row=await one(env.DB,'SELECT display_name,preferred_name,age_range,gender,updated_at FROM customer_profile_details WHERE clerk_user_id=?',[sub])||{};
 if(req.method==='GET')return json({profile:row});
 if(req.method!=='PATCH'&&req.method!=='POST')return json({error:'Method not allowed.'},405);
 let b={};try{b=await req.json()}catch{}
 const preferred=text(b.preferred_name).slice(0,80),age=String(b.age_range||''),gender=String(b.gender||'');
 const ages=['','under_18','18_24','25_34','35_44','45_plus','prefer_not_to_say'],genders=['','female','male','non_binary','other','prefer_not_to_say'];
 if(!ages.includes(age)||!genders.includes(gender))return json({error:'Choose a valid age range and gender option.'},400);
 const t=now();await env.DB.prepare('INSERT INTO customer_profile_details(clerk_user_id,display_name,preferred_name,age_range,gender,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(clerk_user_id) DO UPDATE SET preferred_name=excluded.preferred_name,age_range=excluded.age_range,gender=excluded.gender,updated_at=excluded.updated_at').bind(sub,row.display_name||null,preferred||null,age||null,gender||null,t).run();
 return json({ok:true,profile:await one(env.DB,'SELECT display_name,preferred_name,age_range,gender,updated_at FROM customer_profile_details WHERE clerk_user_id=?',[sub])});
}
async function addressRoute(req,env,sub,url){
 const path=url.pathname.replace('/api/customer/account/addresses','').replace(/\/$/,'');
 if(req.method==='GET'&&!path){return json({addresses:await q(env.DB,'SELECT * FROM customer_addresses WHERE clerk_user_id=? ORDER BY is_default DESC,created_at DESC',[sub])})}
 if(req.method==='POST'&&!path){
  let b={};try{b=await req.json()}catch{}
  const name=text(b.recipient_name),phone=legacyPhone(b.phone),division=text(b.division),district=text(b.district),upazila=text(b.upazila),address=text(b.address),label=text(b.label)||'Home';
  if(!name||!phone||!division||!district||!address)return json({error:'Recipient, phone, division, district and address are required.'},400);
  if(!/^01[3-9]\d{8}$/.test(phone))return json({error:'Enter a valid Bangladesh phone number.'},400);
  if(address.length>500||name.length>100||label.length>40)return json({error:'Address details are too long.'},400);
  const count=Number((await one(env.DB,'SELECT COUNT(*) total FROM customer_addresses WHERE clerk_user_id=?',[sub]))?.total||0);if(count>=10)return json({error:'You can save up to 10 addresses.'},400);
  const id=crypto.randomUUID(),t=now(),isDefault=!!b.is_default||count===0;
  if(isDefault)await env.DB.prepare('UPDATE customer_addresses SET is_default=0,updated_at=? WHERE clerk_user_id=?').bind(t,sub).run();
  await env.DB.prepare('INSERT INTO customer_addresses(id,clerk_user_id,label,recipient_name,phone,division,district,upazila,address,is_default,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,sub,label,name,phone,division,district,upazila,address,isDefault?1:0,t,t).run();
  return json({ok:true,address:await one(env.DB,'SELECT * FROM customer_addresses WHERE id=? AND clerk_user_id=?',[id,sub])},201);
 }
 const id=decodeURIComponent(path.replace(/^\//,''));if(!id)return json({error:'Address ID is required.'},400);
 const owned=await one(env.DB,'SELECT id FROM customer_addresses WHERE id=? AND clerk_user_id=?',[id,sub]);if(!owned)return json({error:'Address not found.'},404);
 if(req.method==='DELETE'){await env.DB.prepare('DELETE FROM customer_addresses WHERE id=? AND clerk_user_id=?').bind(id,sub).run();return json({ok:true})}
 if(req.method==='PATCH'){let b={};try{b=await req.json()}catch{}if(b.is_default){const t=now();await env.DB.prepare('UPDATE customer_addresses SET is_default=0,updated_at=? WHERE clerk_user_id=?').bind(t,sub).run();await env.DB.prepare('UPDATE customer_addresses SET is_default=1,updated_at=? WHERE id=? AND clerk_user_id=?').bind(t,id,sub).run();return json({ok:true})}return json({error:'Unsupported address update.'},400)}
 return json({error:'Method not allowed.'},405);
}
async function syncPendingReferral(env,account,sub){
 const pending=await one(env.DB,'SELECT code FROM customer_pending_referrals WHERE clerk_user_id=?',[sub]);
 if(!pending)return null;
 if(!account?.rewards_member_id)return{pending:true};
 const own=await one(env.DB,'SELECT id FROM rewards_members WHERE id=?',[account.rewards_member_id]);
 if(!own)return{pending:true};
 const code=text(pending.code).toUpperCase().replace(/\s+/g,'');
 const inviter=await one(env.DB,'SELECT mrc.member_id,rm.id FROM member_referral_codes mrc JOIN rewards_members rm ON rm.id=mrc.member_id WHERE upper(mrc.code)=? LIMIT 1',[code]);
 if(!inviter){await env.DB.prepare('DELETE FROM customer_pending_referrals WHERE clerk_user_id=?').bind(sub).run();return{error:'Saved referral code is no longer valid.'}}
 if(inviter.id===own.id){await env.DB.prepare('DELETE FROM customer_pending_referrals WHERE clerk_user_id=?').bind(sub).run();return{error:'You cannot use your own referral code.'}}
 const existing=await one(env.DB,'SELECT id,referral_code,status FROM member_referrals WHERE referred_member_id=? LIMIT 1',[own.id]);
 if(existing){
  await env.DB.prepare('DELETE FROM customer_pending_referrals WHERE clerk_user_id=?').bind(sub).run();
  if(String(existing.referral_code).toUpperCase()===code)return{applied:true,already_applied:true,code};
  return{error:'A different referral code has already been applied to this account.'};
 }
 await env.DB.prepare("INSERT OR IGNORE INTO member_referrals(id,referrer_member_id,referred_member_id,referral_code,status,created_at) VALUES(?,?,?,?,'pending',?)").bind(crypto.randomUUID(),inviter.id,own.id,code,now()).run();
 await env.DB.prepare('DELETE FROM customer_pending_referrals WHERE clerk_user_id=?').bind(sub).run();
 return{applied:true,qualification_pending:true,code,message:'Referral code linked. The referral reward will be released after the qualifying order.'};
}
async function applyReferral(req,env,account,sub){
 let b={};try{b=await req.json()}catch{}
 const code=text(b.code).toUpperCase().replace(/\s+/g,'').slice(0,32);
 if(!code)return json({error:'Enter a referral code.'},400);
 const inviter=await one(env.DB,'SELECT mrc.member_id,rm.id FROM member_referral_codes mrc JOIN rewards_members rm ON rm.id=mrc.member_id WHERE upper(mrc.code)=? LIMIT 1',[code]);
 if(!inviter)return json({error:'Referral code is invalid.'},400);
 if(!account?.rewards_member_id){
  const prior=await one(env.DB,'SELECT code FROM customer_pending_referrals WHERE clerk_user_id=?',[sub]);
  if(prior&&String(prior.code).toUpperCase()!==code)return json({error:'A referral code has already been saved for this account.'},409);
  const t=now();
  await env.DB.prepare('INSERT OR IGNORE INTO customer_pending_referrals(clerk_user_id,code,created_at,updated_at) VALUES(?,?,?,?)').bind(sub,code,t,t).run();
  return json({ok:true,pending_verification:true,code,message:'Referral code saved. Verify your email and phone to activate GrabPoints; the code will be applied automatically.'});
 }
 const own=await one(env.DB,'SELECT id FROM rewards_members WHERE id=?',[account.rewards_member_id]);
 if(!own)return json({error:'Your GrabPoints member record is not ready.'},409);
 if(inviter.id===own.id)return json({error:'You cannot use your own referral code.'},400);
 const existing=await one(env.DB,'SELECT id,referral_code,status FROM member_referrals WHERE referred_member_id=? LIMIT 1',[own.id]);
 if(existing){if(String(existing.referral_code).toUpperCase()===code)return json({ok:true,already_applied:true,code});return json({error:'A referral code has already been applied to this account.'},409)}
 await env.DB.prepare("INSERT OR IGNORE INTO member_referrals(id,referrer_member_id,referred_member_id,referral_code,status,created_at) VALUES(?,?,?,?,'pending',?)").bind(crypto.randomUUID(),inviter.id,own.id,code,now()).run();
 await env.DB.prepare('DELETE FROM customer_pending_referrals WHERE clerk_user_id=?').bind(sub).run();
 return json({ok:true,qualification_pending:true,code,message:'Referral code linked. The referral reward will be released after the qualifying order.'});
}
export default{
 async fetch(req,env){
  const url=new URL(req.url),p=url.pathname;
  if(!p.startsWith('/api/customer/account/'))return null;
  if(p==='/api/customer/account/config'&&req.method==='GET'){
   const key=text(env.CLERK_PUBLISHABLE_KEY),secret=text(env.CLERK_SECRET_KEY),issuer=text(env.CLERK_ISSUER);if(!key||!secret||!issuer)return json({configured:false,publishableKey:null},200);
   const host=new URL(req.url).hostname.toLowerCase();
   if((host==='grabzone.tech'||host==='www.grabzone.tech')&&(!key.startsWith('pk_live_')||!secret.startsWith('sk_live_')))return json({configured:false,publishableKey:null,reason:'production_development_key'},200);
   return json({configured:true,publishableKey:key});
  }
  if(req.method==='OPTIONS')return json({ok:true});
  if(req.method==='GET'&&p==='/api/customer/account/health')return json({ok:true,auth:'clerk'});
  let payload;try{payload=await verifyClerkSession(req,env)}catch(e){return json({error:e.message||'Sign in required.'},e.status||401)}
  try{
   const{profile,account}=await resolveAccount(req,env,payload);
   const referralStatus=await syncPendingReferral(env,account,payload.sub);
   if(req.method==='GET'&&p==='/api/customer/account/me')return json({profile,account:{created_at:account.created_at,wallet_id:account.wallet_id,wallet_status:account.wallet_status},profile_details:await one(env.DB,'SELECT display_name,preferred_name,age_range,gender,updated_at FROM customer_profile_details WHERE clerk_user_id=?',[payload.sub]),rewards:await wallet(env,account),referral_status:referralStatus});
   if(req.method==='GET'&&p==='/api/customer/account/orders'){
    const page=Math.max(1,Math.min(100,parseInt(url.searchParams.get('page')||'1',10)||1));return json(await ordersList(env,payload.sub,page));
   }
   const detail=/^\/api\/customer\/account\/orders\/([^/]+)$/.exec(p);
   if(req.method==='GET'&&detail){
    const id=decodeURIComponent(detail[1]);const order=await one(env.DB,'SELECT id,order_number,subtotal,shipping_charge,total,status,created_at,public_tracking_id,tracking_number,tracking_url,tracking_provider,customer_name,division,district,upazila,address,payment_method,referral_discount,discount_amount,grabpoints_redeemed,grabpoints_discount,rewards_voucher_discount,mystery_discount FROM orders WHERE id=? AND clerk_user_id=? LIMIT 1',[id,payload.sub]);if(!order)return json({error:'Order not found.'},404);
    const items=await q(env.DB,'SELECT id,product_id,product_name,image_url,quantity,unit_price,line_total FROM order_items WHERE order_id=? ORDER BY id',[id]);return json({order,items});
   }
   if(p==='/api/customer/account/rewards'&&req.method==='GET')return json(await wallet(env,account));
    if(p==='/api/customer/account/profile'&&(req.method==='GET'||req.method==='PATCH'||req.method==='POST'))return profileDetailsRoute(req,env,payload.sub);
   if(p==='/api/customer/account/referral'&&req.method==='POST')return applyReferral(req,env,account,payload.sub);
   if(p.startsWith('/api/customer/account/addresses'))return addressRoute(req,env,payload.sub,url);
   return json({error:'Not found.'},404);
  }catch(e){return json({error:e.message||'Customer account request failed.'},e.status||500)}
 }
};
