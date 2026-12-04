(() => {
'use strict';
const C=window.GRABZONE_CONFIG||{};
const sb=window.grabzoneD1||null;
const KEY='grabzone_cart_v2',BUY='grabzone_buy_now_v2',currency=C.currency||'৳';
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const read=()=>{try{return JSON.parse(localStorage.getItem(KEY)||'[]')}catch{return[]}};
const write=v=>localStorage.setItem(KEY,JSON.stringify(v));
const money=n=>currency+Number(n||0).toLocaleString('en-BD');
const notify=(message,type='error')=>{let root=document.getElementById('gzCustomerToastRoot');if(!root){root=document.createElement('div');root.id='gzCustomerToastRoot';root.setAttribute('aria-live','polite');root.setAttribute('aria-atomic','false');root.style.cssText='position:fixed;right:18px;top:18px;z-index:100001;display:grid;gap:8px;width:min(380px,calc(100vw - 36px));pointer-events:none';document.body.appendChild(root)}const toast=document.createElement('div');toast.setAttribute('role',type==='error'?'alert':'status');toast.textContent=String(message||'Something went wrong.');toast.style.cssText='padding:13px 15px;border-radius:12px;background:'+(type==='error'?'#991b1b':'#166534')+';color:#fff;box-shadow:0 12px 30px rgba(0,0,0,.18);font:600 13px/1.45 system-ui,sans-serif;pointer-events:auto';root.appendChild(toast);window.setTimeout(()=>toast.remove(),4500)};
const COLOR_HEX={Black:'#111111',White:'#ffffff',Grey:'#808080',Brown:'#8b4513',Beige:'#f5f5dc',Tan:'#d2b48c',Cream:'#fffdd0',Khaki:'#c3b091','Off White':'#f8f8f2','Charcoal Black':'#222222','Light Grey':'#d3d3d3',Camel:'#c19a6b','Charcoal Grey':'#4a4a4a','Dark Grey':'#555555',Bronze:'#cd7f32','Mauve Brown':'#915f6d','Mustard Grey':'#a39a62','Pale Grey':'#e5e5e5','Peach Beige':'#f5c7a9','Rust Brown':'#a0522d',Red:'#e53935',Maroon:'#800000','Deep Red':'#b11226',Crimson:'#dc143c',Rust:'#b7410e',Wine:'#722f37','Wine Maroon':'#5a1f2b',Pink:'#ff69b4',Magenta:'#d100c9',Rose:'#e8a0a8',Peach:'#ffcba4','Light Pink':'#ffb6c1','Mauve Pink':'#d8a0b8','Coral Pink':'#ff7f8a','Dusty Pink':'#d8a0a6','Dusty Rose':'#c98f96','Magenta Pink':'#e754b8','Raspberry Pink':'#e30b5c',Purple:'#800080',Lavender:'#b57edc',Mauve:'#e0b0ff',Plum:'#8e4585','Deep Purple':'#4b0082','Light Purple':'#b39ddb',Violet:'#7f00ff',Blue:'#1565c0','Sky Blue':'#87ceeb','Navy Blue':'#000080',Navy:'#001f3f','Light Blue':'#add8e6',Denim:'#1560bd','Royal Blue':'#4169e1','Steel Blue':'#4682b4','Dark Navy':'#000033','Light Blue Denim':'#6f9fcf','Dark Blue Denim':'#234f7d','Teal Blue':'#367588','Cornflower Blue':'#6495ed','Dark Teal Blue':'#014d4e','Denim Blue':'#3f6fa0','Light Denim Blue':'#7aa5d2','Pale Blue':'#c7e6f5','Slate Blue':'#6a5acd',Teal:'#008080',Aqua:'#00ffff','Mint Aqua':'#a8e6cf','Teal Green':'#008f7a','Aqua Green':'#00bfa5',Green:'#2e7d32',Olive:'#808000','Olive Green':'#6b8e23','Sage Green':'#9caf88','Dark Green':'#006400',Mint:'#98ff98','Mint Green':'#98fb98','Sea Green':'#2e8b57','Light Green':'#90ee90','Pale Sage':'#d7e4c0','Lime Green':'#32cd32','Pale Mint':'#d8f3dc',Sage:'#b2ac88','Mint Pista':'#bde7b5',Yellow:'#ffd600',Orange:'#ff8c00',Mustard:'#d4a017',Gold:'#d4af37','Mustard Yellow':'#e1ad01','Pale Yellow':'#fff59d',Multi:'linear-gradient(135deg,#ef4444 0 16%,#f59e0b 16% 32%,#facc15 32% 48%,#22c55e 48% 64%,#3b82f6 64% 80%,#a855f7 80%)'};const colorHex=name=>COLOR_HEX[String(name||'')]||'#d9d9d9';let cart=read();

function cartKey(x){return String(x.product_id||'')+'::'+String(x.variation_id||'');}
function add(item,qty=1){cart=read();const found=cart.find(x=>cartKey(x)===cartKey(item));if(found)found.quantity+=qty;else cart.push({...item,quantity:qty});write(cart);update();openDrawer()}
function remove(key){cart=cart.filter(x=>cartKey(x)!==String(key));write(cart);update();renderDrawer()}
function setQty(key,qty){const x=cart.find(i=>cartKey(i)===String(key));if(!x)return;x.quantity=Math.max(1,Number(qty||1));write(cart);update();renderDrawer()}
function checkout(items){localStorage.setItem(BUY,JSON.stringify(items));location.href='checkout.html'}
async function chooseVariant(p,qty=1,mode='add'){
  if(!p?.id)return false;
  try{
    const r=await fetch('/api/marketplace/variations?product_id='+encodeURIComponent(p.id),{cache:'no-store',credentials:'include'});
    const d=await r.json().catch(()=>({}));
    // Never bypass variation selection when the variation endpoint fails.
    // A failed/invalid variation request must fail closed instead of adding the base product.
    if(!r.ok)return false;
    const vs=(d.variations||[]).filter(v=>v.status!=='Disabled');
    const isVariable=String(d.product?.product_type||p.product_type||'').toLowerCase()==='variable';
    // A variable product must never fall back to the base product when variation rows are missing.
    if(!vs.length){
      if(isVariable)return false;
      const item={product_id:p.id,name:p.name||'Product',image_url:p.image_url||'',price:Number(p.price||0),quantity:Math.max(1,Number(qty||1))};
      if(mode==='buy'){checkout([item]);return true}
      add(item,item.quantity);return true
    }
    const names=[...new Set([...(d.options||[]).map(o=>String(o.name||'').trim()),...vs.flatMap(v=>Object.keys(v.options||{}))].filter(Boolean))];
    if(!names.length)return false;
    let selected={},current=null;
    const modal=document.createElement('div');modal.className='gz-variation-picker';
    modal.innerHTML='<div class="gz-vp-backdrop"></div><section class="gz-vp-card" role="dialog" aria-modal="true"><button type="button" class="gz-vp-close">×</button><h3>'+esc(p.name||'Choose options')+'</h3><p class="gz-vp-sub">Select all options</p><div class="gz-vp-image" style="display:none;margin:0 0 16px;border:1px solid #eee;border-radius:14px;padding:8px;text-align:center;background:#fafafa"><img data-vp-image alt="" style="width:100%;height:180px;object-fit:contain;border-radius:10px"></div><div class="gz-vp-options"></div><div class="gz-vp-state">Select all options</div><div class="gz-vp-actions"><button type="button" class="gz-vp-cancel">Cancel</button><button type="button" class="gz-vp-go">'+(mode==='buy'?'Buy Now':'Add to Cart')+'</button></div></section></div>';
    if(!document.getElementById('gzVariationPickerStyle')){const s=document.createElement('style');s.id='gzVariationPickerStyle';s.textContent='.gz-variation-picker{position:fixed;inset:0;z-index:250000;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(0,0,0,.58);backdrop-filter:blur(4px)}.gz-vp-card{position:relative;width:min(520px,100%);max-height:min(760px,92vh);overflow:auto;background:#fff;border-radius:22px;padding:24px;box-shadow:0 25px 80px rgba(0,0,0,.3)}.gz-vp-close{position:absolute;right:14px;top:12px;width:34px;height:34px;border:0;border-radius:50%;background:#f1f1ef;font-size:22px;cursor:pointer}.gz-vp-card h3{margin:0 42px 5px 0;font-size:19px}.gz-vp-sub{margin:0 0 16px;color:#777}.gz-vp-row{margin:15px 0}.gz-vp-row label{display:block;margin-bottom:8px;font-size:11px;font-weight:900;text-transform:uppercase}.gz-vp-values{display:flex;gap:8px;flex-wrap:wrap}.gz-vp-values button{border:1px solid #ddd;background:#fff;border-radius:10px;padding:10px 13px;font-weight:850;cursor:pointer}.gz-vp-color-btn{display:inline-flex!important;align-items:center;gap:7px}.gz-vp-swatch{display:inline-block;width:18px;height:18px;min-width:18px;border-radius:50%;border:1px solid rgba(0,0,0,.22);box-shadow:inset 0 0 0 1px rgba(255,255,255,.28)}.gz-vp-color-btn[data-v="White"] .gz-vp-swatch,.gz-vp-color-btn[data-v="Off White"] .gz-vp-swatch{border-color:#999}.gz-vp-values button.selected{border-color:#111;background:#111;color:#fff}.gz-vp-values button.unavailable{opacity:.35;text-decoration:line-through}.gz-vp-state{margin-top:16px;padding:11px 12px;border-radius:10px;background:#fff6ed;color:#9a4d00;font-weight:800}.gz-vp-state.ok{background:#eefaf2;color:#176b35}.gz-vp-actions{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-top:16px}.gz-vp-actions button{border:1px solid #ddd;background:#fff;border-radius:11px;padding:13px;font-weight:900;cursor:pointer}.gz-vp-actions .gz-vp-go{background:#111;color:#fff;border-color:#111}.gz-vp-go:disabled{opacity:.45;cursor:not-allowed}';document.head.appendChild(s)}
    document.body.appendChild(modal);
    const area=modal.querySelector('.gz-vp-options'),state=modal.querySelector('.gz-vp-state'),go=modal.querySelector('.gz-vp-go');
    const vals=n=>[...new Set(vs.map(v=>v.options?.[n]).filter(Boolean))];
    const match=()=>vs.find(v=>Object.entries(v.options||{}).every(([k,v])=>selected[k]===v))||null;
    const compatible=(n,val)=>vs.some(v=>v.options?.[n]===val&&Object.entries(selected).every(([k,x])=>k===n||v.options?.[k]===x));
    const isAvailable=v=>!!v&&v.status==='Available';
    const refresh=()=>{current=match();const vi=modal.querySelector('[data-vp-image]'),vb=modal.querySelector('.gz-vp-image');if(vi&&vb){const u=current?.image_url||p.image_url||'';vi.src=u;vb.style.display=u?'block':'none'}area.querySelectorAll('button[data-n]').forEach(b=>{const on=selected[b.dataset.n]===b.dataset.v;b.classList.toggle('selected',on);b.classList.toggle('unavailable',!on&&!compatible(b.dataset.n,b.dataset.v))});const n=Math.max(1,Number(qty||1));if(!current){state.textContent='Select all options';state.className='gz-vp-state';go.disabled=true;return}const available=isAvailable(current);state.textContent=available?'✓ Available':'Out of Stock';state.className='gz-vp-state'+(available?' ok':'');go.disabled=!available};
    area.innerHTML=names.map(n=>'<div class="gz-vp-row"><label>'+esc(n)+'</label><div class="gz-vp-values">'+vals(n).map(v=>{const isColor=String(n).toLowerCase()==='color';const sw=isColor?'<span class="gz-vp-swatch" aria-hidden="true" style="background:'+colorHex(v)+'"></span>':'';return '<button type="button" data-n="'+esc(n)+'" data-v="'+esc(v)+'" class="'+(isColor?'gz-vp-color-btn':'')+'">'+sw+esc(v)+'</button>'}).join('')+'</div></div>').join('');
    area.querySelectorAll('button[data-n]').forEach(b=>b.onclick=()=>{selected[b.dataset.n]=b.dataset.v;refresh()});
    const close=()=>modal.remove();modal.querySelector('.gz-vp-close').onclick=close;modal.querySelector('.gz-vp-cancel').onclick=close;modal.querySelector('.gz-vp-backdrop').onclick=close;
    go.onclick=()=>{if(!current)return;const n=Math.max(1,Number(qty||1));if(!isAvailable(current)){notify('This variation is unavailable.');return}const price=Number(current.sale_price??current.regular_price??0);const item={product_id:p.id,variation_id:current.id,variation_options:current.options||{},name:p.name||'Product',image_url:current.image_url||p.image_url||'',price,unit_price:price,sku:current.sku||'',quantity:n};close();mode==='buy'?checkout([item]):add(item,n)};
    refresh();return true;
  }catch(e){console.warn('GrabZone variation picker:',e);return false}
}

function total(){return cart.reduce((s,i)=>s+Number(i.price||0)*Number(i.quantity||0),0)}

function ensureUI(){
 if($('gzCartButton'))return;
 const header=document.querySelector('.header');
 if(header){
   const existing=$('headerDm');
   let b=existing;
   if(!b){
     const actions=header.querySelector('.header-actions');
     b=document.createElement('button');
     b.className='btn btn-dark gz-cart-btn';
     b.type='button';
     if(actions) actions.appendChild(b); else header.appendChild(b);
   }
   b.id='gzCartButton';
   b.className='btn btn-dark gz-cart-btn';
   b.type='button';
   b.innerHTML='View Cart <span id="gzCartCount">0</span>';
   b.removeAttribute('href');b.removeAttribute('target');b.removeAttribute('rel');
   b.onclick=e=>{e.preventDefault();openDrawer()};
   const ref=$('refDm');
   if(ref){
     ref.textContent='View Cart';
     ref.removeAttribute('href');
     ref.removeAttribute('target');
     ref.removeAttribute('rel');
     ref.onclick=e=>{e.preventDefault();openDrawer()};
   }
 }
 const style=document.createElement('style');style.id='gzCartStyle';style.textContent=`.gz-cart-btn{border:0;cursor:pointer}.gz-cart-btn span{display:inline-grid;place-items:center;min-width:20px;height:20px;padding:0 5px;margin-left:6px;border-radius:99px;background:#fff;color:#111;font-size:10px}.gz-cart-drawer{position:fixed;inset:0;z-index:100000;display:none}.gz-cart-drawer.open{display:block}.gz-cart-backdrop{position:absolute;inset:0;background:rgba(0,0,0,.5);backdrop-filter:blur(3px)}.gz-cart-panel{position:absolute;right:0;top:0;bottom:0;width:min(430px,100%);background:#fff;padding:22px;display:flex;flex-direction:column;box-shadow:-20px 0 70px rgba(0,0,0,.18)}.gz-cart-head{display:flex;justify-content:space-between;align-items:center}.gz-cart-head h2{margin:0;font-size:22px}.gz-cart-close{border:0;background:#f1f1ef;border-radius:50%;width:36px;height:36px;font-size:20px;cursor:pointer}.gz-cart-items{overflow:auto;display:grid;gap:9px;margin:18px 0;flex:1;min-height:0;overscroll-behavior:contain}.gz-cart-item{display:grid;grid-template-columns:58px 1fr auto;gap:10px;align-items:center;border:1px solid #e5e5e2;border-radius:14px;padding:9px}.gz-cart-item img{width:58px;height:58px;object-fit:contain;border-radius:10px;background:#f7f7f5}.gz-cart-item strong{font-size:13px;display:block}.gz-cart-item small{display:block;color:#777;margin-top:3px}.gz-qty{display:flex;align-items:center;gap:5px;margin-top:7px}.gz-qty button{width:25px;height:25px;border:1px solid #ddd;background:#fff;border-radius:7px;cursor:pointer}.gz-cart-item .remove{border:0;background:none;color:#a00;font-size:11px;cursor:pointer}.gz-cart-foot{flex:0 0 auto;border-top:1px solid #e5e5e2;padding:15px 0 calc(8px + env(safe-area-inset-bottom));background:#fff}.gz-cart-total{display:flex;justify-content:space-between;font-weight:900;font-size:18px;margin-bottom:12px}.gz-cart-checkout{width:100%;border:0;background:#111;color:#fff;padding:14px;border-radius:12px;font-weight:900;cursor:pointer}.gz-card-actions{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-top:10px}.gz-card-actions button{border:1px solid #ddd;background:#fff;border-radius:9px;padding:9px 7px;font:inherit;font-size:11px;font-weight:850;cursor:pointer}.gz-card-actions button.buy{background:#111;color:#fff;border-color:#111}.gz-product-actions{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-top:18px}.gz-product-actions button{border:1px solid #ddd;background:#fff;border-radius:11px;padding:13px;font:inherit;font-weight:900;cursor:pointer}.gz-product-actions button.buy{background:#111;color:#fff;border-color:#111}.gz-qty-large{display:flex;align-items:center;gap:9px;margin-top:14px}.gz-qty-large button{width:38px;height:38px;border:1px solid #ddd;border-radius:10px;background:#fff;font-size:18px;cursor:pointer}.gz-qty-large span{min-width:30px;text-align:center;font-weight:900}.gz-product-benefits{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:14px}.gz-product-benefit{border:1px solid #ecece8;border-radius:12px;background:#fff;padding:10px 8px;text-align:center}.gz-product-benefit b{display:block;font-size:10px;font-weight:900}.gz-product-benefit span{display:block;margin-top:3px;font-size:9px;color:#888;line-height:1.25}/* Premium cart drawer refresh */
.gz-cart-panel{width:min(470px,100%);padding:26px 24px 18px;background:linear-gradient(180deg,#fbfbff 0%,#fff 36%);border-left:1px solid #e7e6ef;box-shadow:-24px 0 90px rgba(19,14,38,.2);animation:gzCartPanelIn .38s cubic-bezier(.2,.85,.25,1) both}
@keyframes gzCartPanelIn{from{transform:translateX(34px);opacity:.75}to{transform:translateX(0);opacity:1}}
.gz-cart-backdrop{background:rgba(12,13,24,.54);backdrop-filter:blur(7px)}
.gz-cart-head{align-items:flex-start;padding:2px 0 20px;border-bottom:1px solid #eeeaf5}
.gz-cart-heading{min-width:0}
.gz-cart-kicker{display:block;margin-bottom:7px;color:#7c3aed;font-size:9px;font-weight:950;letter-spacing:.15em}
.gz-cart-heading h2{display:flex;align-items:center;gap:8px;color:#171526;font-size:27px;letter-spacing:-.045em}
.gz-cart-heading-mark{display:inline-grid;place-items:center;width:24px;height:24px;border-radius:8px;background:#efe7ff;color:#762ce5;font-size:13px}
.gz-cart-heading p{margin:6px 0 0;color:#8b8798;font-size:12px}
.gz-cart-close{flex:none;width:38px;height:38px;border:1px solid #e8e5ef;background:#fff;color:#2b2638;border-radius:12px;box-shadow:0 3px 10px #22143b08;transition:transform .2s,background .2s}
.gz-cart-close:hover{transform:rotate(90deg);background:#f4efff}
.gz-cart-items{align-content:start;grid-auto-rows:max-content;gap:12px;margin:18px 0;padding:1px 3px 16px 1px}
.gz-cart-item{position:relative;grid-template-columns:90px minmax(0,1fr);gap:13px;align-items:start;border:1px solid #ece8f4;border-radius:19px;padding:12px;background:linear-gradient(145deg,#fff,#fcfaff);box-shadow:0 6px 20px rgba(39,24,74,.045);transition:transform .22s,border-color .22s,box-shadow .22s;animation:gzCartItemIn .35s ease both}
.gz-cart-item:hover{transform:translateY(-2px);border-color:#d9c9f5;box-shadow:0 12px 26px rgba(71,40,124,.09)}
@keyframes gzCartItemIn{from{opacity:0;transform:translateY(9px)}to{opacity:1;transform:translateY(0)}}
.gz-cart-item img{width:90px;height:100px;border-radius:14px;background:linear-gradient(145deg,#f1edfa,#faf9fd);padding:5px}
.gz-cart-item>div{min-width:0;padding:2px 0}
.gz-cart-item strong{font-size:12px;line-height:1.5;color:#242033;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.gz-cart-item small{font-size:10px;line-height:1.5;color:#898396}
.gz-cart-item> b{grid-column:2;grid-row:2;justify-self:start;margin-top:-4px;color:#21163b;font-size:14px}
.gz-qty{display:flex;align-items:center;gap:7px;margin-top:10px;flex-wrap:wrap}
.gz-qty button:not(.remove){width:29px;height:29px;border:1px solid #e5dff0;background:#fff;border-radius:9px;color:#35254f;font-size:15px;font-weight:800;transition:background .2s,border-color .2s}
.gz-qty button:not(.remove):hover{background:#f2eaff;border-color:#c9b2f0}
.gz-qty b{min-width:15px;text-align:center;font-size:12px;color:#302542}
.gz-cart-item .remove{margin-left:auto;padding:5px 0;color:#a14b66;font-size:10px;font-weight:800}
.gz-cart-foot{margin-top:auto;border-top:1px solid #ece8f4;padding:17px 0 calc(8px + env(safe-area-inset-bottom));background:transparent}
.gz-cart-total{font-size:13px;color:#81798f;margin-bottom:8px}
.gz-cart-total b{font-size:25px;color:#1d1730;letter-spacing:-.035em}
.gz-cart-foot-note{display:flex;align-items:center;gap:7px;margin:0 0 14px;color:#5e5670;font-size:11px}
.gz-cart-foot-dot{width:7px;height:7px;border-radius:50%;background:#10b981;box-shadow:0 0 0 4px #d1fae5}
.gz-cart-checkout{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:54px;padding:0 18px;border-radius:15px;background:linear-gradient(105deg,#6d28d9,#8b3cf0);box-shadow:0 10px 24px rgba(109,40,217,.22);font-size:13px;transition:transform .2s,box-shadow .2s}
.gz-cart-checkout:hover{transform:translateY(-2px);box-shadow:0 14px 28px rgba(109,40,217,.3)}
.gz-cart-checkout span:last-child{display:grid;place-items:center;width:29px;height:29px;border-radius:10px;background:#ffffff24;font-size:18px}
.gz-cart-secure{text-align:center;margin-top:11px;color:#aaa3b5;font-size:9px;letter-spacing:.025em}
@media(prefers-reduced-motion:reduce){.gz-cart-panel,.gz-cart-item{animation:none!important}.gz-cart-close,.gz-cart-checkout,.gz-cart-item{transition:none!important}}
@media(max-width:600px){.gz-product-benefits{grid-template-columns:1fr}.gz-cart-panel{left:0;right:0;top:auto;height:min(88vh,720px);bottom:0;width:100%;border-radius:22px 22px 0 0;padding:16px 13px calc(14px + env(safe-area-inset-bottom));box-shadow:0 -20px 70px rgba(0,0,0,.22)}.gz-cart-head h2{font-size:19px}.gz-cart-items{margin:12px 0}.gz-cart-item{grid-template-columns:52px minmax(0,1fr) auto;gap:8px;padding:8px;border-radius:12px}.gz-cart-item img{width:52px;height:52px}.gz-cart-item strong{font-size:11px}.gz-cart-item small{font-size:9px}.gz-cart-total{font-size:16px}.gz-cart-checkout{min-height:48px}.gz-variation-picker{align-items:flex-end!important;padding:0!important}.gz-vp-card{width:100%!important;max-height:88vh!important;border-radius:22px 22px 0 0!important;padding:20px 15px calc(16px + env(safe-area-inset-bottom))!important}.gz-vp-values button{min-height:42px!important;padding:9px 12px!important}.gz-vp-actions{position:sticky;bottom:0;background:#fff;padding-top:10px}.gz-vp-actions button{min-height:46px!important}}`;document.head.appendChild(style);
 const d=document.createElement('div');d.id='gzCartDrawer';d.className='gz-cart-drawer';d.innerHTML=`<div class="gz-cart-backdrop"></div><aside class="gz-cart-panel"><div class="gz-cart-head"><div class="gz-cart-heading"><span class="gz-cart-kicker">GRABZONE • YOUR PICKS</span><h2>Your Cart <span class="gz-cart-heading-mark">✦</span></h2><p>Everything you picked, in one place.</p></div><button class="gz-cart-close" aria-label="Close cart">×</button></div><div id="gzCartItems" class="gz-cart-items"></div><div class="gz-cart-foot"><div class="gz-cart-total"><span>Subtotal</span><b id="gzCartTotal">৳0</b></div><div class="gz-cart-foot-note"><span class="gz-cart-foot-dot"></span>Cash on Delivery available</div><button id="gzCartCheckout" class="gz-cart-checkout"><span>Proceed to Checkout</span><span aria-hidden="true">→</span></button><div class="gz-cart-secure">🔒 Secure checkout · GrabZone</div></div></aside>`;document.body.appendChild(d);d.querySelector('.gz-cart-backdrop').onclick=closeDrawer;d.querySelector('.gz-cart-close').onclick=closeDrawer;$('gzCartCheckout').onclick=()=>{if(cart.length)checkout(cart);};renderDrawer()
}
function openDrawer(){cart=read();ensureUI();renderDrawer();$('gzCartDrawer').classList.add('open');document.body.style.overflow='hidden'}
function closeDrawer(){const d=$('gzCartDrawer');if(d)d.classList.remove('open');document.body.style.overflow=''}
function renderDrawer(){const box=$('gzCartItems');if(!box)return;if(!cart.length){box.innerHTML='<div style="padding:30px 5px;text-align:center;color:#777">Your cart is empty.</div>';$('gzCartTotal').textContent=money(0);return}box.innerHTML=cart.map(i=>{const vo=i.variation_options&&typeof i.variation_options==='object'?Object.entries(i.variation_options).map(([k,v])=>esc(k)+': '+esc(v)).join(' · '):'';const sku=i.sku||i.variation_sku||'';return `<div class="gz-cart-item"><img src="${esc(i.image_url)}" alt=""><div><strong>${esc(i.name)}</strong><small>${vo?vo+' · ':''}${sku?'SKU: '+esc(sku)+' · ':''}${money(i.price)} each</small><div class="gz-qty"><button data-act="dec" data-id="${esc(cartKey(i))}">−</button><b>${i.quantity}</b><button data-act="inc" data-id="${esc(cartKey(i))}">+</button><button class="remove" data-act="remove" data-id="${esc(cartKey(i))}">Remove</button></div></div><b>${money(i.price*i.quantity)}</b></div>`}).join('');$('gzCartTotal').textContent=money(total());box.querySelectorAll('[data-act]').forEach(b=>b.onclick=()=>{const id=b.dataset.id;if(b.dataset.act==='remove')remove(id);else{const x=cart.find(i=>cartKey(i)===id);setQty(id,(x?.quantity||1)+(b.dataset.act==='inc'?1:-1))}})
}
function update(){cart=read();const count=cart.reduce((s,i)=>s+Number(i.quantity||0),0);['gzCartCount','cartCount'].forEach(id=>{const el=$(id);if(el){el.textContent=count||'';el.classList.toggle('show',count>0)}});renderDrawer();window.dispatchEvent(new CustomEvent('grabzone:cart-updated',{detail:{count,items:cart.length}}))}
async function productData(id){if(!sb)return null;const{data}=await sb.from('products').select('id,name,price,image_url,published').eq('id',id).maybeSingle();return data||null}
function decorateCards(){const grid=$('products');if(!grid)return;grid.querySelectorAll('.product-card').forEach(card=>{if(card.querySelector('.gz-card-actions'))return;const href=card.getAttribute('href')||'';const id=new URL(href,location.href).searchParams.get('id');if(!id)return;const name=card.querySelector('.product-name')?.textContent.trim()||'Product';const priceText=card.querySelector('.price')?.textContent||'';const price=Number((priceText.match(/[0-9][0-9,]*/)||['0'])[0].replace(/,/g,''));const image=card.querySelector('img')?.src||'';const a=document.createElement('div');a.className='gz-card-actions';a.innerHTML='<button type="button">Add to Cart</button><button type="button" class="buy">Buy Now</button>';card.appendChild(a);a.children[0].onclick=e=>{e.preventDefault();e.stopPropagation();chooseVariant({id,name,image_url:image,price},1,'add')};a.children[1].onclick=e=>{e.preventDefault();e.stopPropagation();chooseVariant({id,name,image_url:image,price},1,'buy')}})}
async function decorateProduct(){const detail=$('productDetail');if(!detail||detail.dataset.gzCartDecorated==='1'||!detail.querySelector('h1'))return;const id=new URLSearchParams(location.search).get('id');if(!id)return;const p=await productData(id);if(!p)return;const box=detail.querySelector('.dm-box');if(!box)return;detail.dataset.gzCartDecorated='1';box.innerHTML=`<strong>Ready to order?</strong><p>Choose a quantity, add it to your cart, or buy it now. Payment is Cash on Delivery.</p><div class="gz-qty-large"><button type="button" id="gzProductDec">−</button><span id="gzProductQty">1</span><button type="button" id="gzProductInc">+</button></div><div class="gz-product-actions"><button type="button" id="gzProductAdd">Add to Cart</button><button type="button" class="buy" id="gzProductBuy">Buy Now</button></div><div class="gz-product-benefits"><div class="gz-product-benefit"><b>Cash on Delivery</b><span>Pay when you receive</span></div><div class="gz-product-benefit"><b>Secure Shopping</b><span>Shop with confidence</span></div><div class="gz-product-benefit"><b>Bangladesh Delivery</b><span>Delivery available across Bangladesh</span></div></div>`;let q=1;const set=()=>{$('gzProductQty').textContent=q};$('gzProductDec').onclick=()=>{q=Math.max(1,q-1);set()};$('gzProductInc').onclick=()=>{q++;set()};$('gzProductAdd').onclick=()=>chooseVariant({id:p.id,name:p.name,image_url:p.image_url,price:Number(p.price)},q,'add');$('gzProductBuy').onclick=()=>chooseVariant({id:p.id,name:p.name,image_url:p.image_url,price:Number(p.price)},q,'buy')}
function observe(){const grid=$('products');if(grid)new MutationObserver(decorateCards).observe(grid,{childList:true,subtree:true});const detail=$('productDetail');if(detail)new MutationObserver(decorateProduct).observe(detail,{childList:true,subtree:true});decorateCards();decorateProduct()}
document.addEventListener('DOMContentLoaded',()=>{ensureUI();observe();update()});
window.GrabZoneCart={add,checkout,open:openDrawer,chooseVariant};
})();