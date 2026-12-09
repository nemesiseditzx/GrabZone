/*!
 * GrabZone — panel motion (admin + vendor)
 * Adds the body class, staggered reveals, topbar state and control feedback.
 * Nothing here touches existing logic: it only observes and toggles classes.
 * Fail-safe: a throttled DOM sweep reveals anything the observer missed.
 */
(function () {
  "use strict";

  if (window.__gztLoaded) return;
  window.__gztLoaded = true;

  var body = document.body;
  if (!body) return;

  var reduced =
    (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) ||
    /(?:^|[?&])motion=off(?:&|$)/.test(location.search);

  body.classList.add("gz-theme");

  if (reduced) {
    var style = document.createElement("style");
    style.textContent =
      ".gzt-reveal{opacity:1!important;transform:none!important;transition:none!important}";
    document.head.appendChild(style);
    return;
  }

  var VIEW = { y: 0, h: window.innerHeight };
  var io = null;

  if ("IntersectionObserver" in window) {
    io = new IntersectionObserver(
      function (entries) {
        for (var i = 0; i < entries.length; i++) {
          if (entries[i].isIntersecting) entries[i].target.classList.add("gzt-in");
        }
      },
      { rootMargin: "0px 0px -6% 0px", threshold: 0.05 }
    );
  }

  var SELECTOR = [
    ".panel",
    ".stat",
    ".quick",
    ".gz-kpi",
    ".gz-card",
    ".gz-stat",
    ".gz-setting-card",
    ".gz-editor-section",
    ".item",
    ".notice",
    ".admin-gallery-item",
    ".page-title",
    ".stats",
    ".gz-analytics-head"
  ].join(",");

  function decorate() {
    var nodes = document.querySelectorAll(SELECTOR);
    var seen = {};

    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.classList.contains("gzt-reveal")) continue;

      el.classList.add("gzt-reveal");

      /* stagger within the same parent, capped so long lists do not crawl */
      var parent = el.parentElement;
      if (parent) {
        var key = parent.__gztKey || (parent.__gztKey = "k" + i);
        seen[key] = (seen[key] || 0) + 1;
        el.style.setProperty("--gzt-delay", Math.min(seen[key] - 1, 6) * 55 + "ms");
      }

      /* already visible or scrolled past: show immediately */
      var r = el.getBoundingClientRect();
      if (r.top < VIEW.h * 1.05) el.classList.add("gzt-in");
      else if (io) io.observe(el);
    }
  }

  /* safety sweep: after a tab switch or a DOM swap nothing may stay hidden */
  var lastSweep = 0;
  function sweep() {
    var now = Date.now();
    if (now - lastSweep < 220) return;
    lastSweep = now;

    var pending = document.querySelectorAll(".gzt-reveal:not(.gzt-in)");
    for (var i = 0; i < pending.length; i++) {
      if (pending[i].getBoundingClientRect().top < VIEW.h * 1.05) {
        pending[i].classList.add("gzt-in");
      }
    }
  }

  function onScroll() {
    VIEW.y = window.scrollY || window.pageYOffset || 0;
    body.classList.toggle("gz-topbar-scrolled", VIEW.y > 12);
    sweep();
  }

  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", function () {
    VIEW.h = window.innerHeight;
    sweep();
  });

  /* tabs swap content without a reload — re-decorate after every click */
  document.addEventListener(
    "click",
    function (ev) {
      var tab = ev.target && ev.target.closest && ev.target.closest(".side-link, .tab, [data-tab]");
      if (!tab) return;
      setTimeout(function () {
        decorate();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }, 60);
    },
    true
  );

  if ("MutationObserver" in window) {
    var queued = 0;
    var mo = new MutationObserver(function () {
      if (queued) return;
      queued = requestAnimationFrame(function () {
        queued = 0;
        decorate();
      });
    });
    mo.observe(document.body, { childList: true, subtree: true });
  }

  VIEW.h = window.innerHeight;
  decorate();
  onScroll();
})();
