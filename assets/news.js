/* ============================================================
   投资上海 · 投资动态渲染
   数据源：data/news.js（window.SH_NEWS）
   目标：news.html 的完整信息流、index.html 的最新三条
   ============================================================ */
(function () {
  'use strict';

  var DATA = window.SH_NEWS || { updated: '', items: [] };
  var items = (DATA.items || []).slice();

  var IND = {
    ic: '集成电路', bio: '生物医药', ai: '人工智能',
    energy: '新能源与绿色低碳', mfg: '高端装备与智能制造',
    digital: '数字经济', service: '专业服务', mixed: '综合'
  };
  var AREA = {
    pudong: '浦东新区', minhang: '闵行区', baoshan: '宝山区',
    lingang: '临港新片区', hongqiao: '虹桥国际中央商务区',
    hongkou: '虹口区', songjiang: '松江区', jinshan: '金山区',
    fengxian: '奉贤区', citywide: '全市'
  };
  var TYPE_CLASS = {
    '签约': 'sign', '认定': 'sign', '落地': 'sign',
    '开工': 'build', '拿地': 'build', '启动': 'build', '数据': 'build',
    '投产': 'run', '启用': 'run', '开园': 'run', '运营': 'run',
    '政策': 'policy', '预告': 'forecast'
  };

  /* ---------- 多语言覆盖（data/news.<lang>.js） ---------- */
  var L10N = window.SH_NEWS_I18N;
  if (L10N) {
    if (L10N.ind) Object.keys(L10N.ind).forEach(function (k) { IND[k] = L10N.ind[k]; });
    if (L10N.area) Object.keys(L10N.area).forEach(function (k) { AREA[k] = L10N.area[k]; });
    if (L10N.items) {
      items = items.map(function (it) {
        var o = L10N.items[it.id];
        if (!o) return it;
        var copy = {};
        Object.keys(it).forEach(function (k) { copy[k] = it[k]; });
        Object.keys(o).forEach(function (k) { if (k !== 'type') copy[k] = o[k]; });
        if (o.type) copy.typeLabel = o.type;
        return copy;
      });
    }
  }

  var SRC = (L10N && L10N.sources) || null;
  var ISSUE = (L10N && L10N.issue) || 'No. $1';
  function srcTxt(v) {
    if (!SRC || !v) return v;
    var parts = String(v).split(' · ');
    var out = SRC[parts[0]] || parts[0];
    if (parts[1]) out += ' · ' + parts[1].replace(/^第\s*(\d+)\s*期$/, ISSUE);
    return out;
  }

  var LANG = String(window.I18N_CURRENT || document.documentElement.lang || 'zh');
  var CJK = LANG.indexOf('zh') === 0;
  var KO = LANG.indexOf('ko') === 0;
  var HANT = LANG.indexOf('zh-hant') === 0 || LANG.indexOf('zh-Hant') === 0;
  var JA = LANG.indexOf('ja') === 0;
  var L = HANT
    ? { place: '地點', scale: '規模', source: '來源', n: ' 條', foreign: '外資' }
    : CJK
      ? { place: '地点', scale: '规模', source: '来源', n: ' 条', foreign: '外资' }
      : KO
        ? { place: '위치', scale: '규모', source: '출처', n: '건', foreign: '외자' }
        : JA
          ? { place: '場所', scale: '規模', source: '出典', n: '件', foreign: '外資' }
          : { place: 'Location', scale: 'Scale', source: 'Source', n: '', foreign: 'Foreign' };
  if (L10N && L10N.labels) Object.keys(L10N.labels).forEach(function (k) { L[k] = L10N.labels[k]; });
  var NW = L.nw || (LANG.indexOf('zh') === 0 ? '新'
    : LANG.indexOf('ja') === 0 ? '新着'
      : LANG.indexOf('ko') === 0 ? '신규'
        : LANG.indexOf('de') === 0 ? 'NEU'
          : LANG.indexOf('es') === 0 ? 'NUEVO'
            : LANG.indexOf('pt') === 0 ? 'NOVO' : 'NEW');
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function key(d) { return d.length === 7 ? d + '-01' : d; }
  function today() { return DATA.updated || key(items[0] && items[0].date || ''); }
  function parse(d) { return new Date(key(d) + 'T00:00:00'); }
  function daysAgo(d) {
    var t = parse(today());
    return Math.round((t - parse(d)) / 86400000);
  }
  function fmtDate(d) {
    if (d.length === 7) {
      return { big: KO ? parseInt(d.slice(5, 7), 10) + '월'
        : (CJK ? parseInt(d.slice(5, 7), 10) + '月' : MONTHS[parseInt(d.slice(5, 7), 10) - 1]), small: d.slice(0, 4) };
    }
    return { big: d.slice(5, 7) + '.' + d.slice(8, 10), small: d.slice(0, 4) };
  }
  function fullDate(d) {
    return d.length === 7
      ? d.slice(0, 4) + '.' + d.slice(5, 7)
      : d.slice(0, 4) + '.' + d.slice(5, 7) + '.' + d.slice(8, 10);
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  /* ---------- 首页：最新三条 ---------- */
  var home = document.getElementById('homeNews');
  if (home) {
    var top = items.filter(function (it) { return it.type !== '预告'; })
      .sort(function (a, b) { return parse(b.date) - parse(a.date); })
      .slice(0, 3);
    home.innerHTML = top.map(function (it) {
      return '<article class="hn-card">' +
        '<div class="hn-date">' + esc(fullDate(it.date)) + '　·　' + esc(AREA[it.area] || '') + '</div>' +
        '<h4>' + esc(it.title) + '</h4>' +
        '<p>' + esc(String(it.summary).slice(0, 76)) + '…</p>' +
        '<div class="hn-foot"><span>' + esc(it.typeLabel || it.type) + '　' + esc(it.amount || '') + '</span><span>' + esc(IND[it.ind] || '') + '</span></div>' +
        '</article>';
    }).join('');
  }

  /* ---------- 动态页 ---------- */
  var feed = document.getElementById('newsFeed');
  if (!feed) return;

  /* 排序：日期倒序，预告类沉底 */
  items.sort(function (a, b) {
    var af = a.type === '预告' ? 1 : 0, bf = b.type === '预告' ? 1 : 0;
    if (af !== bf) return af - bf;
    return parse(b.date) - parse(a.date);
  });

  /* 按日期分组 */
  var groups = [], map = {};
  items.forEach(function (it) {
    var k = it.date;
    if (!map[k]) { map[k] = { date: k, list: [] }; groups.push(map[k]); }
    map[k].list.push(it);
  });

  var html = groups.map(function (g) {
    var f = fmtDate(g.date);
    var cards = g.list.map(function (it) {
      var ago = daysAgo(it.date);
      var fresh = ago >= 0 && ago <= 7 && it.type !== '预告';
      return '<article class="news-card' + (fresh ? ' is-fresh' : '') + '"' +
        ' data-ind="' + esc(it.ind) + '" data-area="' + esc(it.area) + '" data-type="' + esc(it.type) + '">' +
        '<div class="news-head">' +
        '<span class="ntag ntag--' + (TYPE_CLASS[it.type] || 'build') + '">' + esc(it.typeLabel || it.type) + '</span>' +
        (it.foreign ? '<span class="ntag ntag--foreign">' + esc(L.foreign) + '</span>' : '') +
        (fresh ? '<span class="ntag ntag--new">' + esc(NW) + '</span>' : '') +
        '<span class="nind">' + esc(IND[it.ind] || '') + '</span>' +
        '</div>' +
        '<h4>' + esc(it.title) + '</h4>' +
        '<p>' + esc(it.summary) + '</p>' +
        '<div class="news-meta">' +
        '<span><b>' + L.place + '</b>' + esc(it.place || AREA[it.area] || '') + '</span>' +
        (it.amount ? '<span><b>' + L.scale + '</b>' + esc(it.amount) + '</span>' : '') +
        '<span><b>' + L.source + '</b>' + esc(srcTxt(it.source) || '') + '</span>' +
        '</div>' +
        '</article>';
    }).join('');
    return '<section class="news-group">' +
      '<div class="news-date"><b>' + esc(f.big) + '</b><span>' + esc(f.small) + '</span><i>' + g.list.length + esc(L.n) + '</i></div>' +
      '<div class="news-items">' + cards + '</div>' +
      '</section>';
  }).join('');

  feed.innerHTML = html;

  /* 顶部统计 */
  var setTxt = function (id, v) { var el = document.getElementById(id); if (el) el.textContent = v; };
  var areas = {};
  var foreignCount = 0, recent = 0;
  items.forEach(function (it) {
    areas[it.area] = 1;
    if (it.foreign) foreignCount++;
    var a = daysAgo(it.date);
    if (a >= 0 && a <= 30) recent++;
  });
  var t = today();
  setTxt('statUpdated', KO
    ? t.slice(0, 4) + '년 ' + parseInt(t.slice(5, 7), 10) + '월 ' + parseInt(t.slice(8, 10) || 1, 10) + '일'
    : CJK
    ? t.slice(0, 4) + ' 年 ' + parseInt(t.slice(5, 7), 10) + ' 月 ' + parseInt(t.slice(8, 10) || 1, 10) + ' 日'
    : parseInt(t.slice(8, 10) || 1, 10) + ' ' + MONTHS[parseInt(t.slice(5, 7), 10) - 1] + ' ' + t.slice(0, 4));
  setTxt('statTotal', items.length);
  setTxt('statRecent', recent);
  setTxt('statArea', Object.keys(areas).length);
  setTxt('statForeign', foreignCount);
  setTxt('statTotalSide', items.length);

  /* 筛选 */
  var state = { ind: 'all', area: 'all' };
  var cards = Array.prototype.slice.call(feed.querySelectorAll('.news-card'));
  var btns = Array.prototype.slice.call(document.querySelectorAll('.filter-btn[data-group]'));
  var countEl = document.getElementById('newsCount');
  var emptyEl = document.getElementById('newsEmpty');
  var groupsEls = Array.prototype.slice.call(feed.querySelectorAll('.news-group'));

  function apply() {
    var shown = 0;
    cards.forEach(function (c) {
      var ok = (state.ind === 'all' || c.getAttribute('data-ind') === state.ind) &&
               (state.area === 'all' || c.getAttribute('data-area') === state.area);
      c.classList.toggle('is-hidden', !ok);
      if (ok) shown++;
    });
    /* 隐藏空分组并同步条数 */
    groupsEls.forEach(function (g) {
      var visible = g.querySelectorAll('.news-items > .news-card:not(.is-hidden)').length;
      g.style.display = visible ? '' : 'none';
      var badge = g.querySelector('.news-date i');
      if (badge && visible) badge.textContent = visible + L.n;
    });
    if (countEl) countEl.textContent = shown;
    if (emptyEl) emptyEl.classList.toggle('is-on', shown === 0);
  }

  btns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var group = btn.getAttribute('data-group');
      state[group] = btn.getAttribute('data-value');
      btns.forEach(function (b) {
        if (b.getAttribute('data-group') === group) b.classList.toggle('is-on', b === btn);
      });
      apply();
    });
  });

  /* 深链 ?ind=bio&area=minhang */
  try {
    var q = new URLSearchParams(window.location.search);
    ['ind', 'area'].forEach(function (g) {
      var v = q.get(g);
      if (!v) return;
      state[g] = v;
      btns.forEach(function (b) {
        if (b.getAttribute('data-group') === g) b.classList.toggle('is-on', b.getAttribute('data-value') === v);
      });
    });
  } catch (e) { /* ignore */ }

  apply();
})();
