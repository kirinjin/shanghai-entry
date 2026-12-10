/* ============================================================
   新闻静态化  —  scripts/build-news-pages.js
   在 build-dist 之后、seo.js 之前执行。

   做两件事：
   1) 每条投资动态生成一张独立页面 /news/<id>/（及 7 个语言版本），
      带 NewsArticle + BreadcrumbList 结构化数据、canonical、hreflang、
      相关动态内链——让搜索引擎能单独收录并排序。
   2) 把 news.html 的信息流从「JS 渲染」改成服务端渲染，
      抓取时不执行脚本也能看到全部条目与可点击的详情链接。

   用法：node scripts/build-news-pages.js
   ============================================================ */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { rebaseAssets } = require('./rebase-paths');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const ORIGIN = 'https://shanghaientry.com';
const BRAND = 'Shanghai Entry';

/* 语言目录 → { dir(URL 前缀), code(hreflang), data(数据文件后缀), lang(html lang) } */
const LANGS = [
  { dir: '', code: 'en', data: 'en', htmlLang: 'en' },
  { dir: 'zh-hans/', code: 'zh-Hans', data: null, htmlLang: 'zh-Hans' },
  { dir: 'zh-hant/', code: 'zh-Hant', data: 'zh-hant', htmlLang: 'zh-Hant' },
  { dir: 'ja/', code: 'ja', data: 'ja', htmlLang: 'ja' },
  { dir: 'ko/', code: 'ko', data: 'ko', htmlLang: 'ko' },
  { dir: 'es/', code: 'es', data: 'es', htmlLang: 'es' },
  { dir: 'pt/', code: 'pt', data: 'pt', htmlLang: 'pt' },
  { dir: 'de/', code: 'de', data: 'de', htmlLang: 'de' }
];

/* 页面用到的固定文案。放这里而不是 i18n 词典，是因为这些字符串
   只服务于新闻详情页，散进词典反而会被页面级合并覆盖。 */
