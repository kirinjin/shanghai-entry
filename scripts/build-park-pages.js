/* ============================================================
   园区独立页  —  scripts/build-park-pages.js
   在 build-news-pages 之后、seo.js 之前执行。

   为什么要有独立页：搜索「Zhangjiang Science City」「Lingang Special
   Area」这类词的人，意图非常明确，而 /parks 是一个长列表——一个页面
   想同时排在 21 个地名下，基本排不动。拆成一园一页，才能各自对准一句话。

   页面内容全部来自真实数据，不编造：
     载体现有描述 / 产业标签 / 适合项目 / 所在区域（来自 dist 里已本地化的
     列表页），相关投资动态（news 数据按产业+区域匹配），横向对照与
     邻近载体（同一批数据的组合）。
   缺的是租金、可租面积、招商联系方式这类只能向园区核实的信息，
   页面明确标注「以园区当期报价为准」，不填占位数字。

   用法：node scripts/build-park-pages.js
   ============================================================ */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { rebaseAssets } = require('./rebase-paths');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const ORIGIN = 'https://shanghaientry.com';
const BRAND = 'Shanghai Entry';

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

/* ---------- 页面文案 ---------- */
const T = {
  en: {
    home: 'Home', parks: 'Industrial parks',
    atGlance: 'At a glance', district: 'District', focus: 'Industrial focus',
    bestFor: 'Best for', checked: 'Information checked',
    months: 'December 2026',
    recent: 'Recent deals around this location',
    recentNote: 'Deals below are filtered by industry and district. A park name rarely appears in the release itself — treat these as what is happening in the surrounding cluster, not as park announcements.',
    noNews: 'No deal in the current news file matches this park yet. New entries are added daily.',
    compare: 'Compared with similar locations',
    parkCol: 'Location', areaCol: 'District', focusCol: 'Focus', fitCol: 'Best for',
    nearby: 'Other locations in the same district',
    sameSector: 'Other locations in the same sector',
    next: 'Where to go next',
    nextParks: 'All parks', nextIndustry: 'Industry map',
    nextRoadmap: 'Entry roadmap', nextContact: 'Talk to an advisor',
    parkIn: 'Industrial park in {area}, Shanghai',
    checkedMeta: '2026-12',
    disclaimer: 'Areas, tenant counts and industry data come from government releases and park introductions; figures shift with planning adjustments. Rent and available space must be confirmed against the park\'s current quotation.'
  },
  'zh-Hans': {
    home: '首页', parks: '载体园区',
    atGlance: '关键信息', district: '所在区域', focus: '产业方向',
    bestFor: '适合项目', checked: '资料核对',
    months: '2026 年 12 月',
    recent: '这一带最近的落地动态',
    recentNote: '以下内容按产业与区域筛选，政府通稿里很少直接点名园区，因此这些是「周边产业集群正在发生什么」，不等于园区自身公告。',
    noNews: '当前动态库里还没有与该载体匹配的条目。新条目每天更新。',
    compare: '和同类载体横向对照',
    parkCol: '载体', areaCol: '区域', focusCol: '产业方向', fitCol: '适合项目',
    nearby: '同区域的其他载体',
    sameSector: '同产业的其他载体',
    next: '下一步看这里',
    nextParks: '全部载体', nextIndustry: '产业图谱',
    nextRoadmap: '落地路线', nextContact: '预约顾问',
    parkIn: '{area}产业载体',
    checkedMeta: '2026-12',
    disclaimer: '面积、企业数量与产业信息来自政府公开资料与园区官方介绍，口径可能随规划调整变化；租金与可租面积请以园区当期报价为准。'
  },
  'zh-Hant': {
    home: '首頁', parks: '載體園區',
    atGlance: '關鍵資訊', district: '所在區域', focus: '產業方向',
    bestFor: '適合項目', checked: '資料核對',
    months: '2026 年 12 月',
    recent: '這一帶最近的落地動態',
    recentNote: '以下內容按產業與區域篩選，政府通稿裡很少直接點名園區，因此這些是「周邊產業集群正在發生什麼」，不等於園區自身公告。',
    noNews: '目前動態庫裡還沒有與該載體匹配的條目。新條目每天更新。',
    compare: '和同類載體橫向對照',
    parkCol: '載體', areaCol: '區域', focusCol: '產業方向', fitCol: '適合項目',
    nearby: '同區域的其他載體',
    sameSector: '同產業的其他載體',
    next: '下一步看這裡',
    nextParks: '全部載體', nextIndustry: '產業圖譜',
    nextRoadmap: '落地路線', nextContact: '預約顧問',
    parkIn: '{area}產業載體',
    checkedMeta: '2026-12',
    disclaimer: '面積、企業數量與產業資訊來自政府公開資料與園區官方介紹，口徑可能隨規劃調整變化；租金與可租面積請以園區當期報價為準。'
  },
  ja: {
    home: 'ホーム', parks: '産業施設・園区',
    atGlance: '基本情報', district: '所在地域', focus: '産業分野',
    bestFor: '適したプロジェクト', checked: '情報確認',
    months: '2026 年 12 月',
    recent: 'この周辺の最近の案件',
    recentNote: '以下は産業と地域で絞り込んだものです。政府発表で園区名が明示されることは少ないため、これは「周辺クラスターで起きていること」であり、園区自身の告知ではありません。',
    noNews: '現在のニュースには、この園区に該当する項目がまだありません。毎日更新しています。',
    compare: '類似の立地との比較',
    parkCol: '立地', areaCol: '地域', focusCol: '産業分野', fitCol: '適した業態',
    nearby: '同じ地域の他の立地',
    sameSector: '同じ産業の他の立地',
    next: '次に見るページ',
    nextParks: '園区一覧', nextIndustry: '産業マップ',
    nextRoadmap: '進出ロードマップ', nextContact: '相談を予約',
    parkIn: '{area}の産業園区',
    checkedMeta: '2026-12',
    disclaimer: '面積・企業数・産業情報は政府公開資料および園区の公式紹介に基づきます。計画変更により数値は変わり得ます。賃料と空室は園区の最新見積もりでご確認ください。'
  },
  ko: {
    home: '홈', parks: '산업 단지',
    atGlance: '핵심 정보', district: '소재 지역', focus: '산업 분야',
    bestFor: '적합한 프로젝트', checked: '정보 확인',
    months: '2026년 12월',
    recent: '이 일대의 최근 투자 소식',
    recentNote: '아래 항목은 산업과 지역으로 추린 것입니다. 정부 발표에 단지 이름이 직접 나오는 경우는 드물기 때문에, 이는 단지 공고가 아니라 주변 클러스터의 동향입니다.',
    noNews: '현재 뉴스 데이터에 이 단지와 맞는 항목이 아직 없습니다. 매일 갱신됩니다.',
    compare: '유사 입지와 비교',
    parkCol: '입지', areaCol: '지역', focusCol: '산업 분야', fitCol: '적합 업종',
    nearby: '같은 지역의 다른 입지',
    sameSector: '같은 산업의 다른 입지',
    next: '다음에 볼 페이지',
    nextParks: '단지 전체', nextIndustry: '산업 지도',
    nextRoadmap: '진출 로드맵', nextContact: '상담 예약',
    parkIn: '{area} 산업 단지',
    checkedMeta: '2026-12',
    disclaimer: '면적, 기업 수, 산업 정보는 정부 공개 자료와 단지 공식 소개를 근거로 합니다. 계획 조정에 따라 수치가 달라질 수 있으며, 임대료와 공실은 단지의 최신 견적을 확인하십시오.'
  },
  es: {
    home: 'Inicio', parks: 'Parques industriales',
    atGlance: 'Datos clave', district: 'Distrito', focus: 'Enfoque sectorial',
    bestFor: 'Adecuado para', checked: 'Información verificada',
    months: 'diciembre de 2026',
    recent: 'Operaciones recientes en el entorno',
    recentNote: 'Los siguientes registros se filtran por sector y distrito. Rara vez el comunicado oficial nombra el parque, así que esto describe lo que ocurre en el clúster cercano, no anuncios del propio parque.',
    noNews: 'Todavía no hay ninguna entrada del boletín que coincida con este parque. Se actualiza a diario.',
    compare: 'Comparación con ubicaciones similares',
    parkCol: 'Ubicación', areaCol: 'Distrito', focusCol: 'Enfoque', fitCol: 'Adecuado para',
    nearby: 'Otras ubicaciones del mismo distrito',
    sameSector: 'Otras ubicaciones del mismo sector',
    next: 'Qué ver después',
    nextParks: 'Todos los parques', nextIndustry: 'Mapa sectorial',
    nextRoadmap: 'Hoja de ruta', nextContact: 'Hablar con un asesor',
    parkIn: 'parque industrial en {area}, Shanghái',
    checkedMeta: '2026-12',
    disclaimer: 'Las superficies, el número de empresas y los datos sectoriales provienen de comunicados oficiales y de la presentación de cada parque; las cifras cambian con los ajustes de planeamiento. El alquiler y la superficie disponible deben confirmarse con la cotización vigente del parque.'
  },
  pt: {
    home: 'Início', parks: 'Parques industriais',
    atGlance: 'Dados principais', district: 'Distrito', focus: 'Foco setorial',
    bestFor: 'Adequado para', checked: 'Informação verificada',
    months: 'dezembro de 2026',
    recent: 'Negócios recentes no entorno',
    recentNote: 'Os registros abaixo são filtrados por setor e distrito. O comunicado oficial raramente cita o parque pelo nome, portanto isto descreve o que acontece no entorno, não anúncios do próprio parque.',
    noNews: 'Ainda não há registro no boletim que corresponda a este parque. A atualização é diária.',
    compare: 'Comparação com localizações semelhantes',
    parkCol: 'Localização', areaCol: 'Distrito', focusCol: 'Foco', fitCol: 'Adequado para',
    nearby: 'Outras localizações no mesmo distrito',
    sameSector: 'Outras localizações no mesmo setor',
    next: 'O que ver depois',
    nextParks: 'Todos os parques', nextIndustry: 'Mapa setorial',
    nextRoadmap: 'Roteiro de entrada', nextContact: 'Falar com um consultor',
    parkIn: 'parque industrial em {area}, Xangai',
    checkedMeta: '2026-12',
    disclaimer: 'Áreas, número de empresas e dados setoriais vêm de comunicados oficiais e da apresentação de cada parque; os números mudam com ajustes de planejamento. Aluguel e área disponível devem ser confirmados com a cotação vigente do parque.'
  },
  de: {
    home: 'Start', parks: 'Industrieparks',
    atGlance: 'Auf einen Blick', district: 'Bezirk', focus: 'Branchenfokus',
    bestFor: 'Geeignet für', checked: 'Stand der Angaben',
    months: 'Dezember 2026',
    recent: 'Aktuelle Ansiedlungen im Umfeld',
    recentNote: 'Die folgenden Einträge sind nach Branche und Bezirk gefiltert. In amtlichen Mitteilungen wird der Park selten namentlich genannt; beschrieben ist also die Entwicklung im Umfeld, nicht eine Ankündigung des Parks selbst.',
    noNews: 'Für diesen Park gibt es noch keinen passenden Eintrag im News-Bestand. Er wird täglich erweitert.',
    compare: 'Vergleich mit ähnlichen Standorten',
    parkCol: 'Standort', areaCol: 'Bezirk', focusCol: 'Fokus', fitCol: 'Geeignet für',
    nearby: 'Weitere Standorte im selben Bezirk',
    sameSector: 'Weitere Standorte derselben Branche',
    next: 'Wie es weitergeht',
    nextParks: 'Alle Parks', nextIndustry: 'Branchenkarte',
    nextRoadmap: 'Markteintritt', nextContact: 'Beratung anfragen',
    parkIn: 'Industriepark in {area}, Shanghai',
    checkedMeta: '2026-12',
    disclaimer: 'Flächen, Unternehmenszahlen und Branchendaten stammen aus amtlichen Veröffentlichungen und den Selbstdarstellungen der Parks; Angaben ändern sich mit der Planung. Miete und verfügbare Fläche sind über das aktuelle Angebot des Parks zu bestätigen.'
  }
};

