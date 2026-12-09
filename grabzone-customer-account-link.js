(()=>{
'use strict';
if(document.querySelector('a[href="/account"],a[href="/account/"]'))return;
const header=document.querySelector('header')||document.querySelector('[role="banner"]');
if(!header)return;
const nav=header.querySelector('nav')||header.querySelector('.nav-links')||header.querySelector('.navbar-nav')||header;
/* The link used to ship its own white fill and orange border inline, so it read
   as a permanently selected tab next to the plain nav links. Styling now lives
   in one stylesheet: neutral by default, pill only on hover/focus/current page. */
if(!document.getElementById('gz-account-entry-style')){
  const style=document.createElement('style');
  style.id='gz-account-entry-style';
  style.textContent=[
    '.gz-account-entry{display:inline-flex;align-items:center;justify-content:center;margin-inline:8px;',
    'padding:8px 12px;border:0;border-radius:999px;background:transparent;color:inherit;',
    'font:800 12px/1.2 system-ui;text-decoration:none;white-space:nowrap;',
    'transition:background .18s ease,box-shadow .18s ease,color .18s ease}',
    /* box-shadow instead of a border: no 1px layout shift against the siblings */
    '.gz-account-entry:hover,.gz-account-entry:focus-visible{box-shadow:inset 0 0 0 1px #f47721;background:#fff;color:#f47721}',
    '.gz-account-entry[aria-current="page"]{box-shadow:inset 0 0 0 1px #f47721;background:#fff;color:#f47721}'
  ].join('');
  document.head.appendChild(style);
}
const link=document.createElement('a');
link.href='/account';
link.className='gz-account-entry';
link.textContent='My Account';
link.setAttribute('aria-label','Open your GrabZone customer account');
if(location.pathname.replace(/\/index\.html$/,'/').startsWith('/account'))link.setAttribute('aria-current','page');
nav.appendChild(link);
})();
