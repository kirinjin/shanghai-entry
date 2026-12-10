/* ============================================================
   语言切换器  —  assets/i18n.js
   由 scripts/i18n.js 在构建时注入：
     window.I18N_CURRENT   当前语言代码
     window.I18N_HOME      回站点根的前缀（根目录为 ''，子目录为 '../'）
     window.I18N_AVAILABLE 已构建的语言代码数组
   ============================================================ */
(function () {
  var LABELS = {
    en: 'English',
    'zh-hans': '简体中文',
    'zh-hant': '繁體中文',
    ja: '日本語',
    ko: '한국어',
    es: 'Español',
    pt: 'Português',
    de: 'Deutsch'
  };
  var SHORT = {
    en: 'EN', 'zh-hans': '简', 'zh-hant': '繁', ja: 'JA', ko: 'KO',
    es: 'ES', pt: 'PT', de: 'DE'
  };

  var cur = window.I18N_CURRENT || 'en';
  var home = window.I18N_HOME || '';
  var avail = window.I18N_AVAILABLE || ['en'];

  /* 语言前缀只出现在路径最前面一层，剥掉它就是「与语言无关的地址」。
     不能按最后一个路径段拼——详情页是目录形式（/parks/<slug>/），
     取末段会拿到空串，切语言就会掉回首页。 */
  var DIRS = ['zh-hans', 'zh-hant', 'ja', 'ko', 'es', 'pt', 'de'];

  function barePath(p) {
    for (var i = 0; i < DIRS.length; i++) {
      var d = '/' + DIRS[i];
      if (p === d || p === d + '/') return '/';
      if (p.indexOf(d + '/') === 0) return p.slice(d.length);
    }
    return p || '/';
  }

  var rest = barePath(location.pathname) + (location.search || '') + (location.hash || '');

  function href(lang) {
    if (lang === 'en') return rest;
    return '/' + lang + (rest.charAt(0) === '/' ? rest : '/' + rest);
  }

  var host = document.querySelector('.header-inner');
  if (!host) return;

  var wrap = document.createElement('div');
  wrap.className = 'lang-switch';

  var btn = document.createElement('button');
  btn.className = 'lang-btn';
  btn.type = 'button';
  btn.setAttribute('aria-haspopup', 'true');
  btn.setAttribute('aria-expanded', 'false');
  btn.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">' +
    '<circle cx="10" cy="10" r="7.6" fill="none" stroke="currentColor" stroke-width="1.2"/>' +
    '<ellipse cx="10" cy="10" rx="3.4" ry="7.6" fill="none" stroke="currentColor" stroke-width="1.2"/>' +
    '<path d="M2.6 7.4h14.8M2.6 12.6h14.8" stroke="currentColor" stroke-width="1.2"/></svg>' +
    '<span>' + (SHORT[cur] || cur.toUpperCase()) + '</span>';

  var menu = document.createElement('div');
  menu.className = 'lang-menu';
  avail.forEach(function (l) {
    var a = document.createElement('a');
    a.href = href(l);
    a.textContent = LABELS[l] || l;
    a.setAttribute('hreflang', l);
    if (l === cur) {
      a.className = 'is-on';
      a.setAttribute('aria-current', 'true');
    }
    menu.appendChild(a);
  });

  wrap.appendChild(btn);
  wrap.appendChild(menu);

  var burger = host.querySelector('.burger');
  host.insertBefore(wrap, burger || null);

  btn.addEventListener('click', function (e) {
    e.stopPropagation();
    var open = wrap.classList.toggle('is-open');
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  document.addEventListener('click', function () {
    wrap.classList.remove('is-open');
    btn.setAttribute('aria-expanded', 'false');
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      wrap.classList.remove('is-open');
      btn.setAttribute('aria-expanded', 'false');
    }
  });
})();
