#!/usr/bin/env node
/* ============================================================
   投资上海 · 投资动态维护脚本
   ------------------------------------------------------------
   用法：
     node scripts/update-news.js --check
         查看当前收录情况（总数、最新日期、按产业统计）

     node scripts/update-news.js --add new.json
         把 new.json 里的条目合并进 data/news.js（按 id 去重）

     node scripts/update-news.js --add new.json --date 2026-12-03
         同上去重合并，并把「数据更新于」改成指定日期

   new.json 格式：数组，元素字段如下（date/type/ind/area/title/summary 必填）
     [
       {
         "id": "2026-12-03-example",
         "date": "2026-12-03",
         "type": "开工",
         "ind": "ic",
         "area": "pudong",
         "foreign": false,
         "title": "某某项目在浦东开工",
         "summary": "一到两句话说明投资额、用地、产能或阶段。",
         "place": "浦东新区 · 张江",
         "amount": "10 亿元",
         "source": "上观新闻 · 2026-12-03"
       }
     ]
   ============================================================ */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const DATA_FILE = path.join(ROOT, 'data', 'news.js');

const TYPES = ['签约', '拿地', '开工', '投产', '启用', '开园', '运营', '落地', '认定', '政策', '数据', '启动', '揭牌', '预告'];
const INDS = ['ic', 'bio', 'ai', 'energy', 'mfg', 'digital', 'service', 'mixed'];
const AREAS = ['pudong', 'minhang', 'baoshan', 'lingang', 'hongqiao', 'hongkou', 'songjiang', 'jinshan', 'fengxian', 'citywide'];
const REQUIRED = ['date', 'type', 'ind', 'area', 'title', 'summary'];

function read() {
  const raw = fs.readFileSync(DATA_FILE, 'utf8');
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(raw, sandbox, { filename: DATA_FILE });
  const data = sandbox.window.SH_NEWS;
  if (!data || !Array.isArray(data.items)) throw new Error('data/news.js 结构异常：未导出 window.SH_NEWS.items');
  return JSON.parse(JSON.stringify(data));
}

function write(obj) {
  const header = `/* ============================================================
   投资上海 · 外商服务导航  —  投资动态数据源
   ------------------------------------------------------------
   更新方式：直接编辑本文件的 items 数组，或运行
   node scripts/update-news.js --add <json>
   日期支持精确到日（2026-12-01）或到月（2026-11）。
   ============================================================ */

`;
  fs.writeFileSync(DATA_FILE, header + 'window.SH_NEWS = ' + JSON.stringify(obj, null, 2) + ';\n', 'utf8');
}

function sortItems(items) {
  const key = (d) => (d.length === 7 ? d + '-01' : d);
  items.sort((a, b) => {
    const af = a.type === '预告' ? 1 : 0, bf = b.type === '预告' ? 1 : 0;
    if (af !== bf) return af - bf;
    return key(b.date).localeCompare(key(a.date));
  });
  return items;
}

function validate(item, i) {
  const errs = [];
  REQUIRED.forEach((k) => { if (!item[k]) errs.push(`#${i} 缺少字段 ${k}`); });
  if (item.date && !/^\d{4}-\d{2}(-\d{2})?$/.test(item.date)) errs.push(`#${i} date 格式应为 YYYY-MM 或 YYYY-MM-DD`);
  if (item.type && !TYPES.includes(item.type)) errs.push(`#${i} type「${item.type}」不在允许列表：${TYPES.join(' / ')}`);
  if (item.ind && !INDS.includes(item.ind)) errs.push(`#${i} ind「${item.ind}」不在允许列表：${INDS.join(' / ')}`);
  if (item.area && !AREAS.includes(item.area)) errs.push(`#${i} area「${item.area}」不在允许列表：${AREAS.join(' / ')}`);
  if (!item.id && item.date) item.id = item.date + '-' + String(item.title || '').slice(0, 6);
  return errs;
}

function check() {
  const data = read();
  const items = data.items || [];
  const byInd = {};
  items.forEach((it) => { byInd[it.ind] = (byInd[it.ind] || 0) + 1; });
  console.log('数据更新于：' + data.updated);
  console.log('收录条目：' + items.length + ' 条');
  console.log('最新条目：' + items[0].date + '　' + items[0].title);
  console.log('按产业：' + Object.keys(byInd).map((k) => k + '=' + byInd[k]).join('　'));
  console.log('外资项目：' + items.filter((i) => i.foreign).length + ' 条');
  const dup = items.map((i) => i.id).filter((v, i, a) => a.indexOf(v) !== i);
  if (dup.length) console.log('⚠ 重复 id：' + dup.join(', '));
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--check') || args.length === 0) return check();

  const addIdx = args.indexOf('--add');
  if (addIdx < 0) {
    console.log('用法：node scripts/update-news.js [--check | --add <json> [--date YYYY-MM-DD]]');
    return;
  }

  const src = args[addIdx + 1];
  if (!src) throw new Error('--add 后面需要跟 json 文件路径');
  const incoming = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), src), 'utf8'));
  const list = Array.isArray(incoming) ? incoming : [incoming];

  const errs = [];
  list.forEach((it, i) => errs.push(...validate(it, i)));
  if (errs.length) {
    console.error('校验失败，未写入：');
    errs.forEach((e) => console.error('  - ' + e));
    process.exit(1);
  }

  const data = read();
  const seen = new Set(data.items.map((i) => i.id));
  let added = 0, skipped = 0;
  list.forEach((it) => {
    if (seen.has(it.id)) { skipped++; return; }
    data.items.push(it);
    seen.add(it.id);
    added++;
  });

  data.items = sortItems(data.items);
  const dateIdx = args.indexOf('--date');
  data.updated = dateIdx > -1 ? args[dateIdx + 1] : new Date().toISOString().slice(0, 10);

  write(data);
  console.log(`已写入 data/news.js：新增 ${added} 条，跳过重复 ${skipped} 条，当前共 ${data.items.length} 条`);
  console.log('数据更新于 ' + data.updated + '，刷新页面即可看到。');
}

main();