const T = {
  en: {
    home: 'Home', news: 'Investment news',
    date: 'Date', stage: 'Stage', place: 'Location', scale: 'Scale',
    sector: 'Sector', district: 'District', source: 'Source',
    facts: 'At a glance', howto: 'How to read this',
    howtoText: 'A signing or a land award is still intent — groundbreaking is when capital actually arrives, and a production start is when capacity appears. Compare scale with care: investment amount, land area and output value are three different measures. For anything material, verify against the government release or the park announcement; media reports work as leads, not conclusions.',
    related: 'Related deals', links: 'Where to go next',
    parks: 'Industrial parks', industry: 'Industry map',
    roadmap: 'Entry roadmap', contact: 'Talk to an advisor',
    back: 'All investment news', updated: 'Compiled from public sources',
    n: '', foreign: 'Foreign', issue: 'No. $1'
  },
  'zh-Hans': {
    home: '首页', news: '投资动态',
    date: '日期', stage: '阶段', place: '地点', scale: '规模',
    sector: '产业', district: '区域', source: '来源',
    facts: '关键事实', howto: '怎么读这条',
    howtoText: '签约与摘牌只是意向，开工才是真金白银进场，投产才产生产能。规模要看清口径：投资额、用地面积、达产产值是三套不同的算法，混着比容易误判。重要条目建议回到政府发布或园区公告核对，媒体稿只当线索，不当作结论。',
    related: '相关动态', links: '下一步看这里',
    parks: '载体园区', industry: '产业图谱',
    roadmap: '落地路线', contact: '预约顾问',
    back: '全部投资动态', updated: '依据公开信息核对整理',
    n: ' 条', foreign: '外资', issue: '第 $1 期'
  },
  'zh-Hant': {
    home: '首頁', news: '投資動態',
    date: '日期', stage: '階段', place: '地點', scale: '規模',
    sector: '產業', district: '區域', source: '來源',
    facts: '關鍵事實', howto: '怎麼讀這條',
    howtoText: '簽約與摘牌只是意向，開工才是真金白銀進場，投產才產生產能。規模要看清口徑：投資額、用地面積、達產產值是三套不同的算法，混著比容易誤判。重要條目建議回到政府發布或園區公告核對，媒體稿只當線索，不當作結論。',
    related: '相關動態', links: '下一步看這裡',
    parks: '載體園區', industry: '產業圖譜',
    roadmap: '落地路線', contact: '預約顧問',
    back: '全部投資動態', updated: '依據公開信息核對整理',
    n: ' 條', foreign: '外資', issue: '第 $1 期'
  },
  ja: {
    home: 'ホーム', news: '投資ニュース',
    date: '日付', stage: '段階', place: '場所', scale: '規模',
    sector: '産業', district: 'エリア', source: '出典',
    facts: '要点', howto: 'この記事の読み方',
    howtoText: '契約や用地取得はまだ意向の段階です。着工で資金が実際に投下され、生産開始で能力が生まれます。規模は口径に注意してください。投資額・用地面積・生産額はそれぞれ別の指標で、単純比較は誤判を招きます。重要な案件は政府発表や園区の公告で確認を。報道は手がかりであり、結論ではありません。',
    related: '関連ニュース', links: '次に見るページ',
    parks: '産業施設・園区', industry: '産業マップ',
    roadmap: '進出ロードマップ', contact: '相談を予約',
    back: '投資ニュース一覧', updated: '公開情報をもとに整理',
    n: '件', foreign: '外資', issue: '第$1号'
  },
  ko: {
    home: '홈', news: '투자 뉴스',
    date: '날짜', stage: '단계', place: '위치', scale: '규모',
    sector: '산업', district: '지역', source: '출처',
    facts: '핵심 정보', howto: '이 소식 읽는 법',
    howtoText: '협약이나 토지 취득은 아직 의향 단계입니다. 착공이 되어야 자금이 실제로 투입되고, 생산이 시작되어야 생산능력이 생깁니다. 규모는 기준을 확인하십시오. 투자액, 부지 면적, 생산액은 서로 다른 지표이므로 단순 비교는 오판을 부릅니다. 중요한 건은 정부 발표나 단지 공고로 확인하시고, 언론 보도는 단서일 뿐 결론이 아닙니다.',
    related: '관련 소식', links: '다음에 볼 페이지',
    parks: '산업 단지', industry: '산업 지도',
    roadmap: '진출 로드맵', contact: '상담 예약',
    back: '투자 뉴스 전체', updated: '공개 정보를 정리한 것',
    n: '건', foreign: '외자', issue: '제 $1호'
  },
  es: {
    home: 'Inicio', news: 'Noticias de inversión',
    date: 'Fecha', stage: 'Etapa', place: 'Ubicación', scale: 'Escala',
    sector: 'Sector', district: 'Distrito', source: 'Fuente',
    facts: 'Datos clave', howto: 'Cómo leer esta nota',
    howtoText: 'Una firma o una adjudicación de suelo sigue siendo intención: la primera piedra es cuando llega el capital y el inicio de producción es cuando aparece la capacidad. Compare la escala con cuidado: monto invertido, superficie y valor de producción son tres medidas distintas. Para lo relevante, verifique con el comunicado oficial o el anuncio del parque; la prensa sirve como pista, no como conclusión.',
    related: 'Operaciones relacionadas', links: 'Qué ver después',
    parks: 'Parques industriales', industry: 'Mapa sectorial',
    roadmap: 'Hoja de ruta', contact: 'Hablar con un asesor',
    back: 'Todas las noticias', updated: 'Elaborado con fuentes públicas',
    n: ' registros', foreign: 'Extranjera', issue: 'n.º $1'
  },
  pt: {
    home: 'Início', news: 'Notícias de investimento',
    date: 'Data', stage: 'Etapa', place: 'Local', scale: 'Porte',
    sector: 'Setor', district: 'Distrito', source: 'Fonte',
    facts: 'Dados principais', howto: 'Como ler esta nota',
    howtoText: 'Um acordo ou a compra de terreno ainda é intenção: o início das obras é quando o capital chega de fato, e o início da produção é quando a capacidade aparece. Compare o porte com cuidado: valor investido, área do terreno e valor de produção são três medidas diferentes. Para o que for relevante, confirme no comunicado oficial ou no anúncio do parque; a imprensa serve como pista, não como conclusão.',
    related: 'Negócios relacionados', links: 'O que ver depois',
    parks: 'Parques industriais', industry: 'Mapa setorial',
    roadmap: 'Roteiro de entrada', contact: 'Falar com um consultor',
    back: 'Todas as notícias', updated: 'Elaborado com fontes públicas',
    n: ' registros', foreign: 'Estrangeira', issue: 'nº $1'
  },
  de: {
    home: 'Start', news: 'Investment-News',
    date: 'Datum', stage: 'Phase', place: 'Standort', scale: 'Umfang',
    sector: 'Branche', district: 'Bezirk', source: 'Quelle',
    facts: 'Auf einen Blick', howto: 'Wie diese Meldung zu lesen ist',
    howtoText: 'Eine Unterschrift oder ein Grundstückszuwachs ist zunächst Absicht: Erst mit dem Spatenstich fließt Kapital, und erst mit Produktionsstart entsteht Kapazität. Achten Sie auf die Bezugsgröße: Investitionssumme, Grundstücksfläche und Produktionswert sind drei verschiedene Maße. Bei wesentlichen Punkten die amtliche Mitteilung oder die Ankündigung des Parks prüfen; Medienberichte sind Hinweise, keine Belege.',
    related: 'Verwandte Meldungen', links: 'Wie es weitergeht',
    parks: 'Industrieparks', industry: 'Branchenkarte',
    roadmap: 'Markteintritt', contact: 'Beratung anfragen',
    back: 'Alle Investment-News', updated: 'Aus öffentlichen Quellen zusammengestellt',
    n: ' Einträge', foreign: 'Ausländisch', issue: 'Nr. $1'
  }
};

