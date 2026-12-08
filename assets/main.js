(function () {
  'use strict';

  /* mobile nav */
  var burger = document.getElementById('burger');
  var nav = document.getElementById('nav');
  if (burger && nav) {
    burger.addEventListener('click', function () {
      nav.classList.toggle('is-open');
    });
    nav.addEventListener('click', function (e) {
      if (e.target.tagName === 'A') nav.classList.remove('is-open');
    });
  }

  /* ---------- 站点主体信息与独立性声明（data/site.js） ---------- */
  var SITE = window.SH_SITE || {};

  var LANG = window.I18N_CURRENT || 'zh-hans';

  function pick(v) {
    if (v && typeof v === 'object') return v[LANG] || v.en || v['zh-hans'] || '';
    return v;
  }

  var ADV = SITE.advisor || {};
  Array.prototype.forEach.call(document.querySelectorAll('[data-site]'), function (el) {
    var k = el.getAttribute('data-site');
    var v = pick(ADV[k]);
    if (v === undefined || v === null || v === '') return;
    if (k === 'email' && el.tagName === 'A') el.setAttribute('href', 'mailto:' + v);
    if (k === 'phone' && el.tagName === 'A') el.setAttribute('href', 'tel:' + String(v).replace(/\s/g, ''));
    if (k === 'whatsapp' && el.tagName === 'A') {
      el.setAttribute('href', 'https://wa.me/' + String(v).replace(/\D/g, ''));
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'noopener');
    }
    if (k === 'bookUrl' && el.tagName === 'A') el.setAttribute('href', v);
    el.textContent = v;
  });

  var IND = SITE.independence;
  var footer = document.querySelector('.site-footer .wrap');
  var fbottom = document.querySelector('.footer-bottom');
  if (IND && fbottom && fbottom.parentNode && !document.querySelector('.footer-indep')) {
    var label = LANG === 'zh-hans' || LANG === 'zh-hant' ? '独立性声明' : 'Independence';
    var body = pick(IND);
    var p = document.createElement('p');
    p.className = 'footer-indep';
    p.innerHTML = '<b>' + label + '</b>　' + body;
    fbottom.parentNode.insertBefore(p, fbottom);
  }

  /* ---------- 悬浮联系按钮 ---------- */
  var fab = document.getElementById('cFab');
  var fabBtn = document.getElementById('cFabBtn');
  if (fab && fabBtn) {
    var setFab = function (open) {
      fab.classList.toggle('is-open', open);
      fabBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    fabBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      setFab(!fab.classList.contains('is-open'));
    });
    document.addEventListener('click', function (e) {
      if (!fab.contains(e.target)) setFab(false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') setFab(false);
    });
  }

  /* ---------- 邮件订阅 ---------- */
  var subForms = Array.prototype.slice.call(document.querySelectorAll('.sub-form'));
  subForms.forEach(function (form) {
    var input = form.querySelector('.sub-input');
    var btn = form.querySelector('.sub-btn');
    var host = form.parentNode;
    var msgs = Array.prototype.slice.call(host.querySelectorAll('.sub-msg'));
    var show = function (state) {
      msgs.forEach(function (m) {
        m.classList.toggle('is-on', m.getAttribute('data-state') === state);
      });
    };
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var email = (input.value || '').trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { show('err'); input.focus(); return; }
      btn.disabled = true;
      fetch('/api/subscribe', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: email })
      })
        .then(function (r) {
          return r.json().catch(function () { return {}; }).then(function (j) {
            return { ok: r.ok && j.ok !== false, status: r.status };
          });
        })
        .then(function (res) {
          if (res.ok) { show('ok'); form.reset(); }
          else if (res.status === 400) show('err');
          else show('fail');
        })
        .catch(function () { show('fail'); })
        .then(function () { btn.disabled = false; });
    });
  });

  /* park filter */
  var grid = document.getElementById('parkGrid');
  if (!grid) return;

  var cards = Array.prototype.slice.call(grid.querySelectorAll('.park-card'));
  var buttons = Array.prototype.slice.call(document.querySelectorAll('.filter-btn'));
  var countEl = document.getElementById('parkCount');
  var emptyEl = document.getElementById('parkEmpty');
  var state = { ind: 'all', area: 'all' };

  function matches(card, group, value) {
    if (value === 'all') return true;
    var raw = card.getAttribute(group === 'ind' ? 'data-ind' : 'data-area') || '';
    return raw.split(',').indexOf(value) !== -1;
  }

  function apply() {
    var shown = 0;
    cards.forEach(function (card) {
      var ok = matches(card, 'ind', state.ind) && matches(card, 'area', state.area);
      card.classList.toggle('is-hidden', !ok);
      if (ok) shown++;
    });
    if (countEl) countEl.textContent = shown;
    if (emptyEl) emptyEl.classList.toggle('is-on', shown === 0);
  }

  buttons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var group = btn.getAttribute('data-group');
      var value = btn.getAttribute('data-value');
      state[group] = value;
      buttons.forEach(function (b) {
        if (b.getAttribute('data-group') === group) b.classList.remove('is-on');
      });
      btn.classList.add('is-on');
      apply();
    });
  });

  /* deep link: ?ind=ic&area=pudong */
  try {
    var params = new URLSearchParams(window.location.search);
    ['ind', 'area'].forEach(function (group) {
      var value = params.get(group);
      if (!value) return;
      state[group] = value;
      buttons.forEach(function (b) {
        if (b.getAttribute('data-group') !== group) return;
        b.classList.toggle('is-on', b.getAttribute('data-value') === value);
      });
    });
  } catch (err) { /* ignore */ }

  apply();
})();
