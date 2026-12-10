/* ============================================================
   SEO 自检  —  scripts/seo-audit.js
   在构建完成后跑一遍 dist/，检查容易出错又很难靠肉眼发现的问题：
     · 站内死链（含 /news/ 这种目录形式）
     · 缺 title / description，或标题重复、过长
     · 缺 canonical、hreflang 指向不存在的语言版本
     · sitemap 里的地址是否都能打开
   用法：node scripts/seo-audit.js [--verbose]
   ============================================================ */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const VERBOSE = process.argv.includes('--verbose');

function walk(dir, out = []) {
  for (const n of fs.readdirSync(dir)) {
    const p = path.join(dir, n);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (n.endsWith('.html')) out.push(p);
  }
  return out;
}

/* 把站内 URL 映射到 dist 里的实际文件，规则与 Cloudflare Pages 一致 */
function resolveUrl(u) {
  const clean = u.split('#')[0].split('?')[0];
  if (clean === '/' || clean === '') return path.join(DIST, 'index.html');
  const rel = clean.replace(/^\//, '');
  const candidates = [
    path.join(DIST, rel),
    path.join(DIST, rel + '.html'),
    path.join(DIST, rel, 'index.html')
  ];
  return candidates.find(p => fs.existsSync(p) && fs.statSync(p).isFile()) || null;
}

const files = walk(DIST);
const issues = { dead: [], noTitle: [], noDesc: [], dupTitle: [], noCanonical: [], longTitle: [], badHreflang: [] };
const titleMap = new Map();
const seenUrls = new Set();
let noindexSkipped = 0;

for (const f of files) {
  const html = fs.readFileSync(f, 'utf8');
  const rel = '/' + path.relative(DIST, f).replace(/\\/g, '/');

  /* noindex 页（社媒素材页这类）本来就不给搜索引擎看，
     不该按「有没有 description / canonical」来要求它 */
  if (/<meta\s+name=["']robots["']\s+content=["'][^"']*noindex/i.test(html)) {
    noindexSkipped++;
    continue;
  }

  const title = (html.match(/<title>([\s\S]*?)<\/title>/) || [, ''])[1].trim();
  const desc = (html.match(/<meta\s+name="description"\s+content="([^"]*)"/) || [, ''])[1].trim();
  const canonical = (html.match(/rel="canonical"\s+href="([^"]*)"/) || [, ''])[1].trim();

  if (!title) issues.noTitle.push(rel);
  else {
    if (title.length > 75) issues.longTitle.push(`${rel} (${title.length})`);
    const key = title.toLowerCase();
    if (titleMap.has(key)) issues.dupTitle.push(`${rel} == ${titleMap.get(key)}`);
    else titleMap.set(key, rel);
  }
  if (!desc) issues.noDesc.push(rel);
  if (!canonical) issues.noCanonical.push(rel);

  /* hreflang 指向的语言版本是否真的存在 */
  for (const m of html.matchAll(/hreflang="([a-zA-Z-]+)"\s+href="(https:\/\/[^"]+)"/g)) {
    if (m[1] === 'x-default') continue;
    const abs = m[2].replace('https://shanghaientry.com', '');
    if (!resolveUrl(abs)) issues.badHreflang.push(`${rel} → ${m[1]} ${abs}`);
  }

  /* 站内链接 */
  for (const m of html.matchAll(/\bhref="(\/[^"]*)"/g)) {
    const u = m[1];
    if (u.startsWith('//')) continue;
    if (seenUrls.has(u)) continue;
    seenUrls.add(u);
    if (!resolveUrl(u)) issues.dead.push(`${rel} → ${u}`);
  }
}

/* sitemap 里的地址是否可解析 */
const smPath = path.join(DIST, 'sitemap.xml');
let sitemapUrls = 0, sitemapBad = [];
if (fs.existsSync(smPath)) {
  const xml = fs.readFileSync(smPath, 'utf8');
  for (const m of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    sitemapUrls++;
    const u = m[1].replace('https://shanghaientry.com', '');
    if (!resolveUrl(u)) sitemapBad.push(u);
  }
}

const line = (label, arr, limit = 8) => {
  if (!arr.length) return `  ✓ ${label}`;
  const shown = arr.slice(0, limit).map(x => '      · ' + x).join('\n');
  return `  ✗ ${label}（${arr.length}）\n${shown}${arr.length > limit ? `\n      · …另有 ${arr.length - limit} 项` : ''}`;
};

console.log(`\nSEO 自检 · ${files.length - noindexSkipped} 个页面${noindexSkipped ? `（另有 ${noindexSkipped} 个 noindex 页已跳过）` : ''} · sitemap ${sitemapUrls} 条\n`);
console.log(line('无死链', issues.dead));
console.log(line('标题完整', issues.noTitle));
console.log(line('标题不超长（≤75）', issues.longTitle));
console.log(line('标题唯一', issues.dupTitle));
console.log(line('描述完整', issues.noDesc));
console.log(line('canonical 完整', issues.noCanonical));
console.log(line('hreflang 指向有效', issues.badHreflang));
console.log(line('sitemap 地址可解析', sitemapBad));

const total = Object.values(issues).reduce((a, b) => a + b.length, 0) + sitemapBad.length;
console.log(`\n${total === 0 ? '全部通过' : `共 ${total} 处待修`}\n`);
process.exit(total === 0 ? 0 : 1);
