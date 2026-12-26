/* ============================================================
   PHH Blog · 编辑页逻辑(基于 Vditor IR 即时渲染)
   - 读:GitHub Contents API 拉取 markdown
   - 写:保存/删除走 Contents API,带状态提示与撤销
   - 图片:粘贴/拖入/上传自动进仓库 img/in-post/
   ============================================================ */
(function () {
  'use strict';
  var REPO = 'panghehe666/panghehe666.github.io';
  var BRANCH = 'master';
  var TOKEN_KEY = 'phh_admin_gh_token';

  var root = document.getElementById('pe-root');
  var gate = document.getElementById('pe-gate');
  if (!root) return;
  function isAdmin() {
    try {
      return document.documentElement.classList.contains('is-admin') ||
        localStorage.getItem('blog_admin') === '1';
    } catch (e) { return false; }
  }
  if (!isAdmin()) {
    root.style.display = 'none';
    gate.style.display = 'block';
    var ga = gate.querySelector('a');
    if (ga) ga.href = '/admin/?next=' + encodeURIComponent(location.pathname + location.search);
    return;
  }
  document.body.classList.add('pe-page');

  var $ = function (id) { return document.getElementById(id); };
  var titleIn = $('pe-title'), tagsIn = $('pe-tags'), dateIn = $('pe-date');
  var nameEl = $('pe-name'), dirtyEl = $('pe-dirty'), statusEl = $('pe-status');

  var params = new URLSearchParams(location.search);
  var st = {
    mode: params.get('p') ? 'edit' : 'new',
    file: params.get('p') || '',
    sha: null, fm: null, url: null, busy: false
  };
  var vd = null, dirty = false, lastOp = null, undoBusy = false;

  /* ---------------- 基础 ---------------- */
  function token() {
    var t = '';
    try { t = (localStorage.getItem(TOKEN_KEY) || '').trim(); } catch (e) {}
    if (!t && window.PHHSECRETS && PHHSECRETS.gh) { try { t = PHHSECRETS.gh() || ''; } catch (e) {} }
    return t;
  }
  if (window.PHHSECRETS) { try { PHHSECRETS.ensure(); } catch (e) {} }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  /* 把 GitHub 的原始报错翻译成可操作的提示 */
  function errMsg(e) {
    var m = String((e && e.message) || e || '');
    if (/bad credentials|invalid token|401/i.test(m)) {
      return 'GitHub Token 已失效(Bad credentials) · <a href="/admin/">点这里去 /admin/ 重新填 Token</a>,填完回来再点保存';
    }
    if (/rate limit|403/i.test(m)) return 'GitHub 拒绝(403):' + esc(m) + ' · 可能是权限不足或请求太频繁,稍等再试';
    return esc(m);
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function b64u(s) { return btoa(unescape(encodeURIComponent(s))); }
  function enc(p) { return p.split('/').map(encodeURIComponent).join('/'); }
  function spin() { return '<span class="pe-spin" aria-hidden="true"></span>'; }
  function setStatus(html, cls) {
    statusEl.className = 'pe-status ' + (cls || '');
    statusEl.innerHTML = html;
    return statusEl;
  }
  function markDirty() {
    if (dirty) return;
    dirty = true;
    dirtyEl.classList.add('on');
  }
  function clearDirty() { dirty = false; dirtyEl.classList.remove('on'); }

  function api(method, path, payload) {
    var opts = { method: method, headers: { 'Authorization': 'Bearer ' + token(), 'Accept': 'application/vnd.github+json' } };
    if (payload !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(payload);
    }
    return fetch('https://api.github.com/repos/' + REPO + '/contents/' + enc(path), opts).then(function (resp) {
      return resp.text().then(function (t) {
        var d = {}; try { d = t ? JSON.parse(t) : {}; } catch (e) {}
        if (!resp.ok) {
          var m = d.message || ('HTTP ' + resp.status);
          if (d.errors && d.errors.length) m += ':' + d.errors[0].message;
          var e = new Error(m); e.status = resp.status; throw e;
        }
        return d;
      });
    });
  }
  function apiGet(path) { return api('GET', path); }
  function apiPutText(path, content, sha, msg) {
    var p = { message: msg, content: b64u(content), branch: BRANCH };
    if (sha) p.sha = sha;
    return api('PUT', path, p);
  }
  function apiPutRawB64(path, b64, msg) {
    /* 图片等二进制:直接给 base64,不再转码 */
    return api('PUT', path, { message: msg, content: b64, branch: BRANCH });
  }
  function apiDel(path, sha, msg) { return api('DELETE', path, { message: msg, sha: sha, branch: BRANCH }); }

  /* ---------------- front matter ---------------- */
  function parseFM(text) {
    var m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
    if (!m) return { fm: '', body: text };
    return { fm: m[1], body: text.slice(m[0].length) };
  }
  function fmGet(fm, key) {
    var m = fm.match(new RegExp('^\\s*' + key + '\\s*:\\s*(.+)$', 'm'));
    return m ? m[1].trim() : '';
  }
  function fmGetTags(fm) {
    /* 逐行解析，兼容历史遗留的重复 tags 块 */
    var lines = String(fm || '').split('\n');
    var out = [], seen = {}, inTags = false;
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];
      if (/^tags\s*:/.test(ln)) { inTags = true; continue; }
      if (!inTags) continue;
      var m = ln.match(/^\s*-\s*(.+)$/);
      if (m) {
        var t = m[1].trim();
        if (t && !seen[t]) { seen[t] = 1; out.push(t); }
        continue;
      }
      if (/^\s*$/.test(ln)) { inTags = false; continue; }
      inTags = false;
    }
    return out;
  }
  function fmSet(fm, key, val) {
    var re = new RegExp('^\\s*' + key + '\\s*:.*$', 'm');
    if (re.test(fm)) return fm.replace(re, key + ': ' + val);
    return fm.replace(/\s*$/, '') + '\n' + key + ': ' + val;
  }
  function fmSetTags(fm, tags) {
    /* 逐行去掉所有旧的 tags 块（含重复块），再写一份干净的新 tags */
    var lines = String(fm || '').split('\n');
    var out = [], inTags = false;
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];
      if (/^tags\s*:/.test(ln)) { inTags = true; continue; }
      if (inTags) {
        if (/^\s*-\s*/.test(ln) || /^\s*$/.test(ln)) continue;
        inTags = false;
      }
      out.push(ln);
    }
    while (out.length && !out[out.length - 1].trim()) out.pop();
    return out.concat(['tags:'], tags.map(function (t) { return '    - ' + t; })).join('\n');
  }
  function fmDel(fm, key) {
    return String(fm || '').replace(new RegExp('^\\s*' + key + '\\s*:.*\\n?', 'm'), '');
  }
  function buildNewFM(title, tags) {
    return ['layout:       post',
      'title:        "' + title.replace(/"/g, '\\"') + '"',
      'author:       "PHH"',
      'header-style: text',
      'catalog:      true',
      'tags:'].join('\n') + '\n' + tags.map(function (t) { return '    - ' + t; }).join('\n');
  }
  function collectTags() {
    var tags = (tagsIn.value || '').split(/[,，]/).map(function (s) { return s.trim(); }).filter(Boolean);
    if (!tags.length) tags = ['开源分享'];
    return tags;
  }
  function slugify(title) {
    var s = String(title || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-').replace(/^-+|-+$/g, '');
    return (s || 'post').slice(0, 60);
  }
  function fileUrl(file) {
    var m = String(file || '').match(/^(\d{4})-(\d{2})-(\d{2})-(.+)\.(md|markdown)$/);
    if (m) return '/' + m[1] + '/' + m[2] + '/' + m[3] + '/' + m[4] + '/';
    return '/';
  }
  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  /* ---------------- 图片上传(进仓库 img/in-post/) ---------------- */
  function readAsDataURL(file) {
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onload = function () { res(fr.result); };
      fr.onerror = function () { rej(new Error('读取文件失败')); };
      fr.readAsDataURL(file);
    });
  }
  function uploadFiles(files) {
    var list = Array.prototype.slice.call(files || []);
    if (!list.length) return Promise.resolve();
    var slug = (st.url && st.file ? st.file.slice(11, -3) : slugify(titleIn.value || 'post'));
    var errFiles = [];
    setStatus('正在上传 ' + list.length + ' 个文件…' + spin(), 'busy');
    return Promise.all(list.map(function (f) {
      return readAsDataURL(f).then(function (dataUrl) {
        var b64 = String(dataUrl).split(',')[1] || '';
        var name = Date.now() + '-' + String(f.name || 'image.png').replace(/[^\w.\u4e00-\u9fff-]/g, '_');
        /* 图片进 img/,其余文件(文档/压缩包/音视频等)进 files/ */
        var isImg = /^image\//.test(f.type || '') || /\.(png|jpe?g|gif|webp|svg|bmp|ico|avif)$/i.test(f.name || '');
        var path = (isImg ? 'img/in-post/' : 'files/in-post/') + slug + '/' + name;
        return apiPutRawB64(path, b64, 'upload file: ' + path).then(function () {
          return { name: f.name || name, url: '/' + path, isImg: isImg };
        });
      }).catch(function () {
        errFiles.push(f.name || 'unknown');
        return null;
      });
    })).then(function (results) {
      var uploaded = results.filter(Boolean);
      /* 上传成功后必须主动写入正文:先聚焦(选文件后光标常丢失),insertMD → insertValue → 追加 逐级兜底 */
      if (uploaded.length) {
        var markdown = uploaded.map(function (item) {
          var label = String(item.name).replace(/[\[\]]/g, '');
          return (item.isImg ? '!' : '') + '[' + label + '](' + item.url + ')';
        }).join('\n\n') + '\n\n';
        var inserted = false;
        if (vd) {
          try { if (typeof vd.focus === 'function') vd.focus(); } catch (e) {}
          try { if (typeof vd.insertMD === 'function') { vd.insertMD(markdown); inserted = true; } } catch (e) {}
          if (!inserted) { try { if (typeof vd.insertValue === 'function') { vd.insertValue(markdown); inserted = true; } } catch (e) {} }
          if (!inserted) {
            try {
              if (typeof vd.setValue === 'function') {
                vd.setValue(String(vd.getValue ? vd.getValue() : '') + markdown);
                inserted = true;
              }
            } catch (e) {}
          }
        } else if (taEl) {
          try {
            var i2 = taEl.selectionStart || 0, j2 = taEl.selectionEnd || 0, v2 = taEl.value;
            taEl.value = v2.slice(0, i2) + markdown + v2.slice(j2);
            taEl.selectionStart = taEl.selectionEnd = i2 + markdown.length;
            inserted = true;
          } catch (e) {}
        }
        if (inserted) markDirty();
        if (errFiles.length) {
          setStatus('部分文件上传失败:' + esc(errFiles.join(', ')) + (inserted ? '，其余已插入' : ''), 'err');
          return '上传失败:' + errFiles.join(', ');
        }
        setStatus('已上传并插入 ' + uploaded.length + ' 个文件' + (inserted ? ' ✅' : '，但写入正文失败,请手动粘贴: ' + markdown.trim().slice(0, 120)), inserted ? 'ok' : 'err');
      } else if (errFiles.length) {
        setStatus('文件上传失败:' + esc(errFiles.join(', ')), 'err');
        return '上传失败:' + errFiles.join(', ');
      }
    });
  }

  /* 正文格式判断:整篇以 HTML 标签为主 → 普通编辑器;含 Markdown 结构 → Vditor
     (很多 .md 开头会内嵌一段 HTML 目录,不能只看第一行) */
  function looksLikeHtml(body) {
    var s = String(body == null ? '' : body).trim();
    if (!s) return false;
    if (/^```/.test(s)) return false;                    /* 代码块开头的 md */
    /* 有 Markdown 标题 / 分隔线 / 引用 → 按 Markdown 处理(Vditor 也能渲染内嵌 HTML) */
    if (/^#{1,6}\s+\S/m.test(s)) return false;
    var lines = s.split('\n');
    var htmlLines = 0, mdLines = 0, total = 0;
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i].trim();
      if (!l) continue;
      total++;
      if (/^<\/?[a-zA-Z][^>]*>/.test(l) || /<\/[a-zA-Z]+>\s*$/.test(l)) htmlLines++;
      if (/^(#{1,6}\s|[-*+]\s|\d+\.\s|>\s|\|)/.test(l)) mdLines++;
    }
    if (!total) return false;
    /* 一半以上的行都是 HTML 标签行,才算 HTML 文章 */
    return htmlLines >= 2 && htmlLines > mdLines && htmlLines / total >= 0.5;
  }

  /* 工具栏:相册选择器 + 光标插入 */
  var peFileInput = null;
  /* 相册按钮:把原生 file input 透明盖在按钮上,点按钮 = 直接点 input,移动端也能可靠打开选择器 */
  function mountGalleryInput() {
    try {
      var btn = document.querySelector('#pe-editor [data-type="gallery"]') || document.querySelector('.vditor-toolbar [data-type="gallery"]');
      if (!btn) return;
      var item = btn.parentElement;
      if (!item || item.querySelector('input.pe-gallery-input')) return;
      item.classList.add('pe-gallery-item');
      var inp = document.createElement('input');
      inp.type = 'file';
      inp.multiple = true;
      inp.className = 'pe-gallery-input';
      inp.setAttribute('aria-label', '插入图片/文件');
      inp.accept = 'image/*,.pdf,.txt,.md,.markdown,.zip,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.apk';
      inp.addEventListener('change', function () {
        /* FileList 是实时的:必须先拷贝成数组,再清空 value,否则清空后 length 变 0 */
        var fs = Array.prototype.slice.call(inp.files || []);
        inp.value = '';
        if (fs.length) uploadFiles(fs);
      });
      item.appendChild(inp);
    } catch (e) {}
  }

  function pickFiles() {
    if (!peFileInput) {
      peFileInput = document.createElement('input');
      peFileInput.type = 'file';
      peFileInput.accept = 'image/*,.pdf,.txt,.md,.markdown,.zip,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.apk';
      peFileInput.multiple = true;
      peFileInput.style.display = 'none';
      document.body.appendChild(peFileInput);
      peFileInput.addEventListener('change', function () {
        var fs = Array.prototype.slice.call(peFileInput.files || []);
        peFileInput.value = '';
        if (fs.length) uploadFiles(fs);
      });
    }
    peFileInput.click();
  }
  function insertMd(text) {
    try {
      if (typeof vd !== 'undefined' && vd && typeof vd.focus === 'function') { try { vd.focus(); } catch (e) {} }
      if (typeof vd !== 'undefined' && vd && typeof vd.insertValue === 'function') {
        vd.insertValue(text);
      } else if (taEl) {
        var a = taEl.selectionStart || 0, b = taEl.selectionEnd || 0, v = taEl.value;
        taEl.value = v.slice(0, a) + text + v.slice(b);
        taEl.selectionStart = taEl.selectionEnd = a + text.length;
      }
      markDirty();
    } catch (e) {}
  }

  /* ---------------- Vditor(IR 即时渲染) ---------------- */
  var taEl = null;
  function initEditor(value) {
    dbg('initEditor: start');
    if (vd) { try { vd.destroy(); } catch (e) {} vd = null; }
    taEl = null;
    st.fallback = false;
    st.origValue = value || '';
    var box = $('pe-editor');
    /* 占位文本会被 Vditor 当成初始内容吸入正文:容器必须清空,加载提示改用 CSS 伪元素(pe-booting) */
    box.innerHTML = '';
    box.classList.add('pe-booting');
    if (typeof Vditor === 'undefined') { initPlain(value); return; }
    var h = Math.max(420, window.innerHeight - 250);
    vd = new Vditor('pe-editor', {
      mode: 'ir',
      lang: 'zh_CN',
      value: value || '',
      cdn: 'https://registry.npmmirror.com/vditor/3.11.3/files',
      height: h,
      cache: { enable: false },
      toolbar: [
        {
          name: 'gallery',
          tip: '插入图片/文件（相册）',
          icon: '<svg viewBox="0 0 24 24"><rect x="3.4" y="4.4" width="17.2" height="15.2" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="8.6" cy="9.6" r="2" fill="currentColor" stroke="none"/><path d="M3.8 18.2l5.2-5.2 4 4 3-3 4 4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
          click: function () { pickFiles(); }
        },
        {
          name: 'toc',
          tip: '插入目录 [toc]',
          icon: '<span class="pe-tb-txt">[ToC]</span>',
          click: function () { insertMd('[toc]\n\n'); }
        },
        {
          name: 'wikilink',
          tip: '插入双链 [[ ]]',
          icon: '<span class="pe-tb-txt">[[]]</span>',
          click: function () {
            insertMd('[[');
            /* 兜底:120ms 后光标前还没有 [[ 说明插入没成功,再插一次 */
            setTimeout(function () {
              try {
                if (!wikiCaret()) {
                  try { if (vd && typeof vd.focus === 'function') vd.focus(); } catch (e) {}
                  var ok = document.execCommand('insertText', false, '[[');
                  if (!ok) insertMd('[[');
                }
              } catch (e) {}
            }, 120);
          }
        },
        '|', 'undo', 'redo', '|',
        'headings', 'bold', 'italic', 'strike', 'link', '|',
        'list', 'ordered-list', 'check', 'quote', 'line', 'code', 'inline-code', '|',
        'table', '|',
        'edit-mode', 'preview', 'fullscreen'
      ],
      upload: {
        handler: uploadFiles,
        accept: 'image/*,video/*,audio/*,.pdf,.txt,.md,.markdown,.zip,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.apk',
        multiple: true
      },
      preview: {
        hljs: { style: 'github' },
        markdown: { toc: true }
      },
      after: function () { $('pe-editor').classList.remove('pe-booting'); removeLoading(); dbg('vditor: after'); mountGalleryInput(); },
      input: function () { markDirty(); dbg('vditor input callback'); }
    });
    dbg('vditor: created');
    bindWiki();
    dbg('bindWiki: done');
  }
  /* 普通编辑器:HTML 文章 / 私密文章 / Vditor 加载失败时用 */
  function initPlain(value, isHtml) {
    if (vd) { try { vd.destroy(); } catch (e) {} vd = null; }
    st.fallback = true;
    st.htmlMode = !!isHtml;
    st.origValue = value || '';
    var box = $('pe-editor');
    box.innerHTML = (isHtml
      ? '<p class="pe-plain-note">HTML 文章 · 普通编辑模式:直接编辑 HTML 源码,保存时按原文写入。</p>'
      : '<p class="pe-plain-note">纯文本编辑模式:支持 Markdown 源码,保存时按原文写入。</p>') +
      '<textarea class="pe-ta" id="pe-ta" spellcheck="false" placeholder="' +
      (isHtml ? '在这里输入 HTML 正文…' : '在这里输入 Markdown 正文…') + '"></textarea>';
    taEl = $('pe-ta');
    taEl.value = value || '';
    taEl.addEventListener('input', markDirty);
    removeLoading();
  }

  function removeLoading() {
    var el = document.getElementById('pe-loading');
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }
  function getBody() {
    if (st.fallback && taEl) return String(taEl.value || '');
    return String((vd && vd.getValue && vd.getValue()) || '');
  }

  /* ---------------- [[ 双链自动补全(Obsidian 风格) ---------------- */
  var WIKI = null, wikiEl = null, wikiItems = [], wikiSel = 0, wikiQ = '', wikiTimer = null, wikiBound = false;

  /* 调试浮层：仅在 ?dbg=1 时显示，用于排查补全不弹的问题 */
  var PE_WIKI_DBG = /[?&]dbg=1/.test(location.search);
  var dbgEl = null, dbgLines = [];
  function dbg(s) {
    if (!PE_WIKI_DBG) return;
    try {
      dbgLines.push(String(s));
      if (dbgLines.length > 16) dbgLines.splice(0, dbgLines.length - 16);
      if (!dbgEl) {
        dbgEl = document.createElement('div');
        dbgEl.id = 'pe-wiki-dbg';
        dbgEl.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:99999;background:#fffbdd;color:#333;font:11px/1.45 monospace;padding:6px;white-space:pre-wrap;word-break:break-all;max-height:45vh;overflow:auto;';
        document.body.appendChild(dbgEl);
      }
      dbgEl.textContent = dbgLines.join('\n');
    } catch (e) {}
  }

  function loadWiki() {
    if (WIKI && WIKI.length) return Promise.resolve(WIKI);
    var getPub = fetch('/graph.json?v=' + Date.now()).then(function (r) { return r.json(); }).catch(function () { return {}; });
    var getPri = fetch('/private-links.json?v=' + Date.now()).then(function (r) { return r.json(); }).catch(function () { return {}; });
    return Promise.all([getPub, getPri]).then(function (res) {
      var seen = {}, out = [];
      ((res[0] && res[0].posts) || []).forEach(function (p) {
        if (!p.t || !p.u || seen[p.u]) return;
        seen[p.u] = 1;
        out.push({ t: p.t, u: p.u, d: p.d || '' });
      });
      ((res[1] && res[1].private) || []).forEach(function (p) {
        if (!p.t || !p.u || seen[p.u]) return;
        seen[p.u] = 1;
        out.push({ t: p.t, u: p.u, d: p.d || '', pv: true });
      });
      WIKI = out;
      return WIKI;
    });
  }

  function wikiHost() {
    var box = $('pe-editor');
    if (!box) return null;
    return box.querySelector('.vditor-reset[contenteditable="true"]') ||
           box.querySelector('.vditor-ir [contenteditable="true"]') ||
           box.querySelector('[contenteditable="true"]');
  }

  /* Vditor 里可能存在多个 contenteditable：不能固定取第一个，
     必须从光标所在节点往上找它真正的可编辑根 */
  function caretHost(node) {
    var el = node && (node.nodeType === 1 ? node : node.parentElement);
    if (!el || !el.closest) return null;
    return el.closest('[contenteditable="true"]');
  }

  /* Vditor IR 的光标可能挂在元素上,用 Range 取「光标前的全文」,兼容两种情况。
     注意:Vditor 会在光标处放零宽空格(\u200b)/<wbr> 做锚点,先清洗零宽字符与末尾换行
     再匹配 [[ ,否则会匹配失败导致补全弹窗不出现 */
  function wikiCaret() {
    var sel = window.getSelection();
    if (!sel || !sel.rangeCount) { dbg('caret: NO RANGE rc=' + (sel ? sel.rangeCount : 'null')); return null; }
    var r = sel.getRangeAt(0);
    if (!r.collapsed) { dbg('caret: NOT COLLAPSED'); return null; }
    var node = r.startContainer;
    if (!node) { dbg('caret: NO NODE'); return null; }
    var host = caretHost(node);
    if (!host) {
      var box0 = $('pe-editor');
      if (box0 && box0.contains(node)) host = wikiHost();
    }
    if (!host) { dbg('caret: NO HOST node=' + node.nodeName); return null; }
    if (!host.contains(node)) { dbg('caret: NODE OUTSIDE host=' + host.nodeName + ' node=' + node.nodeName); return null; }
    var pre = document.createRange();
    try {
      pre.selectNodeContents(host);
      pre.setEnd(node, r.startOffset);
    } catch (e) { dbg('caret: RANGE ERR ' + e.message); return null; }
    var raw = pre.toString();
    /* 清洗零宽字符与末尾换行后取查询串 */
    var txt = raw.replace(/[\u200b\ufeff\u200c\u200d\u00a0]/g, '').replace(/[\r\n]+$/, '');
    var m = txt.match(/\[\[([^\[\]\n]{0,80})$/);
    if (!m) { dbg('caret: NO MATCH raw=' + JSON.stringify(raw.slice(-50)) + ' txt=' + JSON.stringify(txt.slice(-50))); return null; }
    /* 用原始串定位 [[ 起点,插入替换时按此偏移选文本 */
    var rawStart = raw.lastIndexOf('[[');
    if (rawStart < 0) rawStart = 0;
    var rect = null;
    try { rect = r.getBoundingClientRect(); } catch (e) {}
    dbg('caret: collapsed=' + r.collapsed + ' node=' + r.startContainer.nodeName + ' off=' + r.startOffset +
        '\nraw=' + JSON.stringify(raw) + '\ntxt=' + JSON.stringify(txt) + '\nm=' + JSON.stringify(m[1]));
    return { host: host, range: r, text: raw, q: m[1], start: rawStart, rect: rect };
  }

  function wikiPop() {
    if (wikiEl) return wikiEl;
    wikiEl = document.createElement('div');
    wikiEl.className = 'pe-wiki-pop';
    wikiEl.addEventListener('mousedown', function (e) { e.preventDefault(); });
    document.body.appendChild(wikiEl);
    return wikiEl;
  }

  function wikiClose() {
    wikiItems = []; wikiSel = 0; wikiQ = '';
    if (wikiEl) wikiEl.classList.remove('on');
  }

  function wikiRender() {
    var el = wikiPop();
    el.innerHTML = '<div class="pe-wiki-hd">插入 [[文章标题]]' + (wikiQ ? ' · 匹配「' + esc(wikiQ) + '」' : '') + '</div>' +
      (wikiItems.length ? wikiItems.map(function (p, i) {
        return '<div class="pe-wiki-item' + (i === wikiSel ? ' on' : '') + '" data-i="' + i + '">' +
          '<span class="pe-wiki-tt">' + esc(p.t) + '</span>' +
          (p.pv ? '<span class="pe-wiki-pv">隐私</span>' : '') +
          '<span class="pe-wiki-dt">' + esc(p.d || '') + '</span></div>';
      }).join('') : '<div class="pe-wiki-item" style="cursor:default"><span class="pe-wiki-tt" style="color:#9aa5b1">没有匹配的笔记，换个关键词试试</span></div>');
    el.classList.add('on');
    var rect = null;
    try { rect = wikiCaret().rect; } catch (e) {}
    if (!rect || (!rect.width && !rect.height)) {
      var box = $('pe-editor').getBoundingClientRect();
      rect = { left: box.left + 20, top: box.top + 40, bottom: box.top + 60 };
    }
    var w = 330;
    var left = Math.max(10, Math.min(rect.left, window.innerWidth - w - 8));
    var top = rect.bottom + 8;
    if (top + 250 > window.innerHeight) top = Math.max(10, rect.top - 258);
    el.style.left = left + 'px';
    el.style.top = top + 'px';
    Array.prototype.forEach.call(el.querySelectorAll('.pe-wiki-item'), function (item) {
      item.addEventListener('click', function () {
        wikiSel = +item.getAttribute('data-i');
        wikiInsert();
      });
    });
  }

  function wikiUpdate() {
    dbg('update: fallback=' + st.fallback);
    if (st.fallback) { wikiClose(); return; }
    var hit = wikiCaret();
    if (!hit) { wikiClose(); dbg('update: 未检测到 [['); return; }
    wikiQ = hit.q;
    loadWiki().then(function (arr) {
      var hit2 = wikiCaret();
      if (!hit2) { wikiClose(); return; }
      var q = hit2.q.toLowerCase();
      var items = arr.filter(function (p) {
        if (!q) return true;
        return p.t.toLowerCase().indexOf(q) > -1 || p.u.toLowerCase().indexOf(q) > -1;
      }).slice(0, 8);
      dbg('update: q=' + JSON.stringify(hit2.q) + ' wiki=' + arr.length + ' items=' + items.length);
      wikiItems = items;
      wikiSel = 0;
      wikiQ = hit2.q;
      wikiRender();
    });
  }

  function wikiMove(d) {
    if (!wikiItems.length) return;
    wikiSel = (wikiSel + d + wikiItems.length) % wikiItems.length;
    wikiRender();
  }

  /* 把「文本偏移量」定位到 DOM 里的 (textNode, offset) */
  function posAt(host, offset) {
    var walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT, null);
    var acc = 0, n, last = null;
    while ((n = walker.nextNode())) {
      var len = n.nodeValue ? n.nodeValue.length : 0;
      if (offset <= acc + len) return { node: n, offset: Math.max(0, offset - acc) };
      acc += len;
      last = n;
    }
    return last ? { node: last, offset: last.nodeValue.length } : null;
  }

  function wikiInsert() {
    var p = wikiItems[wikiSel];
    var hit = wikiCaret();
    if (!p || !hit) { wikiClose(); return; }
    var text = '[[' + p.t + ']]';
    var start = posAt(hit.host, hit.start);
    var ok = false;
    /* 1) 选中要替换的 [[查询,尝试原生插入 */
    if (start) {
      try {
        var r = document.createRange();
        r.setStart(start.node, start.offset);
        r.setEnd(hit.range.startContainer, hit.range.startOffset);
        var sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(r);
        ok = document.execCommand('insertText', false, text);
      } catch (e) { ok = false; }
    }
    /* 2) 原生插入不行:直接改 DOM 再通知编辑器同步 */
    if (!ok && start) {
      try {
        var r2 = document.createRange();
        r2.setStart(start.node, start.offset);
        r2.setEnd(hit.range.startContainer, hit.range.startOffset);
        r2.deleteContents();
        var tn = document.createTextNode(text);
        r2.insertNode(tn);
        var sel2 = window.getSelection();
        var r3 = document.createRange();
        r3.setStart(tn, tn.nodeValue.length);
        r3.collapse(true);
        sel2.removeAllRanges();
        sel2.addRange(r3);
        var host = hit.host;
        try { host.dispatchEvent(new InputEvent('input', { bubbles: true })); }
        catch (e1) { try { host.dispatchEvent(new Event('input', { bubbles: true })); } catch (e2) {} }
        ok = true;
      } catch (e3) { ok = false; }
    }
    /* 3) 最后兜底:Vditor 插入到光标处 */
    if (!ok) {
      try { vd.insertValue(text); ok = true; } catch (e4) {}
    }
    markDirty();
    wikiClose();
  }

  function wikiKeydown(e) {
    if (!wikiEl || !wikiEl.classList.contains('on')) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); wikiMove(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); wikiMove(-1); }
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); wikiInsert(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); wikiClose(); }
  }

  function bindWiki() {
    if (wikiBound) { dbg('bindWiki: already bound'); return; }
    wikiBound = true;
    var box = $('pe-editor');
    if (!box) { dbg('bindWiki: NO BOX'); return; }
    dbg('bindWiki: binding');
    box.addEventListener('keydown', wikiKeydown, true);
    function poke() {
      dbg('poke');
      if (wikiTimer) clearTimeout(wikiTimer);
      wikiTimer = setTimeout(wikiUpdate, 70);
    }
    box.addEventListener('input', poke, true);
    box.addEventListener('keyup', function (e) {
      if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp' ||
          e.key === 'Escape' || e.key === 'Tab') return;
      poke();
    }, true);
    box.addEventListener('blur', function () { setTimeout(wikiClose, 200); }, true);
    /* 中文输入法组词结束也刷新 */
    box.addEventListener('compositionend', poke, true);
    /* 文档级兜底:即使事件没冒泡到 #pe-editor,只要发生在编辑器内也触发 */
    document.addEventListener('input', function (e) {
      var b = $('pe-editor');
      if (!b || !e.target || !b.contains(e.target)) return;
      dbg('doc input: ' + (e.inputType || '') + ' data=' + JSON.stringify(e.data));
      poke();
    }, true);
    document.addEventListener('keyup', function (e) {
      var b = $('pe-editor');
      if (!b || !e.target || !b.contains(e.target)) return;
      if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp' ||
          e.key === 'Escape' || e.key === 'Tab') return;
      dbg('doc keyup: ' + e.key);
      poke();
    }, true);
    document.addEventListener('selectionchange', function () {
      if (!wikiEl || !wikiEl.classList.contains('on')) return;
      if (wikiTimer) clearTimeout(wikiTimer);
      wikiTimer = setTimeout(function () {
        if (!wikiCaret()) wikiClose(); else wikiUpdate();
      }, 140);
    });
  }

  /* 只在宽度变化(转屏)时调整编辑器;软键盘/地址栏引起的高度抖动直接忽略,避免边打字边重排 */
  var lastW = window.innerWidth, rzTimer = null;
  window.addEventListener('resize', function () {
    if (!vd || window.innerWidth === lastW) return;
    lastW = window.innerWidth;
    if (rzTimer) clearTimeout(rzTimer);
    rzTimer = setTimeout(function () {
      try { if (typeof vd.resize === 'function') vd.resize(); } catch (e) {}
    }, 260);
  });

  /* ---------------- 加载 ---------------- */
  function load() {
    if (st.mode === 'edit') {
      setStatus('读取中…' + spin(), 'busy');
      apiGet('_posts/' + st.file).then(function (d) {
        var text = decodeURIComponent(escape(atob(d.content)));
        var pf = parseFM(text);
        st.sha = d.sha;
        st.fm = pf.fm;
        st.url = fileUrl(st.file);
        titleIn.value = fmGet(pf.fm, 'title').replace(/^"|"$/g, '');
        tagsIn.value = fmGetTags(pf.fm).join(', ');
        var dt = fmGet(pf.fm, 'date') || st.file.slice(0, 10);
        dateIn.value = /^\d{4}-\d{2}-\d{2}$/.test(dt) ? dt : '';
        dateIn.disabled = true;
        st.private = !!fmGet(pf.fm, 'private_cipher');
        if (st.private) {
          nameEl.textContent = '🔒 ' + st.file;
          $('pe-editor').innerHTML = '<div class="pe-loading">正在解密…</div>';
          setStatus('私密文章:正在解密…' + spin(), 'busy');
          var dec = (window.PrivateCrypto && window.PrivateCrypto.decryptWithSession)
            ? window.PrivateCrypto.decryptWithSession(fmGet(pf.fm, 'private_cipher'))
            : Promise.reject(new Error('PrivateCrypto 未加载'));
          dec.then(function (plain) {
            /* 私密文章同样按格式选编辑器:HTML → 普通编辑器,Markdown → Vditor */
            if (looksLikeHtml(plain)) {
              initPlain(plain, true);
              setStatus('🔒 私密文章(HTML):普通编辑模式,保存时自动加密', '');
            } else {
              initEditor(plain);
              setStatus('🔒 私密文章(Markdown):Vditor 编辑模式,保存时自动加密', '');
            }
          }).catch(function (e) {
            initPlain('');
            setStatus('私密文章解密失败:' + esc(e.message) + ' · 先到 <a href="/admin/">/admin/</a> 用管理员密码登录一次,再回来编辑。', 'err');
          });
        } else {
          nameEl.textContent = st.file;
          if (looksLikeHtml(pf.body)) {
            initPlain(pf.body, true);
            setStatus('正在编辑:' + esc(st.file) + ' · HTML 文章 → 普通编辑模式', '');
          } else {
            initEditor(pf.body);
            setStatus('正在编辑:' + esc(st.file) + ' · 光标所在行显示源码,移开自动渲染', '');
          }
        }
      }).catch(function (e) { setStatus('读取失败:' + esc(e.message), 'err'); });
    } else {
      nameEl.textContent = '新文章';
      dateIn.value = todayStr();
      initEditor('');
      setStatus('新文章:写完后点「保存」。图片直接粘贴/拖进来即可。', '');
    }
  }

  /* ---------------- 保存 / 删除 / 撤销 ---------------- */
  function addUndoBtn(el) {
    if (!lastOp) return;
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'pe-btn undo';
    b.textContent = '撤销';
    b.addEventListener('click', doUndo);
    el.appendChild(b);
  }
  /* 保存成功后把最新内容缓存到本机:文章页立即显示最新版,不等 Pages 发布 */
  function cacheLocalPreview(file, url, body, title) {
    try {
      var render = (typeof Vditor !== 'undefined' && Vditor.md2html)
        ? Vditor.md2html(body, { mode: 'ir', cdn: 'https://registry.npmmirror.com/vditor/3.11.3/files' }).catch(function () { return ''; })
        : Promise.resolve('');
      render.then(function (h) {
        try {
          var store = JSON.parse(localStorage.getItem('phh_local_posts') || '{}');
          store[file] = { ts: Date.now(), html: h || '', md: body, url: url || '', title: title || '' };
          localStorage.setItem('phh_local_posts', JSON.stringify(store));
        } catch (e) {}
      });
    } catch (e) {}
  }

  function save() {
    if (st.busy || (!vd && !st.fallback)) return;
    if (!token()) { setStatus('还没有配置 GitHub Token,<a href="/admin/">去管理员页</a>填一次。', 'err'); return; }
    var body = getBody().replace(/[\s\n]+$/, '');
    var title = titleIn.value.trim() || '未命名';
    var tags = collectTags();
    var wantPrivate = tags.indexOf('隐私') >= 0;
    st.busy = true;
    setStatus('文章上传中…' + spin(), 'busy');
    if (st.mode === 'new') {
      var date = dateIn.value || todayStr();
      var file = date + '-' + slugify(title) + '.md';
      var fmNew = buildNewFM(title, tags);
      var prepNew;
      if (wantPrivate) {
        prepNew = (window.PrivateCrypto && window.PrivateCrypto.encryptWithSession)
          ? window.PrivateCrypto.encryptWithSession(body).then(function (cipher) {
              return { fm: fmNew + '\nprivate_cipher: ' + cipher, body: '' };
            })
          : Promise.reject(new Error('PrivateCrypto 未加载：先在 /admin/ 登录一次管理员'));
      } else {
        prepNew = Promise.resolve({ fm: fmNew, body: body });
      }
      prepNew.then(function (r0) {
        var content = '---\n' + r0.fm + '\n---' + (r0.body ? '\n\n' + r0.body : '') + '\n';
        return apiPutText('_posts/' + file, content, null, 'add: ' + file).then(function (d) {
          return { d: d, fm: r0.fm };
        });
      }).then(function (res) {
        var d = res.d;
        st = { mode: 'edit', file: file, sha: d.content && d.content.sha, fm: res.fm, url: fileUrl(file), busy: false, private: wantPrivate };
        dateIn.disabled = true;
        nameEl.textContent = (wantPrivate ? '🔒 ' : '') + file;
        clearDirty();
        lastOp = { kind: 'add', path: '_posts/' + file, newSha: d.content && d.content.sha };
        cacheLocalPreview(file, fileUrl(file), body, title);
        var el = setStatus('已添加 ✅ <b>' + esc(file) + '</b>' + (wantPrivate ? ' · 已加密为隐私文章' : '') + ' · 本机已缓存,文章页立即显示;Pages 30–60 秒后全网生效', 'ok');
        addUndoBtn(el);
      }).catch(function (e) { st.busy = false; setStatus('添加失败:' + errMsg(e), 'err'); });
    } else {
      apiGet('_posts/' + st.file).then(function (d) {
        var prev = decodeURIComponent(escape(atob(d.content)));
        var fm = fmSetTags(fmSet(st.fm, 'title', '"' + title.replace(/"/g, '\\"') + '"'), tags);
        var prep;
        if (wantPrivate) {
          prep = (window.PrivateCrypto && window.PrivateCrypto.encryptWithSession)
            ? window.PrivateCrypto.encryptWithSession(body).then(function (cipher) {
                return { fm: fmSet(fm, 'private_cipher', cipher), body: '' };
              })
            : Promise.reject(new Error('PrivateCrypto 未加载：先在 /admin/ 登录一次管理员'));
        } else if (st.private) {
          /* 去掉了「隐私」标签：解密回明文并移除密文字段 */
          prep = Promise.resolve({ fm: fmDel(fm, 'private_cipher'), body: body });
        } else {
          prep = Promise.resolve({ fm: fm, body: body });
        }
        return prep.then(function (r0) {
          var content = '---\n' + r0.fm + '\n---' + (r0.body ? '\n\n' + r0.body : '') + '\n';
          return apiPutText('_posts/' + st.file, content, st.sha, 'update: ' + st.file).then(function (d2) {
            return { prev: prev, d2: d2, fm: r0.fm };
          });
        });
      }).then(function (r) {
        st.sha = r.d2.content && r.d2.content.sha;
        st.fm = r.fm;
        st.private = wantPrivate;
        st.busy = false;
        clearDirty();
        nameEl.textContent = (wantPrivate ? '🔒 ' : '') + st.file;
        lastOp = { kind: 'edit', path: '_posts/' + st.file, prevContent: r.prev, newSha: st.sha };
        cacheLocalPreview(st.file, st.url, body, title);
        var el = setStatus('已修改 ✅ <b>' + esc(st.file) + '</b>' + (wantPrivate ? ' · 已加密为隐私文章' : '') + ' · 本机已缓存,文章页立即显示;Pages 30–60 秒后全网生效', 'ok');
        addUndoBtn(el);
      }).catch(function (e) { st.busy = false; setStatus('修改失败:' + errMsg(e), 'err'); });
    }
  }
  function del() {
    if (st.busy) return;
    if (st.mode !== 'edit' || !st.file) { location.href = '/'; return; }
    if (!window.confirm('确定删除「' + st.file + '」?文章会从博客移除(可撤销)。')) return;
    setStatus('删除中…' + spin(), 'busy');
    var prev = null, prevSha = null;
    apiGet('_posts/' + st.file).then(function (d) {
      prev = decodeURIComponent(escape(atob(d.content)));
      prevSha = d.sha;
      return apiDel('_posts/' + st.file, d.sha, 'delete: ' + st.file);
    }).then(function () {
      st.busy = false;
      lastOp = { kind: 'del', path: '_posts/' + st.file, prevContent: prev, prevSha: prevSha };
      var el = setStatus('已删除 ✅ <b>' + esc(st.file) + '</b> · Pages 约 30–60 秒后生效', 'ok');
      addUndoBtn(el);
    }).catch(function (e) { st.busy = false; setStatus('删除失败:' + errMsg(e), 'err'); });
  }
  function doUndo() {
    if (!lastOp || undoBusy) return;
    undoBusy = true;
    var op = lastOp;
    lastOp = null;
    setStatus('撤销中…' + spin(), 'busy');
    var p;
    if (op.kind === 'add') p = apiDel(op.path, op.newSha, 'undo add: ' + op.path);
    else if (op.kind === 'edit') p = apiPutText(op.path, op.prevContent, op.newSha, 'undo edit: ' + op.path);
    else p = apiPutText(op.path, op.prevContent, null, 'undo delete: ' + op.path);
    p.then(function () {
      undoBusy = false;
      setStatus('已撤销 ✅ ' + (op.kind === 'add' ? '新文章已删除' : op.kind === 'edit' ? '已恢复原内容' : '文章已恢复') + ' · Pages 约 30–60 秒后生效', 'ok');
      if (op.kind === 'add') { setTimeout(function () { location.href = '/'; }, 1200); }
      else if (op.kind === 'del') {
        st.mode = 'edit';
        nameEl.textContent = op.path.replace('_posts/', '');
        setStatus('已撤销 ✅ 文章已恢复', 'ok');
      }
    }).catch(function (e) {
      undoBusy = false;
      setStatus('撤销失败:' + esc(e.message), 'err');
    });
  }

  /* ---------------- 事件 ---------------- */
  $('pe-save').addEventListener('click', save);
  $('pe-del').addEventListener('click', del);
  $('pe-preview').addEventListener('click', function () {
    if (st.url) window.open(st.url, '_blank');
    else setStatus('新文章保存后才有预览地址', '');
  });
  $('pe-back').addEventListener('click', function (e) {
    e.preventDefault();
    location.href = st.url || '/';
  });
  titleIn.addEventListener('input', markDirty);
  tagsIn.addEventListener('input', markDirty);
  /* Vditor 的 input 回调在部分版本/场景下不触发,容器事件委托兜底,保证「未保存」标记可靠 */
  $('pe-editor').addEventListener('input', markDirty);
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      save();
    }
  });
  window.addEventListener('beforeunload', function (e) {
    if (dirty) { e.preventDefault(); e.returnValue = ''; }
  });

  load();
})();
