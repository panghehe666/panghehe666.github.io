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

  /* 移动端:菜单按钮塞进聊天头部 */
  function mountBtn() {
    var head = document.querySelector('#ai-chat .ai-head-t');
    if (!head || document.getElementById('ai-side-btn')) return;
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'ai-side-btn';
    b.id = 'ai-side-btn';
    b.innerHTML = '&#9776;';
    b.setAttribute('aria-label', '历史记录');
    b.addEventListener('click', function () {
      if (side.classList.contains('open')) closeSide(); else openSide();
    });
    head.insertBefore(b, head.firstChild);
  }

  function boot() {
    mountBtn();
    render();
    if (window.PHH_AI) window.PHH_AI.onChange = render;
    setInterval(render, 1500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
  window.addEventListener('load', function () { mountBtn(); setTimeout(render, 400); });
})();