/* ---------- 数据 ---------- */
function loadWindow(file) {
  const sb = { window: {} };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), sb);
  return sb.window;
}

const base = loadWindow(path.join(ROOT, 'data', 'news.js')).SH_NEWS;
if (!base || !Array.isArray(base.items)) {
  console.error('× data/news.js 里找不到 SH_NEWS.items');
  process.exit(1);
}
const BASE_ITEMS = base.items;

/* 真正会产出页面的语言：以 dist 里实际存在的 news.html 为准，
   避免 hreflang 指向 404 */
const AVAILABLE_LANGS = LANGS.filter(l => fs.existsSync(path.join(DIST, l.dir, 'news.html')));

/* 语言译文：{ items: {id:{title,summary,place,amount,type}}, ind:{}, area:{}, sources:{} } */
function loadL10n(suffix) {
  if (!suffix) return null;
  const f = path.join(ROOT, 'data', `news.${suffix}.js`);
  if (!fs.existsSync(f)) return null;
  return loadWindow(f).SH_NEWS_I18N || null;
}

/* 中文基线的产业/区域名称。译文文件缺失时回退到这里，
   不能直接回退到原始 key（会显示出 service / lingang 这种内部标识）。 */
const ZH_IND = {
  ic: '集成电路', bio: '生物医药', ai: '人工智能',
  energy: '新能源与绿色低碳', mfg: '高端装备与智能制造',
  digital: '数字经济', service: '专业服务', mixed: '综合'
};
const ZH_AREA = {
  pudong: '浦东新区', minhang: '闵行区', baoshan: '宝山区',
  lingang: '临港新片区', hongqiao: '虹桥国际中央商务区',
  hongkou: '虹口区', songjiang: '松江区', jinshan: '金山区',
  fengxian: '奉贤区', citywide: '全市'
};

/* ---------- 小工具 ---------- */
const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const day = d => String(d).slice(0, 10);
const stamp = d => (String(d).length === 7 ? d + '-01' : String(d)).slice(0, 10);

/* 标题不硬截断到很短：完整标题更利于关键词匹配。
   但超过 68 字符的部分（德语复合长句常见 120+）在搜索结果里根本不会显示，
   留着只会稀释前段关键词，所以在词边界收口。 */
function buildTitle(title, langCode) {
  const raw = String(title).trim();
  const latin = !/^(zh|ja|ko)/.test(langCode || '');
  const withBrand = `${raw} | ${BRAND}`;
  if (latin && withBrand.length <= 68) return withBrand;
  if (raw.length <= 68) return raw;
  const cut = raw.slice(0, 67);
  const sp = cut.lastIndexOf(' ');
  const head = latin && sp > 45 ? cut.slice(0, sp) : cut;
  return head.replace(/[\s,;:–-]+$/, '') + '…';
}