/* ---------- 小工具 ---------- */
const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const decode = s => String(s == null ? '' : s)
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, ' ');

const stripTags = s => decode(String(s || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

const day = d => String(d).slice(0, 10);
const stamp = d => (String(d).length === 7 ? d + '-01' : String(d)).slice(0, 10);

function slugify(en) {
  return decode(en)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/* 描述取整句，不切断单词 */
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
  const cut = Math.max(head.lastIndexOf(', '), head.lastIndexOf('; '), head.lastIndexOf('、'), head.lastIndexOf('，'));
  return (cut > max * 0.6 ? head.slice(0, cut) : head).replace(/[,;、，]$/, '') + '…';
}

/* 详情页在 /parks/<slug>/ 两层以下，列表页的相对引用会 404 */
function absolutize(html, langDir) {
  const baseUrl = '/' + langDir;
  return html.replace(/\b(href|src)="([^"]+)"/g, (m, attr, u) => {
    if (!u || /^(https?:|\/\/|\/|#|mailto:|tel:|data:|javascript:)/i.test(u)) {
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

/* ---------- 解析列表页里的园区卡片 ----------
   直接读 dist 而不是 src，是因为 dist 里已经是该语言的译文；
   再去查词典拼一遍，等于把 i18n 的逻辑复制一份，容易漂。 */
const CARD_RE = /<article class="park-card"([^>]*)>([\s\S]*?)<\/article>/g;

function parseCards(html) {
  const out = [];
  CARD_RE.lastIndex = 0;
  let m;
  while ((m = CARD_RE.exec(html))) {
    const attrs = m[1];
    const body = m[2];
    const pick = cls => {
      const r = new RegExp(`<div class="${cls}">([\\s\\S]*?)</div>`);
      const x = body.match(r);
      return x ? x[1] : '';
    };
    const ind = (attrs.match(/data-ind="([^"]*)"/) || [, ''])[1];
    const area = (attrs.match(/data-area="([^"]*)"/) || [, ''])[1];

    const tagBlock = pick('park-tags');
    const tags = [...tagBlock.matchAll(/<span[^>]*>([\s\S]*?)<\/span>/g)]
      .map(x => stripTags(x[1])).filter(Boolean);

    const fitRaw = pick('park-fit');
    const fitLabel = stripTags((fitRaw.match(/<b[^>]*>([\s\S]*?)<\/b>/) || [, ''])[1]);
    const fit = stripTags(fitRaw.replace(/<b[^>]*>[\s\S]*?<\/b>/, '')).replace(/^[\s　·]+/, '');

    const h4 = body.match(/<h4[^>]*>([\s\S]*?)<\/h4>/);

    out.push({
      ind: ind.split(',').map(s => s.trim()).filter(Boolean),
      indRaw: ind,
      area,
      areaName: stripTags(pick('park-area')),
      name: stripTags(h4 ? h4[1] : ''),
      en: stripTags(pick('park-en')),
      desc: stripTags(body.match(/<p>([\s\S]*?)<\/p>/) ? body.match(/<p>([\s\S]*?)<\/p>/)[1] : ''),
      tags,
      fitLabel,
      fit
    });
  }
  return out;
}

/* 列表页的 h4 改成指向详情页的链接——这是爬虫发现 21 个新页面的唯一入口。
   重复执行时 h4 里已经有 <a>，跳过，保证幂等。 */
function linkifyCards(html, slugs) {
  let i = 0;
  return html.replace(CARD_RE, (block) => {
    const idx = i++;
    const slug = slugs[idx];
    if (!slug) return block;
    return block.replace(/(<h4[^>]*>)([\s\S]*?)(<\/h4>)/, (m0, o, inner, c) => {
      if (/<a\b/i.test(inner)) return m0;
      const href = `/__LANG__parks/${slug}/`;
      return `${o}<a href="${href}">${inner}</a>${c}`;
    });
  });
}

/* ---------- 数据 ---------- */
function loadWindow(file) {
  const sb = { window: {} };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), sb);
  return sb.window;
}

const newsBase = loadWindow(path.join(ROOT, 'data', 'news.js')).SH_NEWS;
const NEWS = (newsBase && newsBase.items ? newsBase.items : []).filter(it => it.type !== '预告');

/* 新闻的产业/区域是原始 code，与园区卡片上的 data-ind / data-area 同一套 */
function newsFor(lang, park, l10n) {
  const scored = NEWS.map(it => {
    const indHit = park.ind.includes(it.ind) ? 2 : 0;
    const areaHit = it.area === park.area ? 3 : 0;
    return { it, score: indHit + areaHit };
  }).filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score || (new Date(stamp(b.it.date)) - new Date(stamp(a.it.date))))
    .slice(0, 5);

  const zhInd = {
    ic: '集成电路', bio: '生物医药', ai: '人工智能', energy: '新能源与绿色低碳',
    mfg: '高端装备与智能制造', digital: '数字经济', service: '专业服务', mixed: '综合'
  };
  const zhArea = {
    pudong: '浦东新区', minhang: '闵行区', baoshan: '宝山区', lingang: '临港新片区',
    hongqiao: '虹桥国际中央商务区', hongkou: '虹口区', songjiang: '松江区',
    jinshan: '金山区', fengxian: '奉贤区', citywide: '全市'
  };

  return scored.map(({ it }) => {
    const o = (l10n && l10n.items && l10n.items[it.id]) || {};
    return {
      id: it.id,
      date: stamp(it.date),
      title: o.title || it.title,
      place: o.place || it.place || '',
      amount: o.amount || it.amount || ''
    };
  });
}

function loadL10n(suffix) {
  if (!suffix) return null;
  const f = path.join(ROOT, 'data', `news.${suffix}.js`);
  if (!fs.existsSync(f)) return null;
  return loadWindow(f).SH_NEWS_I18N || null;
}

/* ---------- 页面 ---------- */
function skeleton(langDir) {
  const file = path.join(DIST, langDir, 'parks.html');
  if (!fs.existsSync(file)) return null;
  const html = fs.readFileSync(file, 'utf8');
  const heroAt = html.indexOf('<section class="page-hero');
  const footAt = html.indexOf('<footer');
  if (heroAt < 0 || footAt < 0) return null;
  return {
    head: absolutize(html.slice(0, heroAt), langDir),
    foot: absolutize(html.slice(footAt), langDir)
  };
}

function parkHtml({ lang, sk, park, slug, news, sameArea, sameInd, sameIndSide, altLangs }) {
  const t = T[lang.code];
  const selfPath = `/${lang.dir}parks/${slug}/`;
  const url = ORIGIN + selfPath;

  const nameForCrumb = park.name.length > 30 && lang.code.indexOf('zh') === 0
    ? park.name.slice(0, 30) + '…'
    : park.name;

  const alts = altLangs
    .map(l => `  <link rel="alternate" hreflang="${l.code}" href="${ORIGIN}/${l.dir}parks/${slug}/">`)
    .join('\n');

  /* 标题里带上区域，地名类搜索词才有机会命中。
     但德语/西班牙语把园区名本身译得很长，硬拼会超出搜索结果宽度，
     所以按长度分档退让：完整式 → 名称+城市 → 名称截断。
     城市名按语言区分，避免 pt/es 译名撞车时标题完全重复。 */
  const latin = !/^(zh|ja|ko)/.test(lang.code);
  const limit = latin ? 68 : 40;
  const cityTail = {
    en: 'Shanghai', 'zh-Hans': '上海', 'zh-Hant': '上海',
    ja: '上海', ko: '상하이', es: 'Shanghái', pt: 'Xangai', de: 'Shanghai'
  }[lang.code] || 'Shanghai';

  const pageTitle = (() => {
    const full = `${park.name} | ${t.parkIn.replace('{area}', park.areaName)}`;
    if (full.length <= limit) return full;
    const short = `${park.name} · ${cityTail}`;
    if (short.length <= limit) return short;
    if (park.name.length <= limit) return park.name;
    const cut = park.name.slice(0, limit - 1);
    const sp = cut.lastIndexOf(' ');
    return (sp > limit * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:–-]+$/, '') + '…';
  })();

  const desc = buildDesc(park.desc, latin ? 155 : 78);

  const ldPlace = {
    '@context': 'https://schema.org',
    '@type': 'Place',
    name: park.en || park.name,
    alternateName: park.name,
    description: buildDesc(park.desc, 200),
    url,
    inLanguage: lang.htmlLang,
    address: {
      '@type': 'PostalAddress',
      addressLocality: park.areaName,
      addressRegion: 'Shanghai',
      addressCountry: 'CN'
    },
    containedInPlace: { '@type': 'Place', name: 'Shanghai' },
    ...(park.tags.length ? { keywords: park.tags.join(', ') } : {})
  };

  const ldBread = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: t.home, item: ORIGIN + '/' + lang.dir },
      { '@type': 'ListItem', position: 2, name: t.parks, item: ORIGIN + '/' + lang.dir + 'parks' },
      { '@type': 'ListItem', position: 3, name: park.name }
    ]
  };

  const facts = [
    [t.district, park.areaName],
    park.tags.length ? [t.focus, park.tags.join(' · ')] : null,
    park.fit ? [t.bestFor, park.fit] : null,
    [t.checked, t.months]
  ].filter(Boolean);

  const newsList = news.length
    ? `<div class="pk-news">${news.map(n => `
            <a class="pk-news-item" href="/${lang.dir}news/${n.id}/">
              <span class="pk-news-date">${n.date}</span>
              <span class="pk-news-t">${esc(n.title)}</span>
              <span class="pk-news-m">${esc([n.place, n.amount].filter(Boolean).join(' · '))}</span>
            </a>`).join('')}</div>
        <p class="nart-note">${esc(t.recentNote)}</p>`
    : `<p class="nart-note">${esc(t.noNews)}</p>`;

  const cmpRows = [park, ...sameInd.slice(0, 3)].map(p => {
    const isSelf = p === park;
    const cell = isSelf ? `<strong>${esc(p.name)}</strong>` : `<a href="/${lang.dir}parks/${p.slug}/">${esc(p.name)}</a>`;
    return `<tr><td>${cell}</td><td>${esc(p.areaName)}</td><td>${esc(p.tags.join(' · '))}</td><td>${esc(p.fit)}</td></tr>`;
  }).join('');

  const sideLink = (p) =>
    `<a class="nrel-card" href="/${lang.dir}parks/${p.slug}/">
        <span class="nrel-date">${esc(p.areaName)}</span>
        <span class="nrel-t">${esc(p.name)}</span>
      </a>`;

  const links = [
    ['parks', t.nextParks, ''],
    ['industry', t.nextIndustry, ''],
    ['roadmap', t.nextRoadmap, ''],
    ['contact', t.nextContact, 'contact']
  ].map(([s, label, cls]) =>
    `<a class="nnext${cls ? ' is-cta' : ''}" href="/${lang.dir}${s}">${esc(label)}<i>→</i></a>`).join('');

  const head = sk.head
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(pageTitle)}</title>`)
    .replace(/(<meta\s+name="description"\s+content=")[^"]*(")/, `$1${esc(desc)}$2`);

  return `${head}
