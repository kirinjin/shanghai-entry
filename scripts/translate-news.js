#!/usr/bin/env node
/* ============================================================
   投资动态 · 多语言翻译
   ------------------------------------------------------------
   把 data/news.js 里新增的条目，翻译成 7 种语言，写入
   i18n/news/<lang>.json（只补缺失的 id，已译的不会重复花钱）。

   用法：
     node scripts/translate-news.js            # 补译缺失条目
     node scripts/translate-news.js --force    # 全部重译
     node scripts/translate-news.js --dry      # 只列出缺哪些

   环境变量：
     DEEPSEEK_API_KEY   必填
     DEEPSEEK_MODEL     可选，默认 deepseek-chat
   ============================================================ */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const DATA_FILE = path.join(ROOT, 'data', 'news.js');
const NEWS_DIR = path.join(ROOT, 'i18n', 'news');

const API_KEY = (process.env.DEEPSEEK_API_KEY || '').trim();
const MODEL = (process.env.DEEPSEEK_MODEL || 'deepseek-chat').trim();
const API_URL = (process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, '') + '/chat/completions';

const LANGS = {
  'zh-hant': '繁體中文（台灣用語，不要出現簡體字）',
  ja: '日本語（敬体，ビジネス文書向け）',
  ko: '한국어（격식체, 비즈니스 문서체）',
  es: 'español（España, registro formal）',
  pt: 'português（Brasil, registro formal）',
  de: 'Deutsch（Sie-Form, sachlich）',
  en: 'English（concise business English）'
};

const TYPE_MAP = {
  签约: { en: 'Signing', ja: '契約締結', ko: '협약 체결', es: 'Firma', pt: 'Assinatura', de: 'Vertragsunterzeichnung', 'zh-hant': '簽約' },
  拿地: { en: 'Land acquisition', ja: '用地取得', ko: '토지 취득', es: 'Compra de terreno', pt: 'Compra de terreno', de: 'Grundstückskauf', 'zh-hant': '拿地' },
  开工: { en: 'Construction start', ja: '着工', ko: '착공', es: 'Inicio de obras', pt: 'Início das obras', de: 'Baubeginn', 'zh-hant': '開工' },
  投产: { en: 'Production start', ja: '生産開始', ko: '생산 개시', es: 'Inicio de producción', pt: 'Início da produção', de: 'Produktionsstart', 'zh-hant': '投產' },
  启用: { en: 'Opening', ja: '供用開始', ko: '가동 개시', es: 'Puesta en marcha', pt: 'Entrada em operação', de: 'Inbetriebnahme', 'zh-hant': '啟用' },
  开园: { en: 'Park opening', ja: '園区開園', ko: '단지 개원', es: 'Inauguración del parque', pt: 'Inauguração do parque', de: 'Parkeröffnung', 'zh-hant': '開園' },
  运营: { en: 'Operations', ja: '運営開始', ko: '운영 개시', es: 'Operación', pt: 'Operação', de: 'Betriebsstart', 'zh-hant': '運營' },
  落地: { en: 'Landing', ja: '進出決定', ko: '유치', es: 'Instalación', pt: 'Instalação', de: 'Ansiedlung', 'zh-hant': '落地' },
  认定: { en: 'Certification', ja: '認定', ko: '인정', es: 'Certificación', pt: 'Certificação', de: 'Zertifizierung', 'zh-hant': '認定' },
  政策: { en: 'Policy', ja: '政策', ko: '정책', es: 'Política', pt: 'Política', de: 'Politik', 'zh-hant': '政策' },
  数据: { en: 'Data', ja: '統計', ko: '통계', es: 'Datos', pt: 'Dados', de: 'Daten', 'zh-hant': '數據' },
  启动: { en: 'Launch', ja: '始動', ko: '출범', es: 'Lanzamiento', pt: 'Lançamento', de: 'Start', 'zh-hant': '啟動' },
  揭牌: { en: 'Unveiling', ja: '除幕', ko: '제막', es: 'Desvelamiento', pt: 'Descerramento', de: 'Enthüllung', 'zh-hant': '揭牌' },
  预告: { en: 'Upcoming', ja: '予告', ko: '예고', es: 'Anuncio', pt: 'Anúncio', de: 'Ankündigung', 'zh-hant': '預告' }
};