/* 描述取摘要整句，不硬截到半个词 */
function buildDesc(text, max) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const parts = s.split(/(?<=[.!?。！？])\s*/);
  let out = '';
  for (const p of parts) {
    if ((out + ' ' + p).trim().length > max && out) break;
    out = (out + ' ' + p).trim();
  }
  if (out.length >= max * 0.5) return out;
  const head = s.slice(0, max);
  const cut = Math.max(head.lastIndexOf(', '), head.lastIndexOf('; '), head.lastIndexOf(','));
  return (cut > max * 0.6 ? head.slice(0, cut) : head).replace(/[,;]$/, '') + '…';
}

/* 把语言根目录下的相对路径改成绝对路径——详情页在 /news/<id>/ 两层以下，
   沿用列表页的相对引用会 404 */
function absolutize(html, langDir) {
  const baseUrl = '/' + langDir;
  return html.replace(/\b(href|src)="([^"]+)"/g, (m, attr, u) => {
    if (!u || /^(https?:|\/\/|\/|#|mailto:|tel:|data:|javascript:)/i.test(u)) {
      /* 已经是绝对路径的，把 .html 收敛成干净 URL */
      if (u.startsWith('/') && /\.html($|#|\?)/.test(u)) {
        return `${attr}="${u.replace(/index\.html/, '').replace(/\.html/, '')}"`;
      }
      return m;
    }
    let abs = path.posix.resolve(baseUrl, u);
    if (/\/index\.html($|\?)/.test(abs)) abs = abs.replace(/index\.html/, '');
    else abs = abs.replace(/\.html($|\?)/, '');
    return `${attr}="${abs}"`;
  });
}

/* 按标签配对定位并替换某个 div 的内容。
   用非贪婪正则会在嵌套 div 处提前收尾，重复执行就会把两份内容叠在一起，
   所以这里做一次简单的 div 配平扫描。 */
function replaceDivInner(html, marker, inner) {
  const at = html.indexOf(marker);
  if (at < 0) return html;
  const openEnd = html.indexOf('>', at) + 1;
  const re = /<\/?div\b[^>]*>/gi;
  re.lastIndex = openEnd;
  let depth = 1, m;
  while ((m = re.exec(html))) {
    depth += m[0][1] === '/' ? -1 : 1;
    if (depth === 0) return html.slice(0, openEnd) + inner + html.slice(m.index);
  }
  return html;
}

/* ---------- 骨架：直接用同语言的 news.html，头部与页脚天然是本地化过的 ---------- */
function skeleton(langDir) {
  const file = path.join(DIST, langDir, 'news.html');
  if (!fs.existsSync(file)) return null;
  const html = fs.readFileSync(file, 'utf8');

  const heroAt = html.indexOf('<section class="page-hero">');
  const footAt = html.indexOf('<footer');
  if (heroAt < 0 || footAt < 0) return null;

  let head = html.slice(0, heroAt);
  let foot = html.slice(footAt);

  /* 详情页不需要列表渲染脚本，去掉避免空容器报错，也少两个请求 */
  foot = foot
    .replace(/\s*<script src="[^"]*assets\/news\.js[^"]*"><\/script>/g, '')
    .replace(/\s*<script src="[^"]*data\/news[^"]*"><\/script>/g, '');

  return { head: absolutize(head, langDir), foot: absolutize(foot, langDir) };
}

