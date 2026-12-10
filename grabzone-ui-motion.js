/*!
 * GrabZone unified motion layer.
 *
 * Adds: staggered scroll reveal, header elevation on scroll, smooth in-page anchors,
 * and a fade-in class once the document is interactive. Nothing here changes layout or
 * business behaviour, and every effect is skipped for prefers-reduced-motion users.
 */
(function () {
  "use strict";

  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function markReady() {
    document.body.classList.add("gz-ui-ready");
    setTimeout(function () { document.body.classList.add("gz-ui-settled"); }, 450);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", markReady);
  else markReady();

  /* -------- header elevation -------- */
  var lastY = window.scrollY || 0;
  function onScroll() {
    var y = window.scrollY || 0;
    document.body.classList.toggle("gz-elev", y > 8);
    lastY = y;
  }
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  /* -------- scroll reveal -------- */
  if (reduce || !("IntersectionObserver" in window)) return;

  var seen = new WeakSet();
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry, i) {
      if (!entry.isIntersecting) return;
      var el = entry.target;
      el.style.transitionDelay = Math.min(i * 60, 240) + "ms";
      el.classList.add("gz-rev-in");
      io.unobserve(el);
    });
  }, { rootMargin: "0px 0px -8% 0px", threshold: 0.06 });

  var SELECTOR = [
    "main > section",
    ".product-card",
    ".mp-product",
    ".gz-home-brand-card",
    ".detail-grid",
    ".gz-v2-panel",
    ".panel",
    ".card"
  ].join(",");

  function arm(root) {
    (root || document).querySelectorAll(SELECTOR).forEach(function (el) {
      if (seen.has(el)) return;
      if (el.closest(".gz-vp-card, [role=dialog]")) return;
      var r = el.getBoundingClientRect();
      // already on screen: leave it alone so nothing flickers on load
      if (r.top < window.innerHeight * 0.9) { seen.add(el); return; }
      seen.add(el);
      el.classList.add("gz-rev");
      io.observe(el);
    });
  }

  arm(document);
  var pending = null;
  new MutationObserver(function () {
    if (pending) return;
    pending = setTimeout(function () { pending = null; arm(document); }, 160);
  }).observe(document.body, { childList: true, subtree: true });

  /* -------- smooth in-page anchors -------- */
  document.addEventListener("click", function (e) {
    var a = e.target && e.target.closest && e.target.closest('a[href^="#"]');
    if (!a) return;
    var id = a.getAttribute("href");
    if (!id || id === "#") return;
    var target = document.querySelector(id);
    if (!target) return;
    e.preventDefault();
    target.scrollIntoView({ behavior: "smooth", block: "start" });
    history.replaceState(null, "", id);
  });
})();
