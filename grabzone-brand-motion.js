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

      io.observe(el);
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
  }

  function onScroll() {
    VIEW.y = window.scrollY || window.pageYOffset || 0;
    if (!VIEW.ticking) {
      VIEW.ticking = true;
      requestAnimationFrame(frame);
    }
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

    /* the storefront grid is rendered and re-rendered by other scripts */
    if ("MutationObserver" in window && !reduced) {
      var pending = 0;
      var mo = new MutationObserver(function () {
        if (pending) return;
        pending = requestAnimationFrame(function () {
          pending = 0;
          decorate(document);
          bindTilt();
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