/* ---------- 详情页 ---------- */
function detailHtml({ lang, sk, it, tr, rel, crumbTitle }) {
  const t = T[lang.code];
  const id = it.id;
  const selfPath = `/${lang.dir}news/${id}/`;
  const url = ORIGIN + selfPath;

  const title = tr.title || it.title;
  const summary = tr.summary || it.summary || '';
  const typeLabel = tr.type || it.type;
  const place = tr.place || it.place || '';
  const amount = tr.amount || it.amount || '';

  /* 面包屑：首页 → 投资动态 → 本条（本条不设链接）。
     hreflang 按「会产出页面的语言」全量声明，不依赖生成顺序。 */
  const alts = AVAILABLE_LANGS
    .map(l => `  <link rel="alternate" hreflang="${l.code}" href="${ORIGIN}/${l.dir}news/${id}/">`)
    .join('\n');

  const ldArticle = {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: title.slice(0, 110),
    description: buildDesc(summary, 200),
    datePublished: stamp(it.date),
    dateModified: stamp(it.date),
    dateCreated: stamp(it.date),
    inLanguage: lang.htmlLang,
    articleSection: tr.industry || null,
    isAccessibleForFree: true,
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    author: { '@type': 'Organization', name: BRAND, url: ORIGIN + '/' },
    publisher: {
      '@type': 'Organization',
      name: BRAND,
      url: ORIGIN + '/',
      logo: { '@type': 'ImageObject', url: ORIGIN + '/assets/og-cover.png', width: 1200, height: 630 }
    },
    image: [ORIGIN + '/assets/og-cover.png'],
    ...(place ? { contentLocation: { '@type': 'Place', name: place } } : {}),
    ...(tr.industry ? { about: { '@type': 'Thing', name: tr.industry } } : {})
  };
  delete ldArticle.articleSection;
  if (tr.industry) ldArticle.articleSection = tr.industry;

  const ldBread = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: t.home, item: ORIGIN + '/' + lang.dir },
      { '@type': 'ListItem', position: 2, name: t.news, item: ORIGIN + '/' + lang.dir + 'news' },
      { '@type': 'ListItem', position: 3, name: title.slice(0, 80) }
    ]
  };

  const facts = [
    [t.date, stamp(it.date)],
    [t.stage, typeLabel],
    [t.place, place],
    amount ? [t.scale, amount] : null,
    tr.industry ? [t.sector, tr.industry] : null,
    tr.district ? [t.district, tr.district] : null,
    it.source ? [t.source, tr.source || String(it.source).split(' · ')[0]] : null
  ].filter(Boolean);

  const relCards = rel.map(r => `
      <a class="nrel-card" href="/${lang.dir}news/${r.id}/">
        <span class="nrel-date">${stamp(r.date)}</span>
        <span class="nrel-t">${esc(r.title)}</span>
      </a>`).join('');

  const links = [
    ['parks', t.parks, ''],
    ['industry', t.industry, ''],
    ['roadmap', t.roadmap, ''],
    ['contact', t.contact, 'contact']
  ].map(([slug, label, cls]) =>
    `<a class="nnext${cls ? ' is-cta' : ''}" href="/${lang.dir}${slug}">${esc(label)}<i>→</i></a>`).join('');

  const desc = buildDesc(summary, 155);

  const pageTitle = buildTitle(title, lang.code);

  const head = sk.head
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(pageTitle)}</title>`)
    .replace(/(<meta\s+name="description"\s+content=")[^"]*(")/, `$1${esc(desc)}$2`);

  return `${head}
<link rel="canonical" href="${url}">
${alts}
  <link rel="alternate" hreflang="x-default" href="${ORIGIN}/news/${id}/">
<meta property="og:type" content="article">
<meta property="og:site_name" content="${BRAND}">
<meta property="og:title" content="${esc(pageTitle)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${ORIGIN}/assets/og-cover.png">
<meta property="article:published_time" content="${stamp(it.date)}">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${JSON.stringify(ldArticle)}</script>
<script type="application/ld+json">${JSON.stringify(ldBread)}</script>
</head>
<body class="page-news-detail">

<section class="page-hero page-hero--article">
  <div class="wrap">
    <div class="crumb"><a href="/${lang.dir}">${t.home}</a> / <a href="/${lang.dir}news">${t.news}</a> / ${esc(crumbTitle)}</div>
    <div class="eyebrow">${stamp(it.date)} · ${esc(typeLabel)}</div>
    <h1>${esc(title)}</h1>
  </div>
</section>

<section class="section section--paper">
  <div class="wrap">
    <div class="nart">
      <div class="nart-main">
        <p class="nart-lede">${esc(summary)}</p>

        <div class="nart-block">
          <h2>${t.facts}</h2>
          <dl class="nart-facts">
            ${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}
          </dl>
        </div>

        <div class="nart-block">
          <h2>${t.howto}</h2>
          <p class="nart-note">${esc(t.howtoText)}</p>
        </div>
      </div>

      <aside class="nart-side">
        <div class="nart-sidecard">
          <h3>${t.related}</h3>
          ${relCards || '<p class="nart-note">—</p>'}
          <a class="nart-more" href="/${lang.dir}news">${t.back} →</a>
        </div>
        <div class="nart-sidecard">
          <h3>${t.links}</h3>
          <div class="nnext-grid">${links}</div>
        </div>
      </aside>
    </div>

    <p class="nart-crumb-foot">${t.updated}</p>
  </div>
