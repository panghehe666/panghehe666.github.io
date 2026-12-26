/* ============================================================
   PHH Blog · 知识库总览页
   数据：/graph.json（标题、URL、日期、标签、出链/入链、摘要）
   能力：统计 / 搜索 / 标签筛选 / 收藏 / 最近阅读 / 排序 / 体检
   本地数据：localStorage  phh_kb_fav 收藏  phh_kb_recent 最近阅读
   ============================================================ */
(function () {
  'use strict';

  var FAV = 'phh_kb_fav';
  var REC = 'phh_kb_recent';
  var MAXREC = 6;

  var state = { posts: [], q: '', tag: '', sort: 'recent' };
  var app = document.getElementById('kb-app');
  if (!app) return;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function isAdmin() {
    try {
      return localStorage.getItem('blog_admin') === '1' && !!localStorage.getItem('blog_admin_key');
    } catch (e) { return false; }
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

  function favorites() { return readJSON(FAV, []); }
  function recents() { return readJSON(REC, []); }
  function isFav(u) { return favorites().indexOf(norm(u)) >= 0; }
  function toggleFav(u) {
    var list = favorites(), n = norm(u), i = list.indexOf(n);
    if (i >= 0) list.splice(i, 1); else list.unshift(n);
    writeJSON(FAV, list);
    render();
  }
  function pushRecent(p) {
    var list = recents().filter(function (x) { return norm(x.u) !== norm(p.u); });
    list.unshift({ u: p.u, t: p.t, ts: Date.now() });
    writeJSON(REC, list.slice(0, MAXREC));
  }

  function fmtDate(d) {
    if (!d) return '';
    var m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? m[1] + '.' + m[2] + '.' + m[3] : d;
  }

  function filtered() {
    var q = state.q.trim().toLowerCase();
    return state.posts.filter(function (p) {
      if (state.tag && (p.g || []).indexOf(state.tag) < 0) return false;
      if (!q) return true;
      return (p.t + ' ' + (p.x || '') + ' ' + (p.g || []).join(' ')).toLowerCase().indexOf(q) >= 0;
    });
  }

  function noteCard(p, opts) {
    opts = opts || {};
    var tags = (p.g || []).map(function (t) {
      return '<span class="tg">' + esc(t) + '</span>';
    }).join('');
    var x = p.x ? '<p class="x">' + esc(p.x) + '</p>' : '';
    var deg = '';
    if (typeof p.out === 'number' || typeof p.back === 'number') {
      var bits = [];
      if (p.out) bits.push('出链 ' + p.out);
      if (p.back) bits.push('入链 ' + p.back);
      if (bits.length) deg = '<span class="deg">· ' + bits.join(' / ') + '</span>';
    }
    return '<div class="kb-note" data-u="' + esc(norm(p.u)) + '" data-href="' + esc(p.u) + '">' +
      '<button class="kb-star' + (isFav(p.u) ? ' on' : '') + '" data-star="' + esc(norm(p.u)) + '" title="收藏/取消收藏" aria-label="收藏">★</button>' +
      '<p class="t">' + (p.pv ? '🔒 ' : '') + esc(p.t) + '</p>' + x +
      '<span class="m"><span>' + esc(fmtDate(p.d)) + '</span>' + tags + deg + '</span>' +
      '</div>';
  }

  function sectionHead(title, count, note) {
    return '<div class="kb-sec"><h3>' + esc(title) + '</h3><span class="kb-mini">' + esc(note || '') +
      (typeof count === 'number' ? ' · ' + count + ' 篇' : '') + '</span></div>';
  }

  function renderStats() {
    var posts = state.posts;
    var tags = {};
    var links = 0, favs = favorites().length;
    posts.forEach(function (p) {
      (p.g || []).forEach(function (t) { tags[t] = (tags[t] || 0) + 1; });
      links += (p.out || 0);
    });
    var recent = posts.slice().sort(function (a, b) { return a.d < b.d ? 1 : -1; })[0];
    var items = [
      [posts.length, '篇笔记'],
      [Object.keys(tags).length, '个标签'],
      [links, '条双链'],
      [favs, '篇收藏']
    ];
    document.getElementById('kb-stats').innerHTML = items.map(function (it) {
      return '<div class="kb-stat"><b>' + it[0] + '</b><span>' + it[1] + '</span></div>';
    }).join('');
    return recent;
  }

  function renderChips() {
    var counts = {};
    state.posts.forEach(function (p) {
      (p.g || []).forEach(function (t) { counts[t] = (counts[t] || 0) + 1; });
    });
    var tags = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; });
    var html = '<span class="kb-chip' + (state.tag ? '' : ' on') + '" data-tag="">全部<sup>' + state.posts.length + '</sup></span>';
    html += tags.map(function (t) {
      return '<span class="kb-chip' + (state.tag === t ? ' on' : '') + '" data-tag="' + esc(t) + '">' +
        esc(t) + '<sup>' + counts[t] + '</sup></span>';
    }).join('');
    document.getElementById('kb-chips').innerHTML = html;
  }

  function renderList() {
    var list = filtered();
    if (state.sort === 'title') {
      list.sort(function (a, b) { return a.t.localeCompare(b.t, 'zh'); });
    } else {
      list.sort(function (a, b) { return a.d < b.d ? 1 : a.d > b.d ? -1 : 0; });
    }
    document.getElementById('kb-list-title').textContent = state.tag ? '标签：' + state.tag : '全部笔记';
    document.getElementById('kb-count').textContent = list.length + ' 篇';
    document.getElementById('kb-list').innerHTML = list.length
      ? list.map(function (p) { return noteCard(p); }).join('')
      : '<div class="kb-empty">没有匹配的笔记，换个关键词或标签试试。</div>';
  }

  function renderFav() {
    var favs = favorites();
    var posts = state.posts.filter(function (p) { return favs.indexOf(norm(p.u)) >= 0; });
    var box = document.getElementById('kb-fav-sec');
    box.innerHTML = posts.length
      ? sectionHead('我的收藏', posts.length, '') + '<div class="kb-list">' + posts.map(function (p) { return noteCard(p); }).join('') + '</div>'
      : '';
  }

  function renderRecent() {
    var list = recents();
    var map = {};
    state.posts.forEach(function (p) { map[norm(p.u)] = p; });
    var posts = list.map(function (r) { return map[norm(r.u)]; }).filter(Boolean);
    var box = document.getElementById('kb-recent-sec');
    box.innerHTML = posts.length
      ? sectionHead('最近阅读', posts.length, '') + '<div class="kb-list">' + posts.map(function (p) { return noteCard(p); }).join('') + '</div>'
      : '';
  }

  function renderDiag() {
    var isolated = state.posts.filter(function (p) { return !p.out && !(p.back > 0); });
    var untagged = state.posts.filter(function (p) { return !(p.g && p.g.length); });
    var unnamed = state.posts.filter(function (p) { return !p.t || /^未命名/.test(p.t); });
    var html = [
      '<span class="kb-chip' + (isolated.length ? ' warn' : '') + '">孤立笔记 ' + isolated.length + ' 篇</span>',
      '<span class="kb-chip' + (untagged.length ? ' warn' : '') + '">无标签 ' + untagged.length + ' 篇</span>',
      '<span class="kb-chip' + (unnamed.length ? ' warn' : '') + '">未命名 ' + unnamed.length + ' 篇</span>'
    ].join('');
    if (isolated.length) {
      html += '<div style="width:100%;margin-top:10px">' + isolated.slice(0, 6).map(function (p) {
        return '<a class="nt-link" href="' + esc(p.u) + '" style="display:block;margin-bottom:6px">' + esc(p.t) +
          '<span class="meta">' + esc(fmtDate(p.d)) + ' · 建议给这篇补一条双链</span></a>';
      }).join('') + '</div>';
    }
    document.getElementById('kb-diag').innerHTML = html;
  }

  function render() {
    renderStats();
    renderChips();
    renderFav();
    renderRecent();
    renderList();
    renderDiag();
  }

  /* 分页切换:笔记 / 链图 */
  function bindTabs() {
    var bar = document.getElementById('kb-tabs');
    var viewN = document.getElementById('kb-view-notes');
    var viewG = document.getElementById('kb-view-graph');
    if (!bar || !viewN || !viewG) return;
    function show(t) {
      Array.prototype.forEach.call(bar.querySelectorAll('.kb-tab'), function (b) {
        b.classList.toggle('on', b.getAttribute('data-tab') === t);
      });
      viewN.style.display = t === 'notes' ? '' : 'none';
      viewG.style.display = t === 'graph' ? '' : 'none';
      if (t === 'graph' && window.__phhGraphBoot) window.__phhGraphBoot();
    }
    bar.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('.kb-tab') : null;
      if (b) show(b.getAttribute('data-tab'));
    });
    var q = new URLSearchParams(location.search).get('tab');
    if (q === 'graph' || q === 'notes') show(q);
  }

  /* ---------- 搜索自动补全（仿问答面板的文章提示样式，输入即出，无需 / ） ---------- */
  var sugEl = null, sugItems = [], sugSel = 0, sugInput = null;
  var SUG_FILE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/></svg>';
  var SUG_TAG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.2"/></svg>';

  function sugHide() {
    sugItems = []; sugSel = 0;
    if (sugEl) sugEl.classList.remove('on');
  }

  function sugRender() {
    if (!sugEl) return;
    if (!sugItems.length) { sugEl.classList.remove('on'); return; }
    sugEl.innerHTML = sugItems.map(function (it, i) {
      var icon = it.k === 'note' ? SUG_FILE : SUG_TAG;
      var label = it.k === 'note' ? ((it.p.pv ? '🔒 ' : '') + esc(it.p.t)) : '#' + esc(it.t);
      var meta = it.k === 'note' ? esc(fmtDate(it.p.d)) : it.n + ' 篇';
      return '<button type="button" class="kb-sug-item' + (i === sugSel ? ' cur' : '') + '" data-i="' + i + '">' +
        icon + '<span class="t">' + label + '</span><span class="m">' + meta + '</span></button>';
    }).join('');
    sugEl.classList.add('on');
  }

  function sugBuild(val) {
    if (!sugEl) return;
    var qq = String(val || '').trim().toLowerCase();
    if (!qq) { sugHide(); return; }
    var notes = [];
    state.posts.forEach(function (p) {
      if (String(p.t).toLowerCase().indexOf(qq) >= 0) notes.push({ k: 'note', p: p });
    });
    var tags = {};
    state.posts.forEach(function (p) {
      (p.g || []).forEach(function (t) {
        if (String(t).toLowerCase().indexOf(qq) >= 0) tags[t] = (tags[t] || 0) + 1;
      });
    });
    var tagList = Object.keys(tags).slice(0, 4).map(function (t) { return { k: 'tag', t: t, n: tags[t] }; });
    sugItems = notes.slice(0, 6).concat(tagList);
    sugSel = 0;
    sugRender();
  }

  function sugChoose(i) {
    var it = sugItems[i];
    if (!it) return;
    if (it.k === 'note') {
      pushRecent(it.p);
      location.href = it.p.u;
      return;
    }
    state.tag = it.t;
    state.q = '';
    if (sugInput) sugInput.value = '';
    render();
    sugHide();
  }

  function bind() {
    var root = app;
    root.addEventListener('click', function (e) {
      var star = e.target.closest ? e.target.closest('.kb-star') : null;
      if (star) {
        e.preventDefault();
        e.stopPropagation();
        toggleFav(star.getAttribute('data-star'));
        return;
      }
      var chip = e.target.closest ? e.target.closest('.kb-chip[data-tag]') : null;
      if (chip) {
        state.tag = chip.getAttribute('data-tag') || '';
        render();
        sugHide();
        return;
      }
      var card = e.target.closest ? e.target.closest('.kb-note') : null;
      if (card) {
        var p = state.posts.filter(function (x) { return norm(x.u) === card.getAttribute('data-u'); })[0];
        if (p) pushRecent(p);
        location.href = card.getAttribute('data-href');
      }
    });
    var q = document.getElementById('kb-q');
    var timer;
    /* 自动补全浮层 */
    sugInput = q;
    sugEl = document.createElement('div');
    sugEl.className = 'kb-sug';
    q.parentElement.appendChild(sugEl);
    sugEl.addEventListener('mousedown', function (e) { e.preventDefault(); });
    sugEl.addEventListener('click', function (e) {
      var it = e.target.closest ? e.target.closest('.kb-sug-item') : null;
      if (it) sugChoose(+it.getAttribute('data-i'));
    });
    q.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        state.q = q.value;
        renderList();
        sugBuild(q.value);
      }, 120);
    });
    q.addEventListener('keydown', function (e) {
      if (!sugEl || !sugEl.classList.contains('on') || !sugItems.length) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); sugSel = (sugSel + 1) % sugItems.length; sugRender(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sugSel = (sugSel - 1 + sugItems.length) % sugItems.length; sugRender(); }
      else if (e.key === 'Enter') { e.preventDefault(); sugChoose(sugSel); }
      else if (e.key === 'Escape') { sugHide(); }
    });
    q.addEventListener('blur', function () { setTimeout(sugHide, 180); });
    document.getElementById('kb-sort').addEventListener('change', function (e) {
      state.sort = e.target.value;
      renderList();
    });
  }

  function boot(data) {
    var raw = (data && data.posts) || [];
    state.posts = raw.map(function (p) {
      return { t: p.t || '', u: p.u || '#', d: p.d || '', g: p.g || [], x: p.x || '', out: 0, back: 0 };
    });
    /* 合并本机已保存、还没发布的文章（编辑器预览用） */
    try {
      var store = JSON.parse(localStorage.getItem('phh_local_posts') || '{}');
      Object.keys(store).forEach(function (k) {
        var rec = store[k] || {};
        if (!rec.title) return;
        var url = rec.url;
        if (!url) {
          var mm = String(k).match(/^(\d{4})-(\d{1,2})-(\d{1,2})-(.+)\.(md|markdown)$/);
          if (mm) {
            var p2 = function (n) { return (n.length < 2 ? '0' : '') + n; };
            url = '/' + mm[1] + '/' + p2(mm[2]) + '/' + p2(mm[3]) + '/' + mm[4] + '/';
          }
        }
        if (!url) return;
        if (state.posts.some(function (p) { return norm(p.u) === norm(url); })) return;
        state.posts.push({ t: rec.title, u: url, d: rec.date || '', g: rec.tags || [], x: '', out: 0, back: 0 });
      });
    } catch (e) {}

    var refs = (data && data.refs) || [];
    var byIdx = state.posts;
    refs.forEach(function (r) {
      var from = byIdx[r[0]], to = byIdx[r[1]];
      if (!from || !to) return;
      from.out = (from.out || 0) + 1;
      to.back = (to.back || 0) + 1;
    });

    bind();
    bindTabs();
    render();

    /* 管理员:把隐私文章(仅标题/链接/日期/标签,不含正文)并入知识库,可被搜索到;游客不加载 */
    if (isAdmin()) {
      fetch('/private-links.json')
        .then(function (r) { return r.json(); })
        .then(function (pd) {
          var added = 0;
          ((pd && pd.private) || []).forEach(function (p) {
            if (!p || !p.t || !p.u) return;
            if (state.posts.some(function (x) { return norm(x.u) === norm(p.u); })) return;
            state.posts.push({
              t: p.t, u: p.u, d: p.d || '', g: p.g || [], x: '',
              out: 0, back: 0, pv: true
            });
            added++;
          });
          if (added) render();
        })
        .catch(function () {});
    }
  }

  /* 知识库数据缓存(同一次会话内复用,加快返回速度) */
  var KB_CACHE = 'phh_kb_graph_cache';
  function loadGraph() {
    try {
      var c = JSON.parse(sessionStorage.getItem(KB_CACHE) || 'null');
      if (c && c.ts && (Date.now() - c.ts) < 300000 && c.d) return Promise.resolve(c.d);
    } catch (e) {}
    return fetch('/graph.json').then(function (r) { return r.json(); }).then(function (d) {
      try { sessionStorage.setItem(KB_CACHE, JSON.stringify({ ts: Date.now(), d: d })); } catch (e) {}
      return d;
    });
  }
  loadGraph()
    .then(boot)
    .catch(function () {
      document.getElementById('kb-stats').innerHTML =
        '<div class="kb-stat" style="grid-column:1/-1"><b>—</b><span>知识库数据加载失败，刷新页面重试</span></div>';
    });
})();
