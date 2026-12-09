/*!
 * GrabZone — brand motion layer (additive, removable)
 *
 * One rAF loop, one cached scroll value, transform/opacity only.
 * Every change is applied at runtime, so the existing markup and the
 * JS-generated product grid stay untouched.
 *
 * Kill switches:
 *   ?motion=off            on the URL
 *   window.GZM_MOTION=false before load
 *   prefers-reduced-motion  (checked automatically)
 */
(function () {
  "use strict";

  if (window.__gzmMotionLoaded) return;
  window.__gzmMotionLoaded = true;

  var reduced =
    (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) ||
    window.GZM_MOTION === false ||
    /(?:^|[?&])motion=off(?:&|$)/.test(location.search);

  var body = document.body;
  if (!body) return;

  body.classList.add("gzm-on");
  if (reduced) body.classList.add("gzm-reduced");
  if (/(?:^|[?&])motion=subtle(?:&|$)/.test(location.search)) body.classList.add("gzm-subtle");

  /* ---------------------------------------------------------- view cache */
  var VIEW = { y: 0, h: window.innerHeight, docH: 1, heroH: 600, ticking: false };

  function measure() {
    VIEW.h = window.innerHeight;
    VIEW.docH = Math.max(1, document.documentElement.scrollHeight - VIEW.h);
    var hero = document.querySelector(".hero");
    VIEW.heroH = hero ? hero.getBoundingClientRect().height : VIEW.h;
  }

  /* ------------------------------------------------------ scroll progress */
  var progress = null;
  if (!reduced) {
    progress = document.createElement("div");
    progress.id = "gzmProgress";
    progress.setAttribute("aria-hidden", "true");
    document.body.appendChild(progress);
  }

  /* ------------------------------------------------------------- ticker */
  function buildTicker() {
    if (document.getElementById("gzmTicker")) return;
    var anchor = document.querySelector(".hero");
    if (!anchor || !anchor.parentNode) return;

    var words = [
      "গ্ৰ্যাবজোন",
      "Cash on Delivery",
      "৬৪ জেলা ডেলিভারি",
      "GrabPoints রিওয়ার্ডস",
      "৭ দিনে রিটার্ন",
      "Featured Stores",
      "সহজ অর্ডার",
      "Bangladesh"
    ];

    var strip = document.createElement("div");
    strip.id = "gzmTicker";
    strip.setAttribute("aria-hidden", "true");

    var track = document.createElement("div");
    track.className = "gzm-ticker-track";

    var html = "";
    for (var pass = 0; pass < 2; pass++) {
      for (var i = 0; i < words.length; i++) {
        html +=
          '<span class="gzm-ticker-item"><b>✦</b>' +
          words[i].replace(/[<>&]/g, function (c) {
            return { "<": "&lt;", ">": "&gt;", "&": "&amp;" }[c];
          }) +
          "</span>";
      }
    }
    track.innerHTML = html;
    strip.appendChild(track);
    anchor.parentNode.insertBefore(strip, anchor.nextSibling);
  }

  /* ---------------------------------------------------- mobile sticky CTA */
  function buildStickyCta() {
    if (document.getElementById("gzmStickyCta")) return;
    var bar = document.createElement("div");
    bar.id = "gzmStickyCta";
    bar.innerHTML =
      '<a class="gzm-cta-primary" href="#shop">শপ করুন</a>' +
      '<a class="gzm-cta-ghost" href="/checkout">চেকআউট</a>';
    document.body.appendChild(bar);
  }

  /* --------------------------------------------------------- reveal groups */
  var REVEAL_SELECTOR = [
    ".hero-copy > *",
    ".section-head",
    ".product-card",
    ".step",
    ".offer-strip",
    ".gz-points-section > *",
    ".trust",
    "footer > *"
  ].join(",");

  var io = null;
  /* Safety net: IntersectionObserver alone misses elements when the reader
     jumps (anchor links, restored scroll). Everything queued here is also
     swept each frame, so nothing can stay invisible. */
  var pendingEls = [];

  function queueReveal(el) {
    if (pendingEls.indexOf(el) === -1) pendingEls.push(el);
    if (io) io.observe(el);
  }

  function flushPending() {
    /* Sweep the live DOM instead of trusting bookkeeping: after a jump,
       a re-render or a DOM swap the queue can be stale, and a stuck element
       means an invisible product photo. Throttled to ~4 sweeps a second. */
    var now = Date.now();
    if (now - lastSweep < 220) return;
    lastSweep = now;

    var list = document.querySelectorAll(
      "[data-gzm-reveal]:not(.gzm-in), .gzm-mask:not(.gzm-in), [data-gzm-wipe]:not(.gzm-in)"
    );
    for (var i = 0; i < list.length; i++) {
      var r = list[i].getBoundingClientRect();
      /* 1.05, not 0.95: footer rows land just inside the viewport edge and a
         narrower threshold left them stranded at opacity 0. */
      if (r.top < VIEW.h * 1.05) list[i].classList.add("gzm-in");
    }
  }

  var lastSweep = 0;

  if ("IntersectionObserver" in window && !reduced) {
    io = new IntersectionObserver(
      function (entries) {
        for (var i = 0; i < entries.length; i++) {
          var e = entries[i];
          if (!e.isIntersecting) continue;
          e.target.classList.add("gzm-in");
          io.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.06 }
    );
  }

  function decorate(root) {
    if (reduced || !io) return;
    var nodes = (root || document).querySelectorAll(REVEAL_SELECTOR);
    var groups = {};

    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.hasAttribute("data-gzm-reveal")) continue;
      if (el.closest("#gzmTicker")) continue;

      el.setAttribute("data-gzm-reveal", "");

      /* stagger siblings inside the same parent */
      var parent = el.parentElement;
      if (parent) {
        var key = parent.__gzmKey;
        if (!key) {
          key = parent.__gzmKey = "p" + i + "_" + nodes.length;
        }
        groups[key] = (groups[key] || 0) + 1;
        var index = Math.min(groups[key] - 1, 8);
        el.style.setProperty("--gzm-delay", index * 70 + "ms");
      }

      /* Already on screen or scrolled past (grid re-renders happen while the
         reader is further down): show it now instead of waiting forever. */
      var rect = el.getBoundingClientRect();
      if (rect.top < VIEW.h * 0.9) el.classList.add("gzm-in");
      else queueReveal(el);
    }
  }

  /* ---------------------------------------------------------------- tilt */
  var fine = window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches;

  function bindTilt() {
    if (reduced || !fine) return;
    var cards = document.querySelectorAll(".product-card:not([data-gzm-tilt])");
    for (var i = 0; i < cards.length; i++) {
      (function (card) {
        card.setAttribute("data-gzm-tilt", "");
        var raf = 0;
        var lastX = 0;
        var lastY = 0;

        function apply() {
          raf = 0;
          var r = card.getBoundingClientRect();
          var px = (lastX - r.left) / Math.max(1, r.width) - 0.5;
          var py = (lastY - r.top) / Math.max(1, r.height) - 0.5;
          card.style.transform =
            "perspective(900px) rotateX(" +
            (-py * 6).toFixed(2) +
            "deg) rotateY(" +
            (px * 6).toFixed(2) +
            "deg) translate3d(0,-4px,0)";
        }

        card.addEventListener(
          "pointermove",
          function (e) {
            lastX = e.clientX;
            lastY = e.clientY;
            if (!raf) raf = requestAnimationFrame(apply);
          },
          { passive: true }
        );

        card.addEventListener("pointerleave", function () {
          if (raf) {
            cancelAnimationFrame(raf);
            raf = 0;
          }
          card.style.transform = "";
        });
      })(cards[i]);
    }
  }

  /* ------------------------------------------------------------ magnetic */
  function bindMagnetic() {
    if (reduced || !fine) return;
    var btns = document.querySelectorAll(".btn, .hero-buttons a");
    for (var i = 0; i < btns.length; i++) {
      (function (btn) {
        if (btn.__gzmMag) return;
        btn.__gzmMag = true;

        btn.addEventListener(
          "pointermove",
          function (e) {
            var r = btn.getBoundingClientRect();
            var dx = (e.clientX - r.left - r.width / 2) / Math.max(1, r.width);
            var dy = (e.clientY - r.top - r.height / 2) / Math.max(1, r.height);
            btn.style.transform =
              "translate3d(" + (dx * 6).toFixed(2) + "px," + (dy * 4).toFixed(2) + "px,0)";
          },
          { passive: true }
        );

        btn.addEventListener("pointerleave", function () {
          btn.style.transform = "";
        });
      })(btns[i]);
    }
  }

  /* ----------------------------------------------------------- rAF frame */
  var sticky = null;
  var v2 = null;

  function frame() {
    VIEW.ticking = false;

    if (progress) {
      var p = Math.min(1, Math.max(0, VIEW.y / VIEW.docH));
      progress.style.transform = "scaleX(" + p.toFixed(4) + ")";
    }

    if (VIEW.y > 40) {
      if (!body.classList.contains("gzm-scrolled")) body.classList.add("gzm-scrolled");
    } else if (body.classList.contains("gzm-scrolled")) {
      body.classList.remove("gzm-scrolled");
    }

    if (sticky) {
      var show = VIEW.y > VIEW.heroH * 0.75 && VIEW.y < VIEW.docH - 220;
      sticky.classList.toggle("gzm-show", show);
    }

    if (v2) v2.tick();
  }

  function onScroll() {
    VIEW.y = window.scrollY || window.pageYOffset || 0;
    if (v2 && !reduced) v2.flush();
    if (!VIEW.ticking) {
      VIEW.ticking = true;
      requestAnimationFrame(frame);
    }
  }

  /* ==================================================================
     v2 — scroll choreography: masked headings, image wipes, mega type,
     scroll velocity. Everything degrades to a static page.
     ================================================================== */
  function buildV2() {
    var mega = null;
    var megaTrack = null;
    var megaX = 0;
    var vel = 0;
    var frameCount = 0;
    var lastY = VIEW.y;

    /* ---- masked word reveal for headings */
    function splitHeading(el) {
      if (!el || el.getAttribute("data-gzm-split") === "1") return;
      if (el.children.length) return; /* never touch markup we do not own */
      var words = (el.textContent || "").trim().split(/\s+/).filter(Boolean);
      if (!words.length) return;
      el.setAttribute("data-gzm-split", "1");

      var html = "";
      for (var i = 0; i < words.length; i++) {
        html +=
          '<span class="gzm-mask" style="--gzm-word-delay:' +
          Math.min(i * 55, 440) +
          'ms"><span>' +
          words[i].replace(/[<>&]/g, function (c) {
            return { "<": "&lt;", ">": "&gt;", "&": "&amp;" }[c];
          }) +
          "</span></span>" +
          (i < words.length - 1 ? " " : "");
      }
      el.innerHTML = html;

      /* Anything already at or above the viewport must never stay masked —
         the grid re-renders while the reader is scrolled down. */
      var rect = el.getBoundingClientRect();
      var alreadySeen = rect.bottom < VIEW.h * 0.9;

      var masks = el.querySelectorAll(".gzm-mask");
      for (var j = 0; j < masks.length; j++) {
        if (alreadySeen || !io) masks[j].classList.add("gzm-in");
        else queueReveal(masks[j]);
      }
    }

    function splitAll() {
      if (reduced) return;
      var sel = ".section-head h2, .how-intro h2, .gz-points-copy h2, .gz-home-brands-head h2";
      var heads = document.querySelectorAll(sel);
      for (var i = 0; i < heads.length; i++) splitHeading(heads[i]);
    }

    /* ---- image wipe reveal */
    function markWipes() {
      if (reduced) return;
      var imgs = document.querySelectorAll(
        ".product-image, .gz-home-brand-banner, .offer-strip .offer-media"
      );
      for (var i = 0; i < imgs.length; i++) {
        var node = imgs[i];
        if (node.hasAttribute("data-gzm-wipe")) continue;
        node.setAttribute("data-gzm-wipe", "");

        /* Only hide what the reader has not reached yet; anything already on
           screen (or above it, after a re-render) stays visible. */
        var r = node.getBoundingClientRect();
        if (!io || r.top < VIEW.h * 0.9) node.classList.add("gzm-in");
        else queueReveal(node);
      }
    }

    /* ---- oversized outlined type behind the collection */
    function buildMega() {
      if (reduced || document.getElementById("gzmMegaType")) return;
      var host = document.querySelector(".shop-section");
      if (!host) return;

      var wrap = document.createElement("div");
      wrap.id = "gzmMegaType";
      wrap.setAttribute("aria-hidden", "true");
      wrap.innerHTML =
        '<div class="gzm-mega-track"><span>GRABZONE&nbsp;·&nbsp;COLLECTION&nbsp;·&nbsp;GRABZONE&nbsp;·&nbsp;COLLECTION&nbsp;·&nbsp;GRABZONE&nbsp;·&nbsp;COLLECTION&nbsp;·&nbsp;</span></div>';
      host.insertBefore(wrap, host.firstChild);
      mega = wrap;
      megaTrack = wrap.querySelector(".gzm-mega-track");
    }

    /* ---- per-frame: decay velocity, drift the mega type */
    function tick() {
      var dy = VIEW.y - lastY;
      lastY = VIEW.y;

      vel += (Math.max(-60, Math.min(60, dy)) - vel) * 0.12;
      body.style.setProperty("--gzm-vel", (vel / 18).toFixed(3));

      if (mega && megaTrack) {
        var rect = mega.getBoundingClientRect();
        if (rect.bottom > -200 && rect.top < VIEW.h + 200) {
          megaX -= 0.55 + Math.abs(vel) * 0.06;
          var half = megaTrack.scrollWidth / 2;
          if (half > 0 && -megaX > half) megaX += half;
          body.style.setProperty("--gzm-mega", megaX.toFixed(1));
        }
      }

      frameCount++;
      if (frameCount % 10 === 0) flushPending();
    }

    return {
      refresh: function () {
        splitAll();
        markWipes();
        buildMega();
      },
      flush: flushPending,
      tick: tick
    };
  }

  /* ------------------------------------------------------------- start up */
  function boot() {
    measure();
    buildTicker();
    buildStickyCta();
    sticky = document.getElementById("gzmStickyCta");

    decorate(document);
    bindTilt();
    bindMagnetic();

    v2 = buildV2();
    v2.refresh();

    /* the storefront grid is rendered and re-rendered by other scripts */
    if ("MutationObserver" in window && !reduced) {
      var pending = 0;
      var mo = new MutationObserver(function () {
        if (pending) return;
        pending = requestAnimationFrame(function () {
          pending = 0;
          decorate(document);
          bindTilt();
          if (v2) v2.refresh();
        });
      });
      mo.observe(document.body, { childList: true, subtree: true });
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", function () {
      measure();
      onScroll();
    });

    onScroll();
    frame();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();
