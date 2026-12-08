#!/usr/bin/env node
/* ============================================================
   多语言构建脚本  —  scripts/i18n.js
   ------------------------------------------------------------
   源站语言：中文（根目录 *.html）
   产物：根目录 = English（主语言）
        zh-hans/ zh-hant/ ja/ ko/ es/ pt/ de/ = 各语言静态站

   用法：
     node scripts/i18n.js scan          扫描可译字符串 → i18n/_source.json
     node scripts/i18n.js status        查看各语言完成度
     node scripts/i18n.js build         构建全部已有词典的语言
     node scripts/i18n.js build en      只构建某一种
     node scripts/i18n.js check         检查词典缺漏
   ============================================================ */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const I18N_DIR = path.join(ROOT, 'i18n');
const SRC_DIR = path.join(ROOT, 'src');

const PAGES = ['index', 'channels', 'industry', 'parks', 'news', 'departments', 'roadmap', 'contact'];

const LANGS = {
  en: { dir: '', tag: 'en', name: 'English' },
  'zh-hans': { dir: 'zh-hans', tag: 'zh-CN', name: '简体中文' },
  'zh-hant': { dir: 'zh-hant', tag: 'zh-TW', name: '繁體中文' },
  ja: { dir: 'ja', tag: 'ja', name: '日本語' },
  ko: { dir: 'ko', tag: 'ko', name: '한국어' },
  es: { dir: 'es', tag: 'es', name: 'Español' },
  pt: { dir: 'pt', tag: 'pt', name: 'Português' },
  de: { dir: 'de', tag: 'de', name: 'Deutsch' }
};

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta',
  'param', 'source', 'track', 'wbr', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon',
  'stop', 'use', 'ellipse', 'text', 'tspan', 'defs']);

const BLOCK = new Set(['html', 'head', 'body', 'a', 'title', 'address', 'article', 'aside', 'blockquote', 'div', 'dl', 'dd', 'dt',
  'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'header', 'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'tbody', 'td',
  'tfoot', 'th', 'thead', 'tr', 'ul', 'button']);

const SKIP = new Set(['script', 'style', 'svg']);

const ATTRS = ['title', 'alt', 'placeholder', 'aria-label', 'content'];
const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/;

/* ---------- 分词 ---------- */
function tokenize(html) {
  const re = /<!--[\s\S]*?-->|<\/?[a-zA-Z][^>]*>/g;
  const tokens = [];
  let last = 0, m;
  while ((m = re.exec(html))) {
    if (m.index > last) tokens.push({ t: 'text', raw: html.slice(last, m.index) });
    const s = m[0];
    if (s.startsWith('<!--')) {
      tokens.push({ t: 'comment', raw: s });
    } else {
      const closing = s.startsWith('</');
      const name = (s.match(/^<\/?([a-zA-Z0-9:-]+)/) || [, ''])[1].toLowerCase();
      const selfClose = /\/>$/.test(s) || VOID.has(name);
      tokens.push({ t: 'tag', raw: s, name, closing, selfClose });
    }
    last = m.index + s.length;
  }
  if (last < html.length) tokens.push({ t: 'text', raw: html.slice(last) });
  return tokens;
}

/* ---------- 建树 ---------- */
function buildTree(tokens) {
  const root = { name: '#root', children: [], start: -1, end: tokens.length };
  const stack = [root];
  const parentOf = [];
  tokens.forEach((tk, i) => {
    parentOf[i] = stack[stack.length - 1];
    if (tk.t !== 'tag') return;
    if (tk.closing) {
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k].name === tk.name) {
          stack[k].end = i;
          stack.length = k;
          break;
        }
      }
    } else if (!tk.selfClose) {
      const el = { name: tk.name, children: [], start: i, end: -1, parent: stack[stack.length - 1] };
      stack[stack.length - 1].children.push(el);
      stack.push(el);
    }
    parentOf[i] = stack[stack.length - 1];
  });
  root.parentOf = parentOf;
  return root;
}

