/* ============================================================
   PHH Blog 首页交互
   - FadeIn（进入视口显现，对应 framer-motion whileInView）
   - Magnet（hero 头像磁吸跟随）
   - Marquee（两行图片随页面滚动反向移动）
   - AnimatedText（About 段落随滚动逐字点亮）
   - 项目卡片堆叠缩放（sticky cards 随滚动缩小）
   ============================================================ */
(function () {
  'use strict';
  var reduceMotion = false;
  try { reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
  var rAF = window.requestAnimationFrame || function (fn) { return setTimeout(fn, 16); };

  /* ---------- FadeIn ---------- */
  (function fadeIn() {
    var els = Array.prototype.slice.call(document.querySelectorAll('[data-fade]'));
    if (!els.length) return;
    if (reduceMotion || !('IntersectionObserver' in window)) {
      els.forEach(function (el) { el.classList.add('in'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          en.target.classList.add('in');
          io.unobserve(en.target);
        }
      });
    }, { rootMargin: '50px', threshold: 0 });
    els.forEach(function (el) { io.observe(el); });
  })();

  /* ---------- Magnet（hero 头像） ---------- */
  (function magnet() {
    var el = document.querySelector('.hero-portrait .magnet');
    var host = document.querySelector('.hero-portrait');
    if (!el || !host || reduceMotion) return;
    var PADDING = 150, STRENGTH = 3;
    var active = false;
    var lastdx = 0, lastdy = 0;
    function onMove(e) {
      var r = el.getBoundingClientRect();
      var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      var x = e.clientX, y = e.clientY;
      var within = x > r.left - PADDING && x < r.right + PADDING &&
                   y > r.top - PADDING && y < r.bottom + PADDING;
      if (within) {
        if (!active) { active = true; el.style.transition = 'transform 0.3s ease-out'; }
        lastdx = (x - cx) / STRENGTH;
        lastdy = (y - cy) / STRENGTH;
        el.style.transform = 'translate3d(' + lastdx.toFixed(2) + 'px,' + lastdy.toFixed(2) + 'px,0)';
      } else if (active) {
        active = false;
        lastdx = lastdy = 0;
        el.style.transition = 'transform 0.6s ease-in-out';
        el.style.transform = 'translate3d(0,0,0)';
      }
    }
    document.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerleave', function () {
      if (!active) return;
      active = false; lastdx = lastdy = 0;
      el.style.transition = 'transform 0.6s ease-in-out';
      el.style.transform = 'translate3d(0,0,0)';
    });
  })();

  /* ---------- Marquee（随页面滚动） ---------- */
  (function marquee() {
    var sec = document.querySelector('.marquee');
    var rows = document.querySelectorAll('.marquee-row');
    if (!sec || rows.length < 2) return;
    var row1 = rows[0], row2 = rows[1];
    var base1 = 0, base2 = 0;
    function measure() {
      base1 = -Math.max(0, (row1.scrollWidth - window.innerWidth) / 2);
      base2 = -Math.max(0, (row2.scrollWidth - window.innerWidth) / 2);
    }
    function update() {
      var rect = sec.getBoundingClientRect();
      var sectionTop = rect.top + window.pageYOffset;
      var offset = (window.pageYOffset - sectionTop + window.innerHeight) * 0.3;
      row1.style.transform = 'translateX(' + (base1 + offset - 200) + 'px)';
      row2.style.transform = 'translateX(' + (base2 - (offset - 200)) + 'px)';
    }
    var ticking = false;
    function onScroll() {
      if (ticking) return;
      ticking = true;
      rAF(function () { ticking = false; update(); });
    }
    measure();
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', function () { measure(); update(); });
    window.addEventListener('load', function () { measure(); update(); });
  })();

  /* ---------- AnimatedText（逐字点亮） ---------- */
  (function animatedText() {
    var el = document.querySelector('[data-animated-text]');
    if (!el) return;
    var text = el.textContent || '';
    el.textContent = '';
    el.setAttribute('aria-label', text);
    var chars = [];
    for (var i = 0; i < text.length; i++) {
      var sp = document.createElement('span');
      sp.className = 'char';
      sp.textContent = text.charAt(i);
      sp.style.opacity = '0.2';
      el.appendChild(sp);
      chars.push(sp);
    }
    if (reduceMotion) {
      chars.forEach(function (c) { c.style.opacity = '1'; });
      return;
    }
    var n = chars.length;
    var ticking = false;
    function update() {
      var rect = el.getBoundingClientRect();
      var vh = window.innerHeight || 1;
      var total = rect.height + vh * 0.6;
      var progress = total > 0 ? (vh * 0.8 - rect.top) / total : 1;
      if (progress < 0) progress = 0;
      if (progress > 1) progress = 1;
      var shown = progress * (n + 1);
      for (var k = 0; k < n; k++) {
        var p = shown - k;
        if (p < 0) p = 0; else if (p > 1) p = 1;
        chars[k].style.opacity = (0.2 + 0.8 * p).toFixed(3);
      }
    }
    function onScroll() {
      if (ticking) return;
      ticking = true;
      rAF(function () { ticking = false; update(); });
    }
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', update);
  })();

  /* ---------- Projects 堆叠缩放 ---------- */
  (function projectStack() {
    var slots = Array.prototype.slice.call(document.querySelectorAll('.pj-slot'));
    if (!slots.length || reduceMotion) return;
    var cards = slots.map(function (s) { return s.querySelector('.pj-card'); });
    var total = slots.length;
    var ticking = false;
    function update() {
      var vh = window.innerHeight || 1;
      for (var i = 0; i < total; i++) {
        var r = slots[i].getBoundingClientRect();
        var p = (vh - r.top) / (r.height + vh);
        if (p < 0) p = 0; else if (p > 1) p = 1;
        var targetScale = 1 - (total - 1 - i) * 0.03;
        var scale = 1 + (targetScale - 1) * p;
        if (cards[i]) cards[i].style.transform = 'scale(' + scale.toFixed(4) + ')';
      }
    }
    function onScroll() {
      if (ticking) return;
      ticking = true;
      rAF(function () { ticking = false; update(); });
    }
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', update);
  })();
})();
