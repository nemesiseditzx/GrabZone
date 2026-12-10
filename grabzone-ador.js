/*!
 * GrabZone Atelier motion layer (UI v3).
 *
 * Adds life without touching markup structure or business logic: hero entrance,
 * staggered section reveal, slow image parallax, magnetic primary buttons, a soft page
 * fade and an animated notice ticker. Everything is skipped for reduced-motion users
 * and nothing here mutates text or data.
 */
(function () {
  "use strict";

  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function boot() {
    document.body.classList.add("ador-ready");
    if (reduce) return;

    heroEntrance();
    parallax();
    reveal();
    magnetic();
    ticker();
  }

  /* ---------- hero ---------- */
  function heroEntrance() {
    var hero = document.querySelector(".hero, [class*='hero-'], #hero, .gz-hero");
    if (!hero) return;
    hero.classList.add("ador-hero");
    var kids = hero.querySelectorAll("h1, .hero-title, .eyebrow, p, .btn, .hero-cta");
    Array.prototype.forEach.call(kids, function (el, i) {
      el.style.setProperty("--ador-delay", (i * 90) + "ms");
      el.classList.add("ador-hero-in");
    });
  }

  /* ---------- parallax on the hero media ---------- */
  function parallax() {
    var media = document.querySelector(".hero img, .gz-billboard img, .hero-media img, [class*='hero'] img");
    if (!media) return;
    var raf = null;
    function onScroll() {
      if (raf) return;
      raf = requestAnimationFrame(function () {
        raf = null;
        var y = Math.min(window.scrollY || 0, 700);
        media.style.transform = "translate3d(0," + (y * 0.06).toFixed(2) + "px,0) scale(1.02)";
      });
    }
    window.addEventListener("scroll", onScroll, { passive: true });
  }

  /* ---------- staggered reveal ---------- */
  function reveal() {
    if (!("IntersectionObserver" in window)) return;
    var SEL = [
      "main > section",
      ".product-card",
      ".mp-product",
      ".gz-home-brand-card",
      ".detail-grid",
      ".panel",
      ".card",
      ".gz-v2-panel",
      ".step"
    ].join(",");

    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e, i) {
        if (!e.isIntersecting) return;
        var el = e.target;
        el.style.transitionDelay = Math.min(i * 55, 260) + "ms";
        el.classList.add("ador-in");
        io.unobserve(el);
      });
    }, { rootMargin: "0px 0px -6% 0px", threshold: 0.05 });

    var seen = new WeakSet();
    function arm(root) {
      (root || document).querySelectorAll(SEL).forEach(function (el) {
        if (seen.has(el)) return;
        if (el.closest(".gz-vp-card, [role=dialog]")) return;
        seen.add(el);
        if (el.getBoundingClientRect().top < window.innerHeight * 0.92) return; // already visible
        el.classList.add("ador-wait");
        io.observe(el);
      });
    }
    arm(document);
    var t = null;
    new MutationObserver(function () {
      if (t) return;
      t = setTimeout(function () { t = null; arm(document); }, 180);
    }).observe(document.body, { childList: true, subtree: true });
  }

  /* ---------- magnetic primary buttons ---------- */
  function magnetic() {
    if (!window.matchMedia("(hover: hover)").matches) return;
    document.addEventListener("pointermove", function (e) {
      var btn = e.target && e.target.closest && e.target.closest(".btn-dark, .dark-btn");
      if (!btn) return;
      var r = btn.getBoundingClientRect();
      var dx = (e.clientX - (r.left + r.width / 2)) / r.width;
      var dy = (e.clientY - (r.top + r.height / 2)) / r.height;
      btn.style.transform = "translate3d(" + (dx * 4).toFixed(1) + "px," + (dy * 3 - 1).toFixed(1) + "px,0)";
    }, { passive: true });
    document.addEventListener("pointerleave", function () {
      document.querySelectorAll(".btn-dark, .dark-btn").forEach(function (b) { b.style.transform = ""; });
    }, true);
  }

  /* ---------- notice ticker ---------- */
  function ticker() {
    var track = document.querySelector(".gzNoticeTrack, [class*='notice-track'], [class*='ticker']");
    if (!track) return;
    track.classList.add("ador-ticker");
    if (track.dataset.adorTicker === "1") return;
    track.dataset.adorTicker = "1";
    // duplicate the children once so the loop is seamless, without touching text
    var kids = Array.prototype.slice.call(track.children);
    if (!kids.length) return;
    kids.forEach(function (k) { track.appendChild(k.cloneNode(true)); });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  window.GrabZoneAdor = { reduce: reduce };
})();