</section>

${sk.foot}`;
}

/* ---------- 列表页 SSR ---------- */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const TYPE_CLASS = {
  '签约': 'sign', '认定': 'sign', '落地': 'sign',
  '开工': 'build', '拿地': 'build', '启动': 'build', '数据': 'build',
  '投产': 'run', '启用': 'run', '开园': 'run', '运营': 'run',
  '政策': 'policy', '预告': 'forecast'
};
/* 译文里的 type 是本地化词，拿不到原始 key 时统一按签到类样式 */
const TYPE_CLASS_I18N = {
  en: {
    Signing: 'sign', Agreement: 'sign', Expansion: 'sign', Landing: 'sign', Lease: 'sign', Recognition: 'sign',
    Groundbreaking: 'build', 'Land award': 'build', Launch: 'build', 'Data release': 'build', Approval: 'build',
    'Production start': 'build', Operation: 'run', Opening: 'run', Completion: 'run', Policy: 'policy', Outlook: 'forecast', Preview: 'forecast'
  }
};

/* 来源串形如「浦东产业动态简报 · 第 45 期」：前半段按语种翻译，期号按语种格式
   此前只取了前半段，期号在列表和详情页都被丢掉 */
function localizeSource(raw, l10n, t) {
  const s = String(raw || '');
  if (!s) return '';
  const parts = s.split(' · ');
  const name = (l10n && l10n.sources && l10n.sources[parts[0]]) || parts[0];
  if (!parts[1]) return name;
  const issue = (l10n && l10n.issue) || (t && t.issue) || 'No. $1';
  return name + ' · ' + parts[1].replace(/^第\s*(\d+)\s*期$/, issue);
}

function ssrFeed(lang, items, l10n) {
  const isCJK = lang.code.indexOf('zh') === 0;
  const isKO = lang.code === 'ko';
  /* 标签优先取该语言的 labels（i18n/news/<lang>.json），否则退回 T 里的详情页词条，
     保证 ja/es/zh-hant 不会落到英文或简体默认值 */
  const t = T[lang.code] || T.en;
  const lab = (l10n && l10n.labels) || {};
  const L = {
    place: lab.place || t.place,
    scale: lab.scale || t.scale,
    source: lab.source || t.source,
    n: lab.n !== undefined ? lab.n : (t.n || ''),
    foreign: lab.foreign || t.foreign || 'Foreign'
  };

  const fmt = d => {
    const s = stamp(d);
    if (String(d).length === 7) {
      const m = parseInt(s.slice(5, 7), 10);
      return { big: isKO ? m + '월' : isCJK || lang.code === 'ja' ? m + '月' : MONTHS[m - 1], small: s.slice(0, 4) };
    }
    return { big: s.slice(5, 7) + '.' + s.slice(8, 10), small: s.slice(0, 4) };
  };

  const sorted = items.slice().sort((a, b) => {
    const af = a.type === '预告' ? 1 : 0, bf = b.type === '预告' ? 1 : 0;
    if (af !== bf) return af - bf;
    return new Date(stamp(b.date)) - new Date(stamp(a.date));
  });

  const groups = [];
  const map = {};
  for (const it of sorted) {
    if (!map[it.date]) { map[it.date] = { date: it.date, list: [] }; groups.push(map[it.date]); }
    map[it.date].list.push(it);
  }

  return groups.map(g => {
    const f = fmt(g.date);
    const cards = g.list.map(it => {
      const tc = TYPE_CLASS[it._rawType] || (TYPE_CLASS_I18N.en[it.type] || 'build');
      return `<article class="news-card" data-ind="${esc(it.ind)}" data-area="${esc(it.area)}" data-type="${esc(it._rawType || it.type)}">
        <div class="news-head">
          <span class="ntag ntag--${tc}">${esc(it.type)}</span>
          ${it.foreign ? `<span class="ntag ntag--foreign">${esc(L.foreign)}</span>` : ''}
          <span class="nind">${esc(it.industry || '')}</span>
        </div>
        <h4><a href="/${lang.dir}news/${it.id}/">${esc(it.title)}</a></h4>
        <p>${esc(it.summary)}</p>
        <div class="news-meta">
          <span><b>${L.place}</b>${esc(it.place || it.district || '')}</span>
          ${it.amount ? `<span><b>${L.scale}</b>${esc(it.amount)}</span>` : ''}
          ${it.source ? `<span><b>${L.source}</b>${esc(it.source)}</span>` : ''}
        </div>
      </article>`;
    }).join('');
    return `<section class="news-group">
      <div class="news-date"><b>${esc(f.big)}</b><span>${esc(f.small)}</span><i>${g.list.length}${esc(L.n)}</i></div>
      <div class="news-items">${cards}</div>
    </section>`;
  }).join('');
}

/* ---------- 主流程 ---------- */
let pages = 0, lists = 0;
const madeIds = [];

/* 先清掉旧的详情页目录，避免条目下线后留下孤儿页面 */
for (const lang of LANGS) {
  fs.rmSync(path.join(DIST, lang.dir, 'news'), { recursive: true, force: true });
}

for (const lang of LANGS) {
  if (!fs.existsSync(path.join(DIST, lang.dir, 'news.html'))) {
    console.warn('skip lang (no news.html):', lang.dir || 'en');
    continue;
  }
  const sk = skeleton(lang.dir);
  if (!sk) { console.warn('skip lang (no skeleton):', lang.dir || 'en'); continue; }

  const l10n = loadL10n(lang.data);
  const t = T[lang.code];

  /* 合并出这一语言的条目集合 */
  const items = BASE_ITEMS.map(it => {
    const o = (l10n && l10n.items && l10n.items[it.id]) || {};
    return {
      ...it,
      _rawType: it.type,
      title: o.title || it.title,
      summary: o.summary || it.summary,
      place: o.place || it.place,
      amount: o.amount || it.amount,
      type: o.type || it.type,
      industry: (l10n && l10n.ind && l10n.ind[it.ind]) || ZH_IND[it.ind] || it.ind,
      district: (l10n && l10n.area && l10n.area[it.area]) || ZH_AREA[it.area] || it.area,
      source: localizeSource(it.source, l10n, t)
    };
  });

  /* --- 详情页 --- */
  for (const it of items) {
    const rel = items
      .filter(x => x.id !== it.id && x._rawType !== '预告')
      .map(x => ({
        ...x,
        score: (x.area === it.area ? 2 : 0) + (x.ind === it.ind ? 1 : 0)
      }))
      .sort((a, b) => b.score - a.score || (new Date(stamp(b.date)) - new Date(stamp(a.date))))
      .slice(0, 5);

    /* 面包屑末段：中日韩按字宽收紧，拉丁语系放宽，避免在中途切断单词 */
    const crumbLimit = lang.code.indexOf('zh') === 0 ? 24 : lang.code === 'ja' || lang.code === 'ko' ? 30 : 58;
    const crumbTitle = it.title.length > crumbLimit ? it.title.slice(0, crumbLimit).trim() + '…' : it.title;

    const html = detailHtml({
      lang, sk, it, tr: it, rel,
      crumbTitle
    });

    const outDir = path.join(DIST, lang.dir, 'news', it.id);
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'index.html'), html);
    pages++;
  }
  if (lang.dir === '') madeIds.push(...items.map(i => i.id));

  /* --- 列表页 SSR --- */
  const listFile = path.join(DIST, lang.dir, 'news.html');
  let list = fs.readFileSync(listFile, 'utf8');
  const feed = ssrFeed(lang, items, l10n);
  const next = replaceDivInner(list, 'class="news-feed" id="newsFeed"', feed);
  if (next !== list) {
    fs.writeFileSync(listFile, next);
    lists++;
  } else if (!list.includes('class="news-group"')) {
    console.warn('列表容器未替换:', listFile);
  }

  /* /news/ 带尾斜杠也要能打开：外链与分享常带斜杠，
     而目录形式的请求不会命中 news.html，会直接 404。
     副本比原文件深一层，相对路径必须改成绝对路径，否则 assets/data 全部 404
     （Cloudflare Pages 会把找不到的路径回落成首页 HTML，脚本直接失效） */
  const copyDir = path.join(DIST, lang.dir, 'news');
  fs.mkdirSync(copyDir, { recursive: true });
  fs.writeFileSync(path.join(copyDir, 'index.html'), rebaseAssets(fs.readFileSync(listFile, 'utf8')));
}

console.log(`新闻静态化完成：${pages} 张详情页 · ${lists} 张列表页 SSR · ${madeIds.length} 条条目`);
