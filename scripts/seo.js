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
  '': { code: 'en', locale: 'en_US', htmlLang: 'en', knows: 'en', home: 'Home' },
  'zh-hans': { code: 'zh-Hans', locale: 'zh_CN', htmlLang: 'zh-Hans', knows: 'zh-Hans', home: '首页' },
  'zh-hant': { code: 'zh-Hant', locale: 'zh_TW', htmlLang: 'zh-Hant', knows: 'zh-Hant', home: '首頁' },
  ja: { code: 'ja', locale: 'ja_JP', htmlLang: 'ja', knows: 'ja', home: 'ホーム' },
  ko: { code: 'ko', locale: 'ko_KR', htmlLang: 'ko', knows: 'ko', home: '홈' },
  es: { code: 'es', locale: 'es_ES', htmlLang: 'es', knows: 'es', home: 'Inicio' },
  pt: { code: 'pt', locale: 'pt_BR', htmlLang: 'pt', knows: 'pt', home: 'Início' },
  de: { code: 'de', locale: 'de_DE', htmlLang: 'de', knows: 'de', home: 'Start' }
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
  { file: 'contact.html' },
  // 隐私政策只有英文版：Meta 应用注册要求一个可访问的隐私页，主体是英文站，
  // 所以不生成 8 语言，也不声明 hreflang（否则会指向不存在的页面）
  { file: 'privacy.html', enOnly: true }
];

/* 标题与描述集中在这里维护。
   原来的标题是「页面名 + 品牌」，属于描述性写法，不命中任何搜索词；
   改成以目标搜索意图开头。放这里而不是改 src/ 与 i18n 词典，是因为
   title 在多语言里要走各自的本地搜索词，不能靠整句翻译。 */
