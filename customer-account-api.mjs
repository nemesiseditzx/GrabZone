import { runD1SetupOnce } from './d1-schema-cache.mjs';
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
const b64url=s=>{s=String(s).replace(/-/g,'+').replace(/_/g,'/');s+='='.repeat((4-s.length%4)%4);return Uint8Array.from(atob(s),c=>c.charCodeAt(0))};
const decodePart=s=>JSON.parse(new TextDecoder().decode(b64url(s)));
const clean=(v,n=160)=>String(v??'').trim().slice(0,n);
function clerkIssuer(env){
  const configured=String(env.CLERK_ISSUER||'').trim().replace(/\/$/,'');
  if(configured)return configured;
  const key=String(env.CLERK_PUBLISHABLE_KEY||'pk_test_cmFyZS1lbGVwaGFudC02NDY3LmNsZXJrLmFjY291bnRzLmRldiQ').trim(),encoded=key.split('_')[2];
  if(!encoded)return '';
  try{
    const domain=atob(encoded.replace(/-/g,'+').replace(/_/g,'/')).replace(/\$+$/,'').trim();
    return /^[a-z0-9.-]+$/i.test(domain)?'https://'+domain:'';
  }catch{return ''}
}
const normalizePhone=v=>{let d=String(v||'').replace(/\D/g,'');if(d.startsWith('00880'))d=d.slice(2);if(d.startsWith('8801')&&d.length===13)d=d.slice(3);if(d.length===10&&d.startsWith('1'))d='0'+d;return d;};
const phoneVariants=v=>{
  const digits=String(v||'').replace(/\D/g,''),local=normalizePhone(v);
  const intl=local.startsWith('0')?'880'+local.slice(1):local;
  return [...new Set([digits,local,intl,'+'+digits,'+'+intl,'00880'+(local.startsWith('0')?local.slice(1):local)].filter(Boolean))];
};
let jwksCache=null,jwksAt=0;
async function getJwks(issuer){
  if(jwksCache&&Date.now()-jwksAt<5*60*1000)return jwksCache;
  const r=await fetch(issuer+'/.well-known/jwks.json',{headers:{Accept:'application/json'},cf:{cacheTtl:300,cacheEverything:true}});
  if(!r.ok)throw new Error('Clerk JWKS unavailable');
  const data=await r.json();
  if(!Array.isArray(data.keys))throw new Error('Invalid Clerk JWKS');
  jwksCache=data.keys;jwksAt=Date.now();return jwksCache;
}
async function verifyClerkToken(req,env){
  const auth=req.headers.get('Authorization')||'';
  const token=/^Bearer\s+(.+)$/i.exec(auth)?.[1]?.trim();
  if(!token)return null;
  const issuer=clerkIssuer(env);
  if(!issuer||!env.CLERK_SECRET_KEY)return null;
  const parts=token.split('.');
  if(parts.length!==3)return null;
  try{
    const head=decodePart(parts[0]),claims=decodePart(parts[1]);
    if(head.alg!=='RS256'||!head.kid||!claims.sub)return null;
    if(String(claims.iss||'').replace(/\/$/,'')!==issuer)return null;
    const now=Math.floor(Date.now()/1000);
    if(!Number.isFinite(Number(claims.exp))||Number(claims.exp)<=now)return null;
    if(claims.nbf&&Number(claims.nbf)>now+30)return null;
    const allowed=String(env.CLERK_AUTHORIZED_PARTIES||'').split(',').map(x=>x.trim()).filter(Boolean);
    if(claims.azp&&allowed.length&&!allowed.includes(String(claims.azp)))return null;
    const keys=await getJwks(issuer),jwk=keys.find(k=>k.kid===head.kid&&k.kty==='RSA');
    if(!jwk)return null;
    const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
    const valid=await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,b64url(parts[2]),new TextEncoder().encode(parts[0]+'.'+parts[1]));
    return valid?claims:null;
  }catch{return null}
}
async function clerkUser(env,id){
  const r=await fetch('https://api.clerk.com/v1/users/'+encodeURIComponent(id),{headers:{Authorization:'Bearer '+env.CLERK_SECRET_KEY,Accept:'application/json'},cache:'no-store'});
  if(!r.ok)throw new Error('Clerk user lookup failed');
  return r.json();
}
function verifiedPrimary(user){
  const email=user.email_addresses?.find(x=>x.id===user.primary_email_address_id)||null;
  const phone=user.phone_numbers?.find(x=>x.id===user.primary_phone_number_id)||null;
  return {
    email:email?.email_address||'',
    emailVerified:email?.verification?.status==='verified',
    phone:phone?.phone_number||'',
    phoneVerified:phone?.verification?.status==='verified'
  };
}
async function syncCustomer(env,user){
  const p=verifiedPrimary(user),email=p.emailVerified?p.email:'',phone=p.phoneVerified?p.phone:'';
  await runD1SetupOnce(env.DB,'customer-account-schema',async()=>{
    await env.DB.prepare(`CREATE TABLE IF NOT EXISTS customer_accounts(
      clerk_user_id TEXT PRIMARY KEY,email TEXT,phone TEXT,first_name TEXT,last_name TEXT,image_url TEXT,
      created_at TEXT NOT NULL,updated_at TEXT NOT NULL
    )`).run();
    await env.DB.prepare('CREATE INDEX IF NOT EXISTS customer_accounts_email_idx ON customer_accounts(email)').run();
  });
  const now=new Date().toISOString();
  await env.DB.prepare(`INSERT INTO customer_accounts(clerk_user_id,email,phone,first_name,last_name,image_url,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?)
    ON CONFLICT(clerk_user_id) DO UPDATE SET email=CASE WHEN excluded.email<>'' THEN excluded.email ELSE customer_accounts.email END,phone=CASE WHEN excluded.phone<>'' THEN excluded.phone ELSE customer_accounts.phone END,first_name=CASE WHEN excluded.first_name<>'' THEN excluded.first_name ELSE customer_accounts.first_name END,last_name=CASE WHEN excluded.last_name<>'' THEN excluded.last_name ELSE customer_accounts.last_name END,image_url=CASE WHEN excluded.image_url<>'' THEN excluded.image_url ELSE customer_accounts.image_url END,updated_at=excluded.updated_at`)
    .bind(user.id,email,phone,clean(user.first_name),clean(user.last_name),clean(user.image_url,1000),now,now).run();
  let role='customer',dashboard='/account.html';
  if(email){
    try{
      const v=(await env.DB.prepare(`SELECT vu.id,v.status vendor_status,vu.status user_status FROM vendor_users vu JOIN vendors v ON v.id=vu.vendor_id WHERE lower(vu.email)=lower(?) LIMIT 1`).bind(email).all()).results?.[0];
      if(v&&String(v.vendor_status).toLowerCase()==='active'&&String(v.user_status).toLowerCase()==='active'){role='vendor';dashboard='/vendor-login.html'}
    }catch{}
    try{
      const a=(await env.DB.prepare('SELECT id FROM admin_users WHERE lower(email)=lower(?) LIMIT 1').bind(email).all()).results?.[0];
      if(a){role='admin';dashboard='/admin.html'}
    }catch{}
  }
  return {email:p.email,email_verified:p.emailVerified,phone:p.phone,phone_verified:p.phoneVerified,first_name:clean(user.first_name),last_name:clean(user.last_name),image_url:clean(user.image_url,1000),role,dashboard};
}
async function accountData(env,profile){
  const email=profile.email_verified?String(profile.email||'').trim():'';
  const verifiedPhone=profile.phone_verified?String(profile.phone||''):'';
  const phoneKeys=phoneVariants(verifiedPhone);
  let rewardsMember=null;
  if(email||phoneKeys.length){
    const phoneClause=phoneKeys.length?" OR m.phone IN ("+phoneKeys.map(()=>'?').join(',')+")":'';
    const binds=[email,email,...phoneKeys,email,email];
    const sql="SELECT m.id,m.member_id,m.name,m.phone,m.email,m.status,m.tier_override,m.created_at FROM rewards_members m WHERE (?<>'' AND lower(m.email)=lower(?))"+phoneClause+" ORDER BY CASE WHEN ?<>'' AND lower(m.email)=lower(?) THEN 0 ELSE 1 END LIMIT 1";
    rewardsMember=(await env.DB.prepare(sql).bind(...binds).all()).results?.[0]||null;
  }
  const pointsKeys=phoneVariants(rewardsMember?.phone||verifiedPhone);
  let points=null;
  if(pointsKeys.length){
    const row=(await env.DB.prepare("SELECT phone,points,total_earned,total_redeemed FROM customer_points WHERE phone IN ("+pointsKeys.map(()=>'?').join(',')+") ORDER BY CASE WHEN phone=? THEN 0 ELSE 1 END LIMIT 1").bind(...pointsKeys,pointsKeys[0]).all()).results?.[0];
    points=row?{points:Number(row.points||0),total_earned:Number(row.total_earned||0),total_redeemed:Number(row.total_redeemed||0)}:{points:0,total_earned:0,total_redeemed:0};
  }
  const orderKeys=phoneVariants(verifiedPhone||rewardsMember?.phone);
  let orders=[];
  if(email||orderKeys.length){
    const phoneClause=orderKeys.length?" OR phone IN ("+orderKeys.map(()=>'?').join(',')+")":'';
    orders=(await env.DB.prepare("SELECT id,order_number,customer_name,email,phone,division,district,upazila,address,subtotal,shipping_charge,total,status,created_at,public_tracking_id FROM orders WHERE (?<>'' AND lower(email)=lower(?))"+phoneClause+" ORDER BY created_at DESC LIMIT 50").bind(email,email,...orderKeys).all()).results||[];
    if(orders.length){
      const ids=orders.map(o=>String(o.id||'')).filter(Boolean);
      if(ids.length){
        const itemRows=(await env.DB.prepare("SELECT order_id,product_name,quantity,unit_price,line_total FROM order_items WHERE order_id IN ("+ids.map(()=>'?').join(',')+") ORDER BY order_id,id LIMIT 250").bind(...ids).all()).results||[];
        const byOrder=new Map();
        for(const item of itemRows){const list=byOrder.get(String(item.order_id))||[];list.push(item);byOrder.set(String(item.order_id),list)}
        orders=orders.map(o=>({...o,items:byOrder.get(String(o.id))||[]}));
      }
    }
  }
  const rewardsKeys=phoneVariants(rewardsMember?.phone||verifiedPhone);
  let history=[],vouchers=[],tiers=[],tierEarned=0;
  if(rewardsKeys.length){
    const inSql=rewardsKeys.map(()=>'?').join(',');
    history=(await env.DB.prepare("SELECT points,type,reference,reason,qualifying_points,created_at FROM grabpoints_ledger WHERE phone IN ("+inSql+") ORDER BY created_at DESC LIMIT 100").bind(...rewardsKeys).all()).results||[];
    vouchers=(await env.DB.prepare("SELECT code,points_redeemed,value,status,expires_at,used_at,created_at FROM rewards_vouchers WHERE phone IN ("+inSql+") ORDER BY created_at DESC LIMIT 30").bind(...rewardsKeys).all()).results||[];
    tierEarned=Number((await env.DB.prepare("SELECT COALESCE(SUM(qualifying_points),0) total FROM grabpoints_ledger WHERE phone IN ("+inSql+") AND created_at>=datetime('now','-12 months')").bind(...rewardsKeys).all()).results?.[0]?.total||0);
  }
  tiers=(await env.DB.prepare('SELECT tier,min_points,cashback_percent,discount_percent,benefits FROM membership_tiers ORDER BY min_points ASC').all()).results||[];
  const tierOverride=String(rewardsMember?.tier_override||'').trim();
  const eligible=tiers.filter(t=>Number(t.min_points||0)<=tierEarned);
  const currentTier=tierOverride||eligible[eligible.length-1]?.tier||tiers[0]?.tier||'Member';
  const currentTierRow=tiers.find(t=>String(t.tier).toLowerCase()===String(currentTier).toLowerCase())||tiers[0]||null;
  const nextTier=tiers.find(t=>Number(t.min_points||0)>tierEarned)||null;
  const rewards={
    member_id:rewardsMember?.member_id||null,
    status:rewardsMember?.status||null,
    joined_at:rewardsMember?.created_at||null,
    tier:currentTier,
    tier_override:tierOverride||null,
    tier_earned_12m:Math.max(0,tierEarned),
    next_tier:nextTier?.tier||null,
    next_tier_min_points:nextTier?Number(nextTier.min_points||0):null,
    next_tier_remaining:nextTier?Math.max(0,Number(nextTier.min_points||0)-tierEarned):0,
    cashback_percent:Number(currentTierRow?.cashback_percent??currentTierRow?.discount_percent??0),
    benefits:currentTierRow?.benefits||'',
    history,
    vouchers
  };
  return {profile,rewards_member:rewardsMember,orders,points,rewards};
}
async function adminMembers(req,env,adminSession){
  if(!adminSession)return json({error:'Unauthorized.'},401);
  if(req.method!=='GET')return json({error:'Method not allowed'},405);
  if(!env.DB||!env.CLERK_SECRET_KEY)return json({error:'Customer directory is not configured.'},503);
  try{
    const url=new URL(req.url),userId=clean(url.searchParams.get('user_id'),160);
    if(userId){
      const user=await clerkUser(env,userId),profile=await syncCustomer(env,user);
      profile.clerk_user_id=user.id;profile.created_at=new Date(Number(user.created_at||Date.now())).toISOString();
      const data=await accountData(env,profile);
      return json({ok:true,customer:{...data}});
    }
    let offset=0,total=Infinity,users=[];
    while(offset<total&&offset<5000){
      const r=await fetch('https://api.clerk.com/v1/users?limit=500&offset='+offset+'&order_by=-created_at',{headers:{Authorization:'Bearer '+env.CLERK_SECRET_KEY,Accept:'application/json'},cache:'no-store'});
      if(!r.ok)throw new Error('Clerk customer directory lookup failed');
      const page=await r.json(),batch=Array.isArray(page)?page:(page.data||[]);
      total=Array.isArray(page)?batch.length:Number(page.total_count||batch.length);
      users.push(...batch);offset+=batch.length;if(!batch.length)break;
    }
    await runD1SetupOnce(env.DB,'customer-account-schema',async()=>{
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS customer_accounts(
        clerk_user_id TEXT PRIMARY KEY,email TEXT,phone TEXT,first_name TEXT,last_name TEXT,image_url TEXT,
        created_at TEXT NOT NULL,updated_at TEXT NOT NULL
      )`).run();
      await env.DB.prepare('CREATE INDEX IF NOT EXISTS customer_accounts_email_idx ON customer_accounts(email)').run();
    });
    const activeClerkIds=new Set(users.map(user=>String(user.id)));
    const storedProfiles=(await env.DB.prepare('SELECT clerk_user_id,email,phone,first_name,last_name,image_url,created_at,updated_at FROM customer_accounts ORDER BY updated_at DESC').all()).results||[];
    const legacy_customer_profiles=storedProfiles.filter(profile=>!activeClerkIds.has(String(profile.clerk_user_id))).map(profile=>({
      clerk_user_id:profile.clerk_user_id,name:[clean(profile.first_name),clean(profile.last_name)].filter(Boolean).join(' ')||profile.email||'Saved Customer Profile',
      email:profile.email||'',phone:profile.phone||'',image_url:profile.image_url||'',created_at:profile.created_at||null,updated_at:profile.updated_at||null,account_type:'Saved customer profile (Clerk account no longer listed)'
    }));

    const rewards=(await env.DB.prepare(`SELECT m.id,m.member_id,m.name,m.phone,m.email,m.status,m.tier_override,m.created_at,
      COALESCE(p.points,0) points,COALESCE(p.total_earned,0) total_earned,COALESCE(p.total_redeemed,0) total_redeemed
      FROM rewards_members m LEFT JOIN customer_points p ON p.phone=m.phone ORDER BY m.created_at DESC`).all()).results||[];
    const clerkPhones=users.filter(user=>verifiedPrimary(user).phoneVerified).map(user=>normalizePhone(verifiedPrimary(user).phone)).filter(Boolean);
    // Include legacy Rewards member phones too: an account matched by verified email may
    // have its historical GrabPoints balance stored under a different phone number.
    const rewardsPhones=rewards.map(member=>normalizePhone(member.phone)).filter(Boolean);
    const phones=[...new Set([...clerkPhones,...rewardsPhones])];
    const pointRows=[];
    for(let i=0;i<phones.length;i+=90){
      const chunk=phones.slice(i,i+90),marks=chunk.map(()=>'?').join(',');
      pointRows.push(...((await env.DB.prepare(`SELECT phone,points,total_earned,total_redeemed FROM customer_points WHERE phone IN (${marks})`).bind(...chunk).all()).results||[]));
    }
    const used=new Set();
    const customers=users.map(user=>{
      const p=verifiedPrimary(user),phone=normalizePhone(p.phone),email=p.email.toLowerCase();
      let reward=null;
      if(p.phoneVerified&&phone)reward=rewards.find(m=>!used.has(m.id)&&normalizePhone(m.phone)===phone)||null;
      if(!reward&&p.emailVerified&&email)reward=rewards.find(m=>!used.has(m.id)&&String(m.email||'').toLowerCase()===email)||null;
      if(reward)used.add(reward.id);
      const pointRow=(reward?pointRows.find(x=>normalizePhone(x.phone)===normalizePhone(reward.phone)):null)||(p.phoneVerified&&phone?pointRows.find(x=>normalizePhone(x.phone)===phone):null)||null;
      return {clerk_user_id:user.id,name:[clean(user.first_name),clean(user.last_name)].filter(Boolean).join(' ')||p.email||'GrabZone Customer',
        email:p.email,email_verified:p.emailVerified,phone:p.phone,phone_verified:p.phoneVerified,image_url:clean(user.image_url,1000),
        created_at:new Date(Number(user.created_at||Date.now())).toISOString(),rewards_member:reward,
        points:Number(pointRow?.points||0),total_earned:Number(pointRow?.total_earned||0),total_redeemed:Number(pointRow?.total_redeemed||0),
        rewards_linked:!!reward,points_linked:!!pointRow,account_type:'Clerk account'};
    });
    const linkedPhones=new Set(customers.map(c=>normalizePhone(c.rewards_member?.phone||(c.phone_verified?c.phone:''))).filter(Boolean));
    const legacyPoints=(await env.DB.prepare('SELECT phone,points,total_earned,total_redeemed,updated_at FROM customer_points ORDER BY updated_at DESC LIMIT 2000').all()).results||[];
    const unlinked_points=legacyPoints.filter(row=>!linkedPhones.has(normalizePhone(row.phone))).map(row=>({phone:row.phone,points:Number(row.points||0),total_earned:Number(row.total_earned||0),total_redeemed:Number(row.total_redeemed||0),updated_at:row.updated_at||null}));
    const legacy_rewards=rewards.filter(row=>!used.has(row.id)).map(row=>({member_id:row.member_id,name:row.name,phone:row.phone,email:row.email,status:row.status,tier_override:row.tier_override||null,points:Number(row.points||0),total_earned:Number(row.total_earned||0),total_redeemed:Number(row.total_redeemed||0),created_at:row.created_at||null}));
    return json({ok:true,total:customers.length,customers,legacy_customer_profiles,legacy_rewards,unlinked_points});
  }catch(err){console.error('Admin customer directory failed',err);return json({error:'Customer directory could not be loaded.'},502)}
}
export default {fetch:async(req,env,adminSession=null)=>{
  const path=new URL(req.url).pathname;
  if(path==='/api/admin/grabzone-members')return adminMembers(req,env,adminSession);
  if(path!=='/api/customer/account')return null;
  if(!['GET','PATCH'].includes(req.method))return json({error:'Method not allowed'},405);
  if(!env.DB||!env.CLERK_SECRET_KEY||!clerkIssuer(env))return json({error:'Customer authentication is not configured. The Worker needs its Clerk backend secret key.'},503);
  const claims=await verifyClerkToken(req,env);
  if(!claims)return json({error:'Your session is invalid or expired. Please sign in again.'},401);
  try{
    let user=await clerkUser(env,claims.sub);
    if(req.method==='PATCH'){
      const body=await req.json().catch(()=>({}));
      const first_name=clean(body.first_name,80),last_name=clean(body.last_name,80);
      if(!first_name)return json({error:'First name is required.'},400);
      const r=await fetch('https://api.clerk.com/v1/users/'+encodeURIComponent(claims.sub),{method:'PATCH',headers:{Authorization:'Bearer '+env.CLERK_SECRET_KEY,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({first_name,last_name})});
      if(!r.ok)return json({error:'Profile could not be updated. Please try again.'},502);
      user=await r.json();
    }
    const profile=await syncCustomer(env,user);
    const data=await accountData(env,profile);
    return json({ok:true,...data});
  }catch(err){console.error('Customer account API failed',err);return json({error:'Account information could not be loaded.'},500)}
}};
