#!/usr/bin/env node
/* ============================================================
   社媒文案生成  —  scripts/social-copy.js
   ------------------------------------------------------------
   为每条投资动态生成英文社媒文案，缓存到 data/social-copy.json。
   已生成的不会重复调用模型（省钱、可复现）；--force 强制重写。

   模型只负责两件事：一句钩子（hook）+ 一句判断（why）。
   正文结构、链接、话题标签由脚本拼接，保证稳定可控。

   环境变量：
     DEEPSEEK_API_KEY   必填（--dry 可缺）
     DEEPSEEK_MODEL     默认 deepseek-chat
   用法：
     node scripts/social-copy.js            # 补齐缺失的文案
     node scripts/social-copy.js --dry      # 只列出缺哪些
     node scripts/social-copy.js --force    # 全部重写
     node scripts/social-copy.js --rebuild  # 复用已存 hook/why 重拼正文（不调模型）
     node scripts/social-copy.js --limit 3  # 本次最多生成 3 条
   ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const DATA_FILE = path.join(ROOT, 'data', 'news.js');
const EN_FILE = path.join(ROOT, 'i18n', 'news', 'en.json');
const CACHE = path.join(ROOT, 'data', 'social-copy.json');

const SITE = 'https://shanghaientry.com';
const API_KEY = (process.env.DEEPSEEK_API_KEY || '').trim();
const MODEL = (process.env.DEEPSEEK_MODEL || 'deepseek-chat').trim();
const API_URL = (process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, '') + '/chat/completions';

const args = process.argv.slice(2);
const DRY = args.includes('--dry');
const FORCE = args.includes('--force');
const FALLBACK = args.includes('--fallback');
const REBUILD = args.includes('--rebuild');
const limitIdx = args.indexOf('--limit');
const LIMIT = limitIdx >= 0 ? parseInt(args[limitIdx + 1], 10) || 3 : 5;

function loadNews() {
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(DATA_FILE, 'utf8'), ctx);
  return ctx.window.SH_NEWS || { items: [] };
}
function loadEn() {
  try { return JSON.parse(fs.readFileSync(EN_FILE, 'utf8')); } catch { return { items: {} }; }
}
function loadCache() {
  try { return JSON.parse(fs.readFileSync(CACHE, 'utf8')); } catch { return { items: {} }; }
}
function saveCache(c) {
  c.items = c.items || {};
  fs.writeFileSync(CACHE, JSON.stringify(c, null, 2) + '\n', 'utf8');
}

/* 用英文译文做底稿，中文原文只作参考 */
function brief(item, en) {
  const t = (en.items || {})[item.id] || {};
  return {
    id: item.id,
    date: item.date,
    // 文案是英文，元信息一律取英文译文，缺失才回落原文
    type: t.type || item.type,
    place: t.place || item.place || '',
    amount: t.amount || item.amount || '',
    title: t.title || item.title,
    summary: t.summary || item.summary,
    source: item.source || ''
  };
}

const SYSTEM = `You write short social copy for an independent Shanghai FDI advisory. Audience: foreign executives, site-selection consultants, corporate counsel deciding where to put a China entity.

Voice: factual, restrained, no hype, no exclamation marks, no "revolutionary/groundbreaking/game-changing". Never claim government affiliation. Do not invent numbers — use only what the input gives you.

Return STRICT JSON only, no markdown fence:
{"hook":"...","why":"..."}

hook: one sentence, max 95 characters, leads with the most decision-relevant fact (who/what/where/how much). Present tense where natural.
why: one sentence, max 160 characters, states why this matters to someone deciding on a Shanghai footprint. Add judgment, not repetition of the fact.`;

async function askModel(batch) {
  const payload = {
    model: MODEL,
    temperature: 0.5,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: SYSTEM },
      {
        role: 'user',
        content: `Write copy for each item below. Return {"results":[{"id":"...","hook":"...","why":"..."}]} with the same number of entries.\n\n` +
          JSON.stringify(batch.map((b) => ({
            id: b.id, date: b.date, type: b.type, place: b.place,
            amount: b.amount, title: b.title, summary: b.summary
          })), null, 1)
      }
    ]
  };
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error('模型调用失败 ' + res.status + ' ' + JSON.stringify(json).slice(0, 300));
  const text = json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content;
  const clean = String(text || '').replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const parsed = JSON.parse(clean);
  return Array.isArray(parsed) ? parsed : (parsed.results || []);
}

