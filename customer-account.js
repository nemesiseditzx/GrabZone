(()=>{'use strict';
if(window.__GZ_CUSTOMER_ACCOUNT_JS__)return;window.__GZ_CUSTOMER_ACCOUNT_JS__=true;
const KEY=()=>String(window.__GZ_CLERK_PUBLISHABLE_KEY__||document.querySelector('meta[name="clerk-publishable-key"]')?.content||'').trim();
const path=location.pathname.replace(/\/+$/,'')||'/';
const isAccount=path==='/account.html'||path==='/account';
const isRewardsPage=path==='/grabpoints.html'||path==='/grabpoints';
const isStaffPage=/^\/(?:admin|vendor-admin|vendor-dashboard|vendor-login|marketplace-vendor-control-v2)(?:\.html)?$/i.test(path);
const esc=v=>String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
let clerkPromise=null;
function loadScript(src,attrs={}){
 return new Promise((resolve,reject)=>{
  let settled=false;
  let timer;
  const finish=err=>{if(settled)return;settled=true;if(timer)clearTimeout(timer);err?reject(err):resolve()};
  timer=setTimeout(()=>finish(new Error('Clerk script loading timed out. Check your connection and Clerk domain.')),15000);
  const existing=[...document.scripts].find(s=>s.src===src);
  if(existing){
   if(existing.dataset.gzLoaded==='1'||existing.readyState==='complete'||existing.readyState==='loaded')return finish();
   existing.addEventListener('load',()=>{existing.dataset.gzLoaded='1';finish()},{once:true});
   existing.addEventListener('error',()=>finish(new Error('Clerk script could not load')),{once:true});
   return;
  }
  const s=document.createElement('script');s.src=src;s.async=true;s.crossOrigin='anonymous';
  Object.entries(attrs).forEach(([k,v])=>s.setAttribute(k,v));
  s.addEventListener('load',()=>{s.dataset.gzLoaded='1';finish()},{once:true});
  s.addEventListener('error',()=>finish(new Error('Clerk script could not load')),{once:true});
  document.head.appendChild(s);
 });
}
async function getClerk(){
 if(clerkPromise)return clerkPromise;
 clerkPromise=(async()=>{
  const pk=KEY();if(!pk)throw new Error('Clerk Publishable Key is missing from the Worker configuration.');
  const encoded=pk.split('_')[2];if(!encoded)throw new Error('Clerk Publishable Key is invalid.');
  let domain;try{const base64=encoded.replace(/-/g,'+').replace(/_/g,'/');domain=atob(base64).replace(/\$+$/,'').trim();if(!/^[a-z0-9.-]+$/i.test(domain))throw new Error('Invalid Clerk domain')}catch{throw new Error('Clerk Publishable Key could not be decoded.')}
  const origin='https://'+domain;
  if(!window.__internal_ClerkUICtor)await loadScript(origin+'/npm/@clerk/ui@1/dist/ui.browser.js');
  if(!window.Clerk)await loadScript(origin+'/npm/@clerk/clerk-js@6/dist/clerk.browser.js',{'data-clerk-publishable-key':pk});
  const ClerkCtor=window.Clerk;
  if(!ClerkCtor)throw new Error('ClerkJS did not load. Check the Clerk CDN request in Network.');
  let clerk;
  if(typeof ClerkCtor==='function'){
   clerk=new ClerkCtor(pk);
  }else if(typeof ClerkCtor.load==='function'&&typeof ClerkCtor.mountSignIn==='function'){
   clerk=ClerkCtor;
  }else{
   throw new Error('ClerkJS loaded, but its browser API is not available.');
  }
  if(typeof clerk.load!=='function')throw new Error('ClerkJS load() is unavailable.');
  await clerk.load({ui:{ClerkUI:window.__internal_ClerkUICtor}});
  window.__GZ_CLERK_INSTANCE__=clerk;
  return clerk;
 })().catch(e=>{clerkPromise=null;throw e});
 return clerkPromise;
}
function addHeaderAccount(clerk){
 if(isStaffPage)return;
 const header=document.querySelector('header.header,.header,.gh-header,.mp-header');
 if(!header)return;
 let slot=header.querySelector('.header-actions,.gh-header-actions,.mp-header-actions,.mp-actions');
 if(!slot){slot=document.createElement('div');slot.className='gz-account-header-slot';header.appendChild(slot)}
 let control=slot.querySelector('[data-gz-account-control]');
 if(!control){
  control=document.createElement('div');control.className='gz-account-control';control.dataset.gzAccountControl='1';
  control.innerHTML='<a href="/account.html" data-gz-account-link="1" class="gz-account-header-link"><span class="gz-account-avatar">♙</span><span class="gz-account-label">Sign in</span></a><button type="button" class="gz-account-menu-toggle" aria-label="Open account menu" aria-expanded="false" data-gz-account-menu-toggle>⌄</button><div class="gz-account-menu" data-gz-account-menu hidden></div>';
  slot.appendChild(control);
 }
 const anchor=control.querySelector('[data-gz-account-link]'),toggle=control.querySelector('[data-gz-account-menu-toggle]'),menu=control.querySelector('[data-gz-account-menu]');
 if(toggle&&!toggle.dataset.gzBound){toggle.dataset.gzBound='1';toggle.addEventListener('click',e=>{e.preventDefault();menu.hidden=!menu.hidden;toggle.setAttribute('aria-expanded',String(!menu.hidden))})}
 if(!document.documentElement.dataset.gzAccountOutsideBound){document.documentElement.dataset.gzAccountOutsideBound='1';document.addEventListener('click',e=>{if(!e.target.closest('[data-gz-account-control]')){document.querySelectorAll('[data-gz-account-menu]').forEach(m=>m.hidden=true);document.querySelectorAll('[data-gz-account-menu-toggle]').forEach(b=>b.setAttribute('aria-expanded','false'))}})}
 const paint=()=>{
  const user=clerk.user,signed=!!clerk.isSignedIn;
  const name=user?.firstName||user?.fullName||user?.primaryEmailAddress?.emailAddress||'Your Profile';
  anchor.querySelector('.gz-account-label').textContent=signed?(user?.firstName||'Your Profile'):'Sign in';
  anchor.querySelector('.gz-account-avatar').textContent=signed?(String(name).trim().charAt(0).toUpperCase()||'♙'):'♙';
  anchor.title=signed?'Your GrabZone account':'Sign in to GrabZone';
  anchor.classList.toggle('is-signed-in',signed);
  menu.innerHTML=signed?'<a href="/account.html">My Account</a><a href="/account.html#gzProfile">Your Profile</a><a href="/account.html#gzOrders">My Orders</a><a href="/account.html#gzMembers">GrabZone Members &amp; Rewards</a><button type="button" data-gz-account-signout>Log out</button>':'<a href="/account.html">Sign in / Create Account</a>';
  menu.querySelector('[data-gz-account-signout]')?.addEventListener('click',async()=>{try{await clerk.signOut({redirectUrl:'/'})}catch(e){menu.insertAdjacentHTML('beforeend','<p class="gz-account-menu-error">'+esc(e.message)+'</p>')}});
  const mobile=document.getElementById('mobileNav');
  if(mobile){
   let a=mobile.querySelector('[data-gz-account-mobile]');
   if(!a){a=document.createElement('a');a.href='/account.html';a.dataset.gzAccountMobile='1';mobile.appendChild(a)}
   a.textContent=signed?'My Account / Your Profile':'Sign in / Create Account';
   let out=mobile.querySelector('[data-gz-mobile-signout]');
   if(signed&&!out){out=document.createElement('a');out.href='/';out.dataset.gzMobileSignout='1';out.textContent='Log out';mobile.appendChild(out);out.addEventListener('click',async e=>{e.preventDefault();try{await clerk.signOut({redirectUrl:'/'})}catch{location.href='/account.html'}})}
   if(!signed)out?.remove();
  }
 };
 paint();try{clerk.addListener(paint)}catch{}
}const style=()=>{
 if(document.getElementById('gzCustomerAccountStyle'))return;
 const s=document.createElement('style');s.id='gzCustomerAccountStyle';s.textContent='.gz-account-header-slot{display:flex;align-items:center;gap:8px}.gz-account-header-link{display:inline-flex;align-items:center;gap:7px;padding:8px 11px;border:1px solid #e3e3e3;border-radius:999px;background:#fff;color:#111;text-decoration:none;font:800 12px system-ui;white-space:nowrap}.gz-account-header-link:hover{background:#f7f7f5;border-color:#bbb}.gz-account-avatar{display:grid;place-items:center;width:26px;height:26px;border-radius:50%;background:#111;color:#fff;font-size:13px}.gz-account-header-link.is-signed-in .gz-account-avatar{background:#ff650b}.gz-account-main{max-width:1050px;margin:35px auto;padding:0 18px 70px;color:#111;font-family:system-ui,sans-serif}.gz-account-main h1{font-size:clamp(28px,4vw,42px);letter-spacing:-.04em;margin:0 0 7px}.gz-account-sub{color:#666;margin:0 0 25px}.gz-account-card{border:1px solid #e7e7e3;border-radius:20px;background:#fff;padding:22px;margin:14px 0;box-shadow:0 8px 25px #00000008}.gz-account-nav{display:flex;gap:8px;flex-wrap:wrap;margin:18px 0}.gz-account-nav a,.gz-account-btn{display:inline-flex;align-items:center;justify-content:center;padding:10px 14px;border:1px solid #ddd;border-radius:11px;background:#fff;color:#111;text-decoration:none;font:800 12px system-ui;cursor:pointer}.gz-account-btn.primary{background:#111;color:#fff;border-color:#111}.gz-account-btn.danger{color:#a32121}.gz-account-profile{display:grid;grid-template-columns:1fr 1fr;gap:12px}.gz-account-profile label{display:grid;gap:6px;font-size:12px;font-weight:800;color:#555}.gz-account-profile input{width:100%;box-sizing:border-box;padding:12px;border:1px solid #ddd;border-radius:10px;font:inherit;color:#111}.gz-account-orders{display:grid;gap:10px}.gz-account-order{display:grid;grid-template-columns:1fr auto;gap:10px;align-items:center;border:1px solid #eee;border-radius:13px;padding:14px}.gz-account-order strong{display:block;font-size:14px}.gz-account-order small{display:block;color:#777;margin-top:4px}.gz-account-status{padding:14px;border-radius:12px;background:#f5f5f2;color:#555}.gz-account-error{color:#a32121;background:#fff1f1}.gz-account-points{font-size:25px;font-weight:950}.gz-account-empty{padding:20px;text-align:center;color:#777;background:#f8f8f6;border-radius:12px}.gz-account-signin{max-width:560px;margin:30px auto}.gz-account-role{display:inline-block;padding:5px 9px;border-radius:999px;background:#f3f3ef;font-size:11px;font-weight:900;text-transform:capitalize}@media(max-width:650px){.gz-account-profile{grid-template-columns:1fr}.gz-account-order{grid-template-columns:1fr}.gz-account-header-link{padding:6px 8px}.gz-account-header-link .gz-account-label{font-size:11px}}';
 s.textContent+=' .gz-account-control{position:relative;display:flex;align-items:center;gap:4px}.gz-account-menu-toggle{height:34px;min-width:28px;border:1px solid #e3e3e3;border-radius:999px;background:#fff;color:#333;cursor:pointer;font-weight:900}.gz-account-menu{position:absolute;right:0;top:calc(100% + 9px);z-index:99999;min-width:210px;padding:7px;border:1px solid #e5e5e5;border-radius:14px;background:#fff;box-shadow:0 14px 36px #00000018;display:grid;gap:2px}.gz-account-menu[hidden]{display:none}.gz-account-menu a,.gz-account-menu button{display:block;width:100%;box-sizing:border-box;padding:11px 12px;border:0;border-radius:9px;background:#fff;color:#17191d;text-align:left;text-decoration:none;font:700 12px system-ui;cursor:pointer}.gz-account-menu a:hover,.gz-account-menu button:hover{background:#f6f6f4}.gz-account-menu-error{font-size:11px;color:#a32121;padding:8px;margin:0}';
 document.head.appendChild(s)
};
async function token(clerk){if(!clerk.session)return'';return await clerk.session.getToken()||''}
async function requestAccount(clerk,method='GET',body=null){
 const t=await token(clerk);if(!t)throw new Error('Your session could not be refreshed. Please sign in again.');
 const r=await fetch('/api/customer/account',{method,headers:{Authorization:'Bearer '+t,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,credentials:'same-origin',cache:'no-store'});
 const d=await r.json().catch(()=>({}));
 if(!r.ok)throw new Error(d.error||'Account request failed.');
 return d;
}
function mountAccount(clerk){
 const root=document.getElementById('gzCustomerAccount');if(!root)return;
 let renderVersion=0,rendering=false,lastSignedIn=null;
 const renderSignedOut=()=>{
  renderVersion++;rendering=false;
  root.innerHTML='<section class="gz-account-card gz-account-signin"><h1>Sign in to GrabZone</h1><p class="gz-account-sub">Sign in or create your account to view your profile, orders and rewards.</p><div id="gzAccountSignIn"></div></section>';
  try{clerk.mountSignIn(document.getElementById('gzAccountSignIn'))}catch(e){root.querySelector('.gz-account-card').insertAdjacentHTML('beforeend','<p class="gz-account-status gz-account-error">'+esc(e.message)+'</p>')}
 };
 const renderSignedIn=async()=>{
  if(rendering)return;
  rendering=true;const renderId=++renderVersion;
  root.innerHTML='<div class="gz-account-status">Loading your account…</div>';
  try{
   const data=await requestAccount(clerk);if(renderId!==renderVersion)return;const p=data.profile||{},gp=data.rewards||{},pt=data.points||{};
   root.innerHTML='<h1>Your Profile</h1><p class="gz-account-sub">Manage your GrabZone account and review your orders.</p>'+
    '<nav class="gz-account-nav"><a href="#gzProfile">Your Profile</a><a href="#gzOrders">My Orders</a><a href="#gzMembers">GrabZone Members</a>'+(p.dashboard&&p.role!=='customer'?'<a href="'+esc(p.dashboard)+'">'+esc(p.role.charAt(0).toUpperCase()+p.role.slice(1))+' Dashboard</a>':'')+'</nav>'+
    '<section class="gz-account-card" id="gzProfile"><div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap"><h2 style="margin:0">Profile information</h2><span class="gz-account-role">'+esc(p.role||'customer')+'</span></div>'+
    '<form id="gzAccountProfileForm" class="gz-account-profile" style="margin-top:18px"><label>First name<input name="first_name" maxlength="80" required value="'+esc(p.first_name)+'"></label><label>Last name<input name="last_name" maxlength="80" value="'+esc(p.last_name)+'"></label><label style="grid-column:1/-1">Email<input value="'+esc(p.email)+'" readonly></label><label style="grid-column:1/-1">Phone<input value="'+esc(p.phone)+'" readonly></label><div style="grid-column:1/-1;display:flex;gap:9px;flex-wrap:wrap"><button class="gz-account-btn primary" type="submit">Save profile</button><button class="gz-account-btn danger" type="button" id="gzAccountSignOut">Sign out</button></div><p id="gzAccountProfileMessage" style="grid-column:1/-1;color:#666;font-size:12px;margin:0"></p></form></section>'+
    '<section class="gz-account-card" id="gzOrders"><h2 style="margin:0 0 14px">My Orders</h2><div class="gz-account-orders">'+(data.orders?.length?data.orders.map(o=>'<article class="gz-account-order"><div><strong>Order '+esc(o.order_number||'')+'</strong><small>'+esc(o.created_at||'')+' · '+esc(o.status||'Processing')+'</small><small>Tracking: '+esc(o.public_tracking_id||'Not assigned')+'</small><small>'+(Array.isArray(o.items)&&o.items.length?o.items.slice(0,3).map(i=>esc(i.product_name)+' × '+Number(i.quantity||1)).join(' · '):'Order details unavailable')+'</small></div><strong>৳'+Number(o.total||0).toLocaleString('en-BD')+'</strong></article>').join(''):'<div class="gz-account-empty">No orders were found for your verified Clerk email or phone yet.</div>')+'</div></section>'+
    '<section class="gz-account-card" id="gzMembers"><div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap"><div><div style="font-size:10px;letter-spacing:.14em;font-weight:900;color:#f56a12">GRABZONE MEMBERS</div><h2 style="margin:4px 0 7px">Your Membership &amp; GrabPoints</h2><p class="gz-account-sub" style="margin:0">Your linked rewards, balance, tier and activity—without a separate Rewards email/PIN login.</p></div><span class="gz-account-role">'+esc(gp.tier||'Customer Account')+'</span></div>'+
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:10px;margin-top:18px">'+
    '<div style="padding:16px;border-radius:14px;background:#fff4e9;border:1px solid #ffdfc4"><small style="color:#8a4b20;font-weight:800">AVAILABLE GP</small><div class="gz-account-points">'+Number(pt.points||0).toLocaleString()+'</div></div>'+
    '<div style="padding:16px;border-radius:14px;background:#f6f7fb;border:1px solid #e5e7ef"><small style="color:#666;font-weight:800">LIFETIME EARNED</small><div class="gz-account-points">'+Number(pt.total_earned||0).toLocaleString()+'</div></div>'+
    '<div style="padding:16px;border-radius:14px;background:#f6f7fb;border:1px solid #e5e7ef"><small style="color:#666;font-weight:800">TOTAL REDEEMED</small><div class="gz-account-points">'+Number(pt.total_redeemed||0).toLocaleString()+'</div></div>'+
    '<div style="padding:16px;border-radius:14px;background:#f6f7fb;border:1px solid #e5e7ef"><small style="color:#666;font-weight:800">12-MONTH TIER GP</small><div class="gz-account-points">'+Number(gp.tier_earned_12m||0).toLocaleString()+'</div></div></div>'+
    '<div style="margin-top:12px;padding:16px;border:1px solid #eee;border-radius:14px"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><b>Membership tier: '+esc(gp.tier||'Member')+(gp.tier_override?' · Admin override':'')+'</b><b>'+Number(gp.cashback_percent||0)+'% cashback</b></div>'+
    (gp.next_tier?'<p style="font-size:12px;color:#666;margin:8px 0">Next tier: <b>'+esc(gp.next_tier)+'</b> · '+Number(gp.next_tier_remaining||0).toLocaleString()+' GP remaining</p>':'<p style="font-size:12px;color:#666;margin:8px 0">You have reached the highest configured tier.</p>')+
    '<div style="height:8px;background:#eee;border-radius:99px;overflow:hidden;margin:10px 0"><i style="display:block;height:100%;width:'+Math.min(100,gp.next_tier_min_points?Number(gp.tier_earned_12m||0)/Number(gp.next_tier_min_points)*100:100)+'%;background:#f56a12;border-radius:99px"></i></div>'+
    (gp.benefits?'<p style="font-size:12px;color:#666;white-space:pre-line">'+esc(gp.benefits)+'</p>':'')+
    '<p style="font-size:11px;color:#777;margin-top:8px">Rewards membership: '+(data.rewards_member?esc(data.rewards_member.member_id)+' · '+esc(data.rewards_member.status||'Active'):'Customer account created; existing Rewards are linked automatically when verified email or phone matches')+'</p></div>'+
    '<div style="margin-top:16px"><h3 style="margin:0 0 9px">GrabPoints Activity</h3><div style="display:grid;gap:8px">'+(Array.isArray(gp.history)&&gp.history.length?gp.history.slice(0,12).map(x=>'<div style="display:flex;justify-content:space-between;gap:10px;padding:11px;border:1px solid #eee;border-radius:11px"><div><b>'+esc(x.type||'Rewards activity')+'</b><small style="display:block;color:#777;margin-top:3px">'+esc(x.reference||x.reason||'')+' · '+(x.created_at?new Date(x.created_at).toLocaleDateString():'')+'</small></div><b style="white-space:nowrap;color:'+(Number(x.points||0)>=0?'#08704f':'#a32121')+'">'+(Number(x.points||0)>0?'+':'')+Number(x.points||0).toLocaleString()+' GP</b></div>').join(''):'<div class="gz-account-empty">No GrabPoints activity is linked to this account yet.</div>')+'</div></div>'+
    '<div style="margin-top:16px"><h3 style="margin:0 0 9px">Reward Vouchers</h3><div style="display:grid;gap:8px">'+(Array.isArray(gp.vouchers)&&gp.vouchers.length?gp.vouchers.map(x=>'<div style="display:flex;justify-content:space-between;gap:10px;padding:11px;border:1px solid #eee;border-radius:11px"><div><b>'+esc(x.code)+'</b><small style="display:block;color:#777;margin-top:3px">'+esc(x.status||'')+' · Expires '+(x.expires_at?new Date(x.expires_at).toLocaleDateString():'—')+'</small></div><b>৳'+Number(x.value||0).toLocaleString('en-BD')+'</b></div>').join(''):'<div class="gz-account-empty">No reward vouchers found.</div>')+'</div></div>'+
    '<p style="font-size:11px;color:#777;margin-top:14px">You can view this dashboard using your GrabZone account. A Rewards PIN is only needed for protected actions such as redeeming points—not to view your balance or history.</p></section>';
   if(location.hash==='#gzMembers')setTimeout(()=>root.querySelector('#gzMembers')?.scrollIntoView({behavior:'smooth',block:'start'}),80);
   const form=root.querySelector('#gzAccountProfileForm');
   form.addEventListener('submit',async e=>{e.preventDefault();const msg=root.querySelector('#gzAccountProfileMessage'),btn=form.querySelector('button[type="submit"]');btn.disabled=true;msg.textContent='Saving…';try{const fd=new FormData(form);await requestAccount(clerk,'PATCH',{first_name:fd.get('first_name'),last_name:fd.get('last_name')});msg.textContent='Profile updated.'}catch(err){msg.textContent=err.message}finally{btn.disabled=false}});
   root.querySelector('#gzAccountSignOut').addEventListener('click',async()=>{try{await clerk.signOut({redirectUrl:'/'})}catch(e){root.querySelector('#gzAccountProfileMessage').textContent=e.message}});
  }catch(e){if(renderId!==renderVersion)return;root.innerHTML='<div class="gz-account-status gz-account-error">'+esc(e.message)+'<p style="margin-top:10px"><button class="gz-account-btn" id="gzAccountRetry" type="button">Retry</button></p></div>';root.querySelector('#gzAccountRetry')?.addEventListener('click',renderSignedIn)}finally{if(renderId===renderVersion)rendering=false}
 };
 const update=()=>{const signed=!!clerk.isSignedIn;if(signed===lastSignedIn)return;lastSignedIn=signed;signed?renderSignedIn():renderSignedOut()};
 update();try{clerk.addListener(update)}catch{}
}
async function boot(){
 const accountRoot=document.getElementById('gzCustomerAccount');if(accountRoot)accountRoot.dataset.gzAccountBooted='1';
 style();
 if(isStaffPage)return;
 try{
  const clerk=await getClerk();addHeaderAccount(clerk);
  if(isRewardsPage&&clerk.isSignedIn){location.replace('/account.html#gzMembers');return;}
  if(isAccount)mountAccount(clerk);
 }catch(e){
  console.warn('GrabZone Clerk account integration:',e.message);
  if(isAccount){const root=document.getElementById('gzCustomerAccount');if(root)root.innerHTML='<div class="gz-account-status gz-account-error">'+esc(e.message)+'</div>'}
 }
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();