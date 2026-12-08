#!/usr/bin/env node
/* ============================================================
   生成繁體中文詞典  —  scripts/make-zh-hant.js
   ------------------------------------------------------------
   源語言是簡體中文（src/*.html），因此 zh-hant 不需要人工翻譯，
   由 OpenCC 的 cn→twp（含臺灣詞彙替換）轉換，再套用人工校正表。

   用法：node scripts/make-zh-hant.js
         node scripts/i18n.js build zh-hant
   ============================================================ */

const fs = require('fs');
const path = require('path');
const OpenCC = require('opencc-js');

const ROOT = path.resolve(__dirname, '..');
const I18N = path.join(ROOT, 'i18n');
const OUT = path.join(I18N, 'zh-hant');
const PAGES = ['index', 'channels', 'industry', 'parks', 'news', 'departments', 'roadmap', 'contact'];

const convert = OpenCC.Converter({ from: 'cn', to: 'twp' });

/* 人工校正：OpenCC 轉出來在臺灣語境下不自然的寫法 */
const FIX = [
  [/平臺/g, '平台'],
  [/檯/g, '台'],
  [/裏/g, '裡'],
  [/妳/g, '你'],
  [/您們/g, '你們'],
  [/預計於/g, '預計'],
  // 「制」在部分詞中應作「製」
  [/制作/g, '製作'],
  [/制造/g, '製造'],
  [/制成/g, '製成'],
  [/制品/g, '製品'],
  [/复制/g, '複製'],
  [/定制/g, '訂製'],
  [/印制/g, '印製'],
];

/* 保留原樣的片段：HTML 標籤、屬性值、數字單位組合等 */
function zhHant(text) {
  // 先把 HTML 標籤挖出來，避免轉換影響屬性值（class 名、URL）
  const parts = [];
  const guarded = String(text).replace(/<[^>]+>/g, (m) => {
    parts.push(m);
    return '\u0000' + (parts.length - 1) + '\u0000';
  });

  let out = convert(guarded);
  FIX.forEach(([re, to]) => { out = out.replace(re, to); });

  return out.replace(/\u0000(\d+)\u0000/g, (m, i) => parts[Number(i)]);
}

fs.mkdirSync(OUT, { recursive: true });

/* ---------- 1. 頁面詞典 ---------- */
const byPage = JSON.parse(fs.readFileSync(path.join(I18N, '_keys.by-page.json'), 'utf8'));
let total = 0;

PAGES.forEach((page) => {
  const keys = byPage[page] || [];
  const dict = {};
  keys.forEach((k) => { dict[k] = zhHant(k); });
  fs.writeFileSync(path.join(OUT, page + '.json'), JSON.stringify(dict, null, 1) + '\n', 'utf8');
  total += Object.keys(dict).length;
  console.log('  ' + page.padEnd(12) + Object.keys(dict).length + ' 條');
});

/* ---------- 2. 動態新聞詞典 ---------- */
const vm = require('vm');
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'data', 'news.js'), 'utf8'), sandbox);
const news = sandbox.window.SH_NEWS;

const newsDict = { ind: {}, area: {}, sources: {}, items: {} };
const base = JSON.parse(fs.readFileSync(path.join(I18N, 'news', 'en.json'), 'utf8'));

// ind / area：鍵為代碼，值為中文名
[['ind', {}], ['area', {}]].forEach(([sec]) => {
  Object.keys(base[sec] || {}).forEach((code) => {
    // 從原始數據裡找不到中文名，改用 en.json 的鍵對照：這裡直接用已知中文名表
    newsDict[sec][code] = null;
  });
});

// 中文名表（與 data/news.js 中的渲染標籤一致）
const IND_CN = { ic: '集成电路', bio: '生物医药', ai: '人工智能', energy: '新能源与低碳', mfg: '高端装备与智能制造', digital: '数字经济', service: '专业服务', mixed: '综合' };
const AREA_CN = { pudong: '浦东新区', minhang: '闵行区', baoshan: '宝山区', lingang: '临港新片区', hongqiao: '虹桥商务区', hongkou: '虹口区', citywide: '全市' };
Object.keys(IND_CN).forEach((c) => { if (base.ind[c]) newsDict.ind[c] = zhHant(IND_CN[c]); });
Object.keys(AREA_CN).forEach((c) => { if (base.area[c]) newsDict.area[c] = zhHant(AREA_CN[c]); });

// sources：鍵是中文原文（用作查表），值轉繁體
Object.keys(base.sources || {}).forEach((k) => { newsDict.sources[k] = zhHant(k); });

// items：從原始中文新聞轉換
(news.items || []).forEach((it) => {
  newsDict.items[it.id] = {
    type: zhHant(it.type || ''),
    title: zhHant(it.title || ''),
    place: zhHant(it.place || ''),
    amount: zhHant(it.amount || ''),
    summary: zhHant(it.summary || ''),
  };
});

fs.mkdirSync(path.join(I18N, 'news'), { recursive: true });
fs.writeFileSync(path.join(I18N, 'news', 'zh-hant.json'), JSON.stringify(newsDict, null, 1) + '\n', 'utf8');

console.log('\n繁體詞典完成：頁面 ' + total + ' 條 + 新聞 ' +
  Object.keys(newsDict.items).length + ' 條');