/* 枚举 code → 中文名。新增区域或产业时在此补一行，脚本会自动翻译到七种语言，
   同时要同步 scripts/update-news.js 的白名单与 assets/news.js 的默认映射。 */
const AREA_ZH = {
  pudong: '浦东新区', minhang: '闵行区', baoshan: '宝山区',
  lingang: '临港新片区', hongqiao: '虹桥国际中央商务区', hongkou: '虹口区',
  songjiang: '松江区', jinshan: '金山区', fengxian: '奉贤区', citywide: '全市'
};
const IND_ZH = {
  ic: '集成电路', bio: '生物医药', ai: '人工智能', energy: '新能源与绿色低碳',
  mfg: '高端装备与智能制造', digital: '数字经济', service: '专业服务', mixed: '综合'
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function loadData() {
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(DATA_FILE, 'utf8'), sandbox, { filename: DATA_FILE });
  return JSON.parse(JSON.stringify(sandbox.window.SH_NEWS));
}

function loadLangFile(lang) {
  const f = path.join(NEWS_DIR, lang + '.json');
  if (!fs.existsSync(f)) return { ind: {}, area: {}, sources: {}, labels: {}, issue: '', items: {} };
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}

function saveLangFile(lang, obj) {
  fs.mkdirSync(NEWS_DIR, { recursive: true });
  fs.writeFileSync(path.join(NEWS_DIR, lang + '.json'), JSON.stringify(obj, null, 2) + '\n', 'utf8');
}

async function chat(messages, maxTokens = 2000) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + API_KEY },
        body: JSON.stringify({ model: MODEL, messages, temperature: 0.2, max_tokens: maxTokens, response_format: { type: 'json_object' } }),
        signal: AbortSignal.timeout(120000)
      });
      if (!res.ok) throw new Error('API ' + res.status + ' ' + (await res.text()).slice(0, 160));
      const j = await res.json();
      return JSON.parse((j.choices?.[0]?.message?.content || '{}').replace(/^```json\s*|```$/g, '').trim());
    } catch (e) {
      if (attempt === 2) throw e;
      await sleep(2500 * (attempt + 1));
    }
  }
}

/* 一条新闻 → 7 种语言 */
async function translateItem(item, langs) {
  const sys = `你是专业的投资促进领域译员。把给定的上海投资项目动态翻译成若干语言。

要求：
- 只翻译，不增删信息，不改数字与单位（金额、亩、平方米、亿元等保持原值，只按目标语言习惯调整数字格式）。
- title 保持新闻标题体，不超过 60 个字符。
- summary 保持 1-2 句，信息完整。
- place 是地点（如「浦东新区 · 张江」），按目标语言音译区名与园区名。
- amount 是投资额或用地规模，原文为空则返回空字符串。
- 品牌「投资上海」译作 Invest Shanghai。
- 不要在译文里出现任何汉字（繁體中文和日本語除外）。
- 原文里的中文口号、活动名、栏目名、板块名（如「商旅临距离」「文商旅体」）必须意译或音译成目标语言，**绝对不能原样保留汉字**。

返回 JSON，键是语言代码，值含 title/summary/place/amount。`;

  const user = `原文：
title: ${item.title}
summary: ${item.summary}
place: ${item.place || ''}
amount: ${item.amount || ''}

目标语言：
${Object.entries(langs).map(([k, v]) => `- ${k}: ${v}`).join('\n')}`;

  const out = await chat([{ role: 'system', content: sys }, { role: 'user', content: user }], 2400);

  const cjkOf = (rec) => (String(rec.title) + String(rec.summary) + String(rec.place)).match(/[\u4e00-\u9fff]/g);

  // 校验：非中日语言不得残留汉字
  const bad = [];
  for (const lang of Object.keys(langs)) {
    const rec = out[lang];
    if (!rec || !rec.title) { bad.push({ lang, why: '缺少译文' }); continue; }
    if (lang === 'zh-hant' || lang === 'ja') continue;
    const cjk = cjkOf(rec);
    if (cjk) bad.push({ lang, why: cjk.slice(0, 6).join('') });
  }
  if (!bad.length) return out;

  // 只对不合格的语言重译一次，而不是整条报废
  console.log('    重译 ' + bad.map((b) => b.lang + '(' + b.why + ')').join(' / '));
  const fix = await chat([
    { role: 'system', content: sys },
    {
      role: 'user',
      content: user +
        '\n\n上一次输出在这些语言里残留了汉字，必须改成目标语言：' +
        bad.map((b) => `${b.lang}（违规字符：${b.why}）`).join('；') +
        '\n中文口号、活动名、栏目名一律意译或音译，不得保留任何汉字。'
    }
  ], 2400);

  for (const b of bad) {
    const rec = fix[b.lang];
    if (!rec || !rec.title) continue;
    if (b.lang !== 'zh-hant' && b.lang !== 'ja' && cjkOf(rec)) continue;
    out[b.lang] = rec;
  }

  const missing = Object.keys(langs).filter((l) => !out[l] || !out[l].title);
  if (missing.length) {
    console.log('    ::warning:: 这些语言重译后仍不达标，本条按缺失处理：' + missing.join(','));
    missing.forEach((l) => delete out[l]);
  }
  return out;
}