<link rel="icon" type="image/png" sizes="32x32" href="/assets/favicon-32.png">
<link rel="canonical" href="${url}">
${alts}
  <link rel="alternate" hreflang="x-default" href="${ORIGIN}/parks/${slug}/">
<meta property="og:type" content="place">
<meta property="og:site_name" content="${BRAND}">
<meta property="og:title" content="${esc(pageTitle)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${ORIGIN}/assets/og-cover.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="pk:checked" content="${t.checkedMeta}">
<script type="application/ld+json">${JSON.stringify(ldPlace)}</script>
<script type="application/ld+json">${JSON.stringify(ldBread)}</script>
</head>
<body class="page-park-detail">

<section class="page-hero page-hero--park">
  <div class="wrap">
    <div class="crumb"><a href="/${lang.dir}">${t.home}</a> / <a href="/${lang.dir}parks">${t.parks}</a> / ${esc(nameForCrumb)}</div>
    <div class="eyebrow">${esc(park.areaName)}</div>
    <h1>${esc(park.name)}</h1>
    ${park.en && decode(park.en) !== decode(park.name) ? `<p class="pk-hero-en">${esc(park.en)}</p>` : ''}
  </div>
</section>

<section class="section section--paper">
  <div class="wrap">
    <div class="nart">
      <div class="nart-main">
        <p class="nart-lede">${esc(park.desc)}</p>

        <div class="nart-block">
          <h2>${t.atGlance}</h2>
          <dl class="nart-facts">
            ${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}
          </dl>
        </div>

        <div class="nart-block">
          <h2>${t.recent}</h2>
          ${newsList}
        </div>

        ${sameInd.length ? `<div class="nart-block">
          <h2>${t.compare}</h2>
          <div class="table-wrap">
            <table class="pk-table">
              <thead><tr><th>${t.parkCol}</th><th>${t.areaCol}</th><th>${t.focusCol}</th><th>${t.fitCol}</th></tr></thead>
              <tbody>${cmpRows}</tbody>
            </table>
          </div>
        </div>` : ''}
      </div>

      <aside class="nart-side">
        ${sameArea.length ? `<div class="nart-sidecard">
          <h3>${t.nearby}</h3>
          ${sameArea.map(sideLink).join('')}
          <a class="nart-more" href="/${lang.dir}parks">${t.nextParks} →</a>
        </div>` : ''}
        ${sameIndSide.length ? `<div class="nart-sidecard">
          <h3>${t.sameSector}</h3>
          ${sameIndSide.slice(0, 4).map(sideLink).join('')}
        </div>` : ''}
        <div class="nart-sidecard">
          <h3>${t.next}</h3>
          <div class="nnext-grid">${links}</div>
        </div>
      </aside>
    </div>

    <p class="nart-crumb-foot">${esc(t.disclaimer)}</p>
  </div>
