/* GrabZone site-wide friendly microcopy. Exact-text replacements only; product/customer data is never rewritten. */
(() => {
  'use strict';
  const defaults = {
    enabled: true,
    messages: {
      "No products found": "এখনো কিছু মেলেনি—আরেকবার খুঁজে দেখি? 🔎",
      "No products found.": "এখনো কিছু মেলেনি—আরেকবার খুঁজে দেখি? 🔎",
      "Your cart is empty": "কার্টটা একদম খালি—একটু shopping করে ভরুন! 🛒",
      "Your cart is empty.": "কার্টটা একদম খালি—একটু shopping করে ভরুন! 🛒",
      "No orders yet": "এখনো কোনো অর্ডার নেই—প্রথমটা দিতে প্রস্তুত? 📦",
      "No orders yet.": "এখনো কোনো অর্ডার নেই—প্রথমটা দিতে প্রস্তুত? 📦",
      "No reviews yet": "এখনো কেউ review দেয়নি—আপনার মতামতই প্রথম হতে পারে! ⭐",
      "No reviews yet.": "এখনো কেউ review দেয়নি—আপনার মতামতই প্রথম হতে পারে! ⭐",
      "No rewards available": "এখনো reward আসেনি—GrabPoints জমাতে থাকুন! 🎁",
      "No rewards available.": "এখনো reward আসেনি—GrabPoints জমাতে থাকুন! 🎁",
      "No products in this category": "এই category-তে আপাতত product নেই—অন্য category দেখে আসুন! 🧭",
      "No products in this category.": "এই category-তে আপাতত product নেই—অন্য category দেখে আসুন! 🧭",
      "Loading...": "একটু অপেক্ষা—GrabZone জিনিসগুলো গুছিয়ে আনছে… ⏳",
      "Loading…": "একটু অপেক্ষা—GrabZone জিনিসগুলো গুছিয়ে আনছে… ⏳",
      "Search products": "কী খুঁজছেন? নাম লিখুন… 🔎",
      "Search products...": "কী খুঁজছেন? নাম লিখুন… 🔎",
      "Add to Cart": "কার্টে রাখুন 🛒",
      "Added to cart": "কার্টে ঢুকেছে—এবার আর ভুলে যাবেন না! 😄",
      "Out of stock": "স্টক শেষ—পণ্যটাও একটু ছুটি নিয়েছে। 😅",
      "Out of Stock": "স্টক শেষ—পণ্যটাও একটু ছুটি নিয়েছে। 😅",
      "Sold out": "স্টক শেষ—পণ্যটাও একটু ছুটি নিয়েছে। 😅",
      "Order confirmed": "অর্ডার কনফার্ম—এবার parcel-এর অপেক্ষা! 🎉",
      "Order Confirmed": "অর্ডার কনফার্ম—এবার parcel-এর অপেক্ষা! 🎉",
      "Order placed successfully": "অর্ডার হয়ে গেছে—ফোনটা কাছে রাখুন! 📦",
      "Order placed successfully.": "অর্ডার হয়ে গেছে—ফোনটা কাছে রাখুন! 📦",
      "Pending": "অর্ডার লাইনে আছে—পরের ধাপের অপেক্ষা। ⏳",
      "Processing": "প্যাকিং টিম কাজ করছে—parcel প্রস্তুত হচ্ছে! 📦",
      "Shipped": "parcel পথে—এবার tracking-এ নজর রাখুন! 🚚",
      "Out for delivery": "ডেলিভারি ভাই কাছাকাছি—ফোনটা silent-এ রাখবেন না! 📱",
      "Delivered": "পৌঁছে গেছে—এবার আনন্দের পালা! 🎉",
      "Cancelled": "অর্ডার বাতিল হয়েছে—কোনো সমস্যা হলে support-এ জানান।",
      "Insufficient GrabPoints": "GrabPoints একটু কম—আরও জমালে redeem করতে পারবেন! 🪙",
      "Mystery Box": "রহস্যের বাক্স—ভাগ্য খুলবে কি? 🎁",
      "Open Mystery Box": "বাক্স খুলুন—চমক অপেক্ষায়! 🎁",
      "No Mystery Box available": "এখন কোনো Mystery Box নেই—পরে আবার দেখুন! 🎁",
      "Vendor approved": "আপনার vendor account অনুমোদিত—এবার দোকান সাজান! 🏪",
      "No products listed yet": "এখনো product নেই—প্রথম listing-টাই শুরু হোক! 🛍️",
      "Low stock": "স্টক কমে এসেছে—সময়মতো refill করুন! 📦",
      "Application pending": "আবেদন review হচ্ছে—একটু ধৈর্য ধরুন। ⏳",
      "Settings saved": "সেটিংস সংরক্ষিত—সব ঠিকঠাক! ✅",
      "Something went wrong": "একটু সমস্যা হয়েছে—আবার চেষ্টা করুন। 🔧",
      "Network error": "Internet connection একটু check করুন—তারপর আবার চেষ্টা! 📶",
      "Page not found": "এই পেজটা খুঁজে পেলাম না—homepage-এ ফিরে যাই? 🧭",
      "Access denied": "এই অংশে ঢোকার অনুমতি নেই—সঠিক account দিয়ে চেষ্টা করুন। 🔐",
      "Welcome back": "আবার স্বাগতম—আপনার GrabZone account প্রস্তুত! 👋",
      "Create account": "নতুন account খুলুন—GrabZone-এ স্বাগতম! ✨",
      "Sign in": "Account-এ ঢুকুন—আপনার order-গুলো অপেক্ষায়! 🔐",
      "Profile updated": "প্রোফাইল আপডেট হয়েছে—তথ্যগুলো ঠিকঠাক! ✅",
      "Address saved": "ঠিকানা সংরক্ষিত—parcel এবার সঠিক পথ চিনবে! 📍",
      "Track your order": "Parcel কোথায়? Tracking-এ দেখে নিন! 🚚",
      "No active orders": "এখন কোনো active order নেই—পরের parcel-এর অপেক্ষা! 📦",
      "Submit feedback": "আপনার মতামত পাঠান—আমরা শুনছি! 💬",
      "Thank you for your feedback": "মতামতের জন্য ধন্যবাদ—GrabZone আরও ভালো হবে! 🙌",
      "No tickets yet": "এখনো support ticket নেই—প্রয়োজন হলে আমরা আছি! 🎧",
      "Contact support": "সহায়তা দরকার? Support-এ যোগাযোগ করুন! 🎧",
      "Vendor dashboard": "আপনার দোকানের control room—চলুন কাজ শুরু করি! 🏪",
      "Add product": "নতুন product যোগ করুন—দোকানটা সাজান! 🛍️",
      "Product published": "Product live হয়েছে—এবার customer-দের নজরে! 🎉",
      "Application submitted": "আবেদন জমা হয়েছে—এখন review-এর পালা! ⏳",
      "Payment failed": "Payment সম্পন্ন হয়নি—তথ্য দেখে আবার চেষ্টা করুন।",
      "Order failed": "অর্ডার সম্পন্ন হয়নি—আবার চেষ্টা করুন বা support-এ জানান।",
      "Try again": "আবার চেষ্টা করুন 🔁",
      "Save changes": "পরিবর্তন সংরক্ষণ করুন 💾",
      "Saved successfully": "সেভ হয়েছে—কাজটা সম্পন্ন! ✅",
      "No notifications": "এখন কোনো notification নেই—সব শান্ত! 🔔"
    }
  };
  window.GZ_SITE_FUN_DEFAULTS = defaults;
  const state = { ...defaults, messages: { ...defaults.messages } };
  const skip = new Set(['SCRIPT','STYLE','TEXTAREA','INPUT','OPTION','SELECT','CODE','PRE','NOSCRIPT']);
  function applyText(root=document.body) {
    if (!state.enabled || !root) return;
    const nodes = root.querySelectorAll ? (root.matches ? [root, ...root.querySelectorAll('*')] : root.querySelectorAll('*')) : [];
    for (const el of nodes) {
      if (skip.has(el.tagName) || el.closest('[data-gz-fun-ignore]')) continue;
      if (el.children.length) continue;
      const original = (el.textContent || '').trim();
      if (!original) continue;
      const replacement = state.messages[original];
      if (typeof replacement === 'string' && replacement.trim() && replacement !== original) {
        el.textContent = replacement;
      }
    }
    for (const el of root.querySelectorAll ? root.querySelectorAll('input[placeholder],textarea[placeholder]') : []) {
      const original = el.getAttribute('placeholder');
      if (original && typeof state.messages[original] === 'string') el.setAttribute('placeholder', state.messages[original]);
    }
  }
  async function load() {
    if (/^\/(?:admin|vendor-admin|marketplace-admin-orders|marketplace-vendor-control-v2|vendor-dashboard)(?:\.html)?$/i.test(location.pathname)) return;
    try {
      const res = await fetch('/api/marketplace/fun-config', { credentials:'same-origin', cache:'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      const content = data.siteContent || {};
      state.enabled = content.enabled !== false;
      state.messages = { ...defaults.messages, ...(content.messages || {}) };
    } catch (e) { console.warn('GrabZone friendly content unavailable; defaults retained.', e); }
    applyText();
    if (window.MutationObserver && document.body) {
      const observer = new MutationObserver(records => {
        for (const record of records) {
          if (record.type === 'childList') {
            for (const node of record.addedNodes) if (node.nodeType === 1) applyText(node);
          } else if (record.type === 'characterData') {
            const parent = record.target.parentElement;
            if (parent && !skip.has(parent.tagName)) {
              const original = (parent.textContent || '').trim();
              if (state.messages[original]) parent.textContent = state.messages[original];
            }
          }
        }
      });
      observer.observe(document.body, { childList:true, subtree:true, characterData:true });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', load, { once:true });
  else load();
})();