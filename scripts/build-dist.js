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
  'news.html', 'departments.html', 'roadmap.html', 'contact.html'
];
/* 语言目录：只复制真实产出过页面（index.html 存在）的目录 */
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

console.log('dist ready:', DIST, '|', files, 'files copied');

// 自检：dist 里不该出现 src / i18n / scripts
const leaked = fs.readdirSync(DIST).filter(n => ['src', 'i18n', 'scripts'].includes(n));
if (leaked.length) console.warn('!! 泄漏目录:', leaked);