const META = {
  en: {
    'index.html': {
      t: 'Invest in Shanghai: Foreign Investment Guide | Shanghai Entry',
      d: "A foreign investor's guide to Shanghai: promotion channels, the 2+3+6+6 industrial map, parks and premises, government bodies to engage, and the route to opening."
    },
    'channels.html': {
      t: 'Shanghai Investment Promotion Channels | Shanghai Entry',
      d: 'The seven channels Shanghai uses to reach foreign investors: official platforms, government media, flagship events, the overseas network, chambers and site visits.'
    },
    'industry.html': {
      t: 'Shanghai Key Industries: 2+3+6+6 Map | Shanghai Entry',
      d: "Shanghai's 2+3+6+6 industrial system: lead industries and where they cluster, six pillar sectors, future tracks, plus the funds, pilot lines and land that come with them."
    },
    'parks.html': {
      t: 'Shanghai Industrial Parks & Sites Directory | Shanghai Entry',
      d: 'Shanghai industrial parks and sites: state-level zones, 53 specialised parks, offices and bonded areas — filtered by industry and district, with site-selection criteria.'
    },
    'news.html': {
      t: 'Shanghai Investment News & Deal Flow | Shanghai Entry',
      d: 'Shanghai deal flow updated daily: headquarters recognition, signings, land awards, groundbreakings and production starts, filterable by industry and district.'
    },
    'departments.html': {
      t: 'Shanghai Government Bodies for FDI | Shanghai Entry',
      d: 'Which Shanghai government bodies a foreign investor must engage — coordination, registration, operations, planning and local service — with key procedures and contacts.'
    },
    'roadmap.html': {
      t: 'Set Up a Company in Shanghai: 5 Steps | Shanghai Entry',
      d: 'Set up a company in Shanghai in five stages — access check, entity setup, accounts, people and premises, operations — with document checklists and common mistakes.'
    },
    'contact.html': {
      t: 'Shanghai Market Entry Advisory | Shanghai Entry',
      d: 'Shanghai market entry support: district and site comparison, policy review, accompanied government meetings, company setup and bank accounts. Independent advisory.'
    }
  },
  'zh-Hans': {
    'index.html': { t: '投资上海指南｜外资准入、重点产业与产业园区 - Shanghai Entry' },
    'channels.html': { t: '上海招商引资渠道｜外资可用的七类平台 - Shanghai Entry' },
    'industry.html': { t: '上海重点产业｜2+3+6+6 产业体系与空间布局 - Shanghai Entry' },
    'parks.html': { t: '上海产业园区名录｜开发区、特色园区与楼宇 - Shanghai Entry' },
    'news.html': { t: '上海投资动态｜外资项目签约、开工与总部认定 - Shanghai Entry' },
    'departments.html': { t: '上海外资落地对接部门｜准入、登记与属地服务 - Shanghai Entry' },
    'roadmap.html': { t: '在上海注册公司：五步落地流程与材料清单 - Shanghai Entry' },
    'contact.html': { t: '上海落地执行顾问｜选址、注册与对接陪同 - Shanghai Entry' }
  },
  'zh-Hant': {
    'index.html': { t: '投資上海指南｜外資准入、重點產業與產業園區 - Shanghai Entry' },
    'channels.html': { t: '上海招商引資渠道｜外資可用的七類平台 - Shanghai Entry' },
    'industry.html': { t: '上海重點產業｜2+3+6+6 產業體系與空間佈局 - Shanghai Entry' },
    'parks.html': { t: '上海產業園區名錄｜開發區、特色園區與樓宇 - Shanghai Entry' },
    'news.html': { t: '上海投資動態｜外資項目簽約、開工與總部認定 - Shanghai Entry' },
    'departments.html': { t: '上海外資落地對接部門｜准入、登記與屬地服務 - Shanghai Entry' },
    'roadmap.html': { t: '在上海註冊公司：五步落地流程與材料清單 - Shanghai Entry' },
    'contact.html': { t: '上海落地執行顧問｜選址、註冊與對接陪同 - Shanghai Entry' }
  },
  ja: {
    'index.html': { t: '上海進出ガイド｜外資の投資環境・重点産業・産業園区' },
    'channels.html': { t: '上海の投資誘致チャネル｜外資向け7つの窓口' },
    'industry.html': { t: '上海の重点産業｜2+3+6+6 産業体系と配置' },
    'parks.html': { t: '上海の産業園区・工業団地一覧｜開発区と特色園区' },
    'news.html': { t: '上海の投資ニュース｜プロジェクト動向と外資誘致' },
    'departments.html': { t: '上海進出で対応する政府部門｜許認可と登記' },
    'roadmap.html': { t: '上海で会社を設立する5つのステップ｜必要書類' },
    'contact.html': { t: '上海進出の実行支援｜物件選定・設立・同行' }
  },
  ko: {
    'index.html': { t: '상하이 투자 가이드｜외자 진입·핵심 산업·산업단지' },
    'channels.html': { t: '상하이 투자유치 채널｜외국인 투자자를 위한 7개 경로' },
    'industry.html': { t: '상하이 핵심 산업｜2+3+6+6 산업 체계와 입지' },
    'parks.html': { t: '상하이 산업단지·입주 공간 목록｜개발구와 특화 단지' },
    'news.html': { t: '상하이 투자 뉴스｜프로젝트 동향과 외자 유치' },
    'departments.html': { t: '상하이 진출 시 대응할 정부 부서｜인허가·등기' },
    'roadmap.html': { t: '상하이 회사 설립 5단계｜서류 체크리스트' },
    'contact.html': { t: '상하이 진출 실행 지원｜입지·설립·동행' }
  },
  es: {
    'index.html': { t: 'Invertir en Shanghái: guía para inversores extranjeros' },
    'channels.html': { t: 'Canales de promoción de inversión en Shanghái' },
    'industry.html': { t: 'Sectores clave de Shanghái: mapa industrial 2+3+6+6' },
    'parks.html': { t: 'Parques industriales y espacios en Shanghái' },
    'news.html': { t: 'Noticias de inversión en Shanghái: proyectos y flujo de operaciones' },
    'departments.html': { t: 'Organismos públicos para invertir en Shanghái' },
    'roadmap.html': { t: 'Crear una empresa en Shanghái en 5 pasos' },
    'contact.html': { t: 'Asesoría para entrar en el mercado de Shanghái' }
  },
  pt: {
    'index.html': { t: 'Investir em Xangai: guia para investidores estrangeiros' },
    'channels.html': { t: 'Canais de promoção de investimento em Xangai' },
    'industry.html': { t: 'Setores-chave de Xangai: mapa industrial 2+3+6+6' },
    'parks.html': { t: 'Parques industriais e espaços em Xangai' },
    'news.html': { t: 'Notícias de investimento em Xangai: projetos e negócios' },
    'departments.html': { t: 'Órgãos públicos para investir em Xangai' },
    'roadmap.html': { t: 'Abrir uma empresa em Xangai em 5 etapas' },
    'contact.html': { t: 'Consultoria para entrar no mercado de Xangai' }
  },
  de: {
    'index.html': { t: 'In Shanghai investieren: Leitfaden für Auslandsinvestoren' },
    'channels.html': { t: 'Investitionsförderung in Shanghai: die Kanäle' },
    'industry.html': { t: 'Schlüsselbranchen in Shanghai: Industrielandkarte 2+3+6+6' },
    'parks.html': { t: 'Industrieparks und Gewerbeflächen in Shanghai' },
    'news.html': { t: 'Investment-News aus Shanghai: Projekte und Ansiedlungen' },
    'departments.html': { t: 'Behörden für Auslandsinvestitionen in Shanghai' },
    'roadmap.html': { t: 'Unternehmen in Shanghai gründen: 5 Schritte' },
    'contact.html': { t: 'Markteintritt Shanghai: Beratung und Begleitung' }
  }
};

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
    if (page.enOnly && lang.code !== 'en') continue;
    const file = path.join(DIST, lang.dir, page.file);
    if (!fs.existsSync(file)) { console.warn('missing:', file); continue; }

    let html = fs.readFileSync(file, 'utf8');
    html = html.replace(new RegExp(`${START}[\\s\\S]*?${END}\\n?`, 'g'), '');

    /* 页面 lang 与 hreflang 统一为 BCP 47 写法 */
    html = html.replace(/<html lang="[^"]*"/, `<html lang="${lang.htmlLang}"`);

    /* 应用关键词化后的标题与描述，必须在 extract 之前，
       否则 Open Graph 与 Twitter Card 会沿用旧标题 */
    const meta = (META[lang.code] || {})[page.file];
    if (meta) {
      if (meta.t) html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(meta.t)}</title>`);
      if (meta.d) html = html.replace(/(<meta\s+name="description"\s+content=")[^"]*(")/, `$1${esc(meta.d)}$2`);
    }

    const { title, desc } = extract(html);
    const url = urlOf(lang.dir, page);

    const alts = page.enOnly ? '' : SITE.languages.map(l =>
      `  <link rel="alternate" hreflang="${l.code}" href="${urlOf(l.dir, page)}">`
    ).join('\n');

    const block = `${START}
