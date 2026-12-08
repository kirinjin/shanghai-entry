/* ============================================================
   SEO 层  —  scripts/seo.js
   在 dist/ 构建完成后执行，给每个页面注入：
     canonical / hreflang / Open Graph / Twitter Card / JSON-LD
   并生成 sitemap.xml、robots.txt、_headers（Cloudflare Pages 用）

   域名或品牌变更时只改下面的 SITE 常量，然后：
     node scripts/build-dist.js && node scripts/seo.js
   ============================================================ */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

const SITE = {
  origin: 'https://shanghaientry.com',
  domain: 'shanghaientry.com',
  brand: 'Shanghai Entry',
  ogImage: '/assets/og-cover.png',
  languages: []   // 运行时按 dist/ 实际存在的语言目录填充（见 detectLanguages）
};

/* 语言目录 → BCP 47 / OG locale / <html lang> */
const LANG_META = {
  '': { code: 'en', locale: 'en_US', htmlLang: 'en', knows: 'en' },
  'zh-hans': { code: 'zh-Hans', locale: 'zh_CN', htmlLang: 'zh-Hans', knows: 'zh-Hans' },
  'zh-hant': { code: 'zh-Hant', locale: 'zh_TW', htmlLang: 'zh-Hant', knows: 'zh-Hant' },
  ja: { code: 'ja', locale: 'ja_JP', htmlLang: 'ja', knows: 'ja' },
  ko: { code: 'ko', locale: 'ko_KR', htmlLang: 'ko', knows: 'ko' },
  es: { code: 'es', locale: 'es_ES', htmlLang: 'es', knows: 'es' },
  pt: { code: 'pt', locale: 'pt_BR', htmlLang: 'pt', knows: 'pt' },
  de: { code: 'de', locale: 'de_DE', htmlLang: 'de', knows: 'de' }
};

/* 只把真正产出过页面的语言写进 hreflang / sitemap，避免指向 404 */
function detectLanguages() {
  return Object.keys(LANG_META)
    .filter(dir => fs.existsSync(path.join(DIST, dir, 'index.html')))
    .map(dir => ({ dir: dir ? dir + '/' : '', ...LANG_META[dir] }));
}

const PAGES = [
  { file: 'index.html', home: true },
  { file: 'channels.html' },
  { file: 'industry.html' },
  { file: 'parks.html' },
  { file: 'news.html' },
  { file: 'departments.html' },
  { file: 'roadmap.html' },
  { file: 'contact.html' }
];

/* 联系方式统一来自 data/site.js，避免两处漂移 */
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'data', 'site.js'), 'utf8'), sandbox);
const ADVISOR = (sandbox.window.SH_SITE || {}).advisor || {};

/* 规范化 URL 一律使用无扩展名的干净路径：
   Cloudflare Pages / Netlify 均会把 /x.html 301 到 /x，canonical 必须指向最终地址 */
const slugOf = file => file.replace(/\.html$/, '');
const urlOf = (langDir, page) =>
  page.home
    ? `${SITE.origin}/${langDir}`
    : `${SITE.origin}/${langDir}${slugOf(page.file)}`;