/* 新增来源名 → 各语言译名 */
async function translateSources(names, langs) {
  if (!names.length) return {};
  const sys = '把给定的中文媒体/机构名翻译成指定语言，保持媒体名的通行译法，不要加书名号。返回 JSON：{语言代码: {中文名: 译名}}。';
  const user = `名单：${names.join('、')}\n语言：${Object.keys(langs).join(', ')}`;
  return await chat([{ role: 'system', content: sys }, { role: 'user', content: user }], 1200);
}

/* 新增区域/产业枚举 → 各语言译名，返回 {语言: {中文名: 译名}} */
async function translateEnums(areaCodes, indCodes, langs) {
  const names = [...areaCodes.map((c) => AREA_ZH[c]), ...indCodes.map((c) => IND_ZH[c])].filter(Boolean);
  if (!names.length) return {};
  const sys = `把给定的上海区域名与产业分类名翻译成指定语言。
区域名用当地通行音译，保留行政层级含义（如 District / Bezirk / 구）；产业名用行业通用术语。
返回 JSON：{语言代码: {中文名: 译名}}。不得出现汉字（繁體中文与日本語除外）。`;
  const user = `名单：${names.join('、')}

语言：
${Object.keys(langs).map((k) => `- ${k}: ${langs[k]}`).join('\n')}`;
  return await chat([{ role: 'system', content: sys }, { role: 'user', content: user }], 1500);
}