<link rel="canonical" href="${url}">
${alts}
${page.enOnly ? '' : `  <link rel="alternate" hreflang="x-default" href="${urlOf('', page)}">`}
<link rel="icon" type="image/png" sizes="32x32" href="/assets/favicon-32.png">
<link rel="apple-touch-icon" sizes="180x180" href="/assets/apple-touch-icon.png">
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
${page.home ? `<script type="application/ld+json">${JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'ProfessionalService',
      '@id': SITE.origin + '/#organization',
      name: SITE.brand,
      url: SITE.origin + '/',
      image: SITE.origin + SITE.ogImage,
      logo: SITE.origin + '/assets/icon-512.png',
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
    })}</script>` : `<script type="application/ld+json">${JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: lang.home,
          item: `${SITE.origin}/${lang.dir}`
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: title.split('|')[0].split('｜')[0].split(' - ')[0].trim()
        }
      ]
    })}</script>`}
${END}
`;

    if (!html.includes('</head>')) { console.warn('no </head>:', file); continue; }
    html = html.replace('</head>', block + '</head>');
    fs.writeFileSync(file, html);
    injected++;

    /* news / parks 的目录副本（带尾斜杠时命中的文件）沿用同一套 head，
       canonical 指回不带斜杠的列表页，避免两条地址被当成重复内容 */
    if (page.file === 'news.html' || page.file === 'parks.html') {
      const dir = page.file.replace('.html', '');
      const copy = path.join(DIST, lang.dir, dir, 'index.html');
      if (fs.existsSync(copy)) {
        let c = fs.readFileSync(copy, 'utf8');
        c = c.replace(new RegExp(`${START}[\\s\\S]*?${END}\\n?`, 'g'), '');
        if (c.includes('</head>')) {
          fs.writeFileSync(copy, c.replace('</head>', block + '</head>'));
        }
      }
    }
  }
}

/* ---------- sitemap.xml ---------- */
const today = new Date().toISOString().slice(0, 10);

/* 新闻详情页：每条动态在每个语言下都是一个独立可索引的页面。
   lastmod 取文章发布日，而不是构建日——构建日会让所有页面看起来天天更新。 */
function newsEntries() {
  const rows = [];
  for (const lang of SITE.languages) {
    const dir = path.join(DIST, lang.dir, 'news');
    if (!fs.existsSync(dir)) continue;
    for (const id of fs.readdirSync(dir)) {
      const file = path.join(dir, id, 'index.html');
      if (!fs.existsSync(file)) continue;   // 跳过 news/index.html 列表副本
      const html = fs.readFileSync(file, 'utf8');
      const m = html.match(/article:published_time" content="([\d-]+)"/);
      rows.push({ lang, id, lastmod: m ? m[1] : today });
    }
  }
  return rows;
}

const newsLinksOf = id => SITE.languages
  .map(l => `    <xhtml:link rel="alternate" hreflang="${l.code}" href="${SITE.origin}/${l.dir}news/${id}/"/>`)
  .concat(`    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE.origin}/news/${id}/"/>`)
  .join('\n');