function norm(s) {
  return s.replace(/\r/g, '').replace(/\n\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

/* ---------- 收集可译项 ---------- */
function collectRecords(tokens) {
  const root = buildTree(tokens);
  const recs = [];

  // 属性
  tokens.forEach((tk, i) => {
    if (tk.t !== 'tag' || tk.closing) return;
    ATTRS.forEach((a) => {
      const re = new RegExp('\\s' + a + '="([^"]*)"');
      const m = tk.raw.match(re);
      if (!m) return;
      const v = m[1].trim();
      if (!v || !CJK.test(v)) return;
      recs.push({ kind: 'attr', token: i, attr: a, key: v, dkey: norm(v) });
    });
  });

  const parentOf = root.parentOf;
  function textRange(el) {
    const out = [];
    for (let i = el.start + 1; i < el.end; i++) {
      const tk = tokens[i];
      if (tk.t === 'text' && tk.raw.trim() && parentOf[i] === el) out.push(i);
    }
    return out;
  }

  function walk(el) {
    if (SKIP.has(el.name)) return;
    const kids = el.children.filter((c) => !SKIP.has(c.name));
    const texts = textRange(el);

    if (kids.length === 0) {
      // 叶子：每个文本片段单独成键
      texts.forEach((i) => {
        const v = tokens[i].raw.trim();
        if (v && CJK.test(v)) recs.push({ kind: 'text', token: i, key: v, dkey: norm(v) });
      });
      return;
    }

    const hasBlock = kids.some((c) => BLOCK.has(c.name));
    if (!hasBlock) {
      // 只有行内标签（em/strong/a/span/br…）→ 整体 innerHTML 作为一个富文本键
      const inner = tokens.slice(el.start + 1, el.end).map((t) => t.raw).join('');
      const trimmed = inner.trim();
      if (trimmed && CJK.test(trimmed)) {
        recs.push({ kind: 'rich', el, key: trimmed, dkey: norm(trimmed) });
      }
      return;
    }

    // 含块级子元素：递归；同时把该元素自身的直接文本也收下
    texts.forEach((i) => {
      const v = tokens[i].raw.trim();
      if (v && CJK.test(v)) recs.push({ kind: 'text', token: i, key: v, dkey: norm(v), loose: true });
    });
    kids.forEach(walk);
  }

  root.children.forEach(walk);
  return { recs, root };
}

/* ---------- 扫描 ---------- */
function scan() {
  const all = {};
  const perPage = {};
  PAGES.forEach((p) => {
    const file = path.join(SRC_DIR, p + '.html');
    const html = fs.readFileSync(file, 'utf8');
    const tokens = tokenize(html);
    const { recs } = collectRecords(tokens);
    const keys = new Set();
    recs.forEach((r) => {
      const k = r.dkey;
      keys.add(k);
      if (!all[k]) all[k] = { kind: r.kind, count: 0, pages: [] };
      all[k].count += 1;
      if (!all[k].pages.includes(p)) all[k].pages.push(p);
    });
    perPage[p] = keys.size;
    console.log('  ' + p.padEnd(12) + keys.size + ' 键');
  });
  fs.mkdirSync(I18N_DIR, { recursive: true });
  fs.writeFileSync(path.join(I18N_DIR, '_keys.json'), JSON.stringify(all, null, 2), 'utf8');
  const byPage = {};
  PAGES.forEach((p) => { byPage[p] = []; });
  Object.keys(all).forEach((k) => all[k].pages.forEach((p) => byPage[p].push(k)));
  fs.writeFileSync(path.join(I18N_DIR, '_keys.by-page.json'), JSON.stringify(byPage, null, 2), 'utf8');
  const total = Object.keys(all).length;
  console.log('\n去重后共 ' + total + ' 个待译字符串 → i18n/_keys.json');
  const chars = Object.keys(all).reduce((n, k) => n + k.length, 0);
  console.log('合计 ' + chars + ' 字符');
}

/* ---------- 读取词典 ---------- */
function loadDict(lang) {
  const merged = {};
  let found = false;
  const dir = path.join(I18N_DIR, lang);
  if (fs.existsSync(dir)) {
    fs.readdirSync(dir).filter((f) => f.endsWith('.json')).forEach((f) => {
      Object.assign(merged, JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
      found = true;
    });
  }
  const single = path.join(I18N_DIR, lang + '.json');
  if (fs.existsSync(single)) { Object.assign(merged, JSON.parse(fs.readFileSync(single, 'utf8'))); found = true; }
  return found ? merged : null;
}

/* ---------- 构建 ---------- */
function buildPage(page, dict, lang) {
  const html = fs.readFileSync(path.join(SRC_DIR, page + '.html'), 'utf8');
  const tokens = tokenize(html);
  const { recs } = collectRecords(tokens);

  let hit = 0;

  // 富文本：整段 innerHTML 替换
  recs.filter((r) => r.kind === 'rich').forEach((r) => {
    const v = dict[r.dkey];
    if (v === undefined) return;
    const from = r.el.start + 1, to = r.el.end;
    // 保留首尾空白形态
    const first = tokens[from];
    const lead = first && first.t === 'text' ? (first.raw.match(/^\s*/) || [''])[0] : '';
    const lastTok = tokens[to - 1];
    const tail = lastTok && lastTok.t === 'text' ? (lastTok.raw.match(/\s*$/) || [''])[0] : '';
    tokens[from].raw = lead + v + tail;
    tokens[from].t = 'text';
    for (let i = from + 1; i < to; i++) tokens[i].raw = '';
    hit++;
  });

  // 纯文本
  recs.filter((r) => r.kind === 'text').forEach((r) => {
    let v = dict[r.dkey];
    if (v === undefined) return;
    const tk = tokens[r.token];
    tk.raw = tk.raw.replace(r.key, v);
    hit++;
  });

  // 属性
  recs.filter((r) => r.kind === 'attr').forEach((r) => {
    let v = dict[r.dkey];
    if (v === undefined) return;
    const tk = tokens[r.token];
    tk.raw = tk.raw.replace(new RegExp('(\\s' + r.attr + '=")' + escapeRe(r.key) + '(")'),
      (m0, a, b) => a + v.replace(/"/g, '&quot;') + b);
    hit++;
  });

  let out = tokens.map((t) => t.raw).join('');
  return { html: out, hit, total: recs.length };
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function build(langFilter) {
  const langs = Object.keys(LANGS).filter((l) => !langFilter || l === langFilter);
  const available = Object.keys(LANGS).filter((l) => l === 'zh-hans' || !!loadDict(l));
  global.__AVAIL = available;
  langs.forEach((lang) => {
    const dict = lang === 'zh-hans'
      ? {} // 简体中文即源文件本身，直接用中文键值（下文处理）
      : loadDict(lang);
    if (lang !== 'zh-hans' && !dict) {
      console.log('跳过 ' + lang + '：词典 i18n/' + lang + '.json 不存在');
      return;
    }
    // 动态数据（新闻）多语言覆盖
    const newsSrc = path.join(I18N_DIR, 'news', lang + '.json');
    if (fs.existsSync(newsSrc)) {
      const body = fs.readFileSync(newsSrc, 'utf8');
      fs.writeFileSync(path.join(ROOT, 'data', 'news.' + lang + '.js'),
        '/* 由 scripts/i18n.js 生成，请勿直接编辑；源文件 i18n/news/' + lang + '.json */\nwindow.SH_NEWS_I18N = ' + body + ';\n', 'utf8');
    }

    const meta = LANGS[lang];
    const outDir = meta.dir ? path.join(ROOT, meta.dir) : ROOT;
    if (meta.dir) fs.mkdirSync(outDir, { recursive: true });

    let miss = 0, used = 0;
    PAGES.forEach((page) => {
      let html;
      if (lang === 'zh-hans') {
        html = fs.readFileSync(path.join(SRC_DIR, page + '.html'), 'utf8');
      } else {
        const r = buildPage(page, dict, lang);
        html = r.html;
        used += r.hit;
      }
      html = postProcess(html, lang, meta);
      fs.writeFileSync(path.join(outDir, page + '.html'), html, 'utf8');
    });

    // 缺漏统计
    if (lang !== 'zh-hans') {
      const keys = JSON.parse(fs.readFileSync(path.join(I18N_DIR, '_keys.json'), 'utf8'));
      const missing = Object.keys(keys).filter((k) => dict[k] === undefined);
      miss = missing.length;
      if (missing.length) {
        fs.writeFileSync(path.join(I18N_DIR, '_missing.' + lang + '.json'),
          JSON.stringify(missing, null, 2), 'utf8');
      }
    }
    console.log('构建 ' + lang.padEnd(8) + ' → ' + (meta.dir || '(root)').padEnd(9) +
      ' 替换 ' + used + ' 处' + (miss ? '，缺 ' + miss + ' 条（见 i18n/_missing.' + lang + '.json）' : '，无缺漏'));
  });
}

function postProcess(html, lang, meta) {
  html = html.replace(/<html lang="[^"]*"/, '<html lang="' + meta.tag + '"');

  if (meta.dir) {
    html = html.replace(/(href|src)="assets\//g, '$1="../assets/');
    html = html.replace(/(href|src)="data\//g, '$1="../data/');
  }

  const prefix = meta.dir ? '../' : '';

  // 注入动态数据覆盖
  const newsFile = path.join(ROOT, 'data', 'news.' + lang + '.js');
  if (fs.existsSync(newsFile)) {
    html = html.replace(/<script src="((?:\.\.\/)?)data\/news\.js"><\/script>/,
      (m, pre) => m + '\n<script src="' + pre + 'data/news.' + lang + '.js"></script>');
  }

  // 注入语言切换脚本（在 main.js 之后）
  const config = '<script>window.I18N_CURRENT="' + lang + '";window.I18N_HOME="' + prefix + '";' +
    'window.I18N_AVAILABLE=' + JSON.stringify(global.__AVAIL || ['en']) + ';</script>\n';
  html = html.replace(/<head>/, '<head>\n' + config);
  const inject = '<script src="' + prefix + 'assets/i18n.js"></script>\n';
    '<script src="' + prefix + 'assets/i18n.js"></script>\n';
  html = html.replace('</body>', inject + '</body>');
  return html;
}

/* ---------- 状态 ---------- */
function status() {
  const keys = JSON.parse(fs.readFileSync(path.join(I18N_DIR, '_keys.json'), 'utf8'));
  const total = Object.keys(keys).length;
  console.log('可选语言（共 ' + total + ' 个字符串）\n');
  Object.keys(LANGS).forEach((l) => {
    const d = loadDict(l);
    if (l === 'zh-hans') { console.log('  ' + l.padEnd(9) + '（源语言）'); return; }
    if (!d) { console.log('  ' + l.padEnd(9) + '未开始'); return; }
    const n = Object.keys(keys).filter((k) => d[k] !== undefined).length;
    const pct = ((n / total) * 100).toFixed(0);
    console.log('  ' + l.padEnd(9) + n + '/' + total + '  ' + pct + '%');
  });
}

const cmd = process.argv[2] || 'status';
const arg = process.argv[3];
if (cmd === 'scan') scan();
else if (cmd === 'build') build(arg);
else if (cmd === 'status') status();
else console.log('用法: node scripts/i18n.js [scan|build [lang]|status]');
