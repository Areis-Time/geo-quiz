(function () {
  'use strict';

  var DATA = window.__GEO_DATA__ || { questions: [], meta: {} };
  var questions = DATA.questions || [];
  var $ = function (id) { return document.getElementById(id); };

  var searchInput = $('searchInput');
  var clearBtn = $('clearBtn');
  var resultsEl = $('results');
  var emptyEl = $('empty');
  var emptyTitle = $('emptyTitle');
  var emptyHint = $('emptyHint');
  var suggestionsEl = $('suggestions');
  var resultInfo = $('resultInfo');
  var categoryChips = $('categoryChips');
  var sourceSelect = $('sourceSelect');
  var detail = $('detail');
  var detailBody = $('detailBody');
  var detailSource = $('detailSource');
  var detailLabel = $('detailLabel');
  var detailBack = $('detailBack');
  var lightbox = $('lightbox');
  var lightboxImg = $('lightboxImg');
  var lightboxClose = $('lightboxClose');

  var state = {
    category: 'all',
    source: '',
    query: '',
    results: [],
    visibleCount: 0,
    mode: 'idle',
    elapsed: 0,
    detailId: null
  };

  var SOURCE_ORDER = [
    '2026整理', '2026补充',
    '全国第五届', '全国第六届', '全国第七届', '全国第八届', '全国第九届',
    '全国第十届', '全国第十一届',
    '历年真题第一套', '历年真题第二套', '历年真题第三套', '历年真题第四套'
  ];
  var sourceOrderMap = {};
  SOURCE_ORDER.forEach(function (s, i) { sourceOrderMap[s] = i; });

  var PUNCT_RE = /[\s\u3000，。；：、,.!?！？（）()“”"'\u2018\u2019《》〈〉【】\[\]—\-_/\\·:：;]/g;

  function normalize(s) {
    return String(s || '').toLowerCase().replace(PUNCT_RE, '');
  }

  function bigrams(s) {
    s = String(s || '');
    if (s.length < 2) return s ? [s] : [];
    var out = [];
    var seen = {};
    for (var i = 0; i < s.length - 1; i++) {
      var b = s.slice(i, i + 2);
      if (!seen[b]) { seen[b] = 1; out.push(b); }
    }
    return out;
  }

  function countOccurrences(haystack, needle) {
    if (!needle) return 0;
    var count = 0;
    var pos = 0;
    while ((pos = haystack.indexOf(needle, pos)) !== -1) {
      count++;
      pos += needle.length;
    }
    return count;
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escapeRegExp(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function highlightText(text, rawTerms) {
    var html = escapeHtml(text);
    if (!rawTerms || !rawTerms.length) return html;
    var parts = rawTerms
      .filter(function (t) { return t && t.length; })
      .map(function (t) { return escapeRegExp(escapeHtml(t)); })
      .sort(function (a, b) { return b.length - a.length; });
    if (!parts.length) return html;
    try {
      var re = new RegExp('(' + parts.join('|') + ')', 'gi');
      return html.replace(re, '<mark>$1</mark>');
    } catch (e) {
      return html;
    }
  }

  function kindRank(q) {
    if (q.kind === 'main') return 0;
    if (q.kind === 'teacher') return 1;
    return 2;
  }

  // Precompute the normalized text used for search.
  questions.forEach(function (q) {
    q._norm = normalize(q.text);
    q._normAll = normalize(
      (q.text || '') + ' ' + (q.sourceShort || q.source || '') + ' ' + (q.label || '')
    );
  });

  function srcKey(q) {
    return q.sourceShort || q.source || '';
  }

  function availableSources() {
    var seen = {};
    var list = [];
    questions.forEach(function (q) {
      if (state.category !== 'all' && q.category !== state.category) return;
      var s = srcKey(q);
      if (!seen[s]) { seen[s] = 1; list.push(s); }
    });
    list.sort(function (a, b) {
      var ai = sourceOrderMap.hasOwnProperty(a) ? sourceOrderMap[a] : 99;
      var bi = sourceOrderMap.hasOwnProperty(b) ? sourceOrderMap[b] : 99;
      return ai - bi || a.localeCompare(b, 'zh-CN');
    });
    return list;
  }

  function buildSourceOptions() {
    var list = availableSources();
    var current = state.source;
    var html = '<option value="">全部来源</option>';
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      html += '<option value="' + escapeHtml(s) + '"' +
        (s === current ? ' selected' : '') + '>' + escapeHtml(s) + '</option>';
    }
    sourceSelect.innerHTML = html;
    if (current && list.indexOf(current) === -1) state.source = '';
  }

  function matchesFilter(q) {
    if (state.category !== 'all' && q.category !== state.category) return false;
    if (state.source && srcKey(q) !== state.source) return false;
    return true;
  }

  function buildSnippet(q, rawTerms) {
    var text = String(q.text || '').replace(/\n+/g, ' ');
    if (!text) return '';
    var lower = text.toLowerCase();
    var idx = -1;
    for (var i = 0; i < rawTerms.length; i++) {
      var p = lower.indexOf(rawTerms[i].toLowerCase());
      if (p >= 0) { idx = p; break; }
    }
    var start = 0;
    var end = Math.min(text.length, 210);
    if (idx > 0) {
      start = Math.max(0, idx - 48);
      end = Math.min(text.length, start + 220);
    }
    var snippet = text.slice(start, end);
    var prefix = start > 0 ? '… ' : '';
    var suffix = end < text.length ? ' …' : '';
    return prefix + highlightText(snippet, rawTerms) + suffix;
  }

  function hasCalibration(q) {
    return Object.prototype.hasOwnProperty.call(q, 'calibrationStatus');
  }

  function answerBadge(q) {
    if (hasCalibration(q)) {
      if (q.calibrationStatus === 'verified' && q.calibratedAnswer) {
        return '<span class="badge official">校准答案 ' + escapeHtml(q.calibratedAnswer) + '</span>';
      }
      if (q.calibrationStatus === 'untrusted') {
        return '<span class="badge untrusted">来源不可信</span>';
      }
      if (q.calibrationStatus === 'contested') {
        return '<span class="badge conflict">校准存疑</span>';
      }
      return '<span class="badge none">未确认</span>';
    }
    if (q.answer) {
      return '<span class="badge official">参考答案 ' + escapeHtml(q.answer) + '</span>';
    }
    if (q.screenshotConflict) {
      return '<span class="badge conflict">截图选择不一致</span>';
    }
    if (q.screenshotChoice) {
      return '<span class="badge screenshot">截图所选 ' + escapeHtml(q.screenshotChoice) + '</span>';
    }
    return '<span class="badge none">未收录答案</span>';
  }

  function imageFoot(q) {
    var bits = [];
    if (q.images && q.images.length) bits.push('含配图');
    if (q.screens && q.screens.length) bits.push('含原题截图');
    if (q.pageImages && q.pageImages.length) bits.push('含原卷页');
    if (q.incomplete) bits.push('截图不完整');
    if (!bits.length) return '';
    return '<div class="card-foot">' + bits.map(escapeHtml).join(' · ') + '</div>';
  }

  function renderCard(q, terms) {
    var article = document.createElement('article');
    article.className = 'card';
    article.setAttribute('role', 'button');
    article.setAttribute('tabindex', '0');
    article.dataset.id = q.id;
    article.innerHTML =
      '<div class="card-top">' +
        '<span class="source-tag">' + escapeHtml(srcKey(q)) + '</span>' +
        '<span class="qno-tag">' + escapeHtml(q.label || '') + '</span>' +
        answerBadge(q) +
      '</div>' +
      '<div class="snippet">' + buildSnippet(q, terms) + '</div>' +
      imageFoot(q);
    return article;
  }

  function fuzzyScore(q, queryBigrams) {
    if (!queryBigrams.length) return 0;
    var qb = bigrams(q._norm);
    if (!qb.length) return 0;
    var qset = {};
    qb.forEach(function (b) { qset[b] = 1; });
    var hit = 0;
    for (var i = 0; i < queryBigrams.length; i++) {
      if (qset[queryBigrams[i]]) hit++;
    }
    return hit / queryBigrams.length;
  }

  function updateResultInfo(count, shown, mode, elapsed) {
    if (mode === 'idle') {
      resultInfo.innerHTML = '共 <strong>' + questions.length + '</strong> 题 · 输入关键词开始找题';
      return;
    }
    var modeNote = '';
    if (mode === 'partial') modeNote = ' · 部分匹配';
    if (mode === 'fuzzy') modeNote = ' · 近似匹配';
    var limitNote = count > shown ? '（显示前 ' + shown + ' 条）' : '';
    resultInfo.innerHTML =
      '找到 <strong>' + count + '</strong> 题' + limitNote + modeNote +
      ' · 用时 ' + Math.max(1, Math.round(elapsed)) + ' 毫秒';
  }

  function showEmpty(title, hint) {
    emptyTitle.textContent = title;
    emptyHint.textContent = hint;
    emptyEl.hidden = false;
    resultsEl.hidden = true;
  }

  function showResults() {
    emptyEl.hidden = true;
    resultsEl.hidden = false;
  }

  function doSearch() {
    var query = state.query.trim();
    var rawTerms = query.split(/\s+/).filter(function (t) { return t.length > 0; });
    var terms = rawTerms.map(normalize).filter(function (t) { return t.length > 0; });
    clearBtn.hidden = query.length === 0;

    if (!query) {
      state.results = [];
      state.visibleCount = 0;
      state.mode = 'idle';
      resultsEl.innerHTML = '';
      showEmpty('输入关键词开始找题', '可以同时输入多个词，用空格隔开。比如：洋流 寒流');
      updateResultInfo(0, 0, 'idle', 0);
      return;
    }

    var queryNorm = normalize(query);
    if (queryNorm.length < 2) {
      state.results = [];
      state.visibleCount = 0;
      state.mode = 'idle';
      resultsEl.innerHTML = '';
      showEmpty('再输入一个字', '例如“洋流”“三江源”“板块运动”。');
      updateResultInfo(0, 0, 'idle', 0);
      return;
    }

    var t0 = performance.now();
    var allHits = [];
    var anyHits = [];

    for (var qi = 0; qi < questions.length; qi++) {
      var q = questions[qi];
      if (!matchesFilter(q)) continue;

      var matched = 0;
      var score = 0;
      for (var ti = 0; ti < terms.length; ti++) {
        var term = terms[ti];
        var c = countOccurrences(q._normAll, term);
        if (c > 0) {
          matched++;
          score += c * (10 + Math.min(term.length, 12));
        }
      }
      if (!matched) continue;

      var phrase = terms.join('');
      if (phrase.length >= 2 && q._normAll.indexOf(phrase) !== -1) score += 600;
      if (matched === terms.length) score += 250;

      var hit = { q: q, score: score, matched: matched };
      anyHits.push(hit);
      if (matched === terms.length) allHits.push(hit);
    }

    var chosen = allHits.length ? allHits : anyHits;
    var mode = allHits.length ? 'exact' : 'partial';

    if (!chosen.length) {
      var qb = bigrams(terms.join(''));
      if (qb.length >= 2) {
        for (var fi = 0; fi < questions.length; fi++) {
          var fq = questions[fi];
          if (!matchesFilter(fq)) continue;
          var fs = fuzzyScore(fq, qb);
          if (fs >= 0.42) chosen.push({ q: fq, score: fs * 1000, matched: 1 });
        }
        if (chosen.length) mode = 'fuzzy';
      }
    }

    chosen.sort(function (a, b) {
      return b.score - a.score ||
        kindRank(a.q) - kindRank(b.q) ||
        (a.q.number || 0) - (b.q.number || 0);
    });

    state.results = chosen;
    state.mode = mode;
    state.elapsed = performance.now() - t0;

    var SHOW_LIMIT = 80;
    var shown = Math.min(SHOW_LIMIT, chosen.length);
    state.visibleCount = shown;
    updateResultInfo(chosen.length, shown, mode, state.elapsed);

    if (!chosen.length) {
      resultsEl.innerHTML = '';
      showEmpty('没有找到相关题目', '试试减少关键词，或换一个说法。');
      return;
    }

    showResults();
    var frag = document.createDocumentFragment();
    var highlightTerms = mode === 'fuzzy' ? [] : rawTerms;
    for (var i = 0; i < shown; i++) {
      frag.appendChild(renderCard(chosen[i].q, highlightTerms));
    }
    resultsEl.innerHTML = '';
    resultsEl.appendChild(frag);
  }

  var searchTimer = null;
  searchInput.addEventListener('input', function () {
    state.query = searchInput.value;
    clearBtn.hidden = state.query.length === 0;
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(doSearch, 55);
  });
  searchInput.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') {
      if (searchTimer) clearTimeout(searchTimer);
      state.query = searchInput.value;
      doSearch();
    }
  });
  clearBtn.addEventListener('click', function () {
    searchInput.value = '';
    state.query = '';
    clearBtn.hidden = true;
    if (searchTimer) clearTimeout(searchTimer);
    doSearch();
    searchInput.focus();
  });

  categoryChips.addEventListener('click', function (e) {
    var btn = e.target.closest('.chip');
    if (!btn) return;
    var cat = btn.getAttribute('data-category') || 'all';
    state.category = cat;
    Array.prototype.forEach.call(categoryChips.querySelectorAll('.chip'), function (c) {
      c.classList.toggle('active', c === btn);
    });
    buildSourceOptions();
    doSearch();
  });

  sourceSelect.addEventListener('change', function () {
    state.source = sourceSelect.value;
    doSearch();
  });

  suggestionsEl.addEventListener('click', function (e) {
    var btn = e.target.closest('.suggestion');
    if (!btn) return;
    var text = (btn.textContent || '').trim();
    searchInput.value = text;
    state.query = text;
    clearBtn.hidden = text.length === 0;
    doSearch();
    searchInput.focus();
  });

  // Result cards open the detail sheet.
  resultsEl.addEventListener('click', function (e) {
    var card = e.target.closest('.card');
    if (!card) return;
    openDetail(card.dataset.id, true);
  });
  resultsEl.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var card = e.target.closest('.card');
    if (!card) return;
    e.preventDefault();
    openDetail(card.dataset.id, true);
  });

  function originalAnswerHtml(q) {
    var kind = q.originalAnswerKind || 'none';
    var value = q.originalAnswer;
    var label = '原答案';
    if (kind === 'official') label = '原答案（卷末参考答案）';
    else if (kind === 'screenshot') label = '原答案（截图所选，非官方）';
    else if (kind === 'screenshot-conflict') label = '原截图选择';
    else if (kind === 'none') label = '原答案';
    if (value == null || value === '') value = '无';
    var html = '<div class="original-answer">' +
      '<div class="original-label">' + escapeHtml(label) + '</div>' +
      '<div class="original-value">' + escapeHtml(value) + '</div>';
    if (q.calibratedAnswer && q.originalAnswer && q.originalAnswer.length === 1) {
      var same = q.calibratedAnswer === q.originalAnswer;
      html += '<div class="compare-note">' + (same ? '与原答案一致' : '与原答案不同') + '</div>';
    }
    html += '</div>';
    return html;
  }

  function answerBoxHtml(q) {
    if (hasCalibration(q)) {
      var main;
      if (q.calibrationStatus === 'verified' && q.calibratedAnswer) {
        main = '<div class="answer-box official">' +
          '<div class="answer-kicker">校准答案</div>' +
          '<div class="answer-line"><div class="answer-letter">' + escapeHtml(q.calibratedAnswer) + '</div>' +
          '<div>已联网核对。</div></div>' +
          '</div>';
      } else if (q.calibrationStatus === 'untrusted') {
        main = '<div class="answer-box untrusted">' +
          '<div class="answer-kicker">来源不可信 · 仅供参考</div>' +
          '<div class="answer-line"><div class="answer-letter">' + escapeHtml(q.calibratedAnswer || '?') + '</div>' +
          '<div>原题有缺漏或矛盾，按规则临时选定。</div></div>' +
          '<div class="answer-note">这个答案不要当作确定答案，请用完整原题或老师答案核对。</div>' +
          '</div>';
      } else if (q.calibrationStatus === 'contested') {
        main = '<div class="answer-box conflict">' +
          '<div class="answer-kicker">校准答案（存疑）</div>' +
          '<div class="answer-line"><div class="answer-letter">' + escapeHtml(q.calibratedAnswer || '?') + '</div>' +
          '<div>不同来源存在冲突，暂不把某一项定为确定答案。</div></div>' +
          '</div>';
      } else {
        main = '<div class="answer-box none">' +
          '<div class="answer-kicker">未确认</div>' +
          '<div class="answer-line"><div class="answer-letter">—</div>' +
          '<div>没有找到可靠依据。</div></div>' +
          '</div>';
      }
      return main + originalAnswerHtml(q);
    }
    if (q.answer) {
      return '<div class="answer-box official">' +
        '<div class="answer-kicker">参考答案</div>' +
        '<div class="answer-line"><div class="answer-letter">' + escapeHtml(q.answer) + '</div>' +
        '<div>来自原卷参考答案。</div></div>' +
        '<div class="answer-note">这是资料中明确给出的答案。</div>' +
        '</div>';
    }
    if (q.screenshotConflict) {
      var cs = (q.screenshotChoices || []).join(' / ');
      return '<div class="answer-box conflict">' +
        '<div class="answer-kicker">截图选择不一致</div>' +
        '<div class="answer-line"><div class="answer-letter">?</div>' +
        '<div>不同截图中出现了：' + escapeHtml(cs) + '</div></div>' +
        '<div class="answer-note">同一题在不同截图里出现过不同蓝色选项；这些多半是作答痕迹，不能当作标准答案。</div>' +
        '</div>';
    }
    if (q.screenshotChoice) {
      return '<div class="answer-box screenshot">' +
        '<div class="answer-kicker">截图所选（非官方）</div>' +
        '<div class="answer-line"><div class="answer-letter">' + escapeHtml(q.screenshotChoice) + '</div>' +
        '<div>资料截图中蓝色选中的选项。</div></div>' +
        '<div class="answer-note">这不等于标准答案，请结合题目判断。已核对发现，同一题在不同截图中可能选得不一样。</div>' +
        '</div>';
    }
    var visualName = (q.pageImages && q.pageImages.length) ? '原卷页面' : '原题截图';
    return '<div class="answer-box none">' +
      '<div class="answer-kicker">未收录标准答案</div>' +
      '<div class="answer-line"><div class="answer-letter">—</div><div>这份资料中没有找到明确的标准答案。</div></div>' +
      '<div class="answer-note">可以查看下面的' + visualName + '，或向老师确认答案。卷面上的红色/蓝色标记可能是作答痕迹，没有当作官方答案。</div>' +
      '</div>';
  }

  function galleryHtml(title, images, cls) {
    if (!images || !images.length) return '';
    var html = '<section class="gallery-section"><h3 class="gallery-title">' + escapeHtml(title) + '</h3>';
    if (cls === 'page-list') {
      html += '<div class="page-list">';
      images.forEach(function (p) {
        html += '<button class="page-item" type="button" data-img="assets/' + encodeURI(p) + '">' +
          '<img loading="lazy" src="assets/' + encodeURI(p) + '" alt="' + escapeHtml(title) + '"></button>';
      });
      html += '</div>';
    } else {
      html += '<div class="gallery">';
      images.forEach(function (p) {
        html += '<button class="gallery-item" type="button" data-img="assets/' + encodeURI(p) + '">' +
          '<img loading="lazy" src="assets/' + encodeURI(p) + '" alt="' + escapeHtml(title) + '"></button>';
      });
      html += '</div>';
    }
    html += '</section>';
    return html;
  }

  function attachDetailImageClicks() {
    detailBody.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-img]');
      if (!btn) return;
      openImage(btn.getAttribute('data-img'));
    });
  }
  attachDetailImageClicks();

  function openDetail(id, pushHistory) {
    var q = null;
    for (var i = 0; i < questions.length; i++) {
      if (questions[i].id === id) { q = questions[i]; break; }
    }
    if (!q) return;
    if (state.detailId === id && !detail.hidden) {
      // Already viewing this question.
    } else {
      state.detailId = id;
      detailSource.textContent = srcKey(q);
      detailLabel.textContent = (q.label || '') + (q.sourceFile ? ' · ' + q.sourceFile : '');
      var sourceNote = q.sourceFile
        ? '来源文件：' + q.sourceFile
        : '来源：' + (q.source || '');
      if (hasCalibration(q)) {
        if (q.calibrationStatus === 'untrusted') {
          sourceNote += '。本题答案来源不可信，仅供参考。';
        } else {
          sourceNote += '。本页保留原答案，并显示联网校准答案。';
        }
      } else if (q.kind === 'main' || q.kind === 'teacher') {
        sourceNote += '。蓝色选项来自截图作答痕迹，已单独标注。';
      } else if (q.kind === 'pdf') {
        sourceNote += '。原卷上的红色标记可能是作答痕迹，未作为官方答案收录。';
      }
      detailBody.innerHTML =
        answerBoxHtml(q) +
        '<article class="question-paper">' +
          '<div class="label-row"><span class="source-tag">' + escapeHtml(srcKey(q)) + '</span>' +
            '<span class="q-label">' + escapeHtml(q.label || '') + '</span></div>' +
          '<div class="fulltext">' + escapeHtml(q.text || '') + '</div>' +
          (q.incomplete ? '<div class="incomplete-note">这份截图没有完整显示部分选项，下面可以查看原题截图。</div>' : '') +
        '</article>' +
        galleryHtml('题目配图', q.images, 'gallery') +
        galleryHtml('原题截图', q.screens, 'gallery') +
        galleryHtml('原卷页面', q.pageImages, 'page-list') +
        '<div class="source-note">' + escapeHtml(sourceNote) + '</div>';
      detail.scrollTop = 0;
    }
    detail.hidden = false;
    document.body.classList.add('modal-open');
    if (pushHistory) {
      history.pushState({ view: 'detail', id: id }, '', '#q=' + encodeURIComponent(id));
    }
  }

  function hideDetail() {
    detail.hidden = true;
    state.detailId = null;
    document.body.classList.remove('modal-open');
  }

  function closeDetail() {
    if (history.state && history.state.view === 'detail') {
      history.back();
    } else {
      hideDetail();
      if (location.hash.indexOf('#q=') === 0) history.replaceState(null, '', location.pathname + location.search);
    }
  }
  detailBack.addEventListener('click', closeDetail);

  function showImage(src) {
    lightboxImg.src = src;
    lightboxImg.classList.remove('zoomed');
    lightbox.hidden = false;
  }
  function openImage(src) {
    showImage(src);
    history.pushState({ view: 'image', src: src }, '', '#img=' + encodeURIComponent(src));
  }
  function hideImage() {
    lightbox.hidden = true;
    lightboxImg.classList.remove('zoomed');
  }
  function closeImage() {
    if (history.state && history.state.view === 'image') {
      history.back();
    } else {
      hideImage();
    }
  }
  lightboxClose.addEventListener('click', closeImage);
  lightbox.addEventListener('click', function (e) {
    if (e.target === lightbox) closeImage();
  });
  lightboxImg.addEventListener('click', function () {
    lightboxImg.classList.toggle('zoomed');
  });

  window.addEventListener('popstate', function (e) {
    var s = e.state;
    if (s && s.view === 'image') {
      showImage(s.src);
      return;
    }
    hideImage();
    if (s && s.view === 'detail') {
      if (state.detailId !== s.id) openDetail(s.id, false);
      return;
    }
    hideDetail();
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      if (!lightbox.hidden) closeImage();
      else if (!detail.hidden) closeDetail();
    }
  });

  // Initial route: a shared #q=... link opens the question directly.
  function initRouting() {
    var hash = location.hash || '';
    if (hash.indexOf('#q=') === 0) {
      var id = decodeURIComponent(hash.slice(3));
      openDetail(id, false);
      history.replaceState({ view: 'detail', id: id }, '', hash);
    } else if (hash.indexOf('#img=') === 0) {
      // An image deep link is shown after the detail page is opened by its parent.
      history.replaceState(null, '', location.pathname + location.search);
    }
  }

  document.body.classList.remove('modal-open');
  buildSourceOptions();
  initRouting();
  try {
    var initialQuery = new URLSearchParams(location.search).get('q');
    if (initialQuery) {
      searchInput.value = initialQuery;
      state.query = initialQuery;
    }
  } catch (e) {
    // URLSearchParams is supported in all current Android WebViews.
  }
  doSearch();

  // Expose a tiny hook for debugging and future native integration.
  window.__GEO_SEARCH__ = {
    search: function (text) {
      searchInput.value = text;
      state.query = text;
      doSearch();
    },
    getData: function () { return DATA; }
  };

  // PWA: cache the text bank first, then let the user fill the image cache
  // progressively. This avoids a huge Service Worker install on slow networks.
  function setupPWA() {
    var isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    var standalone = window.navigator.standalone === true ||
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
    var hint = $('iosInstallHint');
    if (isIOS && !standalone && hint) {
      var dismissed = false;
      try { dismissed = localStorage.getItem('geoIosHintDismissed') === '1'; } catch (e) {}
      if (!dismissed) hint.hidden = false;
      var close = $('iosHintClose');
      if (close) {
        close.addEventListener('click', function () {
          hint.hidden = true;
          try { localStorage.setItem('geoIosHintDismissed', '1'); } catch (e) {}
        });
      }
    }
    if (!('serviceWorker' in navigator) || !('caches' in window) ||
        !(location.protocol === 'https:' || location.protocol === 'http:')) return;

    var CACHE_NAME = 'geo-quiz-v2.2.0';
    var offlinePill = document.querySelector('.offline-pill');
    var panel = $('offlineCachePanel');
    var cacheText = $('offlineCacheText');
    var cacheBtn = $('cacheImagesBtn');
    var cacheBar = $('cacheProgressBar');
    var cacheTip = $('offlineCacheTip');
    var assets = null;
    var assetsTotal = 0;
    var assetsCached = 0;
    var cachingAll = false;
    var cacheFailed = false;
    var swReady = false;

    function getAssets() {
      if (assets) return Promise.resolve(assets);
      return fetch('./offline-assets.json').then(function (r) {
        if (!r.ok) throw new Error('assets list unavailable');
        return r.json();
      }).then(function (data) {
        assets = data.assets || [];
        assetsTotal = assets.length;
        return assets;
      });
    }

    function updateCacheUI() {
      if (!panel) return;
      panel.hidden = false;
      var complete = assetsTotal > 0 && assetsCached >= assetsTotal;
      if (complete) {
        if (offlinePill) offlinePill.textContent = '离线可用';
        if (cacheText) cacheText.textContent = '文字题库和全部原卷图片已缓存';
        if (cacheBtn) { cacheBtn.hidden = true; cacheBtn.disabled = true; }
        if (cacheBar) cacheBar.style.width = '100%';
        if (cacheTip) cacheTip.textContent = '全部内容已可离线使用。';
        return;
      }
      if (offlinePill) offlinePill.textContent = '文字可离线';
      if (cacheText) cacheText.textContent = '文字题库已可离线；原卷图片已缓存 ' + assetsCached + ' / ' + assetsTotal;
      if (cacheBtn) {
        cacheBtn.hidden = false;
        cacheBtn.disabled = cachingAll;
        cacheBtn.textContent = cachingAll ? '缓存中…' : (assetsCached ? '继续缓存图片' : '缓存全部图片');
      }
      if (cacheBar) cacheBar.style.width = Math.max(2, Math.round(assetsCached / Math.max(1, assetsTotal) * 100)) + '%';
      if (cacheTip) {
        if (cacheFailed) cacheTip.textContent = '部分图片缓存失败，检查网络后可点“继续缓存图片”。';
        else if (cachingAll) cacheTip.textContent = '正在缓存，请保持联网并让页面留在前台。';
        else cacheTip.textContent = '原卷图片约 32MB，建议连 Wi-Fi；也可以不点，打开某张图时会自动缓存。';
      }
    }

    function refreshCache() {
      return getAssets().then(function (list) {
        return caches.open(CACHE_NAME).then(function (cache) {
          return cache.keys();
        }).then(function (keys) {
          var have = {};
          keys.forEach(function (req) { have[new URL(req.url).pathname] = true; });
          assetsCached = 0;
          list.forEach(function (u) {
            if (have[new URL(u, location.href).pathname]) assetsCached++;
          });
          updateCacheUI();
          return assetsCached;
        });
      });
    }

    function startCacheAll() {
      if (cachingAll) return;
      if (navigator.onLine === false) {
        cacheFailed = true;
        updateCacheUI();
        return;
      }
      cachingAll = true;
      cacheFailed = false;
      try { localStorage.setItem('geoWantAllImages', '1'); } catch (e) {}
      updateCacheUI();
      getAssets().then(function (list) {
        return caches.open(CACHE_NAME).then(function (cache) {
          var index = 0;
          var failed = 0;
          var done = 0;
          function next() {
            if (index >= list.length) return Promise.resolve();
            var absolute = new URL(list[index++], location.href).href;
            return cache.match(absolute).then(function (hit) {
              if (hit) return null;
              return fetch(absolute, { cache: 'no-cache' }).then(function (resp) {
                if (!resp || !resp.ok) throw new Error('HTTP ' + (resp ? resp.status : '0'));
                return cache.put(absolute, resp);
              });
            }).catch(function () { failed++; }).then(function () {
              done++;
              if (done % 8 === 0) refreshCache();
            });
          }
          function worker() {
            return next().then(function () { return index < list.length ? worker() : null; });
          }
          return Promise.all([worker(), worker(), worker(), worker()]).then(function () {
            return refreshCache();
          }).then(function () {
            cachingAll = false;
            if (failed) cacheFailed = true;
            if (assetsCached >= assetsTotal) {
              try { localStorage.setItem('geoWantAllImages', '0'); } catch (e) {}
            }
            updateCacheUI();
          });
        });
      }).catch(function () {
        cachingAll = false;
        cacheFailed = true;
        updateCacheUI();
      });
    }

    if (cacheBtn) cacheBtn.addEventListener('click', startCacheAll);
    window.addEventListener('online', function () {
      if (swReady && !cachingAll && navigator.onLine && assetsCached < assetsTotal) {
        var want = false;
        try { want = localStorage.getItem('geoWantAllImages') === '1'; } catch (e) {}
        if (want) startCacheAll();
      }
    });

    var register = function () {
      if (offlinePill) offlinePill.textContent = '缓存中';
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(function (err) {
        if (offlinePill) offlinePill.textContent = '在线';
        console.warn('Service worker registration failed', err);
      });
      navigator.serviceWorker.ready.then(function () {
        swReady = true;
        if (offlinePill) offlinePill.textContent = '文字可离线';
        return refreshCache();
      }).then(function () {
        var want = false;
        try { want = localStorage.getItem('geoWantAllImages') === '1'; } catch (e) {}
        if (want && assetsCached < assetsTotal && navigator.onLine) startCacheAll();
      }).catch(function () {});
    };
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register);
  }
  setupPWA();
})();