const newsXml = newsEntries().map(r => `  <url>
    <loc>${SITE.origin}/${r.lang.dir}news/${r.id}/</loc>
    <lastmod>${r.lastmod}</lastmod>
${newsLinksOf(r.id)}
  </url>`).join('\n');

/* 园区详情页：21 个载体 × 8 语言。
   lastmod 用页面里标注的资料核对月份，而不是构建日——园区资料不会天天变，
   天天报 lastmod 会让搜索引擎降低对这个字段的信任。 */
function parkEntries() {
  const rows = [];
  for (const lang of SITE.languages) {
    const dir = path.join(DIST, lang.dir, 'parks');
    if (!fs.existsSync(dir)) continue;
    for (const slug of fs.readdirSync(dir)) {
      const file = path.join(dir, slug, 'index.html');
      if (!fs.existsSync(file)) continue;      // 跳过 parks/index.html 列表副本
      const html = fs.readFileSync(file, 'utf8');
      const m = html.match(/name="pk:checked" content="([\d-]+)"/);
      const v = m ? m[1] : '';
      rows.push({ lang, slug, lastmod: v.length === 7 ? v + '-01' : (v || today) });
    }
  }
  return rows;
}

const parkLinksOf = slug => SITE.languages
  .map(l => `    <xhtml:link rel="alternate" hreflang="${l.code}" href="${SITE.origin}/${l.dir}parks/${slug}/"/>`)
  .concat(`    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE.origin}/parks/${slug}/"/>`)
  .join('\n');

const parkXml = parkEntries().map(r => `  <url>
    <loc>${SITE.origin}/${r.lang.dir}parks/${r.slug}/</loc>
    <lastmod>${r.lastmod}</lastmod>
${parkLinksOf(r.slug)}
  </url>`).join('\n');

const entries = PAGES.map(page => {
  if (page.enOnly) {
    return `  <url>
    <loc>${urlOf('', page)}</loc>
    <lastmod>${today}</lastmod>
  </url>`;
  }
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
${newsXml}
${parkXml}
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
/* 已下线的条目：同一事件被重复录入时合并成一条。
   保留 301 是为了已发出的邮件和站外链接不会撞上 404。 */
const RETIRED = {
  '2026-12-02-beigene': '2026-11-bio-bgi'
};

const redirects = [];
for (const lang of SITE.languages) {
  for (const page of PAGES) {
    const from = `/${lang.dir}${page.file}`;
    const to = page.home ? `/${lang.dir}` : `/${lang.dir}${slugOf(page.file)}`;
    redirects.push(`${from}  ${to}  301`);
  }
  for (const [from, to] of Object.entries(RETIRED)) {
    redirects.push(`/${lang.dir}news/${from}/  /${lang.dir}news/${to}/  301`);
    redirects.push(`/${lang.dir}news/${from}  /${lang.dir}news/${to}/  301`);
  }
}
fs.writeFileSync(path.join(DIST, '_redirects'), redirects.join('\n') + '\n');

/* ---------- IndexNow 验证文件 ----------
   build-dist.js 每次都会清空 dist/，所以这个 key 文件必须在这里补写，
   否则部署后 https://<域名>/<key>.txt 会 404，IndexNow 推送全部被判无效。
   key 存在 data/indexnow-key.txt（持久化，不随构建变化）。 */
let indexnowKey = '';
try {
  const kf = path.join(ROOT, 'data', 'indexnow-key.txt');
  if (fs.existsSync(kf)) {
    indexnowKey = fs.readFileSync(kf, 'utf8').trim();
    if (/^[A-Za-z0-9-]{8,128}$/.test(indexnowKey)) {
      fs.writeFileSync(path.join(DIST, `${indexnowKey}.txt`), indexnowKey);
    } else {
      indexnowKey = '';
      console.warn('indexnow key 格式不合法，已跳过');
    }
  }
} catch (e) {
  console.warn('IndexNow key 写入失败:', e.message);
}

console.log(
  `seo done: ${injected} pages injected · sitemap.xml · robots.txt · _headers · _redirects` +
  (indexnowKey ? ` · indexnow:${indexnowKey.slice(0, 8)}…` : '')
);
