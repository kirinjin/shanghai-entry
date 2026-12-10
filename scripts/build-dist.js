/* ============================================================
   发布构建  —  scripts/build-dist.js
   只把「对外该看到的东西」复制到 dist/：
     8 个英文页面 + zh-hans/ + assets/ + data/ + robots.txt
   排除 src/（中文主稿）、i18n/（词典）、scripts/（工具），
   避免搜索引擎索引到源稿造成重复内容。
   用法：node scripts/build-dist.js
   ============================================================ */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const PAGES = [
  'index.html', 'channels.html', 'industry.html', 'parks.html',
  'news.html', 'departments.html', 'roadmap.html', 'contact.html',
  // Meta 应用注册要求填隐私政策网址，这页只做英文：主体是对外英文站
  'privacy.html'
];
/* 语言目录：只复制真实产出过页面（index.html 存在）的目录
   社媒图卡与素材页不在这儿：它们是派生产物，由 social-export.js
   在 dist 重建之后直接写进 dist/social/，这样仓库里不用存二进制 */
const LANG_DIRS = ['zh-hans', 'zh-hant', 'ja', 'ko', 'es', 'pt', 'de'];
const DIRS = ['assets', 'data'].concat(
  LANG_DIRS.filter(d => fs.existsSync(path.join(ROOT, d, 'index.html')))
);

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });

let files = 0;
for (const p of PAGES) {
  const src = path.join(ROOT, p);
  if (!fs.existsSync(src)) { console.warn('missing page:', p); continue; }
  fs.copyFileSync(src, path.join(DIST, p));
  files++;
}
for (const d of DIRS) {
  const src = path.join(ROOT, d);
  if (!fs.existsSync(src)) { console.warn('missing dir:', d); continue; }
  fs.cpSync(src, path.join(DIST, d), { recursive: true });
  files += fs.readdirSync(src).length;
}

fs.writeFileSync(path.join(DIST, 'robots.txt'),
  'User-agent: *\nAllow: /\n\n# 待域名确定后启用 Sitemap\n');

/* ---------- 静态资源版本号 ----------
   data/news.js、assets/*.js|css 的缓存头较长（边缘/浏览器可存 4h~7d），
   内容一更新，老访客会继续用旧文件——这正是「数据已更新但页面没变」的原因。
   这里按内容算哈希，把 ?v=xxx 写进每张页面的本地引用：
   内容变 → 地址变 → 立刻拿到新文件；内容没变 → 地址不变 → 继续吃缓存。 */
const crypto = require('crypto');
function listFiles(dir, exts) {
  let out = [];
  if (!fs.existsSync(dir)) return out;
  for (const n of fs.readdirSync(dir)) {
    const p = path.join(dir, n);
    const st = fs.statSync(p);
    if (st.isDirectory()) out = out.concat(listFiles(p, exts));
    else if (exts.some(e => n.endsWith(e))) out.push(p);
  }
  return out;
}
const hash = crypto.createHash('md5');
listFiles(path.join(DIST, 'assets'), ['.css', '.js'])
  .concat(listFiles(path.join(DIST, 'data'), ['.js']))
  .sort()
  .forEach(p => { hash.update(path.relative(DIST, p)); hash.update(fs.readFileSync(p)); });
const VERSION = hash.digest('hex').slice(0, 10);

let stamped = 0;
/* 站内链接一律写成干净 URL：/industry 而不是 industry.html。
   原因有两个——canonical 指向的是不带 .html 的地址，站内再链 .html
   会让每次点击都多一次 301，白白消耗抓取预算和链接权重。 */
function cleanLinks(html, langDir) {
  const prefix = langDir ? `/${langDir}/` : '/';
  return html.replace(/(\bhref=")([^"]*?)\.html((?:[?#][^"]*)?)"/g, (m, attr, p, tail) => {
    if (/^(https?:)?\/\//.test(p)) return m;
    const abs = p.startsWith('/');
    const name = (abs ? p.slice(1) : p).replace(/^\.\//, '');
    const base = abs ? '/' : prefix;
    return name === 'index'
      ? `${attr}${base}${tail}"`
      : `${attr}${base}${name}${tail}"`;
  });
}

for (const f of listFiles(DIST, ['.html'])) {
  const rel = path.relative(DIST, f).replace(/\\/g, '/');
  const langDir = path.dirname(rel) === '.' ? '' : path.dirname(rel);
  let after = cleanLinks(fs.readFileSync(f, 'utf8'), langDir);
  after = after.replace(
    /((?:\.\.\/)?(?:assets|data)\/[A-Za-z0-9._\-\/]+\.(?:css|js))(?=["'])/g,
    (m) => m + '?v=' + VERSION
  );
  fs.writeFileSync(f, after);
  stamped++;
}

console.log('dist ready:', DIST, '|', files, 'files copied');
console.log('asset version:', VERSION, '| stamped', stamped, 'pages');

// 自检：dist 里不该出现 src / i18n / scripts
const leaked = fs.readdirSync(DIST).filter(n => ['src', 'i18n', 'scripts'].includes(n));
if (leaked.length) console.warn('!! 泄漏目录:', leaked);
