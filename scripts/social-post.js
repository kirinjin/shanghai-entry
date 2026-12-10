#!/usr/bin/env node
/* ============================================================
   社媒发布  —  scripts/social-post.js
   ------------------------------------------------------------
   每天挑一条最近未发布的投资动态：出图卡 → 发到 Facebook 主页。
   每条只发一次，记录在 data/social-sent.json。

   环境变量：
     FB_PAGE_ID       主页 ID
     FB_PAGE_TOKEN    长期 Page Access Token（需要 pages_manage_posts）
     FB_GRAPH_VERSION 默认 v21.0
     SOCIAL_WINDOW    只发最近 N 天内的条目，默认 10
   用法：
     node scripts/social-post.js            # 发布今天该发的一条
     node scripts/social-post.js --dry      # 只出图并打印文案，不发
     node scripts/social-post.js --id=xxx   # 指定条目（调试用）
     node scripts/social-post.js --count=2  # 一次最多发两条
   ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');

const cards = require('./social-cards');

const ROOT = path.resolve(__dirname, '..');
const STATE = path.join(ROOT, 'data', 'social-sent.json');
const OUT = path.join(ROOT, '.v', 'social-out');

const args = process.argv.slice(2);
const DRY = args.includes('--dry');
const FORCE_ID = (args.find((a) => a.startsWith('--id=')) || '').split('=')[1];
const cntIdx = args.indexOf('--count');
const COUNT = cntIdx >= 0 ? Math.max(1, parseInt(args[cntIdx + 1], 10) || 1) : 1;

const PAGE_ID = (process.env.FB_PAGE_ID || '').trim();
const TOKEN = (process.env.FB_PAGE_TOKEN || '').trim();
const GV = (process.env.FB_GRAPH_VERSION || 'v21.0').trim();
const WINDOW_DAYS = parseInt(process.env.SOCIAL_WINDOW || '10', 10);

function loadState() {
  try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { return { ids: [], log: [] }; }
}
function saveState(s) {
  s.ids = Array.from(new Set(s.ids || [])).slice(-800);
  s.log = (s.log || []).slice(-400);
  fs.writeFileSync(STATE, JSON.stringify(s, null, 2) + '\n', 'utf8');
}
function loadCopy() {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'social-copy.json'), 'utf8')); }
  catch { return { items: {} }; }
}

/* 今日上海日期 YYYY-MM-DD */
function today() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date());
}
function daysBetween(a, b) {
  const d1 = new Date(a + 'T00:00:00Z').getTime();
  const d2 = new Date(b + 'T00:00:00Z').getTime();
  return Math.round((d2 - d1) / 86400000);
}

function pick(items, sent) {
  if (FORCE_ID) {
    const it = items.find((i) => i.id === FORCE_ID);
    return it ? [it] : [];
  }
  const t = today();
  const fresh = items
    .filter((i) => i.type !== '预告' && !sent.has(i.id) && i.date && i.date <= t && daysBetween(i.date, t) <= WINDOW_DAYS)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)); // 同日内按数据顺序：新的在前
  // 单日多条时按数组顺序取；跨日期取最新的，避免发出过期消息
  return fresh.slice(0, COUNT);
}

/* ---------- Facebook ---------- */
async function postPhoto(file, caption) {
  if (!PAGE_ID || !TOKEN) throw new Error('missing_credentials');
  const buf = fs.readFileSync(file);
  const fd = new FormData();
  fd.append('source', new Blob([buf], { type: 'image/jpeg' }), path.basename(file));
  fd.append('caption', caption);
  fd.append('published', 'true');
  fd.append('access_token', TOKEN);

  const res = await fetch(`https://graph.facebook.com/${GV}/${PAGE_ID}/photos`, { method: 'POST', body: fd });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    const e = json.error || {};
    throw new Error(`graph_${res.status} ${e.message || ''} ${e.code ? '(code ' + e.code + ')' : ''}`.trim());
  }
  return json.post_id || json.id;
}

/* Instagram 需要公网可访问的图片 URL（两步：create container → publish），
   待图床（Cloudflare R2 或站点 /social 目录）就绪后在此接入：
   POST /{ig-user-id}/media?image_url=...&caption=...  →  POST /{ig-user-id}/media_publish?creation_id=... */

async function main() {
  const news = cards.loadNews();
  const state = loadState();
  const copy = loadCopy();
  const sent = new Set(FORCE_ID ? [] : (state.ids || []));

  const all = (news.items || []).filter((i) => i.type !== '预告');
  const picks = pick(all, sent);

  if (!picks.length) {
    console.log(`最近 ${WINDOW_DAYS} 天内没有未发布的条目，今天不发。`);
    return;
  }
  console.log('本次发布:', picks.map((p) => p.id).join(', '));

  const jobs = [];
  for (const it of picks) jobs.push({ id: it.id, lang: 'en', cls: 'v', name: it.id + '-v' });
  const rendered = await cards.render(jobs, { outDir: OUT });
  console.log('图卡:', rendered.map((r) => path.relative(ROOT, r.file)).join(', '));

  let posted = 0;
  for (const it of picks) {
    const c = (copy.items || {})[it.id];
    if (!c) {
      console.log('  ⚠ 缺少文案，跳过（先跑 node scripts/social-copy.js）:', it.id);
      continue;
    }
    const card = rendered.find((r) => r.name === it.id + '-v');
    console.log('\n--- ' + it.id + ' ---\n' + c.caption + '\n');

    if (DRY) { console.log('[dry-run] 未发布'); continue; }
    if (!PAGE_ID || !TOKEN) {
      console.log('  ⚠ 未配置 FB_PAGE_ID / FB_PAGE_TOKEN，跳过发布（不算失败）。');
      continue;
    }

    try {
      const pid = await postPhoto(card.file, c.caption);
      state.ids.push(it.id);
      state.log.push({ id: it.id, platform: 'facebook', post_id: pid, at: new Date().toISOString() });
      saveState(state);
      posted += 1;
      console.log('  ✓ 已发布到 Facebook，post_id =', pid);
    } catch (err) {
      if (err.message === 'missing_credentials') { console.log('  ⚠ 凭据缺失，跳过'); continue; }
      console.error('  ✗ 发布失败:', err.message);
      console.error('    常见原因：token 过期、缺 pages_manage_posts 权限、主页未授权该应用。');
    }
  }

  if (posted) console.log(`\n完成，本次发布 ${posted} 条。`);
}

if (require.main === module) {
  main().catch((e) => { console.error('失败:', e.message); process.exit(1); });
}