const HASHTAGS_FB = '#Shanghai #FDI #ChinaMarketEntry';
const HASHTAGS_X = '#Shanghai #FDI';
/* Instagram 靠标签分发，比 FB 多给几档；单帖上限 30 个，8 个足够精准 */
const HASHTAGS_IG = '#Shanghai #FDI #ChinaBusiness #MarketEntry #ShanghaiBusiness '
  + '#ForeignInvestment #InvestInChina #YangtzeRiverDelta';
/* IG 正文里的网址不可点，行业通行做法是「链接放主页」，正文只留站点名做记忆点 */
const IG_BIO = 'Full detail and sources in bio → shanghaientry.com';

/* hook 截断：能留整句就留整句，超长再按词边界退，且不留 of/with 这类悬空词。
   原来 fallback 直接 slice(0,95)，把 "...total investment of about RMB 1.162 billion"
   切成 "...total investment of"，读起来像断线。 */
const DANGLING = new Set(['of', 'with', 'the', 'a', 'an', 'and', 'in', 'at', 'for', 'to',
  'on', 'by', 'from', 'as', 'that', 'which', 'its', 'their', 'about', 'over', 'into']);
function trimHook(text, max = 150) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const first = s.split(/(?<=[.!?])\s+/)[0] || s;
  if (first.length <= max) return first;
  let cut = first.slice(0, max);
  cut = cut.slice(0, cut.lastIndexOf(' '));
  // 尾词是介词/冠词就再退一个词，避免 "… investment of"
  for (let i = 0; i < 3; i++) {
    const w = cut.slice(cut.lastIndexOf(' ') + 1).toLowerCase().replace(/[^a-z]/g, '');
    if (!DANGLING.has(w)) break;
    cut = cut.slice(0, cut.lastIndexOf(' '));
  }
  return cut.replace(/[,\-–—:;]$/, '') + '…';
}

/* 正文摘要按整句截到 380 字符，避免 feed 里一屏全是字 */
function trimSummary(text, max = 380) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const parts = s.split(/(?<=[.!?])\s+/).filter(Boolean);
  let out = '';
  for (const p of parts) {
    const cand = out ? out + ' ' + p : p;
    if (cand.length > max) break;
    out = cand;
  }
  return out || s.slice(0, max).replace(/\s\S*$/, '') + '…';
}

/* 正文统一拼装：钩子 / 摘要 / 判断句 / 元信息 / 收尾行 / 标签。
   三个平台共用这套结构，只换收尾行与标签，改一次全平台一致。 */
function compose(hook, summary, why, meta, tail, tags) {
  const lines = [hook, '', summary, ''];
  if (why) lines.push('Why it matters: ' + why, '');
  lines.push(meta);
  if (tail) lines.push(tail);
  lines.push('', tags);
  return lines.join('\n');
}

/* 裁正文但整段保留标签：原来直接 slice(0,260)，末尾会被截成 "#Shanghai "
   这种半个标签，等于白发。 */
function fitWithTags(body, tags, max) {
  const full = body + '\n\n' + tags;
  if (full.length <= max) return full;
  let cut = body.slice(0, Math.max(0, max - tags.length - 4));
  cut = cut.slice(0, cut.lastIndexOf(' '));
  return cut.replace(/[,\-–—:;]$/, '') + '…\n\n' + tags;
}

function assemble(b, hook, why) {
  hook = trimHook(hook);
  const meta = [b.place, b.type, b.date].filter(Boolean).join(' · ');
  const summary = trimSummary(b.summary);

  const caption = compose(hook, summary, why, meta,
    'Details and sources → ' + `${SITE}/news?utm_source=facebook&utm_medium=social&utm_campaign=dealflow`,
    HASHTAGS_FB);

  // Instagram：不放 URL（点不了），改「链接放主页」
  const igCaption = compose(hook, summary, why, meta, IG_BIO, HASHTAGS_IG);

  // X 按条计费且带链接单价高一个量级，正文不放 URL，链接放账号简介
  const xBody = [hook, '', why || null, why ? '' : null, meta].filter((l) => l !== null).join('\n');

  return {
    hook,
    why: why || '',
    caption,
    ig_caption: igCaption,
    x_text: fitWithTags(xBody, HASHTAGS_X, 280),
    source: why ? 'model' : 'fallback',
    generated: new Date().toISOString().slice(0, 10)
  };
}