const esc = s => String(s)
  .replace(/&/g, '&amp;').replace(/"/g, '&quot;')
  .replace(/</g, '&lt;').replace(/>/g, '&gt;');

function extract(html) {
  const title = (html.match(/<title>([\s\S]*?)<\/title>/) || [, ''])[1].trim();
  const desc = (html.match(/<meta\s+name="description"\s+content="([^"]*)"/) || [, ''])[1].trim();
  return { title, desc };
}

const START = '<!-- seo:start -->';
const END = '<!-- seo:end -->';

SITE.languages = detectLanguages();
console.log('languages:', SITE.languages.map(l => l.code).join(', '));

let injected = 0;
for (const lang of SITE.languages) {
  for (const page of PAGES) {
    const file = path.join(DIST, lang.dir, page.file);
    if (!fs.existsSync(file)) { console.warn('missing:', file); continue; }

    let html = fs.readFileSync(file, 'utf8');
    html = html.replace(new RegExp(`${START}[\\s\\S]*?${END}\\n?`, 'g'), '');

    /* 页面 lang 与 hreflang 统一为 BCP 47 写法 */
    html = html.replace(/<html lang="[^"]*"/, `<html lang="${lang.htmlLang}"`);

    const { title, desc } = extract(html);
    const url = urlOf(lang.dir, page);

    const alts = SITE.languages.map(l =>
      `  <link rel="alternate" hreflang="${l.code}" href="${urlOf(l.dir, page)}">`
    ).join('\n');

    const block = `${START}
<link rel="canonical" href="${url}">
${alts}
  <link rel="alternate" hreflang="x-default" href="${urlOf('', page)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(SITE.brand)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE.origin}${SITE.ogImage}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:locale" content="${lang.locale}">
${SITE.languages.filter(l => l.code !== lang.code)
    .map(l => `<meta property="og:locale:alternate" content="${l.locale}">`).join('\n')}
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${SITE.origin}${SITE.ogImage}">
${lang.code === 'en' && page.home ? `<script type="application/ld+json">${JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'ProfessionalService',
      name: SITE.brand,
      url: SITE.origin + '/',
      image: SITE.origin + SITE.ogImage,
      email: ADVISOR.email,
      telephone: String(ADVISOR.phone || '').replace(/\s/g, ''),
      description: 'Independent advisory team helping foreign investors enter Shanghai: promotion channels, industrial parks and premises, government liaison and company setup.',
      areaServed: { '@type': 'City', name: 'Shanghai' },
      knowsLanguage: SITE.languages.map(l => l.knows),
      serviceType: [
        'Foreign direct investment advisory',
        'Company setup and registration support',
        'Industrial site selection'
      ]
    })}</script>` : ''}
${END}
`;

    if (!html.includes('</head>')) { console.warn('no </head>:', file); continue; }
    html = html.replace('</head>', block + '</head>');
    fs.writeFileSync(file, html);
    injected++;
  }
}

/* ---------- sitemap.xml ---------- */
const today = new Date().toISOString().slice(0, 10);
const entries = PAGES.map(page => {
  const links = SITE.languages.map(l =>
    `    <xhtml:link rel="alternate" hreflang="${l.code}" href="${urlOf(l.dir, page)}"/>`
  ).concat(`    <xhtml:link rel="alternate" hreflang="x-default" href="${urlOf('', page)}"/>`).join('\n');
  return SITE.languages.map(l => `  <url>
    <loc>${urlOf(l.dir, page)}</loc>
    <lastmod>${today}</lastmod>
${links}
  </url>`).join('\n');
}).join('\n');

fs.writeFileSync(path.join(DIST, 'sitemap.xml'),
`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml">
${entries}
</urlset>
`);

/* ---------- robots.txt ---------- */
fs.writeFileSync(path.join(DIST, 'robots.txt'),
`User-agent: *
Allow: /

Sitemap: ${SITE.origin}/sitemap.xml
`);

/* ---------- _headers（Cloudflare Pages / Netlify 均支持） ---------- */
fs.writeFileSync(path.join(DIST, '_headers'),
`/assets/*
  Cache-Control: public, max-age=604800
  X-Content-Type-Options: nosniff

/data/*
  Cache-Control: public, max-age=0, must-revalidate

/*.html
  Cache-Control: public, max-age=0, must-revalidate

/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  X-Frame-Options: SAMEORIGIN
`);

/* ---------- _redirects：旧 .html 地址 301 到干净 URL ---------- */
const redirects = [];
for (const lang of SITE.languages) {
  for (const page of PAGES) {
    const from = `/${lang.dir}${page.file}`;
    const to = page.home ? `/${lang.dir}` : `/${lang.dir}${slugOf(page.file)}`;
    redirects.push(`${from}  ${to}  301`);
  }
}
fs.writeFileSync(path.join(DIST, '_redirects'), redirects.join('\n') + '\n');

console.log(`seo done: ${injected} pages injected · sitemap.xml · robots.txt · _headers · _redirects`);