async function main() {
  const args = process.argv.slice(2);
  const dry = args.includes('--dry');
  const force = args.includes('--force');

  if (!API_KEY && !dry) {
    console.error('缺少 DEEPSEEK_API_KEY');
    process.exit(1);
  }

  const data = loadData();
  const items = data.items || [];
  console.log('数据源共 ' + items.length + ' 条');

  // 统计各语言缺哪些
  const files = {};
  const missing = {};
  for (const lang of Object.keys(LANGS)) {
    files[lang] = loadLangFile(lang);
    files[lang].items = files[lang].items || {};
    missing[lang] = items.filter((it) => force || !files[lang].items[it.id]);
    console.log(`  ${lang.padEnd(8)} 已译 ${Object.keys(files[lang].items).length}，缺 ${missing[lang].length}`);
  }

  const todo = items.filter((it) => Object.keys(LANGS).some((l) => force || !files[l].items[it.id]));

  if (dry) {
    todo.forEach((it) => console.log('  · ' + it.date + ' ' + it.title.slice(0, 40)));
    return;
  }

  /* 0. 新区域/产业枚举：有的语言缺译名时一次性补齐 */
  const langKeys = Object.keys(LANGS);
  const areaCodes = [...new Set(items.map((i) => i.area).filter(Boolean))]
    .filter((c) => langKeys.some((l) => !(files[l].area || {})[c]));
  const indCodes = [...new Set(items.map((i) => i.ind).filter(Boolean))]
    .filter((c) => langKeys.some((l) => !(files[l].ind || {})[c]));
  const unknownEnum = [...areaCodes.filter((c) => !AREA_ZH[c]), ...indCodes.filter((c) => !IND_ZH[c])];
  if (unknownEnum.length) {
    console.log('⚠ 这些枚举未在 AREA_ZH / IND_ZH 登记，已跳过：' + unknownEnum.join(', '));
  }

  let enumDirty = false;
  const usableAreas = areaCodes.filter((c) => AREA_ZH[c]);
  const usableInds = indCodes.filter((c) => IND_ZH[c]);
  if (usableAreas.length || usableInds.length) {
    try {
      const tr = await translateEnums(usableAreas, usableInds, LANGS);
      for (const l of langKeys) {
        files[l].area = files[l].area || {};
        files[l].ind = files[l].ind || {};
        usableAreas.forEach((c) => { files[l].area[c] = tr[l]?.[AREA_ZH[c]] || AREA_ZH[c]; });
        usableInds.forEach((c) => { files[l].ind[c] = tr[l]?.[IND_ZH[c]] || IND_ZH[c]; });
      }
      enumDirty = true;
      console.log('补全新枚举：' + [...usableAreas, ...usableInds].join(', '));
    } catch (e) {
      console.log('枚举翻译失败（保留中文占位）：' + e.message);
    }
  }

  if (!todo.length) {
    if (enumDirty) {
      for (const l of langKeys) saveLangFile(l, files[l]);
      console.log('本次仅补全枚举，已保存。');
    } else {
      console.log('所有条目均已翻译，无需处理。');
    }
    return;
  }

  /* 1. 新来源名 */
  const known = new Set();
  for (const lang of Object.keys(LANGS)) Object.keys(files[lang].sources || {}).forEach((k) => known.add(k));
  const newSources = [...new Set(items.map((i) => String(i.source || '').split(' · ')[0]))].filter((n) => n && !known.has(n));
  if (newSources.length) {
    console.log('新增来源：' + newSources.join('、'));
    try {
      const tr = await translateSources(newSources, LANGS);
      for (const lang of Object.keys(LANGS)) {
        files[lang].sources = files[lang].sources || {};
        newSources.forEach((n) => { files[lang].sources[n] = tr[lang]?.[n] || n; });
      }
    } catch (e) {
      console.log('来源翻译失败（保留原名）：' + e.message);
    }
  }

  /* 2. 逐条翻译 */
  let ok = 0, fail = 0;
  for (const it of todo) {
    try {
      const tr = await translateItem(it, LANGS);
      const skipped = [];
      for (const lang of Object.keys(LANGS)) {
        if (!tr[lang]) { skipped.push(lang); continue; }
        files[lang].items[it.id] = {
          type: TYPE_MAP[it.type]?.[lang] || it.type,
          title: tr[lang].title,
          place: tr[lang].place || '',
          amount: tr[lang].amount || '',
          summary: tr[lang].summary
        };
      }
      ok++;
      console.log(`  ✓ ${it.id} ${it.title.slice(0, 30)}` + (skipped.length ? `（缺 ${skipped.join(',')}）` : ''));
      await sleep(400);
    } catch (e) {
      fail++;
      console.log(`  ✗ ${it.id} ${e.message}`);
    }
  }

  for (const lang of Object.keys(LANGS)) saveLangFile(lang, files[lang]);
  console.log(`\n完成：成功 ${ok} 条，失败 ${fail} 条`);
  // 单条失败不再阻断整条流水线：还有成功的条目就照常发布，全部失败才中止
  if (fail && ok === 0) {
    console.log('::error:: 全部条目翻译失败，中止发布');
    process.exit(1);
  }
  if (fail) console.log(`::warning:: ${fail} 条翻译失败已跳过，其余条目正常发布`);
}

main().catch((e) => { console.error('翻译失败：' + e.message); process.exit(1); });
