/* ============================================================
   PHH Blog · 文章页笔记工具
   - 顶部阅读进度条
   - 工具条：约 X 分钟 · 收藏 · 分享 · 复制链接
   - 文末「引用本文的小笔记」（反向链接，来自 /graph.json）
   - 文末「相关笔记」（同标签推荐）
   本地收藏与知识库页共用 phh_kb_fav 键
   ============================================================ */
(function () {
  'use strict';

  var FAV = 'phh_kb_fav';
  var host = document.querySelector('article .post-container') || document.querySelector('.post-container');
  if (!host) return;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function norm(u) {
    return String(u || '').replace(/^https?:\/\/[^\/]+/, '').replace(/\/+$/, '') || '/';
  }
  function readJSON(k, d) {
    try { return JSON.parse(localStorage.getItem(k) || '') || d; } catch (e) { return d; }
  }
  function writeJSON(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {}
  }
  function isFav(u) { return readJSON(FAV, []).indexOf(norm(u)) >= 0; }
  function toggleFav(u) {
    var list = readJSON(FAV, []), n = norm(u), i = list.indexOf(n);
    if (i >= 0) list.splice(i, 1); else list.unshift(n);
    writeJSON(FAV, list);
    return i < 0;
  }
  function fmtDate(d) {
    var m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? m[1] + '.' + m[2] + '.' + m[3] : String(d || '');
  }

  /* ---------- 进度条 ---------- */
  var bar = document.createElement('div');
  bar.className = 'nt-progress';
  document.body.appendChild(bar);
  function updBar() {
    var de = document.documentElement;
    var max = de.scrollHeight - de.clientHeight;
    var p = max > 0 ? (de.scrollTop || document.body.scrollTop) / max : 0;
    bar.style.width = Math.min(1, Math.max(0, p)) * 100 + '%';
  }
  window.addEventListener('scroll', updBar, { passive: true });
  window.addEventListener('resize', updBar);
  updBar();

  /* ---------- toast ---------- */
  var toast = document.createElement('div');
  toast.className = 'nt-toast';
  document.body.appendChild(toast);
  var toastTimer;
  function showToast(msg) {
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.classList.remove('show'); }, 1800);
  }

  /* ---------- 工具条 ---------- */
  var words = (host.textContent || '').replace(/\s+/g, '').length;
  var mins = Math.max(1, Math.round(words / 400));
  var here = norm(location.pathname);

  var tools = document.createElement('div');
  tools.className = 'nt-bar';
  tools.innerHTML =
    '<span class="nt-item nt-time"><i class="fa fa-clock-o"></i>约 ' + mins + ' 分钟</span>' +
    '<button type="button" class="nt-item nt-fav' + (isFav(here) ? ' on' : '') + '"><i class="fa fa-star' + (isFav(here) ? '' : '-o') + '"></i><span>' + (isFav(here) ? '已收藏' : '收藏') + '</span></button>' +
    '<button type="button" class="nt-item nt-share"><i class="fa fa-share-alt"></i>分享</button>' +
    '<button type="button" class="nt-item nt-copy"><i class="fa fa-link"></i>复制链接</button>';
  host.insertBefore(tools, host.firstChild);

  function syncFavBtn(on) {
    var btn = tools.querySelector('.nt-fav');
    btn.classList.toggle('on', on);
    btn.querySelector('i').className = 'fa fa-star' + (on ? '' : '-o');
    btn.querySelector('span').textContent = on ? '已收藏' : '收藏';
  }

  tools.querySelector('.nt-fav').addEventListener('click', function () {
    var on = toggleFav(here);
    syncFavBtn(on);
    showToast(on ? '已加入收藏，可在知识库页查看' : '已取消收藏');
  });

  tools.querySelector('.nt-share').addEventListener('click', function () {
    var data = { title: document.title, url: location.href };
    if (navigator.share) {
      navigator.share(data).catch(function () {});
    } else {
      copyLink();
    }
  });

  tools.querySelector('.nt-copy').addEventListener('click', copyLink);

  function copyLink() {
    var url = location.href;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () { showToast('链接已复制'); },
        function () { legacyCopy(url); });
    } else {
      legacyCopy(url);
    }
  }
  function legacyCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); showToast('链接已复制'); } catch (e) { showToast(text); }
    document.body.removeChild(ta);
  }

  /* ---------- 反向链接 / 相关笔记 ---------- */
  function linkList(items, emptyText, noteOf) {
    var wrap = document.createElement('div');
    wrap.className = 'nt-section';
    var head = document.createElement('div');
    head.className = 'nt-title';
    head.innerHTML = esc(noteOf.title) + ' <span class="cnt">' + items.length + '</span>';
    wrap.appendChild(head);
    if (!items.length) {
      var e = document.createElement('div');
      e.className = 'nt-empty';
      e.textContent = emptyText;
      wrap.appendChild(e);
      return wrap;
    }
    var links = document.createElement('div');
    links.className = 'nt-links';
    items.forEach(function (p) {
      var a = document.createElement('a');
      a.className = 'nt-link';
      a.href = p.u;
      a.innerHTML = esc(p.t) + '<span class="meta">' + esc(fmtDate(p.d)) +
        (noteOf.extra ? ' · ' + esc(noteOf.extra(p)) : '') + '</span>';
      links.appendChild(a);
    });
    wrap.appendChild(links);
    return wrap;
  }

  fetch('/graph.json?v=' + Date.now())
    .then(function (r) { return r.json(); })
    .then(function (data) {
      var posts = data.posts || [], refs = data.refs || [];
      var idx = -1, i;
      for (i = 0; i < posts.length; i++) {
        if (norm(posts[i].u) === here) { idx = i; break; }
      }
      if (idx < 0) return;
      var self = posts[idx];

      var backs = [];
      refs.forEach(function (r) {
        if (r[1] === idx && posts[r[0]] && r[0] !== idx) backs.push(posts[r[0]]);
      });
      var related = [];
      posts.forEach(function (p, j) {
        if (j === idx) return;
        var shared = (p.g || []).filter(function (t) { return (self.g || []).indexOf(t) >= 0; }).length;
        if (shared > 0) related.push({ p: p, n: shared });
      });
      related.sort(function (a, b) { return b.n - a.n || (a.p.d < b.p.d ? 1 : -1); });

      var node = document.createElement('div');
      node.appendChild(linkList(backs, '还没有其它笔记引用这篇。用 [[标题]] 语法在其他笔记里链过来就会出现在这里。', { title: '引用本文的小笔记' }));
      if (related.length) {
        node.appendChild(linkList(related.slice(0, 4).map(function (x) { return x.p; }), '', {
          title: '相关笔记',
          extra: function () { return '同标签'; }
        }));
      }

      var pager = host.querySelector('.pager');
      if (pager) host.insertBefore(node, pager);
      else host.appendChild(node);
    })
    .catch(function () {});
})();
