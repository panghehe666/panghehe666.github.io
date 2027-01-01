/* ============================================================
   AI 问答独立页(/ai/):历史侧栏 + 移动端抽屉
   会话数据沿用 ai-chat.js 存在 localStorage 的 phh_ai_sessions
   ============================================================ */
(function () {
  'use strict';
  var side = document.getElementById('ai-side');
  var mask = document.getElementById('ai-side-mask');
  var hist = document.getElementById('ai-side-hist');
  var newBtn = document.getElementById('ai-new-chat');
  if (!side || !hist) return;

  function openSide() { side.classList.add('open'); if (mask) mask.classList.add('on'); }
  function closeSide() { side.classList.remove('open'); if (mask) mask.classList.remove('on'); }

  function readSessions() {
    try { return JSON.parse(localStorage.getItem('phh_ai_sessions') || '[]') || []; } catch (e) { return []; }
  }
  function curId() {
    try { return localStorage.getItem('phh_ai_cur') || ''; } catch (e) { return ''; }
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function render() {
    var list = readSessions();
    var cur = curId();
    if (!list.length) { hist.innerHTML = '<div class="ai-hist-empty">还没有对话记录</div>'; return; }
    hist.innerHTML = list.map(function (s) {
      return '<button type="button" class="ai-hi' + (s.id === cur ? ' cur' : '') + '" data-id="' + esc(s.id) + '">' +
        esc(s.title || '新对话') + '</button>';
    }).join('');
  }

  hist.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('.ai-hi') : null;
    if (!b) return;
    var id = b.getAttribute('data-id');
    if (window.PHH_AI && window.PHH_AI.switchSession) {
      window.PHH_AI.switchSession(id);
    } else {
      try { localStorage.setItem('phh_ai_cur', id); } catch (err) {}
    }
    render();
    closeSide();
  });

  if (newBtn) newBtn.addEventListener('click', function () {
    if (window.PHH_AI && window.PHH_AI.newSession) window.PHH_AI.newSession();
    render();
    closeSide();
  });
  if (mask) mask.addEventListener('click', closeSide);

  /* 移动端:悬浮菜单键(顶栏已隐藏) */
  function mountBtn() {
    var stage = document.querySelector('.ai-stage');
    if (!stage || document.getElementById('ai-side-btn')) return;
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'ai-side-btn';
    b.id = 'ai-side-btn';
    b.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 6.5h16M4 12h16M4 17.5h16"/></svg>';
    b.setAttribute('aria-label', '历史记录');
    b.addEventListener('click', function () {
      if (side.classList.contains('open')) closeSide(); else openSide();
    });
    stage.appendChild(b);
  }

  /* 侧栏控件代理顶栏按钮 */
  [['ai-act-web', 'ai-web'], ['ai-act-theme', 'ai-theme'], ['ai-act-set', 'ai-set']].forEach(function (pair) {
    var b = document.getElementById(pair[0]);
    if (!b) return;
    b.addEventListener('click', function () {
      var t = document.getElementById(pair[1]);
      if (t) t.click();
    });
  });
  function syncActs() {
    var w = document.getElementById('ai-web'), act = document.getElementById('ai-act-web');
    if (w && act) act.classList.toggle('on', w.classList.contains('on'));
  }

  /* 移动端键盘:跟随可视视口高度 */
  function vhSync() {
    var vv = window.visualViewport;
    var h = vv ? vv.height : window.innerHeight;
    document.documentElement.style.setProperty('--ai-vh', h + 'px');
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', vhSync);
    window.visualViewport.addEventListener('scroll', vhSync);
  }
  window.addEventListener('resize', vhSync);
  vhSync();

  /* ---------- 检索范围(按标签,默认全站) ---------- */
  var tagSel = document.getElementById('ai-tag');
  function buildTags() {
    if (!tagSel) return;
    var base = '';
    var root = document.getElementById('ai-chat');
    if (root) base = root.getAttribute('data-base') || '';
    var saved = '';
    try { saved = localStorage.getItem('phh_ai_tag') || ''; } catch (e) {}
    fetch(base + '/chat-index.json', { cache: 'force-cache' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var count = {};
        (d.posts || []).forEach(function (p) {
          String(p.g || '').split(/[,，、]/).forEach(function (t) {
            t = t.trim();
            if (t) count[t] = (count[t] || 0) + 1;
          });
        });
        var tags = Object.keys(count).sort(function (a, b) { return count[b] - count[a]; });
        tagSel.innerHTML = '<option value="">全站</option>' + tags.map(function (t) {
          return '<option value="' + esc(t) + '">' + esc(t) + '（' + count[t] + '）</option>';
        }).join('');
        if (saved && tags.indexOf(saved) >= 0) tagSel.value = saved;
        else { tagSel.value = ''; try { localStorage.removeItem('phh_ai_tag'); } catch (e) {} }
      })
      .catch(function () {});
  }
  if (tagSel) {
    tagSel.addEventListener('change', function () {
      var v = tagSel.value;
      try {
        if (v) localStorage.setItem('phh_ai_tag', v); else localStorage.removeItem('phh_ai_tag');
      } catch (e) {}
      document.dispatchEvent(new CustomEvent('phh-ai-tag'));
    });
  }

  function boot() {
    mountBtn();
    buildTags();
    render();
    if (window.PHH_AI) window.PHH_AI.onChange = render;
    setInterval(function () { render(); syncActs(); }, 1500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
  window.addEventListener('load', function () { mountBtn(); setTimeout(render, 400); });
})();