</section>

${sk.foot}`;
}

/* ---------- 主流程 ---------- */
const AVAILABLE = LANGS.filter(l => fs.existsSync(path.join(DIST, l.dir, 'parks.html')));
if (!AVAILABLE.length) {
  console.error('× dist 里没有 parks.html，先跑 build-dist.js');
  process.exit(1);
}

/* 英文页是 slug 的基准：park-en 不翻译，各语言顺序一致 */
const EN_CARDS = parseCards(fs.readFileSync(path.join(DIST, 'parks.html'), 'utf8'));
if (EN_CARDS.length !== 21) console.warn(`! 英文列表页解析到 ${EN_CARDS.length} 个园区（预期 21）`);

const SLUGS = EN_CARDS.map(c => slugify(c.en || c.name));
const dup = SLUGS.filter((s, i) => SLUGS.indexOf(s) !== i);
if (dup.length) { console.error('× slug 重复:', dup.join(', ')); process.exit(1); }

/* 旧页面先清掉，避免条目下线后留下孤儿页 */
for (const lang of AVAILABLE) {
  fs.rmSync(path.join(DIST, lang.dir, 'parks'), { recursive: true, force: true });
}

let pages = 0, lists = 0;

for (const lang of AVAILABLE) {
  const sk = skeleton(lang.dir);
  if (!sk) { console.warn('skip lang:', lang.dir || 'en'); continue; }

  const listFile = path.join(DIST, lang.dir, 'parks.html');
  const cards = parseCards(fs.readFileSync(listFile, 'utf8'));
  if (cards.length !== SLUGS.length) {
    console.warn(`! ${lang.dir || 'en'} 卡片数 ${cards.length} 与英文 ${SLUGS.length} 不一致，跳过`);
    continue;
  }

  const l10n = loadL10n(lang.data);

  /* 补齐 slug，并建立同区 / 同产业的索引 */
  const parks = cards.map((c, i) => ({ ...c, slug: SLUGS[i] }));

  for (const park of parks) {
    const sameArea = parks.filter(p => p !== park && p.area === park.area).slice(0, 4);
    const areaSlugs = new Set(sameArea.map(p => p.slug));
    /* 侧栏同产业列表里剔除已经出现在同区域列表中的载体，避免两块内容重复 */
    const sameInd = parks
      .filter(p => p !== park && p.ind.some(x => park.ind.includes(x)))
      .sort((a, b) => {
        const ai = a.ind.filter(x => park.ind.includes(x)).length;
        const bi = b.ind.filter(x => park.ind.includes(x)).length;
        return bi - ai;
      });
    const sameIndSide = sameInd.filter(p => !areaSlugs.has(p.slug));

    const html = parkHtml({
      lang, sk, park, slug: park.slug,
      news: newsFor(lang, park, l10n),
      sameArea, sameInd, sameIndSide, altLangs: AVAILABLE
    });

    const outDir = path.join(DIST, lang.dir, 'parks', park.slug);
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'index.html'), html);
    pages++;
  }

  /* 列表页：标题加详情链接 + 建 /parks/ 副本（外链常带尾斜杠） */
  const raw = fs.readFileSync(listFile, 'utf8');
  const linked = linkifyCards(raw, SLUGS).replace(/\/__LANG__/g, '/' + lang.dir);
  if (linked !== raw) { fs.writeFileSync(listFile, linked); lists++; }

  /* 副本深一层，相对资源引用改绝对路径；否则 /ja/parks/ 的 css/js 全部 404 */
  fs.mkdirSync(path.join(DIST, lang.dir, 'parks'), { recursive: true });
  fs.writeFileSync(
    path.join(DIST, lang.dir, 'parks', 'index.html'),
    rebaseAssets(fs.readFileSync(listFile, 'utf8'))
  );
}

console.log(`园区页生成完成：${pages} 张详情页 · ${SLUGS.length} 个载体 × ${AVAILABLE.length} 种语言 · ${lists} 张列表页加链`);