async function main() {
  const news = loadNews();
  const en = loadEn();
  const cache = loadCache();
  cache.items = cache.items || {};

  const items = (news.items || []).filter((i) => i.type !== '预告');
  const missing = items.filter((i) => FORCE || !cache.items[i.id]);
  console.log(`条目 ${items.length}，已有文案 ${Object.keys(cache.items).length}，待生成 ${missing.length}`);

  /* --rebuild：不调模型，用已存的 hook / why 重新拼装正文。
     新增平台（比如这次的 Instagram）或改了正文结构，一条命令全量刷新，零模型成本。 */
  if (REBUILD) {
    const byId = new Map(items.map((i) => [i.id, i]));
    let n = 0;
    for (const [id, c] of Object.entries(cache.items)) {
      const it = byId.get(id);
      if (!it || !c.hook) continue;
      const fresh = assemble(brief(it, en), c.hook, c.why || '');
      cache.items[id] = Object.assign(fresh, { generated: c.generated || fresh.generated });
      n += 1;
    }
    saveCache(cache);
    console.log(`已按现有 hook/why 重建 ${n} 条文案（未调用模型）`);
    return;
  }

  if (!missing.length) { console.log('文案已齐，无新增。'); return; }
  if (DRY) { missing.forEach((i) => console.log('  缺:', i.id)); return; }
  if (!API_KEY) {
    if (!FALLBACK) {
      console.error('缺少 DEEPSEEK_API_KEY；没有密钥时加 --fallback 可生成不含判断句的基础文案');
      process.exit(1);
    }
    let basic = 0;
    for (const it of missing.slice(0, LIMIT)) {
      const b = brief(it, en);
      cache.items[it.id] = assemble(b, b.title, '');
      basic += 1;
    }
    saveCache(cache);
    console.log(`\n无密钥，已写入基础文案 ${basic} 条（标题 + 摘要，无 Why it matters）`);
    console.log('提示：配 DEEPSEEK_API_KEY 后跑 --force 可补上判断句，文案质量差别很大。');
    return;
  }

  /* 分批调用：一次塞 20 多条进去，模型容易在 JSON 中途截断，
     整批白跑。每批 8 条，单批失败不影响其它批。 */
  const CHUNK = 8;
  const picked = missing.slice(0, LIMIT);
  const byId = new Map();
  for (let i = 0; i < picked.length; i += CHUNK) {
    const batch = picked.slice(i, i + CHUNK).map((x) => brief(x, en));
    if (i) await new Promise((r) => setTimeout(r, 400));
    try {
      const out = await askModel(batch);
      for (const o of out) if (o && o.id) byId.set(o.id, o);
      console.log(`  第 ${i / CHUNK + 1} 批：${out.length}/${batch.length} 条`);
    } catch (e) {
      console.error(`  第 ${i / CHUNK + 1} 批失败:`, e.message.slice(0, 120));
    }
  }

  let ok = 0;
  for (const b of picked.map((x) => brief(x, en))) {
    const r = byId.get(b.id);
    if (!r || !r.hook || !r.why) { console.log('  ✗ 模型未返回:', b.id); continue; }
    cache.items[b.id] = assemble(b, String(r.hook).trim(), String(r.why).trim());
    ok += 1;
    console.log('  ✓', b.id, '|', r.hook);
  }

  saveCache(cache);
  console.log(`\n已写入 data/social-copy.json（本次 ${ok} 条，累计 ${Object.keys(cache.items).length} 条）`);
}

if (require.main === module) {
  main().catch((e) => { console.error('失败:', e.message); process.exit(1); });
}

module.exports = { loadNews, loadEn, loadCache, saveCache, assemble, brief, SITE };
