/* DL Genie - app-v22.js (v25: feat-card realignment gate; shortcode validation; prep-card save-state fixes; 22-tool header) */
(function () {
  "use strict";

  var IG_HOSTS = ["instagram.com", "www.instagram.com", "m.instagram.com", "instagr.am", "ig.me"];


  /* ---------- i18n (v7/v8) ---------- */
  var I18N = window.DLG_I18N || {};
  var S = I18N.smart || {};
  var ERRS = I18N.errors || {};
  var S8 = I18N.v8 || {};
  var langBase = (I18N.lang && I18N.lang !== "en") ? "/" + I18N.lang : "";
  function fillS(str, vars) {
    return String(str == null ? "" : str).replace(/\{(\w+)\}/g, function (m, k) {
      return vars && vars[k] !== undefined ? vars[k] : m;
    });
  }
  function errText(code, fallback, data) {
    // Private-account reminder: the one place the limitation is
    // stated — at the point of failure, never upfront.
    if (data && data.isPrivate === true) return ERRS.PRIVATE_ACCOUNT || ERRS.LOGIN_WALL || fallback;
    if (code === "PRIVATE_ACCOUNT") return ERRS.PRIVATE_ACCOUNT || ERRS.LOGIN_WALL || fallback;
    return (code && ERRS[code]) || fallback || ERRS.PARSE_FAILED || "That link could not be fetched.";
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  /* ---------- theme toggle (header + drawer) ---------- */
  var THEME_WORDS = I18N.themeWords || { light: "Light", dark: "Dark" };
  function currentTheme() {
    return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
  }
  function syncThemeState() {
    var cur = currentTheme();
    $$("[data-theme-state]").forEach(function (el) { el.textContent = THEME_WORDS[cur] || cur; });
    $$("[data-theme-toggle]").forEach(function (b) { b.setAttribute("aria-pressed", cur === "dark" ? "true" : "false"); });
  }
  $$("[data-theme-toggle]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var next = currentTheme() === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      try { localStorage.setItem("dlg_theme", next); } catch (e) {}
      syncThemeState();
    });
  });
  syncThemeState();

  /* ---------- navigation: grouped dropdowns (desktop) ---------- */
  var here = window.location.pathname.replace(/\/+$/, "") || "/";
  function markCurrent(root) {
    $$("a[href]", root).forEach(function (a) {
      if (a.hasAttribute("hreflang")) return; /* language switcher links keep their own aria-current */
      var href = a.getAttribute("href") || "";
      if (!href || href.charAt(0) !== "/") return;
      var p = href.replace(/\/+$/, "") || "/";
      if (p === here) {
        a.classList.add("active");
        a.setAttribute("aria-current", "page");
        var parentDrop = a.closest(".drop");
        if (parentDrop) {
          var b = $(".drop-btn", parentDrop);
          if (b) b.classList.add("active");
        }
      } else if (p !== "/" && here.indexOf(p + "/") === 0) {
        a.classList.add("active"); /* section link (e.g. Blog on a post page) */
      }
    });
  }
  var mainNav = $("nav.main");
  if (mainNav) markCurrent(mainNav);

  /* Desktop dropdowns: hybrid hover/click pattern (v25).
     Hover-capable pointers: 120ms intent delay on enter, 250ms grace
     on leave, instant switch between dropdowns. Click always toggles
     (touch laptops, tap on touch devices). Keyboard: focus opens,
     focus leaving the wrapper closes, Escape closes and refocuses
     the button, arrows/Home/End move within the menu. JS .open is
     the single source of truth; aria-expanded mirrors it. */
  var drops = $$(".drop");
  var hoverCapable = false;
  try { hoverCapable = window.matchMedia("(hover: hover) and (pointer: fine)").matches; } catch (e) { hoverCapable = false; }
  function setDrop(d, open) {
    d.classList.toggle("open", open);
    var b = $(".drop-btn", d);
    if (b) b.setAttribute("aria-expanded", open ? "true" : "false");
  }
  function clearDropTimers(d) {
    if (d._openTimer) { clearTimeout(d._openTimer); d._openTimer = null; }
    if (d._closeTimer) { clearTimeout(d._closeTimer); d._closeTimer = null; }
  }
  function closeDrops(except) {
    drops.forEach(function (d) {
      if (d === except) return;
      clearDropTimers(d);
      setDrop(d, false);
    });
  }
  function openDrop(d) {
    clearDropTimers(d);
    closeDrops(d);
    setDrop(d, true);
  }
  drops.forEach(function (d) {
    var btn = $(".drop-btn", d);
    if (!btn) return;
    if (hoverCapable) {
      d.addEventListener("mouseenter", function () {
        if (d._closeTimer) { clearTimeout(d._closeTimer); d._closeTimer = null; }
        var anyOpen = drops.some(function (o) { return o !== d && o.classList.contains("open"); });
        if (anyOpen) { openDrop(d); return; } /* instant switch */
        d._openTimer = setTimeout(function () { openDrop(d); }, 120);
      });
      d.addEventListener("mouseleave", function () {
        if (d._openTimer) { clearTimeout(d._openTimer); d._openTimer = null; }
        d._closeTimer = setTimeout(function () { setDrop(d, false); }, 250);
      });
    }
    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      clearDropTimers(d);
      var open = d.classList.contains("open");
      closeDrops(d);
      setDrop(d, !open);
    });
    d.addEventListener("focusin", function () { openDrop(d); });
    d.addEventListener("focusout", function (e) {
      if (!d.contains(e.relatedTarget)) { clearDropTimers(d); setDrop(d, false); }
    });
    btn.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        openDrop(d);
        var first = $(".drop-menu a", d);
        if (first) first.focus();
      } else if (e.key === "Escape") {
        clearDropTimers(d);
        setDrop(d, false);
      }
    });
    $$(".drop-menu a", d).forEach(function (a) {
      a.addEventListener("keydown", function (e) {
        var links = $$(".drop-menu a", d);
        var i = links.indexOf(a);
        if (e.key === "ArrowDown" && links[i + 1]) { e.preventDefault(); links[i + 1].focus(); }
        else if (e.key === "ArrowUp") { e.preventDefault(); if (i > 0) links[i - 1].focus(); else btn.focus(); }
        else if (e.key === "Home") { e.preventDefault(); if (links[0]) links[0].focus(); }
        else if (e.key === "End") { e.preventDefault(); if (links[links.length - 1]) links[links.length - 1].focus(); }
        else if (e.key === "Escape") { clearDropTimers(d); setDrop(d, false); btn.focus(); }
      });
    });
  });
  document.addEventListener("click", function (e) {
    if (!e.target.closest(".drop")) closeDrops(null);
  });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    var open = drops.filter(function (d) { return d.classList.contains("open"); })[0];
    closeDrops(null);
    if (open) { var b = $(".drop-btn", open); if (b) b.focus(); }
  });

  /* ---------- mobile tool strip: highlight + reveal current ---------- */
  var strip = $(".tool-strip-in");
  if (strip) {
    markCurrent(strip);
    var activeChip = $(".strip-chip.active", strip);
    if (activeChip) {
      try {
        var sr = strip.getBoundingClientRect(), cr = activeChip.getBoundingClientRect();
        strip.scrollLeft += (cr.left - sr.left) - (sr.width - cr.width) / 2;
      } catch (e) {}
    }
  }

  /* ---------- mobile drawer menu (v10: flat list, minimal state) ---------- */
  var burger = $(".burger");
  var mnav = $(".mnav");
  var scrim = $(".mnav-scrim");
  var mnavClose = $(".mnav-close");
  if (mnav) markCurrent(mnav);
  var menuOpen = false;
  var lastFocus = null;
  function lockScroll() {
    var sw = window.innerWidth - document.documentElement.clientWidth;
    document.documentElement.classList.add("mnav-open");
    document.body.classList.add("mnav-open");
    if (sw > 0) document.body.style.paddingRight = sw + "px";
  }
  function unlockScroll() {
    document.documentElement.classList.remove("mnav-open");
    document.body.classList.remove("mnav-open");
    document.body.style.paddingRight = "";
  }
  function openMenu() {
    if (!mnav || menuOpen) return;
    menuOpen = true;
    lastFocus = document.activeElement;
    lockScroll();
    mnav.classList.add("open");
    mnav.setAttribute("aria-hidden", "false");
    if (scrim) scrim.classList.add("show");
    if (burger) burger.setAttribute("aria-expanded", "true");
    if (mnavClose) mnavClose.focus();
  }
  function closeMenu() {
    if (!mnav || !menuOpen) return;
    menuOpen = false;
    mnav.classList.remove("open");
    mnav.setAttribute("aria-hidden", "true");
    if (scrim) scrim.classList.remove("show");
    unlockScroll();
    if (burger) burger.setAttribute("aria-expanded", "false");
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  if (burger && mnav) {
    burger.addEventListener("click", function () { if (menuOpen) closeMenu(); else openMenu(); });
  }
  if (mnavClose) mnavClose.addEventListener("click", closeMenu);
  if (scrim) scrim.addEventListener("click", closeMenu);
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && menuOpen) closeMenu();
  });
  if (mnav) {
    $$("a", mnav).forEach(function (a) { a.addEventListener("click", closeMenu); });
    var touchX = null, touchY = null;
    mnav.addEventListener("touchstart", function (e) {
      var t = e.changedTouches && e.changedTouches[0];
      if (t) { touchX = t.clientX; touchY = t.clientY; }
    }, { passive: true });
    mnav.addEventListener("touchend", function (e) {
      var t = e.changedTouches && e.changedTouches[0];
      if (!t || touchX === null) return;
      var dx = t.clientX - touchX, dy = t.clientY - touchY;
      touchX = touchY = null;
      if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      var rtl = document.documentElement.getAttribute("dir") === "rtl";
      if (rtl ? dx < 0 : dx > 0) closeMenu();
    }, { passive: true });
  }
  try {
    var wideMq = window.matchMedia("(min-width: 861px)");
    var onWide = function (e) { if (e.matches && menuOpen) closeMenu(); };
    if (wideMq.addEventListener) wideMq.addEventListener("change", onWide);
    else if (wideMq.addListener) wideMq.addListener(onWide);
  } catch (e) {}

  /* ---------- motion gate ---------- */
  var motionOK = true;
  try { motionOK = !window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) {}
  document.documentElement.classList.add("js");
  if (motionOK) document.documentElement.classList.add("js-anim");

  /* ---------- FAQ accordion (smooth height) ---------- */
  $$(".faq-item").forEach(function (item) {
    var q = $(".faq-q", item);
    var a = $(".faq-a", item);
    if (!q) return;
    q.addEventListener("click", function () {
      var willOpen = !item.classList.contains("open");
      q.setAttribute("aria-expanded", willOpen ? "true" : "false");
      if (!motionOK || !a) {
        item.classList.toggle("open", willOpen);
        return;
      }
      var finalized = false;
      function finalize() {
        if (finalized) return;
        finalized = true;
        a.style.height = "";
        if (!willOpen) item.classList.remove("open");
      }
      a.addEventListener("transitionend", finalize);
      setTimeout(finalize, 400);
      if (willOpen) {
        item.classList.add("open");
        a.style.height = "0px";
        requestAnimationFrame(function () { a.style.height = a.scrollHeight + "px"; });
      } else {
        a.style.height = a.scrollHeight + "px";
        requestAnimationFrame(function () { a.style.height = "0px"; });
      }
    });
  });

  /* ---------- sticky header shadow ---------- */
  var siteHeader = $("header.site");
  if (siteHeader) {
    var onScroll = function () { siteHeader.classList.toggle("scrolled", window.scrollY > 8); };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }

  /* ---------- scroll reveals ---------- */
  if (motionOK && "IntersectionObserver" in window) {
    var revealEls = $$("h2.sec, p.sec-sub, .step, .feat, .tool-card, .guide-card, .faq-item, .batch-highlight, .url-list li, .limits, .tool-group-title, .blog-card, .tool-figure, .article-hero, .article-figure, .toc, .callout, .share-row, .table-wrap, .steps-diagram, .sd-step, .filter-chips, .post-nav a, .quality-strip");
    var counters = {};
    revealEls.forEach(function (el) {
      el.classList.add("reveal");
      var key = el.className;
      counters[key] = (counters[key] || 0) + 1;
      el.style.transitionDelay = ((counters[key] % 4) * 70) + "ms";
    });
    var revealIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          en.target.classList.add("inview");
          revealIO.unobserve(en.target);
        }
      });
    }, { threshold: 0.1, rootMargin: "0px 0px -40px 0px" });
    revealEls.forEach(function (el) { revealIO.observe(el); });
  }

  /* ---------- v15 pointer system: cursor glow, orb parallax, demo tilt, magnetic CTA ---------- */
  var pointerFine = false;
  try { pointerFine = window.matchMedia("(hover: hover) and (pointer: fine)").matches; } catch (e) {}
  if (motionOK && pointerFine) {
    var glowEl = $(".cursor-glow");
    var heroEl = $(".hero");
    var demoEl = $("[data-demo]");
    var orbEls = heroEl ? Array.prototype.slice.call(heroEl.querySelectorAll(".orb")) : [];
    var orbDepths = [22, 13, 30];
    var ctaEl = $(".hero .paste-card button[type='submit']");
    if (ctaEl) ctaEl.classList.add("magnet");
    var P = {
      x: -9999, y: -9999,
      gx: -9999, gy: -9999,
      px: 0, py: 0, cpx: 0, cpy: 0,
      mx: 0, my: 0,
      active: false, raf: null
    };
    function pointerFrame() {
      P.raf = null;
      var settled = true;
      if (glowEl) {
        if (P.gx < -9000) { P.gx = P.x; P.gy = P.y; }
        var gdx = P.x - P.gx, gdy = P.y - P.gy;
        P.gx += gdx * 0.085; P.gy += gdy * 0.085;
        if (Math.abs(gdx) > 0.4 || Math.abs(gdy) > 0.4) settled = false;
        glowEl.style.transform = "translate3d(" + P.gx.toFixed(1) + "px," + P.gy.toFixed(1) + "px,0) translate(-50%,-50%)";
      }
      var dpx = P.px - P.cpx, dpy = P.py - P.cpy;
      P.cpx += dpx * 0.09; P.cpy += dpy * 0.09;
      if (Math.abs(dpx) > 0.002 || Math.abs(dpy) > 0.002) settled = false;
      if (!P.active && settled) { P.cpx = 0; P.cpy = 0; }
      if (heroEl) {
        heroEl.style.setProperty("--px", P.cpx.toFixed(3));
        heroEl.style.setProperty("--py", P.cpy.toFixed(3));
      }
      orbEls.forEach(function (orb, i) {
        var depth = orbDepths[i] || 16;
        orb.style.transform = "translate3d(" + (P.cpx * depth).toFixed(1) + "px," + (P.cpy * depth * 0.7).toFixed(1) + "px,0)";
      });
      if (demoEl) {
        demoEl.style.setProperty("--ry", (P.cpx * 6).toFixed(2) + "deg");
        demoEl.style.setProperty("--rx", (-P.cpy * 5).toFixed(2) + "deg");
      }
      if (ctaEl) {
        var tmx = 0, tmy = 0;
        if (P.active) {
          var r = ctaEl.getBoundingClientRect();
          if (r.width > 0) {
            var ex = Math.max(r.left - P.x, 0, P.x - r.right);
            var ey = Math.max(r.top - P.y, 0, P.y - r.bottom);
            var dist = Math.sqrt(ex * ex + ey * ey);
            if (dist < 80) {
              var vx = P.x - (r.left + r.width / 2), vy = P.y - (r.top + r.height / 2);
              var len = Math.sqrt(vx * vx + vy * vy) || 1;
              var pull = (1 - dist / 80) * 10;
              tmx = (vx / len) * pull; tmy = (vy / len) * pull;
            }
          }
        }
        var dmx = tmx - P.mx, dmy = tmy - P.my;
        P.mx += dmx * 0.22; P.my += dmy * 0.22;
        if (Math.abs(dmx) > 0.05 || Math.abs(dmy) > 0.05) settled = false;
        if (tmx === 0 && tmy === 0 && Math.abs(P.mx) < 0.05 && Math.abs(P.my) < 0.05) {
          P.mx = 0; P.my = 0; ctaEl.style.transform = "";
        } else {
          ctaEl.style.transform = "translate(" + P.mx.toFixed(1) + "px," + P.my.toFixed(1) + "px)";
        }
      }
      if (!settled || P.active) P.raf = requestAnimationFrame(pointerFrame);
    }
    function pointerKick() { if (!P.raf) P.raf = requestAnimationFrame(pointerFrame); }
    window.addEventListener("pointermove", function (e) {
      P.x = e.clientX; P.y = e.clientY; P.active = true;
      if (glowEl) glowEl.classList.add("on");
      if (heroEl) {
        var r = heroEl.getBoundingClientRect();
        if (r.width > 0 && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
          P.px = ((e.clientX - r.left) / r.width) * 2 - 1;
          P.py = ((e.clientY - r.top) / r.height) * 2 - 1;
        } else { P.px = 0; P.py = 0; }
      }
      pointerKick();
    }, { passive: true });
    function pointerReset() {
      P.active = false; P.px = 0; P.py = 0;
      if (glowEl) glowEl.classList.remove("on");
      pointerKick();
    }
    document.addEventListener("pointerleave", pointerReset);
    document.documentElement.addEventListener("mouseleave", pointerReset);
    window.addEventListener("blur", pointerReset);

    /* subtle 3D tilt on tool cards */
    $$(".tool-card").forEach(function (card) {
      card.addEventListener("pointermove", function (e) {
        var r = card.getBoundingClientRect();
        if (!r.width) return;
        var px = ((e.clientX - r.left) / r.width) * 2 - 1;
        var py = ((e.clientY - r.top) / r.height) * 2 - 1;
        card.style.transform = "perspective(800px) rotateX(" + (-py * 3).toFixed(2) + "deg) rotateY(" + (px * 3).toFixed(2) + "deg) translateY(-4px)";
      });
      card.addEventListener("pointerleave", function () { card.style.transform = ""; });
    });
  }


  /* ---------- v13 hero: live demo loop, ticker, counters ---------- */
  var demoPanel = $("[data-demo]");
  if (demoPanel) {
    var tickerItems = demoPanel.querySelectorAll(".demo-ticker li");
    var tickerIdx = 0, tickerTimer = null;
    function tickerStep() {
      if (!tickerItems.length) return;
      tickerItems[tickerIdx].classList.remove("on");
      tickerIdx = (tickerIdx + 1) % tickerItems.length;
      tickerItems[tickerIdx].classList.add("on");
    }
    if (motionOK && tickerItems.length > 1) tickerTimer = setInterval(tickerStep, 2600);

    var ringFg = demoPanel.querySelector(".ring-fg");
    var pctEl = demoPanel.querySelector(".demo-pct");
    var barEl = demoPanel.querySelector(".demo-fetch-bar i");
    var stepEls = demoPanel.querySelectorAll(".demo-steps span");
    var CIRC = 169.6;
    function setProgress(p) {
      p = Math.max(0, Math.min(1, p));
      if (ringFg) ringFg.style.strokeDashoffset = (CIRC * (1 - p)).toFixed(1);
      if (pctEl) pctEl.textContent = Math.round(p * 100) + "%";
      if (barEl) barEl.style.width = Math.round(p * 100) + "%";
      stepEls.forEach(function (el, idx) {
        var start = idx * 0.25, end = start + 0.25;
        el.classList.toggle("done", p >= end || p >= 1);
        el.classList.toggle("act", p >= start && p < end && p < 1);
      });
    }
    function setStage(s) { demoPanel.setAttribute("data-stage", s); }
    var demoTimers = [], demoRaf = null, demoRunning = false, demoVisible = true;
    function later(fn, ms) { demoTimers.push(setTimeout(fn, ms)); }
    function animateProgress(from, to, dur, done) {
      var t0 = null;
      function frame(ts) {
        if (!demoRunning) return;
        if (t0 === null) t0 = ts;
        var k = Math.min(1, (ts - t0) / dur);
        var eased = 1 - Math.pow(1 - k, 2);
        setProgress(from + (to - from) * eased);
        if (k < 1) demoRaf = requestAnimationFrame(frame);
        else if (done) done();
      }
      demoRaf = requestAnimationFrame(frame);
    }
    function demoCycle() {
      if (!demoRunning) return;
      setStage("link"); setProgress(0);
      later(function () {
        setStage("fetch");
        animateProgress(0, 0.55, 1300, function () {
          setStage("quality");
          animateProgress(0.55, 0.72, 900, function () {
            setStage("prep");
            animateProgress(0.72, 1, 1500, function () {
              setStage("done");
              later(demoCycle, 2400);
            });
          });
        });
      }, 1000);
    }
    function demoStart() {
      if (demoRunning || !motionOK) return;
      demoRunning = true;
      demoCycle();
    }
    function demoStop() {
      demoRunning = false;
      demoTimers.forEach(clearTimeout); demoTimers = [];
      if (demoRaf) cancelAnimationFrame(demoRaf);
    }
    if (!motionOK) {
      setStage("done"); setProgress(1);
    } else if ("IntersectionObserver" in window) {
      var demoIO = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          demoVisible = en.isIntersecting;
          if (demoVisible && !document.hidden) demoStart(); else demoStop();
        });
      }, { threshold: 0.25 });
      demoIO.observe(demoPanel);
      document.addEventListener("visibilitychange", function () {
        if (document.hidden) demoStop(); else if (demoVisible) demoStart();
      });
    } else {
      demoStart();
    }
  }

  /* counters: true facts only (18 tools, 10 per batch, 5s prep) */
  var counters = $$(".hcount strong[data-count]");
  if (counters.length) {
    function runCounter(el) {
      var target = parseInt(el.getAttribute("data-count"), 10) || 0;
      var suffix = el.getAttribute("data-suffix") || "";
      if (!motionOK) { el.textContent = target + suffix; return; }
      var t0 = null, dur = 950;
      function frame(ts) {
        if (t0 === null) t0 = ts;
        var k = Math.min(1, (ts - t0) / dur);
        var eased = 1 - Math.pow(1 - k, 3);
        el.textContent = Math.round(target * eased) + suffix;
        if (k < 1) requestAnimationFrame(frame);
      }
      el.textContent = "0" + suffix;
      requestAnimationFrame(frame);
    }
    if (motionOK && "IntersectionObserver" in window) {
      var cIO = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) { runCounter(en.target); cIO.unobserve(en.target); }
        });
      }, { threshold: 0.4 });
      counters.forEach(function (el) { cIO.observe(el); });
    } else {
      counters.forEach(runCounter);
    }
  }

  /* ---------- reading progress + back to top ---------- */
  var readBar = $(".read-progress");
  var toTopBtn = $(".to-top");
  function onScrollFx() {
    var y = window.scrollY || document.documentElement.scrollTop || 0;
    if (readBar) {
      var doc = document.documentElement;
      var max = doc.scrollHeight - window.innerHeight;
      var pct = max > 0 ? Math.min(100, Math.max(0, (y / max) * 100)) : 0;
      readBar.style.setProperty("--read-pct", pct.toFixed(2) + "%");
      readBar.classList.toggle("show", y > 120);
    }
    if (toTopBtn) toTopBtn.classList.toggle("show", y > 600);
  }
  window.addEventListener("scroll", onScrollFx, { passive: true });
  onScrollFx();
  if (toTopBtn) toTopBtn.addEventListener("click", function () {
    try { window.scrollTo({ top: 0, behavior: motionOK ? "smooth" : "auto" }); }
    catch (e) { window.scrollTo(0, 0); }
  });
  /* ---------- helpers ---------- */
  function submitForm(form) {
    if (!form) return;
    if (typeof form.requestSubmit === "function") form.requestSubmit();
    else form.dispatchEvent(new Event("submit", { cancelable: true }));
  }
  function normalizeInput(value) {
    var v = String(value || "").trim();
    if (!v) return null;
    // Pull an Instagram URL out of longer pasted text ("look at this https://…")
    var urlMatch = v.match(/https?:\/\/[^\s"'<>]+/i);
    if (urlMatch) v = urlMatch[0];
    if (/^(www\.|m\.)?instagram\.com\//i.test(v) || /^(instagr\.am|ig\.me)\//i.test(v)) v = "https://" + v;
    try {
      var u = new URL(v);
      if (IG_HOSTS.indexOf(u.hostname.toLowerCase()) !== -1) return { type: "url", url: u.toString() };
      return null;
    } catch (e) {
      var name = v.replace(/^@/, "");
      if (/^[A-Za-z0-9._]{1,30}$/.test(name)) return { type: "username", username: name };
      return null;
    }
  }
  function detectLabel(norm) {
    if (!norm) return null;
    if (norm.type === "username") return S.detect.profile;
    var path = "";
    try { path = new URL(norm.url).pathname; } catch (e) { return null; }
    if (/\/stories\/highlights\//.test(path)) return S.detect.highlight;
    if (/\/stories\//.test(path)) return S.detect.story;
    if (/\/(reel|reels)\//.test(path)) return S.detect.reel;
    if (/\/tv\//.test(path)) return S.detect.video;
    if (/\/p\//.test(path)) return S.detect.post;
    if (/^\/[A-Za-z0-9._]+\/?$/.test(path)) return S.detect.profile;
    return S.detect.link;
  }
  function dlUrl(mediaUrl, name) {
    return "/api/dl?u=" + encodeURIComponent(mediaUrl) + "&name=" + encodeURIComponent(name || "dlgenie");
  }
  function extFor(kind, url) {
    if (kind === "video") return "mp4";
    if (/\.png(\?|$)/i.test(url)) return "png";
    return "jpg";
  }
  function fileName(base, kind, url, idx, qualityLabel) {
    var stamp = new Date().toISOString().slice(0, 10);
    return base + "-" + stamp + (idx ? "-" + idx : "") + (qualityLabel ? "-" + qualitySlug(qualityLabel) : "") + "." + extFor(kind, url);
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function fmtSize(bytes) {
    if (!bytes || !isFinite(bytes)) return null;
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + " KB";
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }
  function metaLabels(it, r) {
    r = r || it;
    var parts = [];
    if (r.width && r.height) parts.push(r.width + " × " + r.height);
    var size = fmtSize(r.size);
    if (size) parts.push(size);
    parts.push(it.kind === "video" ? "MP4" : S.imageWord);
    return parts;
  }

  /* ---------- UI strings (localized per page on the v7 base) ---------- */
  var T_EN = {
    stepConnecting: "Connecting to Instagram…",
    stepFetching: "Fetching your file…",
    stepFetchingFiles: "Fetching your files…",
    stepVerifying: "Verifying quality…",
    stepBuilding: "Building your ZIP…",
    stepExtracting: "Extracting audio…",
    stepReencoding: "Re-encoding to {q}…",
    stepReady: "Your download is ready",
    saveFile: "Save file",
    cancel: "Cancel",
    cancelled: "Cancelled — nothing was saved.",
    close: "Close",
    retry: "Try again",
    savedNote: "Saved — check your Downloads folder (on iPhone: Files → Downloads).",
    progressOf: "{r} of {t}",
    downloadedSoFar: "{r} downloaded",
    fileOf: "File {n} of {t}",
    buildingPct: "Building ZIP · {p}%",
    errExpired: "That file link has expired (Instagram links last a short time). Fetch the post again to get a fresh one, then download.",
    errNetwork: "Could not reach the file. Check your connection and try the download again.",
    errVerify: "The file did not pass verification — it may have been cut off mid-download. Try again.",
    errGeneric: "Something went wrong while preparing that download. Try again.",
    largeFileNote: "Large file — your browser saves it directly when you tap Save file.",
    originalFile: "Original file",
    reencodedBadge: "Re-encoded in your browser",
    tipPrefix: "Tip:",
    tips: [
      "Batch saves up to 10 links at once.",
      "Reels can also be saved as MP3 from the Audio tool.",
      "The quality picker saves the exact file Instagram stores — a 720p upload is labeled 720p.",
      "Paste a username to browse a profile's latest posts."
    ],
    alsoTry: "Also try:",
    sugMp3: "Save this sound as MP3",
    sugBatch: "Batch download up to 10 links",
    sugCaption: "Extract the caption & hashtags",
    sugStoryViewer: "Watch Stories without an account",
    sugReels: "Download Reels in HD",
    sugPhoto: "Save photos at full size",
    sugProfile: "Browse a profile's latest posts",
    sugAnon: "View Stories anonymously",
    sugMp4: "Save as a standard MP4 file",
    sugProfileViewer: "Browse profiles without login",
    followers: "followers",
    postsLabel: "posts",
    verified: "Verified account",
    hasStory: "Has an active Story",
    latestPosts: "Latest public posts",
    tapPostHint: "Tap a post to download its media.",
    showingLatest: "Showing the {n} latest posts Instagram shares with public tools.",
    showingLatest12: "Showing the latest 12 posts. Tap any post to save its media.",
    loadMore: "Load more posts",
    loadMoreFail: "More posts could not be loaded — Instagram limits anonymous browsing. The posts above are the latest public ones available here.",
    privateNote: "This is a private account — private posts can't be downloaded. The profile picture above is the public part.",
    gentlePrivate: "This account is private, so its posts can't be viewed or downloaded here. If you follow this account, open the post in the Instagram app. Public links work instantly — paste one to try the viewer.",
    gentlePrivateStory: "This account is private, so its Story can't be viewed or downloaded here. If you follow this account, open the Story in the Instagram app. Public Story links work instantly — paste one to try the viewer.",
    gentlePrivateHighlight: "This account is private, so its Highlights can't be viewed or downloaded here. If you follow this account, open the Highlight in the Instagram app. Public Highlight links work instantly — paste one to try the viewer.",
    gentlePrivateProfile: "This account is private, so its posts can't be viewed or downloaded here. The profile picture above is the public part. If you follow this account, open its posts in the Instagram app.",
    noPostsNote: "No public posts could be loaded for this profile right now.",
    dpSmallNote: "Instagram serves profile pictures at 150 × 150 to public tools — that is the largest size it shares without a login.",
    loadingPost: "Fetching this post…",
    postOf: "{n} of {total}",
    waiting: "Waiting…",
    fetchingLink: "Fetching link {n} of {t}…",
    filesReady: "{n} file(s) ready",
    retryRow: "Retry this link",
    batchNote: "Batch saves the highest quality Instagram stores for each link. For a smaller size, open the link in a single downloader and pick a quality there.",
    batchSummary: "{ok} of {t} links saved",
    batchFailed: "{n} failed: {codes}",
    batchTruncated: "Only the first 10 links were processed. Run the rest as a second batch.",
    batchEmpty: "Paste at least one Instagram link — one link per line, up to 10 links.",
    captionTitle: "Caption",
    hashtags: "Hashtags",
    mentions: "Mentions",
    copyCaption: "Copy caption",
    copyHashtags: "Copy hashtags",
    copyMentions: "Copy mentions",
    copyAll: "Copy all",
    copied: "Copied ✓",
    copyManual: "Select and copy manually",
    charsWords: "{c} characters · {w} words",
    noCaption: "This post has no caption. The media itself can still be downloaded with the tools below.",
    captionMediaNote: "Want the media too? Open this post in the downloader:",
    smallerTitle: "Smaller file",
    smallerNote: "Made in your browser from the original file: smaller size, slightly softer picture. Encoding takes about as long as the video — keep this tab open.",
    smaller480: "480p · smaller file",
    smaller360: "360p · smallest file",
    reencodeUnsupported: "This browser cannot re-encode video. The original download above still works.",
    reencodeNoAudio: "Video only — this browser could not capture the audio track.",
    pasteBlocked: "Clipboard access was blocked. Long-press the box and choose Paste, or press Ctrl+V.",
    download: "Download",
    downloadCover: "Download Cover",
    downloadAudio: "Download MP3",
    downloadAllZip: "Download All (ZIP)",
    downloadCurrent: "Download Current",
    chooseQuality: "Choose quality",
    oneSizeNote: "Instagram stores this {kind} at one size — {label} is the original file, so there is nothing bigger to pick.",
    kindVideo: "video",
    kindImage: "image",
    checkingFile: "Checking the file…",
    previewFail: "The preview could not play here, but the download button below still saves the full video.",
    zipSavedAll: "ZIP saved with every slide inside.",
    zipSavedPartial: "ZIP saved with {ok} of {t} slides — {f} could not be fetched. Use the individual buttons for those.",
    zipFailed: "ZIP could not be built here. Download each slide on its own instead — every slide button above still works.",
    audioSaved: "Audio saved as MP3 (192 kbps), encoded in your browser from the original sound.",
    audioSavedWav: "Audio saved as WAV — this browser could not run the MP3 encoder, so the sound was saved in full quality instead. WAV plays everywhere and opens in every editor.",
    audioFailed: "Audio extraction did not work for this clip — it may have no audio track, or the browser could not decode it. Download the MP4 instead; the sound is inside the video file.",
    storyUpNote: "This account has a public Story up right now. Instagram does not serve Story files by username alone — open the Story in Instagram, copy its link, and paste it here to save it. The profile picture and latest posts are below.",
    storyNoneNote: "No public Story is up on this account right now. The profile picture and latest posts are below — paste a Story link here any time to save a Story.",
    selectPosts: "Select posts",
    doneSelecting: "Done",
    selectedN: "{n} selected",
    downloadSelectedZip: "Download selected (ZIP)",
    clearSelection: "Clear",
    selectHint: "Tap posts to select up to 10, then download them together as one ZIP.",
    selectMax: "10 posts selected — that is the ZIP limit. Download these, then select the next batch.",
    fetchingSelected: "Fetching selected posts… {n} of {t}",
    selectedFailed: "{n} selected post(s) could not be fetched and were left out of the ZIP."
  };

  var T = {};
  Object.keys(T_EN).forEach(function (k) { T[k] = T_EN[k]; });
  Object.keys(S8).forEach(function (k) { if (S8[k] != null) T[k] = S8[k]; });
  /* strings that already live in the v7 smart/errors locales */
  if (S.download) T.download = S.download;
  if (S.downloadCover) T.downloadCover = S.downloadCover;
  if (S.downloadAudio) T.downloadAudio = S.downloadAudio;
  if (S.downloadAllZip) T.downloadAllZip = S.downloadAllZip;
  if (S.downloadCurrent) T.downloadCurrent = S.downloadCurrent;
  if (S.chooseQuality) T.chooseQuality = S.chooseQuality;
  if (S.oneSizeNote) T.oneSizeNote = S.oneSizeNote;
  if (S.kindVideo) T.kindVideo = S.kindVideo;
  if (S.kindPhoto) T.kindImage = S.kindPhoto;
  if (S.originalWord) T.originalFile = S.originalWord;
  if (S.expiredLink) T.errExpired = S.expiredLink;
  if (ERRS.NETWORK_ERROR) T.errNetwork = ERRS.NETWORK_ERROR;
  if (S.audioSavedNote) T.audioSaved = S.audioSavedNote;
  if (S.audioFailed) T.audioFailed = S.audioFailed;
  if (S.zipSavedAll) T.zipSavedAll = S.zipSavedAll;
  if (S.zipSavedSlides) T.zipSavedPartial = S.zipSavedSlides;
  if (S.zipFailed) T.zipFailed = S.zipFailed;
  if (S.previewFailed) T.previewFail = S.previewFailed;
  if (S.checkingFile) T.checkingFile = S.checkingFile;
  if (S.copied) T.copied = S.copied;
  if (S.copyCaption) T.copyCaption = S.copyCaption;
  if (S.selectManual) T.copyManual = S.selectManual;
  if (S.tryAgain) T.retry = S.tryAgain;
  if (S.batch && S.batch.onlyFirst5) T.batchTruncated = S.batch.onlyFirst5;
  if (S.batch && S.batch.needOne) T.batchEmpty = S.batch.needOne;
  if (S.batch && S.batch.fetchingLink) T.fetchingLink = S.batch.fetchingLink;
  if (S.slideOf) T.postOf = S.slideOf;

  function fmt(s, vars) {
    return String(s || "").replace(/\{(\w+)\}/g, function (m, k) {
      return vars && vars[k] != null ? String(vars[k]) : m;
    });
  }
  function fmtCount(n) {
    if (n == null || !isFinite(n)) return null;
    try {
      return new Intl.NumberFormat(document.documentElement.lang || "en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
    } catch (e) { return String(n); }
  }

  /* ---------- download preparation (premium 5s sequence) ---------- */
  var PREP_MIN_MS = 5000;
  var PREP_LARGE_BYTES = 150 * 1024 * 1024;
  function prepNow() {
    return (window.performance && performance.now) ? performance.now() : Date.now();
  }

  function fetchWithProgress(url, signal, onProgress) {
    return fetch(url, signal ? { signal: signal } : {}).then(function (res) {
      if (!res.ok) {
        var e = new Error("http " + res.status);
        e.status = res.status;
        throw e;
      }
      var total = Number(res.headers.get("content-length")) || null;
      var type = res.headers.get("content-type") || "";
      if (res.body && typeof res.body.getReader === "function") {
        var reader = res.body.getReader();
        var chunks = [];
        var received = 0;
        var first = null;
        function pump() {
          return reader.read().then(function (r) {
            if (r.done) {
              var all = new Uint8Array(received);
              var off = 0;
              chunks.forEach(function (c) { all.set(c, off); off += c.length; });
              return { blob: new Blob(chunks, { type: type }), bytes: all, total: total, received: received, first: first, type: type };
            }
            if (!first) first = r.value.slice(0, 64);
            chunks.push(r.value);
            received += r.value.length;
            if (onProgress) onProgress(received, total);
            return pump();
          });
        }
        return pump();
      }
      return res.arrayBuffer().then(function (buf) {
        var u8 = new Uint8Array(buf);
        if (onProgress) onProgress(u8.length, total || u8.length);
        return { blob: new Blob([u8], { type: type }), bytes: u8, total: total || u8.length, received: u8.length, first: u8.slice(0, 64), type: type };
      });
    });
  }

  function verifyMagic(first, kind) {
    if (!first || first.length < 4) return false;
    if (kind === "video") {
      return first.length > 8 && first[4] === 0x66 && first[5] === 0x74 && first[6] === 0x79 && first[7] === 0x70;
    }
    if (kind === "image") {
      if (first[0] === 0xff && first[1] === 0xd8) return true;
      if (first[0] === 0x89 && first[1] === 0x50) return true;
      if (first[0] === 0x52 && first[1] === 0x49 && first[2] === 0x46 && first[3] === 0x46) return true;
      if (first[0] === 0x47 && first[1] === 0x49 && first[2] === 0x46) return true;
      return false;
    }
    if (kind === "audio") {
      return first[0] === 0x52 && first[1] === 0x49 && first[2] === 0x46 && first[3] === 0x46;
    }
    if (kind === "webm") {
      return first[0] === 0x1a && first[1] === 0x45 && first[2] === 0xdf && first[3] === 0xa3;
    }
    return true;
  }

  /* Runs one preparation sequence inside `slot`.
     cfg: { title, thumb, badges, steps:[s1,s2,s3,s4], rows?:[labels],
            suggestion?:{text,href}, work(api)->Promise<{blob,name,badges?}|{directUrl,name}>,
            onSaved?:fn }
     api: { signal, setStage(n), setProgress(pct|null, text), rowStatus(i,state,text) } */
  var prepUid = 0;
  function runPrep(slot, cfg) {
    if (!slot) return;
    var stepsHtml = cfg.steps.map(function (label, i) {
      return '<li class="prep-step" data-s="' + (i + 1) + '"><span class="prep-dot" aria-hidden="true"></span><span>' + esc(label) + "</span></li>";
    }).join("");
    var rowsHtml = cfg.rows && cfg.rows.length
      ? '<ul class="prep-rows">' + cfg.rows.map(function (r, i) {
          return '<li class="prep-row" data-row="' + i + '"><span class="prep-row-state" aria-hidden="true"></span><span class="prep-row-label">' + esc(r) + '</span><span class="prep-row-pct"></span></li>';
        }).join("") + "</ul>"
      : "";
    slot.innerHTML =
      '<div class="prep-card" role="status">' +
        (cfg.thumb ? '<div class="prep-preview"><img class="prep-preview-img" src="' + esc(cfg.thumb) + '" alt=""></div>' : "") +
        '<div class="prep-head">' +
          '<div class="prep-meta"><strong class="prep-title">' + esc(cfg.title || "") + '</strong>' +
          '<span class="prep-badges">' + esc(cfg.badges || "") + "</span></div>" +
          '<div class="prep-ring" aria-hidden="true"><svg viewBox="0 0 64 64"><defs><linearGradient id="prepGrad' + (++prepUid) + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7C3AED"/><stop offset=".52" stop-color="#E83E8C"/><stop offset="1" stop-color="#22D3EE"/></linearGradient></defs><circle class="ring-bg" cx="32" cy="32" r="26"></circle><circle class="ring-fg" cx="32" cy="32" r="26" stroke="url(#prepGrad' + prepUid + ')"></circle></svg><span class="prep-pct">0%</span></div>' +
        "</div>" +
        '<ol class="prep-steps">' + stepsHtml + "</ol>" +
        '<div class="prep-bar" aria-hidden="true"><span class="prep-bar-fill"></span></div>' +
        rowsHtml +
        '<p class="prep-progress" aria-live="polite"></p>' +
        '<p class="prep-tip"></p>' +
        '<p class="prep-error" hidden></p>' +
        '<div class="prep-actions">' +
          '<button type="button" class="btn btn-ghost prep-cancel">' + esc(T.cancel) + "</button>" +
          '<a class="btn btn-grad prep-save is-disabled" aria-disabled="true" tabindex="-1">' + esc(T.saveFile) + "</a>" +
          '<button type="button" class="btn btn-ghost prep-retry" hidden>' + esc(T.retry) + "</button>" +
          '<button type="button" class="btn btn-ghost prep-close" hidden>' + esc(T.close) + "</button>" +
        "</div>" +
        (cfg.suggestion ? '<p class="prep-suggest" hidden>' + esc(T.alsoTry) + ' <a href="' + esc(cfg.suggestion.href) + '">' + esc(cfg.suggestion.text) + '</a><button type="button" class="prep-suggest-x" aria-label="' + esc(T.close) + '">×</button></p>' : "") +
      "</div>";
    slot.classList.add("show");
    var card = $(".prep-card", slot);
    var ringFg = $(".ring-fg", card);
    var pctEl = $(".prep-pct", card);
    var progEl = $(".prep-progress", card);
    var tipEl = $(".prep-tip", card);
    var errEl = $(".prep-error", card);
    var cancelBtn = $(".prep-cancel", card);
    var saveBtn = $(".prep-save", card);
    var retryBtn = $(".prep-retry", card);
    var closeBtn = $(".prep-close", card);
    var suggestEl = $(".prep-suggest", card);
    var CIRC = 2 * Math.PI * 26;
    if (ringFg) {
      ringFg.style.strokeDasharray = CIRC.toFixed(1);
      ringFg.style.strokeDashoffset = CIRC.toFixed(1);
    }
    var img = $(".prep-preview-img", card);
    if (img) img.addEventListener("error", function () { var pv = $(".prep-preview", card); if (pv) pv.style.display = "none"; });
    /* Save stays visibly disabled until finishReady: no href, no tab
       stop, clicks swallowed. finishReady flips all three. */
    function setSaveEnabled(on) {
      if (!saveBtn) return;
      saveBtn.classList.toggle("is-disabled", !on);
      saveBtn.setAttribute("aria-disabled", on ? "false" : "true");
      if (on) saveBtn.removeAttribute("tabindex"); else saveBtn.setAttribute("tabindex", "-1");
    }
    setSaveEnabled(false);
    if (saveBtn) saveBtn.addEventListener("click", function (e) {
      if (saveBtn.getAttribute("aria-disabled") === "true") { e.preventDefault(); e.stopPropagation(); }
    });

    var startedAt = prepNow();
    var stage = 0;
    var maxPct = 0;
    var ctrl = ("AbortController" in window) ? new AbortController() : null;
    var cancelled = false;
    var blobUrl = null;
    var tipTimer = null;
    var tipIdx = Math.floor(Math.random() * T.tips.length);

    function setStage(n) {
      if (n <= stage) return;
      stage = n;
      $$(".prep-step", card).forEach(function (li) {
        var s = Number(li.getAttribute("data-s"));
        li.classList.toggle("done", s < stage);
        li.classList.toggle("active", s === stage);
      });
    }
    function setProgress(pct, text) {
      if (pct != null && isFinite(pct)) {
        var p = Math.max(0, Math.min(100, pct));
        if (p < maxPct) p = maxPct; /* the bar never goes backwards */
        maxPct = p;
        if (ringFg) ringFg.style.strokeDashoffset = (CIRC * (1 - p / 100)).toFixed(1);
        var barFill = $(".prep-bar-fill", card); if (barFill) barFill.style.width = p + "%";
        if (pctEl) pctEl.textContent = Math.round(p) + "%";
        card.classList.remove("indeterminate");
      } else {
        card.classList.add("indeterminate");
        if (pctEl && maxPct === 0) pctEl.textContent = "…";
      }
      if (text != null && progEl) progEl.textContent = text;
    }
    function rowStatus(i, state, text) {
      var row = $('[data-row="' + i + '"]', card);
      if (!row) return;
      row.className = "prep-row " + state;
      var pct = $(".prep-row-pct", row);
      if (pct && text != null) pct.textContent = text;
    }
    function showTip() {
      if (!tipEl) return;
      tipEl.textContent = T.tipPrefix + " " + T.tips[tipIdx % T.tips.length];
      tipIdx++;
    }
    showTip();
    if (motionOK) tipTimer = setInterval(showTip, 2800);

    function cleanup() {
      if (tipTimer) { clearInterval(tipTimer); tipTimer = null; }
    }
    function finishReady(result) {
      setStage(4);
      $$(".prep-step", card).forEach(function (li) { li.classList.add("done"); li.classList.remove("active"); });
      setProgress(100, progEl ? progEl.textContent : "");
      cleanup();
      if (tipEl) tipEl.textContent = "";
      cancelBtn.hidden = true;
      closeBtn.hidden = false;
      var name = result.name || "dlgenie";
      if (result.badges) {
        var b = $(".prep-badges", card);
        if (b) b.textContent = result.badges;
      }
      if (result.blob) {
        blobUrl = URL.createObjectURL(result.blob);
        saveBtn.href = blobUrl;
        saveBtn.setAttribute("download", name);
      } else if (result.directUrl) {
        saveBtn.href = result.directUrl;
        saveBtn.setAttribute("download", name);
      }
      setSaveEnabled(true);
      if (suggestEl) suggestEl.hidden = false;
      /* Auto-save attempt; the Save button stays as the guaranteed path
         (iOS Safari may block programmatic downloads outside a tap). */
      try {
        var a = document.createElement("a");
        a.href = saveBtn.href;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
      } catch (e) { /* Save button remains */ }
      if (progEl) progEl.textContent = T.savedNote;
      try { document.dispatchEvent(new Event("irg:saved")); } catch (e) {}
      if (cfg.onSaved) cfg.onSaved(result);
      card.scrollIntoView({ behavior: motionOK ? "smooth" : "auto", block: "nearest" });
    }
    function finishError(err) {
      cleanup();
      cancelBtn.hidden = true;
      retryBtn.hidden = false;
      closeBtn.hidden = false;
      var msg = T.errGeneric;
      if (err && err.status === 502) msg = T.errExpired;
      else if (err && err.code === "VERIFY") msg = T.errVerify;
      else if (err && err.code === "UNSUPPORTED") msg = T.reencodeUnsupported;
      else if (err && err.code === "AUDIO") msg = T.audioFailed;
      else if (err && (err.name === "TypeError" || err.code === "NETWORK")) msg = T.errNetwork;
      if (errEl) { errEl.textContent = msg; errEl.hidden = false; }
      if (cfg.onError) cfg.onError(err);
    }
    function finishCancelled() {
      cleanup();
      cancelBtn.hidden = true;
      closeBtn.hidden = false;
      if (progEl) progEl.textContent = T.cancelled;
      card.classList.add("cancelled");
      if (cfg.onCancel) cfg.onCancel();
    }

    function start() {
      startedAt = prepNow();
      stage = 0;
      maxPct = 0;
      cancelled = false;
      ctrl = ("AbortController" in window) ? new AbortController() : null;
      setStage(1);
      setProgress(0, "");
      var api = {
        signal: ctrl ? ctrl.signal : undefined,
        setStage: setStage,
        setProgress: setProgress,
        rowStatus: rowStatus,
        isCancelled: function () { return cancelled; }
      };
      var workDone;
      try {
        workDone = Promise.resolve(cfg.work(api));
      } catch (e) {
        workDone = Promise.reject(e);
      }
      workDone.then(function (result) {
        if (cancelled) return;
        var elapsed = prepNow() - startedAt;
        var wait = Math.max(0, PREP_MIN_MS - elapsed);
        /* Verification is part of work; the final step completes at the
           5s mark so the sequence never feels rushed or faked. */
        setTimeout(function () { if (!cancelled) finishReady(result); }, wait);
      }).catch(function (err) {
        if (cancelled || (err && err.name === "AbortError")) { finishCancelled(); return; }
        finishError(err);
      });
    }

    cancelBtn.addEventListener("click", function () {
      cancelled = true;
      if (ctrl) { try { ctrl.abort(); } catch (e) {} }
    });
    retryBtn.addEventListener("click", function () {
      retryBtn.hidden = true;
      if (errEl) errEl.hidden = true;
      cancelBtn.hidden = false;
      card.classList.remove("cancelled");
      setSaveEnabled(false);
      start();
    });
    closeBtn.addEventListener("click", function () {
      cleanup();
      if (blobUrl) { setTimeout(function () { URL.revokeObjectURL(blobUrl); }, 500); }
      slot.innerHTML = "";
      slot.classList.remove("show");
      if (cfg.onClose) cfg.onClose();
    });
    var sx = $(".prep-suggest-x", card);
    if (sx && suggestEl) sx.addEventListener("click", function () { suggestEl.hidden = true; });

    start();
    return {
      cancel: function () { cancelBtn.click(); }
    };
  }

  /* Single-file prep: stream via /api/dl, verify, save. */
  function prepSingle(slot, file, opts) {
    opts = opts || {};
    return runPrep(slot, {
      title: opts.title || file.name,
      thumb: file.thumb,
      badges: file.badges,
      steps: [T.stepConnecting, T.stepFetching, T.stepVerifying, T.stepReady],
      suggestion: opts.suggestion || null,
      onSaved: opts.onSaved,
      onError: opts.onError,
      onCancel: opts.onCancel,
      onClose: opts.onClose,
      work: function (api) {
        return fetchWithProgress(file.url, api.signal, function (received, total) {
          api.setStage(2);
          if (total) {
            api.setProgress((received / total) * 100, fmt(T.progressOf, { r: fmtSize(received) || "0 B", t: fmtSize(total) || "" }));
          } else {
            api.setProgress(null, fmt(T.downloadedSoFar, { r: fmtSize(received) || "0 B" }));
          }
        }).then(function (r) {
          if (r.total && r.total > PREP_LARGE_BYTES) {
            /* Too large to hold as a blob on low-end phones: hand the
               save to the browser directly at Ready. */
            api.setStage(3);
            api.setProgress(100, T.largeFileNote);
            return { directUrl: file.url, name: file.name };
          }
          api.setStage(3);
          if (r.total && r.received !== r.total) {
            var e = new Error("size mismatch"); e.code = "VERIFY"; throw e;
          }
          if (!verifyMagic(r.first, file.kind)) {
            var e2 = new Error("magic mismatch"); e2.code = "VERIFY"; throw e2;
          }
          api.setProgress(100, fmt(T.progressOf, { r: fmtSize(r.received) || "0 B", t: fmtSize(r.total || r.received) || "" }));
          return { blob: r.blob, name: file.name };
        });
      }
    });
  }

  /* ZIP prep: fetch every file with progress, verify each, build ZIP. */
  function prepZip(slot, files, zipName, opts) {
    opts = opts || {};
    return runPrep(slot, {
      title: opts.title || zipName,
      thumb: files[0] ? files[0].thumb : null,
      badges: opts.badges || "",
      steps: [T.stepConnecting, T.stepFetchingFiles, T.stepBuilding, T.stepReady],
      rows: opts.rows || null,
      suggestion: opts.suggestion || null,
      onSaved: opts.onSaved,
      onError: opts.onError,
      onCancel: opts.onCancel,
      onClose: opts.onClose,
      work: function (api) {
        return loadJsZip().then(function (JSZip) {
          var zip = new JSZip();
          var totalBytes = 0;
          var sizesKnown = true;
          files.forEach(function (f) {
            if (f.size) totalBytes += f.size; else sizesKnown = false;
          });
          var doneBytes = 0;
          var doneFiles = 0;
          var failed = [];
          var idx = 0;
          function aggregate(currentReceived) {
            if (sizesKnown && totalBytes > 0) {
              api.setProgress(((doneBytes + (currentReceived || 0)) / totalBytes) * 100,
                fmt(T.fileOf, { n: Math.min(doneFiles + 1, files.length), t: files.length }) + " · " +
                fmt(T.progressOf, { r: fmtSize(doneBytes + (currentReceived || 0)) || "0 B", t: fmtSize(totalBytes) || "" }));
            } else {
              api.setProgress((doneFiles / files.length) * 100,
                fmt(T.fileOf, { n: Math.min(doneFiles + 1, files.length), t: files.length }));
            }
          }
          function worker() {
            if (api.isCancelled()) return Promise.resolve();
            if (idx >= files.length) return Promise.resolve();
            var myIdx = idx++;
            var f = files[myIdx];
            api.rowStatus(myIdx, "active", "");
            return fetchWithProgress(f.url, api.signal, function (received) {
              api.setStage(2);
              aggregate(received);
            }).then(function (r) {
              if (!verifyMagic(r.first, f.kind)) {
                var e = new Error("magic mismatch"); e.code = "VERIFY"; throw e;
              }
              var target = f.folder ? zip.folder(f.folder) : zip;
              // Bytes, not Blob: JSZip reads Blobs through FileReader,
              // which is slower and flaky in some webviews.
              target.file(f.name, r.bytes || r.blob);
              doneBytes += r.received;
              doneFiles++;
              api.rowStatus(myIdx, "done", fmtSize(r.received) || "");
              aggregate(0);
            }).catch(function (err) {
              if (api.isCancelled() || (err && err.name === "AbortError")) throw err;
              failed.push({ file: f, code: err && err.status === 502 ? "EXPIRED" : "FETCH" });
              doneFiles++;
              if (f.size) doneBytes += f.size;
              api.rowStatus(myIdx, "failed", "");
              aggregate(0);
            }).then(worker);
          }
          var lanes = [];
          var laneCount = Math.min(3, files.length);
          for (var i = 0; i < laneCount; i++) lanes.push(worker());
          return Promise.all(lanes).then(function () {
            if (api.isCancelled()) {
              var e = new Error("cancelled"); e.name = "AbortError"; throw e;
            }
            if (failed.length >= files.length) {
              var e2 = new Error("all downloads failed"); e2.status = 502; throw e2;
            }
            api.setStage(3);
            return zip.generateAsync({ type: "blob" }, function (meta) {
              api.setProgress(meta.percent, fmt(T.buildingPct, { p: Math.round(meta.percent) }));
            }).then(function (blob) {
              if (!blob || !blob.size) {
                var e3 = new Error("empty zip"); e3.code = "VERIFY"; throw e3;
              }
              return {
                blob: blob,
                name: zipName,
                badges: fmtSize(blob.size) + " · ZIP",
                summary: { saved: files.length - failed.length, total: files.length, failed: failed }
              };
            });
          });
        });
      }
    });
  }

  /* Audio prep: fetch video, decode, MP3-encode (lamejs, 192 kbps),
     save. WAV is the labeled fallback when the MP3 encoder cannot load
     or run in this browser — the badge and saved note always name the
     format that was actually produced. */
  function prepAudio(slot, file, opts) {
    opts = opts || {};
    return runPrep(slot, {
      title: opts.title || file.name,
      thumb: file.thumb,
      badges: file.badges,
      steps: [T.stepConnecting, T.stepFetching, T.stepExtracting, T.stepReady],
      suggestion: opts.suggestion || null,
      onSaved: opts.onSaved,
      work: function (api) {
        return fetchWithProgress(file.url, api.signal, function (received, total) {
          api.setStage(2);
          if (total) api.setProgress((received / total) * 100, fmt(T.progressOf, { r: fmtSize(received) || "0 B", t: fmtSize(total) || "" }));
          else api.setProgress(null, fmt(T.downloadedSoFar, { r: fmtSize(received) || "0 B" }));
        }).then(function (r) {
          api.setStage(3);
          api.setProgress(100, "");
          return r.blob.arrayBuffer().then(function (buf) {
            var AC = window.AudioContext || window.webkitAudioContext;
            if (!AC) {
              var e = new Error("noaudio"); e.code = "AUDIO"; throw e;
            }
            var ctx = new AC();
            return ctx.decodeAudioData(buf).then(function (decoded) {
              return encodeMp3(decoded, function (pct) {
                api.setProgress(pct, "");
              }).then(function (blob) {
                return { blob: blob, name: file.name.replace(/\.wav$/i, ".mp3"), badges: "MP3 · 192 kbps · " + (fmtSize(blob.size) || ""), audioFormat: "mp3" };
              }).catch(function () {
                var blob = audioBufferToWav(decoded);
                return { blob: blob, name: file.name.replace(/\.mp3$/i, ".wav"), badges: "WAV · " + (fmtSize(blob.size) || ""), audioFormat: "wav" };
              });
            }).catch(function (err) {
              var e = new Error("decode"); e.code = "AUDIO"; e.cause = err; throw e;
            });
          });
        });
      }
    });
  }

  /* ---------- quality renditions ---------- */
  function renditionsOf(it) {
    if (it.renditions && it.renditions.length) return it.renditions;
    return [{ url: it.url, width: it.width || null, height: it.height || null, size: it.size || null, label: S.originalWord }];
  }
  function qualitySlug(label) {
    return String(label || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "original";
  }
  function qualityPickerHtml(it, group) {
    var rs = renditionsOf(it);
    var html = '<p class="q-label">' + esc(T.chooseQuality) + '</p><div class="quality-picker" data-qgroup="' + group + '">';
    rs.forEach(function (r, i) {
      var sub = (r.width && r.height ? r.width + "×" + r.height : "");
      var sz = fmtSize(r.size);
      if (sz) sub = sub ? sub + " · " + sz : sz;
      html += '<button type="button" class="q-chip' + (i === 0 ? " selected" : "") + '" data-q="' + i + '" aria-pressed="' + (i === 0 ? "true" : "false") + '"><strong>' + esc(r.label) + "</strong>" +
        (sub ? "<small>" + esc(sub) + "</small>" : "") + "</button>";
    });
    html += "</div>";
    if (rs.length === 1) {
      html += '<p class="note">' + esc(fmt(T.oneSizeNote, { kind: it.kind === "video" ? T.kindVideo : T.kindImage, label: rs[0].label })) + "</p>";
    }
    return html;
  }

  /* ---------- recent downloads (localStorage) ---------- */
  var RECENT_KEY = "dlg_recent_v1";
  function getRecent() {
    try { return JSON.parse(localStorage.getItem(RECENT_KEY) || "[]"); } catch (e) { return []; }
  }
  function saveRecent(entry) {
    try {
      var list = getRecent().filter(function (r) { return r.url !== entry.url; });
      list.unshift(entry);
      localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 5)));
    } catch (e) {}
  }

  /* ---------- WAV encoder (audio extraction) ---------- */
  function audioBufferToWav(buffer) {
    var numCh = Math.min(buffer.numberOfChannels, 2);
    var sampleRate = buffer.sampleRate;
    var length = buffer.length * numCh * 2 + 44;
    var out = new ArrayBuffer(length);
    var view = new DataView(out);
    function writeStr(off, s) { for (var i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); }
    writeStr(0, "RIFF"); view.setUint32(4, length - 8, true); writeStr(8, "WAVE");
    writeStr(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
    view.setUint16(22, numCh, true); view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numCh * 2, true); view.setUint16(32, numCh * 2, true);
    view.setUint16(34, 16, true); writeStr(36, "data"); view.setUint32(40, length - 44, true);
    var channels = [];
    for (var c = 0; c < numCh; c++) channels.push(buffer.getChannelData(c));
    var off = 44;
    for (var i = 0; i < buffer.length; i++) {
      for (var ch = 0; ch < numCh; ch++) {
        var s = Math.max(-1, Math.min(1, channels[ch][i]));
        view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
        off += 2;
      }
    }
    return new Blob([out], { type: "audio/wav" });
  }

  /* ---------- MP3 encoder (lamejs from CDN, loaded on demand) ---------- */
  var lamePromise = null;
  function loadLame() {
    if (window.lamejs && window.lamejs.Mp3Encoder) return Promise.resolve(window.lamejs);
    if (lamePromise) return lamePromise;
    lamePromise = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = "https://cdnjs.cloudflare.com/ajax/libs/lamejs/1.2.1/lame.min.js";
      s.onload = function () {
        if (window.lamejs && window.lamejs.Mp3Encoder) resolve(window.lamejs);
        else reject(new Error("lame-missing"));
      };
      s.onerror = function () { reject(new Error("lame-load")); };
      document.head.appendChild(s);
    });
    return lamePromise;
  }
  var MP3_RATES = [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000];
  function floatTo16(samples) {
    var out = new Int16Array(samples.length);
    for (var i = 0; i < samples.length; i++) {
      var s = Math.max(-1, Math.min(1, samples[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  function encodeMp3(buffer, onProgress) {
    return loadLame().then(function (lamejs) {
      var work = Promise.resolve(buffer);
      if (MP3_RATES.indexOf(buffer.sampleRate) === -1 && window.OfflineAudioContext) {
        // MP3 cannot carry this sample rate — resample to 44.1 kHz first.
        var off = new OfflineAudioContext(Math.min(buffer.numberOfChannels, 2), Math.ceil(buffer.duration * 44100), 44100);
        var src = off.createBufferSource();
        src.buffer = buffer;
        src.connect(off.destination);
        src.start(0);
        work = off.startRendering();
      }
      return work.then(function (buf) {
        return new Promise(function (resolve, reject) {
          try {
            var numCh = Math.min(buf.numberOfChannels, 2);
            var enc = new lamejs.Mp3Encoder(numCh, buf.sampleRate, 192);
            var left = floatTo16(buf.getChannelData(0));
            var right = numCh > 1 ? floatTo16(buf.getChannelData(1)) : null;
            var parts = [];
            var BLOCK = 1152;
            var i = 0;
            var step = function () {
              try {
                var end = Math.min(i + BLOCK * 60, buf.length);
                for (; i < end; i += BLOCK) {
                  var l = left.subarray(i, i + BLOCK);
                  var r = right ? right.subarray(i, i + BLOCK) : undefined;
                  var chunk = enc.encodeBuffer(l, r);
                  if (chunk.length) parts.push(chunk);
                }
                if (onProgress) onProgress(Math.min(100, Math.round((i / buf.length) * 100)));
                if (i < buf.length) { setTimeout(step, 0); return; }
                var tail = enc.flush();
                if (tail.length) parts.push(tail);
                var blob = new Blob(parts, { type: "audio/mpeg" });
                if (!blob.size) { reject(new Error("mp3-empty")); return; }
                resolve(blob);
              } catch (e) { reject(e); }
            };
            step();
          } catch (e) { reject(e); }
        });
      });
    });
  }
  /* ---------- prep wiring helpers ---------- */
  function formatFor(kind, url) {
    if (kind === "video") return "MP4";
    if (/\.png(\?|$)/i.test(url || "")) return "PNG";
    if (/\.webp(\?|$)/i.test(url || "")) return "WebP";
    return "JPG";
  }
  function badgesFor(it, r) {
    r = r || renditionsOf(it)[0];
    var parts = [];
    if (r.label) parts.push(r.label);
    if (r.width && r.height) parts.push(r.width + " × " + r.height);
    parts.push(T.originalFile);
    parts.push(formatFor(it.kind, r.url));
    var sz = fmtSize(r.size);
    if (sz) parts.push(sz);
    return parts.join(" · ");
  }
  function fileFor(it, r, base, idx) {
    return {
      url: dlUrl(r.url, fileName(base, it.kind, r.url, idx || 0, r.label)),
      name: fileName(base, it.kind, r.url, idx || 0, r.label),
      kind: it.kind,
      thumb: it.thumb || (it.kind === "image" ? r.url : null),
      label: r.label,
      width: r.width,
      height: r.height,
      size: r.size,
      badges: badgesFor(it, r)
    };
  }
  function suggestionFor(tool, data) {
    var items = (data && data.items) || [];
    var first = items[0];
    if (tool === "caption") return { text: T.sugReels, href: langBase + "/instagram-reels-downloader/" };
    if (data && data.type === "profile" && tool === "profile") return { text: T.sugProfileViewer, href: langBase + "/instagram-profile-viewer/" };
    if (data && data.type === "profile") return { text: T.sugStoryViewer, href: langBase + "/instagram-story-viewer/" };
    if (data && data.type === "story" && tool === "viewer") return { text: T.sugAnon, href: langBase + "/anonymous-instagram-story-viewer/" };
    if (first && first.kind === "video" && tool === "reels") return { text: T.sugMp4, href: langBase + "/instagram-to-mp4/" };
    if (first && first.kind === "video" && tool !== "audio") return { text: T.sugMp3, href: langBase + "/instagram-audio-downloader/" };
    if (items.length > 1) return { text: T.sugCaption, href: langBase + "/instagram-caption-extractor/" };
    if (tool === "batch") return { text: T.sugCaption, href: langBase + "/instagram-caption-extractor/" };
    return { text: T.sugBatch, href: langBase + "/instagram-batch-downloader/" };
  }
  /* Intercepts a download anchor click and runs the prep sequence.
     getFile() returns the current file descriptor (quality-aware). */
  function wirePrepDownload(a, getFile, slot, opts) {
    opts = opts || {};
    a.addEventListener("click", function (e) {
      e.preventDefault();
      var file = getFile();
      if (!file) return;
      /* Hide the originating button while its prep card is open: a
         visible-but-dimmed button reads as an early-active Save. */
      function restoreOrigin() {
        a.classList.remove("prep-origin-hidden");
        a.removeAttribute("aria-hidden");
      }
      a.classList.add("prep-origin-hidden");
      a.setAttribute("aria-hidden", "true");
      prepSingle(slot, file, {
        title: opts.title || file.name,
        suggestion: opts.suggestion || null,
        onSaved: function () {
          restoreOrigin();
          if (!a.getAttribute("data-orig")) a.setAttribute("data-orig", a.innerHTML);
          a.classList.add("saved");
          a.innerHTML = S.saved;
          setTimeout(function () {
            a.classList.remove("saved");
            a.innerHTML = a.getAttribute("data-orig");
          }, 2600);
          if (opts.onSaved) opts.onSaved();
        },
        onError: restoreOrigin,
        onCancel: restoreOrigin,
        onClose: restoreOrigin
      });
      slot.scrollIntoView({ behavior: motionOK ? "smooth" : "auto", block: "nearest" });
    });
  }

  /* ---------- ZIP (JSZip from CDN, loaded on demand) ---------- */
  function loadJsZip() {
    return new Promise(function (resolve, reject) {
      if (window.JSZip) return resolve(window.JSZip);
      var s = document.createElement("script");
      s.src = "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js";
      s.onload = function () { resolve(window.JSZip); };
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }
  /* ---------- API call with timeout + safe parsing ---------- */
  function fetchMedia(norm, mode) {
    var payload = norm.type === "username" ? { username: norm.username } : { url: norm.url };
    if (mode) payload.mode = mode;
    if (norm.cursor) { payload.cursor = norm.cursor; payload.userId = norm.userId; }
    function attempt(withSignal) {
      var ctrl = (withSignal && ("AbortController" in window)) ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 45000) : null;
      var opts = {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      };
      if (ctrl) opts.signal = ctrl.signal;
      return fetch("/api/fetch", opts).then(function (r) {
        return r.text().then(function (text) {
          var data = null;
          try { data = JSON.parse(text); } catch (e) { /* non-JSON body */ }
          if (data) return data;
          return {
            ok: false,
            error: fillS(S.serviceBad, { status: r.status }),
            code: "SERVICE_ERROR",
            retryable: true
          };
        });
      }).catch(function (err) {
        // Some webviews reject AbortSignal on fetch; retry without it.
        if (withSignal && err && err.name === "TypeError" && /signal/i.test(err.message || "")) {
          if (timer) clearTimeout(timer);
          return attempt(false);
        }
        if (err && err.name === "AbortError") {
          return {
            ok: false,
            error: ERRS.TIMEOUT,
            code: "TIMEOUT",
            retryable: true
          };
        }
        return {
          ok: false,
          error: ERRS.NETWORK_ERROR,
          code: "NETWORK_ERROR",
          retryable: true
        };
      }).then(function (data) {
        if (timer) clearTimeout(timer);
        return data;
      });
    }
    return attempt(true);
  }

  /* ---------- downloader component ---------- */
  $$(".downloader").forEach(function (root) {
    try { initDownloader(root); } catch (e) { /* one broken component must not kill the page */ }
  });

  function initDownloader(root) {
    var tool = root.getAttribute("data-tool") || "video";
    var rootMode = root.getAttribute("data-mode") || "";
    var form = $("form", root);
    var input = $("input", root);
    var field = $(".field", root);
    var pasteBtn = $(".paste-btn", root);
    var chip = $(".detect-chip", root);
    var errorBox = $(".paste-error", root);
    var spinner = $(".spinner", root);
    var steps = $(".progress-steps", root);
    var result = $(".result", root);
    var recentBox = $(".recent", root);
    if (!form || !input || !result || !errorBox) return;

    function showError(msg, code, retryable) {
      var html = "<p>" + esc(msg) + "</p>";
      if (code) html += '<p class="err-code">' + esc(fillS(S.errorCode, { code: code })) + "</p>";
      if (retryable) html += '<button type="button" class="btn btn-ghost retry-btn">' + esc(S.tryAgain) + "</button>";
      errorBox.innerHTML = html;
      errorBox.classList.add("show");
      root.classList.remove("is-fetching");
      root.classList.add("is-error");
      var rb = $(".retry-btn", errorBox);
      if (rb) rb.addEventListener("click", function () { submitForm(form); });
    }
    function clearError() { errorBox.classList.remove("show", "gentle"); errorBox.innerHTML = ""; root.classList.remove("is-error"); }
    function gentlePrivateText(norm) {
      var path = "";
      if (norm && norm.type === "url") { try { path = new URL(norm.url).pathname; } catch (e) {} }
      if (/\/stories\/highlights\//.test(path)) return T.gentlePrivateHighlight;
      if (/\/stories\//.test(path)) return T.gentlePrivateStory;
      return T.gentlePrivate;
    }
    function flashSuccess() {
      root.classList.remove("is-fetching", "is-error");
      root.classList.add("is-success");
      setTimeout(function () { root.classList.remove("is-success"); }, 1400);
    }
    function setStep(stage) {
      if (!steps) return;
      steps.classList.add("show");
      $$(".pstep", steps).forEach(function (el) {
        var s = Number(el.getAttribute("data-step"));
        el.classList.toggle("active", s === stage);
        el.classList.toggle("done", s < stage);
      });
    }
    function updateDetect() {
      var norm = normalizeInput(input.value);
      var label = detectLabel(norm);
      if (chip) {
        if (label) { chip.textContent = label; chip.classList.add("show"); }
        else chip.classList.remove("show");
      }
      if (field) field.classList.toggle("valid", !!norm);
      root.classList.toggle("detected", !!norm);
      return norm;
    }

    function renderRecent() {
      if (!recentBox) return;
      var list = getRecent();
      if (!list.length) { recentBox.classList.remove("show"); return; }
      var html = "<h3>" + esc(S.recentsH) + "</h3><ul>";
      list.forEach(function (r, i) {
        html += "<li>" + (r.thumb ? '<img src="' + esc(r.thumb) + '" alt="">' : "") +
          '<span class="rurl" title="' + esc(r.url) + '">' + esc(r.url) + '</span>' +
          '<button type="button" data-recent="' + i + '">' + esc(S.useAgain) + "</button></li>";
      });
      html += '</ul><button type="button" class="clear">' + esc(S.recentsClear) + "</button>";
      recentBox.innerHTML = html;
      recentBox.classList.add("show");
      $$("img", recentBox).forEach(function (img) {
        img.addEventListener("error", function () { img.style.display = "none"; });
      });
      $$("[data-recent]", recentBox).forEach(function (b) {
        b.addEventListener("click", function () {
          input.value = list[Number(b.getAttribute("data-recent"))].url;
          updateDetect();
          submitForm(form);
        });
      });
      var clearBtn = $(".clear", recentBox);
      if (clearBtn) clearBtn.addEventListener("click", function () {
        try { localStorage.removeItem(RECENT_KEY); } catch (e) {}
        renderRecent();
      });
    }
    renderRecent();

    document.addEventListener("irg:saved", function () {
      setStep(3);
      setTimeout(function () {
        if (!steps) return;
        var s3 = $('[data-step="3"]', steps);
        if (s3) { s3.classList.remove("active"); s3.classList.add("done"); }
      }, 900);
    });

    input.addEventListener("input", updateDetect);
    input.addEventListener("paste", function () {
      setTimeout(function () {
        if (updateDetect()) submitForm(form);
      }, 30);
    });
    if (pasteBtn) {
      pasteBtn.addEventListener("click", function () {
        function blocked() {
          var hint = $(".paste-hint", root);
          if (hint) {
            if (!hint.getAttribute("data-orig-hint")) hint.setAttribute("data-orig-hint", hint.textContent);
            hint.textContent = T.pasteBlocked;
            hint.classList.add("hint-warn");
          }
          input.focus();
          try { input.select(); } catch (e) {}
        }
        if (navigator.clipboard && navigator.clipboard.readText) {
          navigator.clipboard.readText().then(function (t) {
            if (t && t.trim()) {
              input.value = t.trim();
              clearError();
              if (updateDetect()) submitForm(form); else input.focus();
            } else {
              input.focus();
            }
          }).catch(blocked);
        } else { blocked(); }
      });
    }

    /* ---------- media rendering (shared by results + profile detail) ---------- */
    function dimAttrs(it) {
      return (it.width && it.height) ? ' width="' + it.width + '" height="' + it.height + '"' : "";
    }
    function mediaPreview(it, r) {
      r = r || renditionsOf(it)[0];
      if (it.kind === "video") {
        return '<video data-media controls playsinline preload="metadata" src="' + esc(r.url) + '"' +
          (it.thumb ? ' poster="' + esc(it.thumb) + '"' : "") + dimAttrs(r) + "></video>";
      }
      return '<img data-media class="single-img" src="' + esc(r.url) + '" alt="' + esc(S.mediaPreview) + '"' + dimAttrs(r) + ">";
    }
    function labelsHtml(it) {
      return '<div class="meta-labels">' + metaLabels(it).map(function (p) { return "<span>" + esc(p) + "</span>"; }).join("") + "</div>";
    }
    function smallerBoxHtml() {
      return '<div class="smaller-box"><strong>' + esc(T.smallerTitle) + "</strong>" +
        '<div class="smaller-btns">' +
        '<button type="button" class="btn btn-ghost" data-smaller="480">' + esc(T.smaller480) + "</button>" +
        '<button type="button" class="btn btn-ghost" data-smaller="360">' + esc(T.smaller360) + "</button>" +
        "</div><p class=\"note\">" + esc(T.smallerNote) + "</p></div>";
    }

    /* Renders media items + download actions into `container`.
       opts: { data, base, suggestion, compact } */
    function renderMedia(container, data, opts) {
      opts = opts || {};
      var items = data.items || [];
      var base = opts.base || "dlgenie";
      var isViewer = !opts.compact && tool === "viewer" && items.length > 1;
      var statusId = "status-" + Math.random().toString(36).slice(2, 8);
      var html = "";

      if (isViewer) {
        html += '<div class="sv-stage" tabindex="0" role="group" aria-label="Story viewer">' +
          '<div class="sv-bars" aria-hidden="true">' + items.map(function () { return '<span class="sv-seg"><i></i></span>'; }).join("") + "</div>" +
          '<div class="sv-media"></div>' +
          '<span class="sv-counter" data-pos></span>' +
          '<span class="sv-paused" hidden aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg></span>' +
          "</div>" + labelsHtml(items[0]) +
          '<div data-viewer-picker>' + qualityPickerHtml(items[0], "viewer") + "</div>" +
          '<div class="viewer-nav"><button type="button" class="btn btn-ghost" data-nav="-1">' + esc(S.prev) + '</button>' +
          '<span class="note" data-pos2></span>' +
          '<button type="button" class="btn btn-ghost" data-nav="1">' + esc(S.next) + '</button></div>' +
          '<div data-smaller-slot>' + (items[0].kind === "video" ? smallerBoxHtml() : "") + "</div>";
      } else if (items.length === 1) {
        var itS = items[0];
        if (tool === "thumbnail" && itS.kind === "video" && itS.thumb) {
          // Thumbnail tool: the cover image is the product — show it large
          // and make it the primary download; the video stays one tap away.
          html += '<img class="cover-hero" src="' + esc(itS.thumb) + '" alt="' + esc(S.coverPreview) + '">' +
            mediaPreview(itS) + labelsHtml(itS) + qualityPickerHtml(itS, "single") + smallerBoxHtml();
        } else {
          html += mediaPreview(itS) + labelsHtml(itS) + qualityPickerHtml(itS, "single");
          if (itS.kind === "video") html += smallerBoxHtml();
        }
      } else if (items.length > 1) {
        html += '<div class="grid-items">';
        items.forEach(function (it, i) {
          var r0 = renditionsOf(it)[0];
          html += "<figure>" + (it.kind === "video"
            ? '<video data-media controls playsinline preload="metadata" src="' + esc(r0.url) + '"' + (it.thumb ? ' poster="' + esc(it.thumb) + '"' : "") + dimAttrs(r0) + "></video>"
            : '<img data-media src="' + esc(r0.url) + '" alt="' + esc(fillS(S.slide, { n: i + 1 })) + '" loading="lazy"' + dimAttrs(r0) + '>') +
            '<figcaption><span class="fig-meta">' + esc(metaLabels(it, r0).join(" · ")) + "</span>" +
            qualityPickerHtml(it, "slide-" + i) +
            '<a class="btn btn-grad" data-dl data-slide="' + i + '" href="' + dlUrl(r0.url, fileName(base, it.kind, r0.url, i + 1, r0.label)) + '">' + esc(T.download) + " " + (it.kind === "video" ? "MP4" : "Image") + "</a></figcaption></figure>";
        });
        html += "</div>";
      }

      html += '<div class="dl-row">';
      if (items.length === 1) {
        var it0 = items[0];
        var rBest = renditionsOf(it0)[0];
        var mainLabel = (rootMode === "mp4" && it0.kind === "video") ? "Download MP4" : esc(T.download) + " " + esc(rBest.label);
        var mainDl = '<a class="btn btn-grad" data-dl data-main-dl href="' + dlUrl(rBest.url, fileName(base, it0.kind, rBest.url, 0, rBest.label)) + '">' + mainLabel + "</a>";
        var mainDlGhost = '<a class="btn btn-ghost" data-dl data-main-dl href="' + dlUrl(rBest.url, fileName(base, it0.kind, rBest.url, 0, rBest.label)) + '">' + esc(T.download) + " " + esc(rBest.label) + "</a>";
        var coverDl = (it0.kind === "video" && it0.thumb)
          ? '<a class="btn btn-ghost" data-dl data-cover-dl href="' + dlUrl(it0.thumb, fileName(base + "-cover", "image", it0.thumb)) + '">' + esc(T.downloadCover) + "</a>" : "";
        var coverDlPrimary = (it0.kind === "video" && it0.thumb)
          ? '<a class="btn btn-grad" data-dl data-cover-dl href="' + dlUrl(it0.thumb, fileName(base + "-cover", "image", it0.thumb)) + '">' + esc(T.downloadCover) + "</a>" : "";
        var audioDl = it0.kind === "video"
          ? '<button type="button" class="btn btn-ghost" data-audio>' + esc(T.downloadAudio) + "</button>" : "";
        var audioDlPrimary = it0.kind === "video"
          ? '<button type="button" class="btn btn-grad" data-audio>' + esc(T.downloadAudio) + "</button>" : "";
        if (tool === "thumbnail" && it0.kind === "video" && it0.thumb) {
          html += coverDlPrimary + mainDlGhost + audioDl;
        } else if (tool === "audio" && it0.kind === "video") {
          html += audioDlPrimary + mainDlGhost + coverDl;
        } else {
          html += mainDl + coverDl + audioDl;
        }
      }
      if (items.length > 1) {
        html += '<button type="button" class="btn btn-grad" data-zip>' + esc(T.downloadAllZip) + "</button>";
        if (isViewer) {
          html += '<a class="btn btn-ghost" data-dl data-current-dl href="' + dlUrl(items[0].url, fileName(base, items[0].kind, items[0].url, 1)) + '">' + esc(T.downloadCurrent) + "</a>";
        }
      }
      html += "</div>";
      html += '<div class="prep-slot"></div>';
      html += '<p class="note" id="' + statusId + '" aria-live="polite"></p>';

      if (data.caption) {
        html += '<div class="caption-box"><div class="cap-head"><span>' + esc(T.captionTitle) + '</span><button type="button" data-copy>' + esc(T.copyCaption) + "</button></div>" + esc(data.caption) + "</div>";
      }
      if (!opts.compact) {
        html += '<p class="note">Every quality option above is a real file Instagram stores for this post — pick 1080 HD, 720 HD, 640, or any size offered, and the download saves exactly that file. Labels come from the actual file (video dimensions are read from the MP4 itself, not the cover image) and sizes are real — no inflated "4K" claims. Download only media you created, have permission to keep, or save for personal viewing.</p>';
      }

      container.innerHTML = html;
      var statusEl = document.getElementById(statusId);
      var slot = $(".prep-slot", container);
      var selected = items.map(function () { return 0; });
      var viewerIdx = 0;
      var suggestion = opts.suggestion || suggestionFor(tool, data);

      function applyQuality(i, scope) {
        var it = items[i];
        var r = renditionsOf(it)[selected[i]];
        if (!r || !scope) return;
        var media = $("[data-media]", scope);
        if (media) {
          if (media.tagName === "VIDEO") { media.src = r.url; media.load(); }
          else media.src = r.url;
          if (r.width && r.height) { media.setAttribute("width", r.width); media.setAttribute("height", r.height); }
        }
        var dl = $("[data-dl]", scope) || $("[data-main-dl]", container) || $("[data-current-dl]", container);
        if (dl) {
          dl.href = dlUrl(r.url, fileName(base, it.kind, r.url, items.length > 1 ? i + 1 : 0, r.label));
          if (items.length === 1) dl.innerHTML = (rootMode === "mp4" && items[0].kind === "video") ? "Download MP4" : esc(T.download) + " " + esc(r.label);
        }
        var labels = $(".meta-labels", scope) || (items.length === 1 ? $(".meta-labels", container) : null);
        if (labels) labels.innerHTML = metaLabels(it, r).map(function (p) { return "<span>" + esc(p) + "</span>"; }).join("");
        var figMeta = $(".fig-meta", scope);
        if (figMeta) figMeta.textContent = metaLabels(it, r).join(" · ");
      }
      function wireQualityGroup(group) {
        var gname = group.getAttribute("data-qgroup");
        var itemIdx = gname === "single" ? 0 : (gname === "viewer" ? -1 : Number(gname.replace("slide-", "")));
        $$("[data-q]", group).forEach(function (chipBtn) {
          chipBtn.addEventListener("click", function () {
            var qi = Number(chipBtn.getAttribute("data-q"));
            $$("[data-q]", group).forEach(function (c) {
              c.classList.toggle("selected", c === chipBtn);
              c.setAttribute("aria-pressed", c === chipBtn ? "true" : "false");
            });
            if (gname === "viewer") {
              selected[viewerIdx] = qi;
              applyQuality(viewerIdx, container);
            } else {
              selected[itemIdx] = qi;
              applyQuality(itemIdx, items.length === 1 ? container : group.closest("figure"));
            }
          });
        });
      }
      $$("[data-qgroup]", container).forEach(wireQualityGroup);

      /* Download wiring: every save goes through the prep sequence. */
      $$("[data-dl]", container).forEach(function (a) {
        wirePrepDownload(a, function () {
          if (a.hasAttribute("data-cover-dl")) {
            var itc = items[0];
            return {
              url: dlUrl(itc.thumb, fileName(base + "-cover", "image", itc.thumb)),
              name: fileName(base + "-cover", "image", itc.thumb),
              kind: "image", thumb: itc.thumb, label: "Cover",
              badges: "Cover · " + T.originalFile + " · " + formatFor("image", itc.thumb)
            };
          }
          if (a.hasAttribute("data-slide")) {
            var si = Number(a.getAttribute("data-slide"));
            return fileFor(items[si], renditionsOf(items[si])[selected[si]], base, si + 1);
          }
          if (a.hasAttribute("data-current-dl")) {
            return fileFor(items[viewerIdx], renditionsOf(items[viewerIdx])[selected[viewerIdx]], base, viewerIdx + 1);
          }
          return fileFor(items[0], renditionsOf(items[0])[selected[0]], base, 0);
        }, slot, { suggestion: suggestion, onSaved: function () { setStep(3); } });
        a.addEventListener("click", function () { setStep(3); });
      });

      $$("video[data-media]", container).forEach(function (v) {
        v.addEventListener("error", function () {
          var poster = v.getAttribute("poster");
          if (poster) {
            var img = document.createElement("img");
            img.className = "single-img";
            img.src = poster;
            img.alt = S.coverPreview;
            v.replaceWith(img);
            if (statusEl) statusEl.textContent = T.previewFail;
          }
        }, true);
      });

      var audioBtn = $("[data-audio]", container);
      if (audioBtn) audioBtn.addEventListener("click", function () {
        var it = items[0];
        var r = renditionsOf(it)[selected[0]];
        var f = fileFor(it, r, base, 0);
        f.name = "dlgenie-audio-" + new Date().toISOString().slice(0, 10) + ".mp3";
        f.badges = "MP3 · 192 kbps";
        audioBtn.disabled = true;
        prepAudio(slot, f, {
          title: f.name,
          suggestion: suggestion,
          onSaved: function (result) {
            audioBtn.disabled = false;
            if (statusEl) statusEl.textContent = result && result.audioFormat === "wav" ? T.audioSavedWav : T.audioSaved;
            setStep(3);
          },
          onError: function () {
            audioBtn.disabled = false;
            if (statusEl) statusEl.textContent = T.audioFailed;
          },
          onCancel: function () { audioBtn.disabled = false; }
        });
        slot.scrollIntoView({ behavior: motionOK ? "smooth" : "auto", block: "nearest" });
      });

      var zipBtn = $("[data-zip]", container);
      if (zipBtn) zipBtn.addEventListener("click", function () {
        zipBtn.disabled = true;
        var files = items.map(function (it, i) {
          var r = renditionsOf(it)[selected[i]];
          var f = fileFor(it, r, base, i + 1);
          f.name = "slide-" + (i + 1) + "-" + qualitySlug(r.label) + "." + extFor(it.kind, r.url);
          return f;
        });
        prepZip(slot, files, "dlgenie-carousel-" + new Date().toISOString().slice(0, 10) + ".zip", {
          title: "dlgenie-carousel.zip",
          badges: files.length + " files · ZIP",
          suggestion: suggestion,
          onSaved: function (result) {
            zipBtn.disabled = false;
            var s = result.summary || { saved: files.length, total: files.length, failed: [] };
            if (statusEl) {
              statusEl.textContent = s.failed.length
                ? fmt(T.zipSavedPartial, { ok: s.saved, t: s.total, f: s.failed.length })
                : T.zipSavedAll;
            }
            setStep(3);
          },
          onError: function () {
            zipBtn.disabled = false;
            if (statusEl) statusEl.textContent = T.zipFailed;
          },
          onCancel: function () { zipBtn.disabled = false; }
        });
        slot.scrollIntoView({ behavior: motionOK ? "smooth" : "auto", block: "nearest" });
      });

      function wireSmaller(scope, getItem) {
        $$("[data-smaller]", scope).forEach(function (btn) {
          btn.addEventListener("click", function () {
            var it = getItem();
            if (!it || it.kind !== "video") return;
            var target = Number(btn.getAttribute("data-smaller"));
            var r = renditionsOf(it)[selected[items.indexOf(it)] || 0] || renditionsOf(it)[0];
            var f = fileFor(it, r, base, 0);
            prepReencode(slot, f, target, {
              suggestion: suggestion,
              onSaved: function () { setStep(3); }
            });
            slot.scrollIntoView({ behavior: motionOK ? "smooth" : "auto", block: "nearest" });
          });
        });
      }
      wireSmaller(container, function () { return items[isViewer ? viewerIdx : 0]; });

      var copyBtn = $("[data-copy]", container);
      if (copyBtn) copyBtn.addEventListener("click", function () {
        copyText(data.caption || "", copyBtn, T.copyCaption);
      });

      if (isViewer) {
        initStoryViewer(container, items, selected, {
          onIndex: function (i) { viewerIdx = i; },
          applyQuality: applyQuality,
          wireQualityGroup: wireQualityGroup,
          base: base
        });
      }
      return { statusEl: statusEl, slot: slot, selected: selected };
    }

    function copyText(text, btn, restoreLabel) {
      var done = function () {
        if (!btn) return;
        btn.textContent = T.copied;
        setTimeout(function () { btn.textContent = restoreLabel; }, 1600);
      };
      var manual = function () {
        if (btn) btn.textContent = T.copyManual;
        try {
          var ta = document.createElement("textarea");
          ta.value = text;
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          document.execCommand("copy");
          document.body.removeChild(ta);
          done();
        } catch (e) { /* label already tells the user */ }
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(manual);
      } else {
        manual();
      }
    }

    /* ---------- story viewer (segmented bars, auto-advance, swipe) ---------- */
    var svCleanup = null;
    function initStoryViewer(container, items, selected, hooks) {
      if (svCleanup) { svCleanup(); svCleanup = null; }
      var stage = $(".sv-stage", container);
      var mediaSlot = $(".sv-media", container);
      var segs = $$(".sv-seg i", container);
      var counter = $("[data-pos]", container);
      var counter2 = $("[data-pos2]", container);
      var pausedIcon = $(".sv-paused", container);
      var labelsSlot = $(".meta-labels", container);
      var curDl = $("[data-current-dl]", container);
      var smallerSlot = $("[data-smaller-slot]", container);
      if (!stage || !mediaSlot) return;
      var idx = 0;
      var raf = 0;
      var playing = false;
      var paused = false;
      var segStart = 0;
      var segElapsed = 0;
      var PHOTO_MS = 5000;
      var destroyed = false;

      function currentVideo() { return $("video", mediaSlot); }
      function setSeg(i, pct) {
        if (segs[i]) segs[i].style.width = Math.max(0, Math.min(100, pct)) + "%";
      }
      function paintSegs() {
        segs.forEach(function (s, i) {
          if (i < idx) s.style.width = "100%";
          else if (i > idx) s.style.width = "0%";
        });
      }
      function stopLoop() {
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        playing = false;
      }
      function tick() {
        if (destroyed || paused) return;
        var it = items[idx];
        var pct = 0;
        if (it.kind === "video") {
          var v = currentVideo();
          if (v && v.duration && isFinite(v.duration)) {
            pct = (v.currentTime / v.duration) * 100;
          }
          setSeg(idx, pct);
          if (v && v.ended) { next(); return; }
        } else {
          var elapsed = segElapsed + (prepNow() - segStart);
          pct = (elapsed / PHOTO_MS) * 100;
          setSeg(idx, pct);
          if (elapsed >= PHOTO_MS) { next(); return; }
        }
        raf = requestAnimationFrame(tick);
      }
      function startLoop() {
        stopLoop();
        if (!motionOK) return; /* reduced motion: manual navigation only */
        playing = true;
        segStart = prepNow();
        raf = requestAnimationFrame(tick);
      }
      function pause() {
        if (paused) return;
        paused = true;
        segElapsed += prepNow() - segStart;
        stopLoop();
        var v = currentVideo();
        if (v) v.pause();
        if (pausedIcon) pausedIcon.hidden = false;
      }
      function resume() {
        if (!paused) return;
        paused = false;
        if (pausedIcon) pausedIcon.hidden = true;
        var v = currentVideo();
        if (v && motionOK) {
          var pp2 = v.play();
          if (pp2 && pp2.catch) pp2.catch(function () {});
        }
        startLoop();
      }
      function render(i) {
        idx = (i + items.length) % items.length;
        hooks.onIndex(idx);
        segElapsed = 0;
        paused = false;
        if (pausedIcon) pausedIcon.hidden = true;
        var it = items[idx];
        var r = renditionsOf(it)[selected[idx]];
        mediaSlot.innerHTML = it.kind === "video"
          ? '<video data-media playsinline preload="auto" src="' + esc(r.url) + '"' + (it.thumb ? ' poster="' + esc(it.thumb) + '"' : "") + dimAttrs(r) + "></video>"
          : '<img data-media src="' + esc(r.url) + '" alt="Story ' + (idx + 1) + '"' + dimAttrs(r) + ">";
        paintSegs();
        setSeg(idx, 0);
        var posText = fmt(T.postOf, { n: idx + 1, total: items.length });
        if (counter) counter.textContent = posText;
        if (counter2) counter2.textContent = posText;
        if (labelsSlot) labelsSlot.innerHTML = metaLabels(it, r).map(function (p) { return "<span>" + esc(p) + "</span>"; }).join("");
        var vp = $("[data-viewer-picker]", container);
        if (vp) {
          vp.innerHTML = qualityPickerHtml(it, "viewer");
          $$("[data-q]", vp).forEach(function (chipBtn) {
            var qi = Number(chipBtn.getAttribute("data-q"));
            chipBtn.classList.toggle("selected", qi === selected[idx]);
            chipBtn.setAttribute("aria-pressed", qi === selected[idx] ? "true" : "false");
          });
          hooks.wireQualityGroup($("[data-qgroup]", vp));
        }
        if (smallerSlot) smallerSlot.innerHTML = it.kind === "video" ? smallerBoxHtml() : "";
        if (curDl) curDl.href = dlUrl(r.url, fileName(hooks.base, it.kind, r.url, idx + 1, r.label));
        var v = currentVideo();
        if (v) {
          v.addEventListener("ended", function () { if (!destroyed) next(); });
          if (motionOK) {
        var pp = v.play();
        if (pp && pp.catch) pp.catch(function () { /* autoplay blocked: user taps play via center tap */ });
      }
          else v.setAttribute("controls", "");
        }
        startLoop();
      }
      function next() {
        if (idx >= items.length - 1) {
          /* End of the set: stop auto-advance, bars stay full. */
          stopLoop();
          setSeg(idx, 100);
          return;
        }
        render(idx + 1);
      }
      function prev() { render(idx - 1); }

      $$("[data-nav]", container).forEach(function (b) {
        b.addEventListener("click", function () {
          if (Number(b.getAttribute("data-nav")) > 0) render(idx + 1); else prev();
        });
      });

      /* Tap zones + press-and-hold pause + swipe */
      var downAt = 0, downX = 0, holding = false, holdTimer = 0;
      stage.addEventListener("pointerdown", function (e) {
        downAt = prepNow();
        downX = e.clientX;
        holding = false;
        holdTimer = setTimeout(function () {
          holding = true;
          pause();
        }, 220);
      });
      stage.addEventListener("pointerup", function (e) {
        clearTimeout(holdTimer);
        if (holding) { resume(); return; }
        var dx = e.clientX - downX;
        if (Math.abs(dx) > 48) {
          if (dx < 0) render(idx + 1); else prev();
          return;
        }
        var rect = stage.getBoundingClientRect();
        var ratio = rect.width ? (e.clientX - rect.left) / rect.width : 0.5;
        if (ratio < 0.33) prev();
        else if (ratio > 0.66) render(idx + 1);
        else if (paused) resume(); else pause();
      });
      stage.addEventListener("pointercancel", function () {
        clearTimeout(holdTimer);
        if (holding) resume();
      });
      stage.addEventListener("keydown", function (e) {
        if (e.key === "ArrowRight") { e.preventDefault(); render(idx + 1); }
        else if (e.key === "ArrowLeft") { e.preventDefault(); prev(); }
        else if (e.key === " ") { e.preventDefault(); if (paused) resume(); else pause(); }
      });

      svCleanup = function () {
        destroyed = true;
        stopLoop();
        clearTimeout(holdTimer);
      };
      render(0);
    }

    /* ---------- smaller-file re-encode (browser-side) ---------- */
    function prepReencode(slot, file, targetShort, opts) {
      opts = opts || {};
      var qLabel = targetShort + "p";
      return runPrep(slot, {
        title: file.name.replace(/\.[^.]+$/, "") + "-" + qLabel,
        thumb: file.thumb,
        badges: qLabel + " · " + T.reencodedBadge,
        steps: [T.stepConnecting, T.stepFetching, fmt(T.stepReencoding, { q: qLabel }), T.stepReady],
        suggestion: opts.suggestion || null,
        onSaved: opts.onSaved,
        work: function (api) {
          return fetchWithProgress(file.url, api.signal, function (received, total) {
            api.setStage(2);
            if (total) api.setProgress((received / total) * 100, fmt(T.progressOf, { r: fmtSize(received) || "0 B", t: fmtSize(total) || "" }));
            else api.setProgress(null, fmt(T.downloadedSoFar, { r: fmtSize(received) || "0 B" }));
          }).then(function (r) {
            api.setStage(3);
            return reencodeVideo(r.blob, targetShort, api).then(function (out) {
              var badges = qLabel + " · " + out.format + " · " + (fmtSize(out.blob.size) || "") + " · " + T.reencodedBadge + (out.hasAudio ? "" : " · " + T.reencodeNoAudio);
              return {
                blob: out.blob,
                name: file.name.replace(/\.[^.]+$/, "") + "-" + qLabel + "." + out.ext,
                badges: badges
              };
            });
          });
        }
      });
    }

    function reencodeVideo(blob, targetShort, api) {
      return new Promise(function (resolve, reject) {
        if (!window.MediaRecorder || !window.HTMLCanvasElement || !HTMLCanvasElement.prototype.captureStream) {
          var e = new Error("unsupported"); e.code = "UNSUPPORTED"; reject(e); return;
        }
        var mimes = [
          'video/mp4;codecs="avc1.42E01E,mp4a.40.2"',
          "video/mp4",
          "video/webm;codecs=vp9,opus",
          "video/webm;codecs=vp8,opus",
          "video/webm"
        ];
        var mime = null;
        for (var i = 0; i < mimes.length; i++) {
          try { if (MediaRecorder.isTypeSupported(mimes[i])) { mime = mimes[i]; break; } } catch (e) {}
        }
        if (!mime) {
          var e2 = new Error("unsupported"); e2.code = "UNSUPPORTED"; reject(e2); return;
        }
        var isMp4 = mime.indexOf("mp4") !== -1;
        var url = URL.createObjectURL(blob);
        var video = document.createElement("video");
        video.playsInline = true;
        video.preload = "auto";
        video.src = url;
        var settled = false;
        function cleanup() {
          try { video.pause(); } catch (e) {}
          video.removeAttribute("src");
          try { video.load(); } catch (e) {}
          URL.revokeObjectURL(url);
        }
        function fail(err) {
          if (settled) return;
          settled = true;
          cleanup();
          reject(err);
        }
        video.addEventListener("error", function () {
          var e = new Error("decode"); e.code = "VERIFY"; fail(e);
        });
        video.addEventListener("loadedmetadata", function () {
          var vw = video.videoWidth, vh = video.videoHeight;
          if (!vw || !vh) {
            var e = new Error("decode"); e.code = "VERIFY"; fail(e); return;
          }
          var short = Math.min(vw, vh);
          var scale = Math.min(1, targetShort / short);
          var tw = Math.max(2, Math.round(vw * scale / 2) * 2);
          var th = Math.max(2, Math.round(vh * scale / 2) * 2);
          var canvas = document.createElement("canvas");
          canvas.width = tw;
          canvas.height = th;
          var cx = canvas.getContext("2d");
          var stream = canvas.captureStream(30);
          var hasAudio = false;
          var audioCtx = null;
          try {
            var AC = window.AudioContext || window.webkitAudioContext;
            if (AC) {
              audioCtx = new AC();
              var srcNode = audioCtx.createMediaElementSource(video);
              var dest = audioCtx.createMediaStreamDestination();
              srcNode.connect(dest);
              dest.stream.getAudioTracks().forEach(function (t) { stream.addTrack(t); });
              hasAudio = dest.stream.getAudioTracks().length > 0;
            }
          } catch (e) { hasAudio = false; }
          var recorder;
          try {
            recorder = new MediaRecorder(stream, {
              mimeType: mime,
              videoBitsPerSecond: targetShort >= 480 ? 1200000 : 700000,
              audioBitsPerSecond: 96000
            });
          } catch (e) {
            var e3 = new Error("unsupported"); e3.code = "UNSUPPORTED"; fail(e3); return;
          }
          var chunks = [];
          recorder.addEventListener("dataavailable", function (ev) {
            if (ev.data && ev.data.size) chunks.push(ev.data);
          });
          recorder.addEventListener("stop", function () {
            if (settled) return;
            settled = true;
            var out = new Blob(chunks, { type: mime.split(";")[0] });
            cleanup();
            if (audioCtx) { try { audioCtx.close(); } catch (e) {} }
            if (!out.size) {
              var e = new Error("empty encode"); e.code = "VERIFY"; reject(e); return;
            }
            resolve({ blob: out, ext: isMp4 ? "mp4" : "webm", format: isMp4 ? "MP4" : "WebM", hasAudio: hasAudio });
          });
          var raf = 0;
          function draw() {
            if (settled) return;
            if (api.isCancelled()) {
              try { recorder.stop(); } catch (e) {}
              var e = new Error("cancelled"); e.name = "AbortError"; fail(e);
              return;
            }
            cx.drawImage(video, 0, 0, tw, th);
            var dur = video.duration;
            if (dur && isFinite(dur) && dur > 0) {
              api.setProgress((video.currentTime / dur) * 100, fmt(T.stepReencoding, { q: targetShort + "p" }) + " · " + Math.round((video.currentTime / dur) * 100) + "%");
            } else {
              api.setProgress(null, fmt(T.stepReencoding, { q: targetShort + "p" }));
            }
            if (video.ended) {
              try { recorder.stop(); } catch (e) {}
              return;
            }
            raf = requestAnimationFrame(draw);
          }
          video.addEventListener("ended", function () {
            cancelAnimationFrame(raf);
            try { recorder.stop(); } catch (e) {}
          });
          recorder.start(250);
          var playP = video.play();
          if (playP && playP.catch) {
            playP.catch(function () {
              var e = new Error("playback blocked"); e.code = "UNSUPPORTED"; fail(e);
            });
          }
          draw();
        });
      });
    }

    /* ---------- profile rendering (DP + posts grid) ---------- */
    function renderProfile(data, sourceLabel) {
      var items = data.items || [];
      var dp = items[0];
      var posts = data.posts || [];
      var statusId = "status-" + Math.random().toString(36).slice(2, 8);
      var html = '<div class="profile-head">' +
        (dp ? '<img class="profile-dp" src="' + esc(dp.url) + '" alt="@' + esc(data.username || "") + ' profile picture">' : "") +
        '<div class="profile-meta">' +
          '<div class="who">@' + esc(data.username || "") +
            (data.verified ? ' <svg class="verified-badge" viewBox="0 0 24 24" aria-label="' + esc(T.verified) + '"><path d="M12 2l2.4 2.1 3.1-.5 1.1 3 3 1.1-.5 3.1L23 13.2l-2 2.4.5 3.1-3 1.1-1.1 3-3.1-.5L12 24l-2.4-2.1-3.1.5-1.1-3-3-1.1.5-3.1L1 13.2l2-2.4L2.5 7.7l3-1.1 1.1-3 3.1.5z" transform="scale(.92)"/><path fill="#fff" d="M10.6 15.6l-3-3 1.4-1.4 1.6 1.6 4.4-4.4 1.4 1.4z"/></svg>' : "") +
          "</div>" +
          (data.fullName ? '<div class="profile-name">' + esc(data.fullName) + "</div>" : "") +
          '<div class="profile-stats">' +
            (data.followers != null ? "<span><strong>" + esc(fmtCount(data.followers) || "") + "</strong> " + esc(T.followers) + "</span>" : "") +
            (data.postsCount != null ? "<span><strong>" + esc(fmtCount(data.postsCount) || "") + "</strong> " + esc(T.postsLabel) + "</span>" : "") +
            (data.hasPublicStory ? '<span class="story-dot">' + esc(T.hasStory) + "</span>" : "") +
          "</div>" +
        "</div></div>";
      html += '<div class="dl-row">';
      if (dp) {
        var r0 = renditionsOf(dp)[0];
        html += '<a class="btn btn-grad" data-dl data-dp-dl href="' + dlUrl(r0.url, fileName("dlgenie-dp", "image", r0.url, 0, r0.label)) + '">' + esc(T.download) + " DP " + esc(r0.label) + "</a>";
      }
      html += "</div>";
      if (dp && dp.width && dp.width <= 150) html += '<p class="note">' + esc(T.dpSmallNote) + "</p>";
      if (data.isPrivate !== true && (data.storyByUser || tool === "story" || tool === "viewer" || tool === "highlight")) {
        html += '<p class="note warn-note">' + esc(data.hasPublicStory ? T.storyUpNote : T.storyNoneNote) + "</p>";
      }
      html += '<div class="prep-slot"></div>';
      html += '<p class="note" id="' + statusId + '" aria-live="polite"></p>';

      if (data.isPrivate === true) {
        html += '<p class="note warn-note">' + esc(rootMode === "privateviewer" ? T.gentlePrivateProfile : T.privateNote) + "</p>";
      } else if (posts.length) {
        html += "<h3 class=\"sec profile-posts-title\">" + esc(T.latestPosts) + "</h3>" +
          '<p class="note">' + esc(T.tapPostHint) + "</p>" +
          '<div class="pg-select-bar">' +
            '<button type="button" class="btn btn-ghost pg-select-toggle" aria-pressed="false">' + esc(T.selectPosts) + "</button>" +
            '<span class="pg-select-count" aria-live="polite"></span>' +
            '<button type="button" class="btn btn-grad pg-select-zip" disabled>' + esc(T.downloadSelectedZip) + "</button>" +
            '<button type="button" class="btn btn-ghost pg-select-clear" hidden>' + esc(T.clearSelection) + "</button>" +
          "</div>" +
          '<p class="note pg-select-hint" hidden>' + esc(T.selectHint) + "</p>" +
          '<div class="profile-grid">' + posts.map(function (p, i) {
            var badge = p.kind === "video"
              ? '<span class="pg-badge" aria-hidden="true">▶</span>'
              : p.kind === "carousel"
                ? '<span class="pg-badge" aria-hidden="true">▦ ' + p.slides + "</span>"
                : "";
            return '<button type="button" class="pg-item" data-post="' + i + '" aria-label="Post ' + (i + 1) + '">' +
              (p.thumb ? '<img src="' + esc(p.thumb) + '" alt="" loading="lazy">' : '<span class="pg-noimg"></span>') +
              badge +
              (p.caption ? '<span class="pg-cap">' + esc(p.caption) + "</span>" : "") +
              "</button>";
          }).join("") + "</div>" +
          '<div class="pg-detail"></div>' +
          '<p class="note pg-limit-note">' + esc(data.hasMore ? T.showingLatest12 : fmt(T.showingLatest, { n: posts.length })) + "</p>" +
          (data.hasMore ? '<button type="button" class="btn btn-ghost pg-more">' + esc(T.loadMore) + "</button>" : "");
      } else {
        html += '<p class="note warn-note">' + esc(T.noPostsNote) + "</p>";
      }

      result.innerHTML = html;
      result.classList.remove("show");
      void result.offsetWidth;
      result.classList.add("show");
      setStep(2);
      result.scrollIntoView({ behavior: "smooth", block: "nearest" });

      var statusEl = document.getElementById(statusId);
      var slot = $(".prep-slot", result);
      var suggestion = suggestionFor(tool, data);
      var dpBtn = $("[data-dp-dl]", result);
      if (dpBtn && dp) {
        wirePrepDownload(dpBtn, function () {
          return fileFor(dp, renditionsOf(dp)[0], "dlgenie-dp", 0);
        }, slot, { suggestion: suggestion, onSaved: function () { setStep(3); } });
      }
      var dpImg = $(".profile-dp", result);
      if (dpImg) dpImg.addEventListener("error", function () { dpImg.style.display = "none"; });
      $$(".pg-item img", result).forEach(function (img) {
        img.addEventListener("error", function () { img.style.display = "none"; });
      });

      var detail = $(".pg-detail", result);
      var openIdx = -1;
      function openPost(i) {
        if (!detail) return;
        if (openIdx === i) {
          detail.innerHTML = "";
          openIdx = -1;
          $$(".pg-item", result).forEach(function (b) { b.classList.remove("open"); });
          return;
        }
        openIdx = i;
        $$(".pg-item", result).forEach(function (b, bi) { b.classList.toggle("open", bi === i); });
        var p = posts[i];
        detail.innerHTML = '<p class="note">' + esc(T.loadingPost) + "</p>";
        detail.scrollIntoView({ behavior: motionOK ? "smooth" : "auto", block: "nearest" });
        fetchMedia({ type: "url", url: "https://www.instagram.com/p/" + p.code + "/" }).then(function (postData) {
          if (openIdx !== i) return;
          if (!postData || !postData.ok || !postData.items || !postData.items.length) {
            detail.innerHTML = '<p class="note warn-note">' + esc(errText(postData && postData.code, postData && postData.error, postData) || T.errGeneric) +
              (postData && postData.code ? " (" + esc(postData.code) + ")" : "") + "</p>";
            return;
          }
          renderMedia(detail, postData, { compact: true, suggestion: suggestion });
        });
      }
      /* --- multi-select (up to 10 posts → one ZIP) --- */
      var selectMode = false;
      var selectedCodes = {};
      var MAX_SELECT = 10;
      function selectedCount() { return Object.keys(selectedCodes).length; }
      function refreshSelectUi() {
        var n = selectedCount();
        var countEl = $(".pg-select-count", result);
        var zipBtn = $(".pg-select-zip", result);
        var clearBtn = $(".pg-select-clear", result);
        var hintEl = $(".pg-select-hint", result);
        if (countEl) countEl.textContent = n ? fmt(T.selectedN, { n: n }) : "";
        if (zipBtn) zipBtn.disabled = !n;
        if (clearBtn) clearBtn.hidden = !n;
        if (hintEl) {
          hintEl.hidden = !selectMode;
          hintEl.textContent = n >= MAX_SELECT ? T.selectMax : T.selectHint;
        }
        $$(".pg-item", result).forEach(function (b) {
          var p = posts[Number(b.getAttribute("data-post"))];
          var on = !!(p && selectedCodes[p.code]);
          b.classList.toggle("selected", on);
          b.setAttribute("aria-pressed", on ? "true" : "false");
        });
      }
      function toggleSelect(i) {
        var p = posts[i];
        if (!p) return;
        if (selectedCodes[p.code]) delete selectedCodes[p.code];
        else if (selectedCount() < MAX_SELECT) selectedCodes[p.code] = true;
        refreshSelectUi();
      }
      function handlePgClick(i) {
        if (selectMode) { toggleSelect(i); return; }
        openPost(i);
      }
      var selectToggle = $(".pg-select-toggle", result);
      if (selectToggle) selectToggle.addEventListener("click", function () {
        selectMode = !selectMode;
        selectToggle.setAttribute("aria-pressed", selectMode ? "true" : "false");
        selectToggle.textContent = selectMode ? T.doneSelecting : T.selectPosts;
        var grid = $(".profile-grid", result);
        if (grid) grid.classList.toggle("selecting", selectMode);
        if (!selectMode) { selectedCodes = {}; }
        refreshSelectUi();
      });
      var selectClear = $(".pg-select-clear", result);
      if (selectClear) selectClear.addEventListener("click", function () {
        selectedCodes = {};
        refreshSelectUi();
      });
      var selectZip = $(".pg-select-zip", result);
      if (selectZip) selectZip.addEventListener("click", function () {
        var codes = posts.filter(function (p) { return selectedCodes[p.code]; }).map(function (p) { return p.code; });
        if (!codes.length) return;
        selectZip.disabled = true;
        var files = [];
        var failed = 0;
        var chain = Promise.resolve();
        codes.forEach(function (code, ci) {
          chain = chain.then(function () {
            if (statusEl) statusEl.textContent = fmt(T.fetchingSelected, { n: ci + 1, t: codes.length });
            return fetchMedia({ type: "url", url: "https://www.instagram.com/p/" + code + "/" }).then(function (postData) {
              if (!postData || !postData.ok || !postData.items || !postData.items.length) { failed++; return; }
              postData.items.forEach(function (it, ii) {
                var r = renditionsOf(it)[0];
                var f = fileFor(it, r, "dlgenie", ii + 1);
                f.name = "slide-" + (ii + 1) + "-" + qualitySlug(r.label) + "." + extFor(it.kind, r.url);
                f.folder = code;
                files.push(f);
              });
            }).catch(function () { failed++; });
          });
        });
        chain.then(function () {
          selectZip.disabled = false;
          if (!files.length) {
            if (statusEl) statusEl.textContent = fmt(T.selectedFailed, { n: failed || codes.length });
            return;
          }
          prepZip(slot, files, "dlgenie-selected-" + new Date().toISOString().slice(0, 10) + ".zip", {
            title: "dlgenie-selected.zip",
            badges: files.length + " files · ZIP",
            suggestion: suggestion,
            onSaved: function (result2) {
              var s = result2.summary || { saved: files.length, total: files.length, failed: [] };
              if (statusEl) {
                statusEl.textContent = s.failed.length || failed
                  ? fmt(T.zipSavedPartial, { ok: s.saved, t: s.total, f: s.failed.length }) + (failed ? " " + fmt(T.selectedFailed, { n: failed }) : "")
                  : T.zipSavedAll;
              }
              setStep(3);
            },
            onError: function () { if (statusEl) statusEl.textContent = T.zipFailed; }
          });
          slot.scrollIntoView({ behavior: motionOK ? "smooth" : "auto", block: "nearest" });
        });
      });

      $$(".pg-item", result).forEach(function (b) {
        b.addEventListener("click", function () { handlePgClick(Number(b.getAttribute("data-post"))); });
      });

      var moreBtn = $(".pg-more", result);
      if (moreBtn) {
        moreBtn.addEventListener("click", function () {
          moreBtn.disabled = true;
          moreBtn.textContent = T.loadingPost;
          fetchMedia({ type: "username", username: data.username, cursor: data.cursor, userId: data.userId }).then(function (more) {
            if (!more || !more.ok || !more.posts || !more.posts.length) {
              var note = $(".pg-limit-note", result);
              if (note) note.textContent = T.loadMoreFail;
              moreBtn.remove();
              return;
            }
            var seen = {};
            posts.forEach(function (p) { seen[p.code] = true; });
            var fresh = more.posts.filter(function (p) { return !seen[p.code]; });
            var startIdx = posts.length;
            posts = posts.concat(fresh);
            var grid = $(".profile-grid", result);
            fresh.forEach(function (p, j) {
              var badge = p.kind === "video"
                ? '<span class="pg-badge" aria-hidden="true">▶</span>'
                : p.kind === "carousel"
                  ? '<span class="pg-badge" aria-hidden="true">▦ ' + p.slides + "</span>"
                  : "";
              var btn = document.createElement("button");
              btn.type = "button";
              btn.className = "pg-item";
              btn.setAttribute("data-post", String(startIdx + j));
              btn.innerHTML = (p.thumb ? '<img src="' + esc(p.thumb) + '" alt="" loading="lazy">' : '<span class="pg-noimg"></span>') +
                badge + (p.caption ? '<span class="pg-cap">' + esc(p.caption) + "</span>" : "");
              btn.addEventListener("click", function () { handlePgClick(startIdx + j); });
              var img = $("img", btn);
              if (img) img.addEventListener("error", function () { img.style.display = "none"; });
              grid.appendChild(btn);
            });
            data.cursor = more.cursor;
            data.hasMore = more.hasMore;
            if (more.hasMore) {
              moreBtn.disabled = false;
              moreBtn.textContent = T.loadMore;
            } else {
              moreBtn.remove();
            }
          });
        });
      }

      saveRecent({ url: sourceLabel, thumb: dp ? dp.url : "", ts: Date.now() });
      renderRecent();
    }

    /* ---------- caption extractor rendering ---------- */
    function parseCaption(text) {
      var src = String(text || "");
      var hashtags = [];
      var seenTag = {};
      (src.match(/#[\p{L}\p{N}_]+/gu) || []).forEach(function (h) {
        var key = h.toLowerCase();
        if (!seenTag[key]) { seenTag[key] = true; hashtags.push(h); }
      });
      var mentions = [];
      var seenMen = {};
      (src.match(/@[A-Za-z0-9._]{1,30}/g) || []).forEach(function (m) {
        var clean = m.replace(/\.+$/, "");
        var key = clean.toLowerCase();
        if (!seenMen[key]) { seenMen[key] = true; mentions.push(clean); }
      });
      var words = src.trim() ? src.trim().split(/\s+/).length : 0;
      var chars = Array.from(src).length;
      return { hashtags: hashtags, mentions: mentions, words: words, chars: chars };
    }

    function renderCaption(data, sourceLabel) {
      var items = data.items || [];
      var caption = data.caption || "";
      var parsed = parseCaption(caption);
      var statusId = "status-" + Math.random().toString(36).slice(2, 8);
      var html = "";
      if (data.username) html += '<div class="who">@' + esc(data.username) + ' <span>· ' + esc(S.publicWord) + " " + esc(data.type || S.mediaWord) + "</span></div>";
      if (items[0] && (items[0].thumb || items[0].url)) {
        html += '<img class="caption-thumb" src="' + esc(items[0].thumb || items[0].url) + '" alt="Post preview">';
      }
      if (caption) {
        html += '<div class="caption-box caption-full"><div class="cap-head"><span>' + esc(T.captionTitle) + '</span><button type="button" data-copy-cap>' + esc(T.copyCaption) + "</button></div>" +
          '<p class="caption-text">' + esc(caption) + "</p>" +
          '<p class="note">' + esc(fmt(T.charsWords, { c: parsed.chars, w: parsed.words })) + "</p></div>";
        if (parsed.hashtags.length) {
          html += '<div class="cap-group"><div class="cap-head"><span>' + esc(T.hashtags) + " (" + parsed.hashtags.length + ')</span><button type="button" data-copy-tags>' + esc(T.copyHashtags) + "</button></div>" +
            '<div class="chip-row">' + parsed.hashtags.map(function (h) {
              return '<button type="button" class="cap-chip" data-chip="' + esc(h) + '">' + esc(h) + "</button>";
            }).join("") + "</div></div>";
        }
        if (parsed.mentions.length) {
          html += '<div class="cap-group"><div class="cap-head"><span>' + esc(T.mentions) + " (" + parsed.mentions.length + ')</span><button type="button" data-copy-men>' + esc(T.copyMentions) + "</button></div>" +
            '<div class="chip-row">' + parsed.mentions.map(function (m) {
              return '<button type="button" class="cap-chip" data-chip="' + esc(m) + '">' + esc(m) + "</button>";
            }).join("") + "</div></div>";
        }
        html += '<div class="dl-row"><button type="button" class="btn btn-grad" data-copy-all>' + esc(T.copyAll) + "</button></div>";
      } else {
        html += '<p class="note warn-note">' + esc(T.noCaption) + "</p>";
      }
      html += '<p class="note">' + esc(T.captionMediaNote) + ' <a href="' + langBase + '/instagram-post-downloader/">' + esc(T.postToolName) + '</a></p>';
      html += '<p class="note" id="' + statusId + '" aria-live="polite"></p>';

      result.innerHTML = html;
      result.classList.remove("show");
      void result.offsetWidth;
      result.classList.add("show");
      setStep(2);
      result.scrollIntoView({ behavior: "smooth", block: "nearest" });

      var capBtn = $("[data-copy-cap]", result);
      if (capBtn) capBtn.addEventListener("click", function () { copyText(caption, capBtn, T.copyCaption); });
      var tagBtn = $("[data-copy-tags]", result);
      if (tagBtn) tagBtn.addEventListener("click", function () { copyText(parsed.hashtags.join(" "), tagBtn, T.copyHashtags); });
      var menBtn = $("[data-copy-men]", result);
      if (menBtn) menBtn.addEventListener("click", function () { copyText(parsed.mentions.join(" "), menBtn, T.copyMentions); });
      var allBtn = $("[data-copy-all]", result);
      if (allBtn) allBtn.addEventListener("click", function () { copyText(caption, allBtn, T.copyAll); });
      $$("[data-chip]", result).forEach(function (chip) {
        chip.addEventListener("click", function () {
          copyText(chip.getAttribute("data-chip"), chip, chip.getAttribute("data-chip"));
        });
      });
      var thumb = $(".caption-thumb", result);
      if (thumb) thumb.addEventListener("error", function () { thumb.style.display = "none"; });

      saveRecent({ url: sourceLabel, thumb: (items[0] && (items[0].thumb || items[0].url)) || "", ts: Date.now() });
      renderRecent();
    }

    function renderResult(data, sourceLabel) {
      if (svCleanup) { svCleanup(); svCleanup = null; }
      flashSuccess();
      if (data.type === "profile") { renderProfile(data, sourceLabel); return; }
      if (tool === "caption") { renderCaption(data, sourceLabel); return; }
      var items = data.items || [];
      var html = "";
      if (data.username) html += '<div class="who">@' + esc(data.username) + ' <span>· ' + esc(S.publicWord) + " " + esc(data.type || S.mediaWord) + "</span></div>";
      html += '<div class="media-slot"></div>';
      result.innerHTML = html;
      result.classList.remove("show");
      void result.offsetWidth;
      result.classList.add("show");
      setStep(2);
      setTimeout(function () {
        if (!steps) return;
        var s2 = $('[data-step="2"]', steps);
        if (s2) { s2.classList.remove("active"); s2.classList.add("done"); }
      }, 700);
      result.scrollIntoView({ behavior: "smooth", block: "nearest" });
      renderMedia($(".media-slot", result), data, {});
      saveRecent({ url: sourceLabel, thumb: (items[0] && (items[0].thumb || items[0].url)) || "", ts: Date.now() });
      renderRecent();
    }

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      clearError();
      var value = (input.value || "").trim();
      if (!value) { showError(S.pasteFirst, null, false); input.focus(); return; }
      var norm = normalizeInput(value);
      if (!norm) { showError(S.notIgLink, "INVALID_URL", false); return; }
      var submitBtn = $("button[type=submit]", form);
      if (submitBtn) submitBtn.disabled = true;
      if (spinner) spinner.classList.add("show");
      root.classList.add("is-fetching");
      setStep(1);
      result.innerHTML = '<div class="skeleton" aria-hidden="true"><div class="sk-media"></div><div class="sk-line"></div><div class="sk-line short"></div></div>';
      result.classList.add("show");

      fetchMedia(norm, tool === "caption" ? "caption" : (rootMode === "privateviewer" ? undefined : (rootMode || undefined))).then(function (data) {
        if (!data || !data.ok) {
          var pvCode = (data && data.code) || "PARSE_FAILED";
          var pvPrivate = rootMode === "privateviewer" && data && (data.isPrivate === true || pvCode === "PRIVATE_ACCOUNT" || pvCode === "LOGIN_WALL");
          if (pvPrivate) {
            showError(gentlePrivateText(norm), pvCode, false);
            errorBox.classList.add("gentle");
          } else {
            showError(
              errText(data && data.code, data && data.error, data),
              pvCode,
              !data || data.retryable !== false
            );
          }
          if (steps) steps.classList.remove("show");
          result.classList.remove("show");
          result.innerHTML = "";
          return;
        }
        var hasMedia = data.items && data.items.length;
        if (!hasMedia && tool !== "caption") {
          showError(S.noFileFound, "PARSE_FAILED", true);
          if (steps) steps.classList.remove("show");
          result.classList.remove("show");
          result.innerHTML = "";
          return;
        }
        renderResult(data, norm.type === "username" ? "@" + norm.username : norm.url);
      }).then(function () {
        if (submitBtn) submitBtn.disabled = false;
        if (spinner) spinner.classList.remove("show");
        root.classList.remove("is-fetching");
      });
    });

    /* Ctrl+V anywhere: grab the paste into this box */
    document.addEventListener("paste", function (e) {
      var active = document.activeElement;
      var typingElsewhere = active && active !== input && (active.tagName === "TEXTAREA" || active.tagName === "INPUT");
      if (typingElsewhere) return;
      var text = (e.clipboardData || window.clipboardData).getData("text");
      if (!text) return;
      var norm = normalizeInput(text);
      if (!norm) return;
      e.preventDefault();
      input.value = text.trim();
      clearError();
      updateDetect();
      submitForm(form);
    });

    /* Sticky mobile bar */
    var bar = $(".sticky-bar");
    if (bar) {
      document.body.classList.add("has-sticky");
      var barInput = $("input", bar);
      var barForm = $("form", bar);
      if (barForm && barInput) {
        barForm.addEventListener("submit", function (e) {
          e.preventDefault();
          input.value = barInput.value;
          updateDetect();
          submitForm(form);
        });
      }
      if ("IntersectionObserver" in window) {
        var io = new IntersectionObserver(function (entries) {
          entries.forEach(function (en) {
            bar.classList.toggle("hidden-bar", en.isIntersecting);
          });
        }, { threshold: 0.15 });
        io.observe(root);
      }
    }
  }

  /* ---------- batch downloader ---------- */
  $$(".batch-downloader").forEach(function (root) {
    try { initBatch(root); } catch (e) { /* keep the rest of the page alive */ }
  });

  function initBatch(root) {
    var form = $("form", root);
    var area = $("textarea", root);
    var errorBox = $(".paste-error", root);
    var results = $(".batch-results", root);
    var zipAllBtn = $("[data-zip-all]", root);
    if (!form || !area || !results || !errorBox) return;
    var MAX_LINKS = 10;
    var rows = []; /* {line, norm, state, data, code, el} */
    var slot = document.createElement("div");
    slot.className = "prep-slot batch-prep-slot";
    results.parentNode.insertBefore(slot, results.nextSibling);
    var summaryEl = document.createElement("p");
    summaryEl.className = "note batch-summary";
    summaryEl.setAttribute("aria-live", "polite");
    results.parentNode.insertBefore(summaryEl, slot.nextSibling);

    function showError(msg) { errorBox.textContent = msg; errorBox.classList.add("show"); root.classList.remove("is-fetching"); root.classList.add("is-error"); }
    function clearError() { errorBox.classList.remove("show", "gentle"); errorBox.textContent = ""; root.classList.remove("is-error"); }

    function folderFor(line, norm, li) {
      if (norm && norm.type === "username") return norm.username;
      var m = String(line).match(/\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/);
      if (m) return m[1];
      var u = String(line).match(/instagram\.com\/([A-Za-z0-9._]+)\/?(?:\?|$)/);
      if (u) return u[1];
      return "link-" + (li + 1);
    }

    function collectedFiles() {
      var files = [];
      rows.forEach(function (row, li) {
        if (row.state !== "ready" || !row.data) return;
        row.data.items.forEach(function (it, ii) {
          var rb = renditionsOf(it)[0];
          var f = fileFor(it, rb, "dlgenie", row.data.items.length > 1 ? ii + 1 : 0);
          f.folder = folderFor(row.line, row.norm, li);
          f.rowIdx = li;
          files.push(f);
        });
      });
      return files;
    }

    function updateSummary(zipSummary) {
      var readyRows = rows.filter(function (r) { return r.state === "ready"; });
      var failedRows = rows.filter(function (r) { return r.state === "failed"; });
      var codes = failedRows.map(function (r) { return r.code || "PARSE_FAILED"; });
      var savedLinks = readyRows.length;
      if (zipSummary && zipSummary.failed && zipSummary.failed.length) {
        var failedRowIdx = {};
        zipSummary.failed.forEach(function (f) {
          if (f.file && f.file.rowIdx != null) failedRowIdx[f.file.rowIdx] = f.code;
        });
        savedLinks = readyRows.filter(function (r, i) {
          return failedRowIdx[rows.indexOf(r)] == null;
        }).length;
        Object.keys(failedRowIdx).forEach(function (k) { codes.push(failedRowIdx[k]); });
      }
      var text = fmt(T.batchSummary, { ok: savedLinks, t: rows.length });
      var failedCount = rows.length - savedLinks;
      if (failedCount > 0) {
        text += " — " + fmt(T.batchFailed, { n: failedCount, codes: codes.join(", ") });
      }
      summaryEl.textContent = text;
    }

    function renderRow(row, li) {
      var el = row.el;
      if (row.state === "waiting") {
        el.innerHTML = '<div class="b-head"><span class="b-status b-waiting">' + esc(T.waiting) + '</span></div><div class="b-url">' + esc(row.line) + "</div>";
        return;
      }
      if (row.state === "fetching") {
        el.innerHTML = '<div class="b-head"><span class="b-status b-fetching">' + esc(fmt(T.fetchingLink, { n: li + 1, total: rows.length })) + '</span></div><div class="b-url">' + esc(row.line) + "</div>";
        return;
      }
      if (row.state === "failed") {
        el.innerHTML = '<div class="b-head"><span class="b-status err">' + esc(row.error || T.errGeneric) +
          (row.code ? " (" + esc(row.code) + ")" : "") + '</span></div><div class="b-url">' + esc(row.line) + "</div>" +
          '<div class="dl-row"><button type="button" class="btn btn-ghost b-retry">' + esc(T.retryRow) + "</button></div>";
        var rb = $(".b-retry", el);
        if (rb) rb.addEventListener("click", function () { processRow(li); });
        return;
      }
      /* ready */
      var data = row.data;
      var first = data.items[0];
      var head = '<div class="b-head">' +
        '<img class="b-thumb" src="' + esc(first.thumb || first.url) + '" alt="">' +
        '<div><div class="b-status">' + (data.username ? "@" + esc(data.username) + " · " : "") + esc(data.type || S.mediaWord) +
        " · " + fmt(T.filesReady, { n: data.items.length }) + "</div>" +
        '<div class="b-url">' + esc(row.line) + "</div></div></div>";
      var btns = '<div class="dl-row">';
      data.items.forEach(function (it, ii) {
        var r0 = renditionsOf(it)[0];
        btns += '<a class="btn btn-grad" data-dl data-item="' + ii + '" href="' + dlUrl(r0.url, fileName("dlgenie", it.kind, r0.url, data.items.length > 1 ? ii + 1 : 0, r0.label)) + '">' + esc(T.download) + " " +
          esc(r0.label) + (data.items.length > 1 ? " · " + (ii + 1) : "") + "</a>";
      });
      if (data.isPrivate === true) btns += '<p class="note warn-note">' + esc(T.privateNote) + "</p>";
      btns += '<p class="note">' + esc(T.batchNote) + "</p>";
      btns += "</div>" + '<div class="meta-labels">' + metaLabels(first).map(function (p) { return "<span>" + esc(p) + "</span>"; }).join("") + "</div>";
      el.innerHTML = head + btns;
      var bImg = $(".b-thumb", el);
      if (bImg) bImg.addEventListener("error", function () { bImg.style.display = "none"; });
      $$("[data-dl]", el).forEach(function (a) {
        var ii = Number(a.getAttribute("data-item"));
        wirePrepDownload(a, function () {
          return fileFor(data.items[ii], renditionsOf(data.items[ii])[0], "dlgenie", data.items.length > 1 ? ii + 1 : 0);
        }, slot, { suggestion: suggestionFor("batch", data) });
      });
    }

    function processRow(li) {
      var row = rows[li];
      row.state = "fetching";
      row.error = null;
      row.code = null;
      renderRow(row, li);
      if (!row.norm) {
        row.state = "failed";
        row.error = S.batch.notIg;
        row.code = "INVALID_URL";
        renderRow(row, li);
        updateSummary(null);
        return Promise.resolve();
      }
      return fetchMedia(row.norm).then(function (data) {
        if (!data || !data.ok || !data.items || !data.items.length) {
          row.state = "failed";
          row.error = errText(data && data.code, data && data.error, data) || S.couldNotFetch;
          row.code = (data && data.code) || "PARSE_FAILED";
          renderRow(row, li);
          updateSummary(null);
          return;
        }
        row.state = "ready";
        row.data = data;
        renderRow(row, li);
        updateSummary(null);
        if (zipAllBtn && collectedFiles().length) zipAllBtn.style.display = "";
      });
    }

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      clearError();
      var lines = area.value.split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
      if (!lines.length) { showError(T.batchEmpty); return; }
      var truncated = false;
      if (lines.length > MAX_LINKS) { lines = lines.slice(0, MAX_LINKS); truncated = true; }
      results.innerHTML = "";
      summaryEl.textContent = "";
      slot.innerHTML = "";
      slot.classList.remove("show");
      if (zipAllBtn) zipAllBtn.style.display = "none";
      var submitBtn = $("button[type=submit]", form);
      if (submitBtn) submitBtn.disabled = true;
      root.classList.add("is-fetching");

      rows = lines.map(function (line) {
        var el = document.createElement("div");
        el.className = "batch-row";
        results.appendChild(el);
        return { line: line, norm: normalizeInput(line), state: "waiting", data: null, code: null, error: null, el: el };
      });
      rows.forEach(function (row, li) { renderRow(row, li); });

      var chain = Promise.resolve();
      rows.forEach(function (row, li) {
        chain = chain.then(function () {
          /* Small pause between links keeps Instagram from treating the
             batch as a burst. */
          return new Promise(function (r) { setTimeout(r, li === 0 ? 0 : 500); });
        }).then(function () { return processRow(li); });
      });

      chain.then(function () {
        if (submitBtn) submitBtn.disabled = false;
        root.classList.remove("is-fetching");
        if (truncated) showError(T.batchTruncated);
        updateSummary(null);
        if (collectedFiles().length && zipAllBtn) zipAllBtn.style.display = "";
      });
    });

    if (zipAllBtn) {
      zipAllBtn.addEventListener("click", function () {
        var files = collectedFiles();
        if (!files.length) return;
        zipAllBtn.disabled = true;
        var rowLabels = files.map(function (f) { return f.folder + "/" + f.name; });
        prepZip(slot, files, "dlgenie-batch-" + new Date().toISOString().slice(0, 10) + ".zip", {
          title: "dlgenie-batch.zip",
          badges: files.length + " files · ZIP",
          rows: rowLabels,
          suggestion: suggestionFor("batch", null),
          onSaved: function (result) {
            zipAllBtn.disabled = false;
            updateSummary(result.summary);
          },
          onError: function () {
            zipAllBtn.disabled = false;
            summaryEl.textContent = T.zipFailed;
          },
          onCancel: function () { zipAllBtn.disabled = false; }
        });
        slot.scrollIntoView({ behavior: motionOK ? "smooth" : "auto", block: "nearest" });
      });
    }
  }

})();

/* DL Genie — blog module (v9): category filter, copy link, TOC scrollspy */
(function () {
  "use strict";
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  /* ---------- blog index: category filter ---------- */
  var filterBtns = $$("[data-blog-filter]");
  var grid = $(".blog-cards");
  if (filterBtns.length && grid) {
    var cards = $$(".blog-card", grid);
    var countEl = $("[data-showing]");
    function applyFilter(cat) {
      var shown = 0;
      cards.forEach(function (card) {
        var match = cat === "all" || card.getAttribute("data-cat") === cat;
        card.hidden = !match;
        if (match) shown++;
      });
      filterBtns.forEach(function (btn) {
        var on = btn.getAttribute("data-blog-filter") === cat;
        btn.classList.toggle("active", on);
        btn.setAttribute("aria-pressed", on ? "true" : "false");
      });
      if (countEl) countEl.textContent = (window.DLG_I18N && DLG_I18N.common && DLG_I18N.common.showing ? DLG_I18N.common.showing.replace("{n}", shown) : "Showing " + shown);
    }
    filterBtns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        applyFilter(btn.getAttribute("data-blog-filter") || "all");
      });
    });
  }

  /* ---------- copy link buttons ---------- */
  $$("[data-copy-link]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var url = btn.getAttribute("data-url") || window.location.href;
      var label = btn;
      var done = function () {
        btn.classList.add("copied");
        if (label) label.textContent = (window.DLG_I18N && DLG_I18N.smart ? DLG_I18N.smart.copied : "Copied ✓");
        setTimeout(function () {
          btn.classList.remove("copied");
          if (label) label.textContent = (window.DLG_I18N && DLG_I18N.smart ? DLG_I18N.smart.copyLink : "Copy link");
        }, 2000);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(done, function () { fallbackCopy(url); done(); });
      } else {
        fallbackCopy(url);
        done();
      }
    });
  });
  function fallbackCopy(text) {
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    } catch (e) {}
  }

  /* ---------- post TOC: scrollspy + mobile close ---------- */
  var tocLinks = $$(".toc a");
  if (tocLinks.length && "IntersectionObserver" in window) {
    var byId = {};
    tocLinks.forEach(function (a) {
      var id = (a.getAttribute("href") || "").replace(/^#/, "");
      if (id) (byId[id] = byId[id] || []).push(a);
    });
    var spy = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        tocLinks.forEach(function (a) { a.classList.remove("active"); });
        (byId[en.target.id] || []).forEach(function (a) { a.classList.add("active"); });
      });
    }, { rootMargin: "-90px 0px -70% 0px" });
    $$(".article h2[id], .article h3[id]").forEach(function (h) { spy.observe(h); });
  }
})();
