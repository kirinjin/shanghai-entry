/* 一次性品牌迁移：站点自身品牌「投资上海 · 外商服务导航」→「Shanghai Entry」
   注意：「投资上海」同时是市投促办官方平台名，正文中的官方引用一律不动。
   仅处理：logo 主名、页脚品牌行、页面 title、版权行。
   用法：node scripts/rebrand.js（可重复执行，幂等） */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const BRAND = 'Shanghai Entry';

/* ---------- 1. 源 HTML ---------- */
const srcDir = path.join(ROOT, 'src');
let srcHits = 0;

for (const f of fs.readdirSync(srcDir).filter(n => n.endsWith('.html'))) {
  const p = path.join(srcDir, f);
  const before = fs.readFileSync(p, 'utf8');
  let html = before
    // logo 主名（副标保留，作 SEO 描述）；源文件里 strong 与 span 之间有换行，用空白通配
    .replace(/<strong>投资上海<\/strong>(\s*)<span>Invest Shanghai Guide<\/span>/g,
             `<strong>${BRAND}</strong>$1<span>Invest Shanghai Guide</span>`)
    // 页脚品牌行
    .replace(/<strong>投资上海 · 外商服务导航<\/strong>/g, `<strong>${BRAND}</strong>`)
    // 页面 title
    .replace(/\| 投资上海 · 外商服务导航<\/title>/g, `| ${BRAND}</title>`)
    // 首页 title 以品牌开头的情况
    .replace(/<title>投资上海 · 外商服务导航 \| /g, `<title>${BRAND} | `)
    // 版权行
    .replace(/© 2026 投资上海 · 外商服务导航/g, `© 2026 ${BRAND}`);
  if (html !== before) { fs.writeFileSync(p, html); srcHits++; }
}

/* ---------- 2. 英文词典键与值 ---------- */
const enDir = path.join(ROOT, 'i18n', 'en');
let dictHits = 0;

const isValidKey = k =>
  k === '投资上海' ||
  k === '投资上海 · 外商服务导航' ||
  k === '<strong>投资上海</strong> <span>Invest Shanghai Guide</span>' ||
  k.startsWith('投资上海 · 外商服务导航 | ') ||
  k.endsWith(' | 投资上海 · 外商服务导航') ||
  k.includes('© 2026 投资上海 · 外商服务导航');

function migrateKey(k) {
  if (k === '<strong>投资上海</strong> <span>Invest Shanghai Guide</span>') {
    return `<strong>${BRAND}</strong> <span>Invest Shanghai Guide</span>`;
  }
  return k.split('投资上海 · 外商服务导航').join(BRAND).split('投资上海').join(BRAND);
}

function migrateValue(v) {
  // 只改品牌位置的英文写法，正文里指官方平台的 "Invest Shanghai site / Week" 不受影响
  return v
    .replace('<strong>Invest Shanghai</strong>', `<strong>${BRAND}</strong>`)
    .replace('Invest Shanghai · Foreign Investment Guide', BRAND)
    .replace(/Invest Shanghai Guide\b/g, BRAND)
    .replace('© 2026 Invest Shanghai', `© 2026 ${BRAND}`);
}

for (const f of fs.readdirSync(enDir).filter(n => n.endsWith('.json'))) {
  const p = path.join(enDir, f);
  const raw = fs.readFileSync(p, 'utf8');
  const obj = JSON.parse(raw);
  const out = {};
  let changed = false;

  for (const [k, v] of Object.entries(obj)) {
    if (isValidKey(k)) {
      out[migrateKey(k)] = migrateValue(v);
      changed = true;
    } else {
      out[k] = v;
    }
  }
  if (changed) {
    fs.writeFileSync(p, JSON.stringify(out, null, 1) + '\n');
    dictHits++;
  }
}

console.log(`rebrand: ${srcHits} html files · ${dictHits} dictionaries migrated`);
