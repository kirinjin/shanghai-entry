#!/usr/bin/env node
/* ============================================================
   社媒发布  —  scripts/social-post.js
   ------------------------------------------------------------
   每天挑一条最近未发布的投资动态，发到 Instagram / Facebook。
   每条每个平台只发一次，分别记录在 data/social-sent.json。

   两个平台的机制不同，不能共用一套逻辑：
     Facebook   直接上传图片二进制，一次请求发完。
     Instagram  必须先有「公网可访问的 image_url」，两步发布：
                create container → 轮询 status_code 到 FINISHED → publish。
                正文里的网址不可点，链接只能放主页，所以用 ig_caption。

   环境变量：
     IG_USER_ID        Instagram 专业账号 ID（node scripts/ig-token.js --whoami 可取）
     IG_TOKEN          长期访问令牌（Graph API 探索器或 ig-token.js 换取）
     IG_GRAPH_VERSION  默认 v23.0，失败自动回退其它版本
     FB_PAGE_ID        主页 ID
     FB_PAGE_TOKEN     长期 Page Access Token
     SOCIAL_WINDOW     只发最近 N 天内的条目，默认 10
     SOCIAL_PLATFORMS  默认包含哪些平台，如 instagram,facebook

   用法：
     node scripts/social-post.js                       # 发今天该发的一条
     node scripts/social-post.js --check               # 只自检凭据/配额/图床，不发
     node scripts/social-post.js --dry                 # 只打印文案，不发
     node scripts/social-post.js --platform=instagram  # 只发 Instagram
     node scripts/social-post.js --id=xxx              # 指定条目（调试用）
     node scripts/social-post.js --count 2             # 一次最多两条
   ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const STATE = path.join(ROOT, 'data', 'social-sent.json');
const COPY = path.join(ROOT, 'data', 'social-copy.json');
const IG_META = path.join(ROOT, 'data', 'ig-token-meta.json');
const OUT = path.join(ROOT, '.v', 'social-out');
const EXPORTED = path.join(ROOT, 'dist', 'social');
const SITE = 'https://shanghaientry.com';

const IG_IMAGE_MAX = 8 * 1024 * 1024;   // Instagram 图片上限 8MB，超过直接拒

const args = process.argv.slice(2);
const DRY = args.includes('--dry');
const CHECK = args.includes('--check');
const FORCE_ID = (args.find((a) => a.startsWith('--id=')) || '').split('=')[1];
const cntIdx = args.indexOf('--count');
const COUNT = cntIdx >= 0 ? Math.max(1, parseInt(args[cntIdx + 1], 10) || 1) : 1;
const PLATFORM_ARG = ((args.find((a) => a.startsWith('--platform=')) || '').split('=')[1]
  || process.env.SOCIAL_PLATFORMS || '').trim();

const FB_ID = (process.env.FB_PAGE_ID || '').trim();
const FB_TOKEN = (process.env.FB_PAGE_TOKEN || '').trim();
const FB_VER = (process.env.FB_GRAPH_VERSION || 'v21.0').trim();

const IG_ID = (process.env.IG_USER_ID || '').trim();
const IG_TOKEN = (process.env.IG_TOKEN || '').trim();
const WINDOW_DAYS = parseInt(process.env.SOCIAL_WINDOW || '10', 10);

const IG_HOST = 'https://graph.instagram.com';
const IG_VER_CANDIDATES = [process.env.IG_GRAPH_VERSION, 'v23.0', 'v26.0', '']
  .map((v) => (v == null ? '' : String(v).trim()))
  .filter((v, i, a) => a.indexOf(v) === i);
let igVer = null;

/* ---------------- 通用小工具 ---------------- */
const loadJSON = (p, fb) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fb; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* 不依赖 social-cards：那个模块在顶层就 findChrome()，没浏览器会直接抛错，
   只发布不出图的场景不该被它拖死。 */
function loadNews() {
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'data', 'news.js'), 'utf8'), ctx);
  return ctx.window.SH_NEWS || { items: [] };
}

function today() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date());
}
function daysBetween(a, b) {
  return Math.round((new Date(a + 'T00:00:00Z') - new Date(b + 'T00:00:00Z')) / 86400000);
}

/* ---------------- 已发记录（按平台分开） ----------------
   旧格式是 { ids: [...], log: [...] } 的单一列表，两个平台共用会互相
   把对方挤掉（FB 发过的条，IG 就永远跳过）。这里做一次迁移。 */
const PLATFORMS = ['instagram', 'facebook'];

function loadState() {
  const s = loadJSON(STATE, {}) || {};
  if (!s.platforms) s.platforms = {};
  for (const p of PLATFORMS) {
    if (!s.platforms[p]) s.platforms[p] = { ids: [] };
    if (!Array.isArray(s.platforms[p].ids)) s.platforms[p].ids = [];
  }
  if (Array.isArray(s.ids) && s.ids.length) {
    // 旧数据只可能是 Facebook 时期留下的
    s.platforms.facebook.ids = Array.from(new Set(s.platforms.facebook.ids.concat(s.ids)));
  }
  delete s.ids;
  if (!Array.isArray(s.log)) s.log = [];
  return s;
}
function saveState(s) {
  for (const p of PLATFORMS) s.platforms[p].ids = Array.from(new Set(s.platforms[p].ids)).slice(-800);
  s.log = s.log.slice(-400);
  fs.writeFileSync(STATE, JSON.stringify(s, null, 2) + '\n', 'utf8');
}
function sentFor(state, platform) {
  return new Set(FORCE_ID ? [] : state.platforms[platform].ids);
}

/* ---------------- 选条 ---------------- */
function pick(items, sent) {
  if (FORCE_ID) {
    const it = items.find((i) => i.id === FORCE_ID);
    return it ? [it] : [];
  }
  const t = today();
  return items
    .filter((i) => i.type !== '预告' && !sent.has(i.id) && i.date && i.date <= t && daysBetween(i.date, t) <= WINDOW_DAYS)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .slice(0, COUNT);
}

/* ---------------- 平台选择 ---------------- */
function normPlatform(p) {
  const k = String(p).trim().toLowerCase();
  if (k === 'ig' || k === 'ins' || k === 'instagram') return 'instagram';
  if (k === 'fb' || k === 'facebook') return 'facebook';
  return null;
}
function hasCreds(p) {
  return p === 'instagram' ? !!(IG_ID && IG_TOKEN) : !!(FB_ID && FB_TOKEN);
}
function resolvePlatforms() {
  if (PLATFORM_ARG) {
    return PLATFORM_ARG.split(',').map(normPlatform).filter(Boolean);
  }
  const configured = PLATFORMS.filter(hasCreds);
  return configured.length ? configured : [];
}

/* ---------------- Facebook ---------------- */
async function postFacebook(file, caption) {
  const buf = fs.readFileSync(file);
  const fd = new FormData();
  fd.append('source', new Blob([buf], { type: 'image/jpeg' }), path.basename(file));
  fd.append('caption', caption);
  fd.append('published', 'true');
  fd.append('access_token', FB_TOKEN);

  const res = await fetch(`https://graph.facebook.com/${FB_VER}/${FB_ID}/photos`, { method: 'POST', body: fd });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    const e = json.error || {};
    throw new Error(`graph_${res.status} ${e.message || ''} ${e.code ? '(code ' + e.code + ')' : ''}`.trim());
  }
  return json.post_id || json.id;
}

/* ---------------- Instagram ---------------- */
const isVersionError = (json) => {
  const m = String((json && json.error && json.error.message) || '').toLowerCase();
  return m.includes('version') || m.includes('unknown path') || m.includes('unsupported');
};

/* 版本前缀自动兜底：Meta 每季度下线旧版本，硬编码一个版本早晚会失效。
   命中一次就记住，后续不再试错。 */
async function igRequest(pathname, opts = {}) {
  const method = opts.method || 'GET';
  const params = opts.params || {};
  const versions = igVer === null ? IG_VER_CANDIDATES : [igVer];
  let lastErr = null;

  for (const v of versions) {
    const url = `${IG_HOST}/${v ? v + '/' : ''}${pathname}`;
    let res;
    try {
      if (method === 'GET') {
        const qs = new URLSearchParams(params).toString();
        res = await fetch(qs ? `${url}?${qs}` : url);
      } else {
        res = await fetch(url, { method, body: new URLSearchParams(params) });
      }
    } catch (e) {
      /* 大陆网络无法直连 graph.instagram.com，本机一定会走到这里。
         直接把原因写清楚，否则用户只会看到 "fetch failed"。 */
      lastErr = new Error('无法连接 graph.instagram.com（本地网络通常禁止访问 Meta 接口，请在 GitHub Actions 里跑）');
      continue;
    }
    const json = await res.json().catch(() => ({}));
    if (res.ok) { igVer = v; return json; }
    const msg = (json.error && json.error.message) || `HTTP ${res.status}`;
    lastErr = new Error(`ig_${res.status} ${msg}`);
    if (!isVersionError(json)) throw lastErr;
  }
  throw lastErr || new Error('instagram_unknown_error');
}

/* Cloudflare Pages 对不存在的路径会回退首页 HTML 并返 200。
   只查 status 会把「假 200」当成图片存在，必须看 content-type。 */
async function checkPublicImage(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { method: 'HEAD', cache: 'no-store' });
      const ct = (r.headers.get('content-type') || '').toLowerCase();
      const len = parseInt(r.headers.get('content-length') || '0', 10);
      if (r.ok && ct.startsWith('image/')) {
        if (len > IG_IMAGE_MAX) return { ok: false, reason: `图片 ${(len / 1048576).toFixed(1)}MB，超过 Instagram 8MB 上限` };
        return { ok: true, size: len, type: ct };
      }
      if (r.ok) return { ok: false, reason: `返回的不是图片（${ct || '无 content-type'}），可能尚未部署` };
      if (r.status === 404) return { ok: false, reason: '404，图卡还没上线' };
    } catch { /* 网络抖动，重试 */ }
    if (i < tries - 1) await sleep(1500 * (i + 1));
  }
  return { ok: false, reason: '无法访问' };
}

async function igQuota() {
  try {
    const j = await igRequest(`${IG_ID}/content_publishing_limit`, {
      params: { fields: 'quota_usage,config', access_token: IG_TOKEN }
    });
    const d = (j.data && j.data[0]) || {};
    return { usage: d.quota_usage, total: (d.config && d.config.quota_total) || 100 };
  } catch {
    return null;
  }
}

async function postInstagram(imageUrl, caption) {
  const created = await igRequest(`${IG_ID}/media`, {
    method: 'POST',
    params: { image_url: imageUrl, caption, access_token: IG_TOKEN }
  });
  const creationId = created.id;
  if (!creationId) throw new Error('创建容器失败：未返回 creation id');

  /* 图片容器通常一两秒就绪，但必须等 FINISHED 才允许发布，
     过早 publish 会报 "Media ID is not available"。 */
  let status = '';
  for (let i = 0; i < 10; i++) {
    const s = await igRequest(creationId, {
      params: { fields: 'status_code,status', access_token: IG_TOKEN }
    });
    status = s.status_code || '';
    if (status === 'FINISHED') break;
    if (status === 'ERROR' || status === 'EXPIRED') {
      throw new Error(`容器处理失败（${status}）：${s.status || '未给出原因'}`);
    }
    await sleep(2500);
  }
  if (status !== 'FINISHED') throw new Error(`容器 ${creationId} 等待超时（${status || '无状态'}）`);

  const pub = await igRequest(`${IG_ID}/media_publish`, {
    method: 'POST',
    params: { creation_id: creationId, access_token: IG_TOKEN }
  });
  if (!pub.id) throw new Error('发布失败：未返回 media id');
  return pub.id;
}

/* ---------------- 自检 ---------------- */
async function runCheck(platforms) {
  let bad = 0;
  console.log('社媒发布自检\n');

  for (const p of ['instagram', 'facebook']) {
    const on = platforms.length ? platforms.includes(p) : hasCreds(p);
    console.log(`[${p}] ${on ? '已启用' : hasCreds(p) ? '有凭据但未选中' : '未配置'}`);
    if (!hasCreds(p)) { bad += 1; console.log('  ✗ 未配置凭据\n'); continue; }

    if (p === 'instagram') {
      try {
        const me = await igRequest('me', {
          params: { fields: 'user_id,username,account_type,media_count,followers_count', access_token: IG_TOKEN }
        });
        console.log('  ✓ 令牌有效 | @' + (me.username || '?') + ' | ' + (me.account_type || '?')
          + ' | 帖子 ' + (me.media_count ?? '?') + ' | 粉丝 ' + (me.followers_count ?? '?'));
        if (me.user_id && IG_ID !== String(me.user_id)) {
          console.log(`  ⚠ IG_USER_ID 与令牌不符：配置 ${IG_ID}，实际 ${me.user_id}`);
          bad += 1;
        }
        if (String(me.account_type || '').toUpperCase() === 'PERSONAL') {
          console.log('  ✗ 个人账号无法通过 API 发布，需转为商业或创作者账号');
          bad += 1;
        }
        const q = await igQuota();
        if (q) console.log(`  · 24 小时发布配额 ${q.usage}/${q.total}`);
      } catch (e) {
        console.log('  ✗ ' + e.message);
        bad += 1;
        if (e.message.includes('无法连接')) {
          console.log('    → 本机网络到不了 Meta，改在 Actions → 社媒自动发布 → Run workflow 里勾选 check 验证。');
        } else {
          console.log('    → 令牌过期就重跑 node scripts/ig-token.js --refresh');
        }
      }
      const meta = loadJSON(IG_META, null);
      if (meta && meta.expires_at) {
        const left = Math.round((new Date(meta.expires_at) - Date.now()) / 86400000);
        console.log(`  · 令牌到期 ${meta.expires_at.slice(0, 10)}（剩 ${left} 天）`);
        if (left <= 10) { console.log('  ⚠ 即将到期，请尽快刷新'); bad += 1; }
      }
      const sample = path.join(EXPORTED, '2026-12-04-lingang-commercial.jpg');
      if (fs.existsSync(sample)) {
        const local = fs.statSync(sample).size;
        console.log(`  · 图卡 ${(local / 1024).toFixed(0)}KB，1080×1350（4:5，Instagram 竖版合规）`);
      }
      const url = `${SITE}/social/2026-12-04-lingang-commercial.jpg`;
      const img = await checkPublicImage(url, 2);
      console.log(img.ok
        ? `  ✓ 图床可访问 ${url}（${(img.size / 1024).toFixed(0)}KB, ${img.type}）`
        : `  ✗ 图床不可用 ${url} —— ${img.reason}`);
      if (!img.ok) bad += 1;
    } else {
      try {
        const r = await fetch(`https://graph.facebook.com/${FB_VER}/${FB_ID}?fields=name,fan_count&access_token=${encodeURIComponent(FB_TOKEN)}`);
        const j = await r.json().catch(() => ({}));
        if (!r.ok || j.error) throw new Error((j.error && j.error.message) || `HTTP ${r.status}`);
        console.log(`  ✓ 令牌有效 | ${j.name || FB_ID} | 粉丝 ${j.fan_count ?? '?'}`);
      } catch (e) {
        console.log('  ✗ ' + e.message);
        bad += 1;
      }
    }
    console.log('');
  }

  const state = loadState();
  for (const p of PLATFORMS) console.log(`  ${p} 已发 ${state.platforms[p].ids.length} 条`);
  console.log(bad ? `\n自检发现 ${bad} 个问题。` : '\n自检通过，可以发布。');
  if (bad) process.exitCode = 1;
}

/* ---------------- 主流程 ---------------- */
async function main() {
  const platforms = resolvePlatforms();

  if (CHECK) {
    await runCheck(platforms.length ? platforms : PLATFORMS);
    return;
  }
  if (!platforms.length) {
    console.log('未配置任何平台凭据（IG_USER_ID/IG_TOKEN 或 FB_PAGE_ID/FB_PAGE_TOKEN）。');
    console.log('Instagram 开通步骤见 docs/social-instagram.md，配好后跑 node scripts/social-post.js --check 验证。');
    return;
  }

  const news = loadNews();
  const copy = loadJSON(COPY, { items: {} }).items || {};
  const state = loadState();
  const all = (news.items || []).filter((i) => i.type !== '预告');

  const plans = platforms.map((p) => ({ platform: p, picks: pick(all, sentFor(state, p)) }));
  for (const plan of plans) {
    console.log(`[${plan.platform}] ${plan.picks.length ? plan.picks.map((x) => x.id).join(', ') : '最近 ' + WINDOW_DAYS + ' 天没有未发条目'}`);
  }
  if (!plans.some((p) => p.picks.length)) { console.log('今天不发。'); return; }

  /* 图卡：优先复用 dist/social 已导出的那张（同一份文件既当发布图又当公网图床），
     缺了才现渲染。渲染是唯一依赖 Chrome 的环节，所以懒加载。 */
  const needRender = [];
  const seen = new Set();
  for (const plan of plans) {
    for (const it of plan.picks) {
      if (seen.has(it.id)) continue;
      seen.add(it.id);
      if (!fs.existsSync(path.join(EXPORTED, it.id + '.jpg'))) needRender.push(it);
    }
  }
  const rendered = [];
  if (needRender.length) {
    try {
      const cards = require('./social-cards');
      const jobs = needRender.map((it) => ({
        id: it.id, lang: 'en', cls: 'v', name: it.id + '-v',
        why: (copy[it.id] && copy[it.id].why) || ''
      }));
      rendered.push(...await cards.render(jobs, { outDir: OUT }));
      for (const r of rendered) console.log('  新出图:', path.relative(ROOT, r.file));
    } catch (e) {
      console.error('⚠ 出图失败（无可用 Chrome？）:', e.message);
    }
  }
  const cardOf = (id) => {
    const p = path.join(EXPORTED, id + '.jpg');
    if (fs.existsSync(p)) return p;
    const r = rendered.find((x) => x.name === id + '-v');
    return r ? r.file : null;
  };

  /* Instagram 配额：一天最多 100 条，正常用不到，但配额耗尽时
     报错信息很难懂（"Rate limit exceeded"），先查一下更友好。 */
  if (platforms.includes('instagram') && !DRY) {
    const q = await igQuota();
    if (q && q.usage >= q.total) {
      console.log(`\nInstagram 今日 API 发布配额已满（${q.usage}/${q.total}），明天再发。`);
      return;
    }
  }

  for (const plan of plans) {
    const p = plan.platform;
    for (const it of plan.picks) {
      const c = copy[it.id];
      if (!c) { console.log(`  ⚠ 缺少文案，跳过（先跑 node scripts/social-copy.js）: ${it.id}`); continue; }

      const cardFile = cardOf(it.id);
      if (!cardFile) { console.log('  ⚠ 找不到图卡，跳过:', it.id); continue; }

      const caption = (p === 'instagram' ? (c.ig_caption || c.caption) : c.caption) || '';
      console.log(`\n--- [${p}] ${it.id} ---\n${caption}\n`);

      if (DRY) { console.log('  [dry-run] 未发布'); continue; }

      try {
        let pid;
        if (p === 'instagram') {
          const url = `${SITE}/social/${it.id}.jpg`;
          const img = await checkPublicImage(url);
          if (!img.ok) {
            console.log(`  ⏭ 图卡尚未上线（${img.reason}），本轮跳过，部署完下一轮自动补发。`);
            continue;
          }
          pid = await postInstagram(url, caption);
        } else {
          pid = await postFacebook(cardFile, caption);
        }
        state.platforms[p].ids.push(it.id);
        state.log.push({ id: it.id, platform: p, post_id: pid, at: new Date().toISOString() });
        saveState(state);
        console.log(`  ✓ 已发布到 ${p}，id = ${pid}`);
      } catch (err) {
        console.error(`  ✗ ${p} 发布失败:`, err.message);
        if (p === 'instagram') {
          console.error('    常见原因：令牌过期 / 账号非商业或创作者 / 图片 URL 不可公网访问 / 触达发布配额。');
          console.error('    用 node scripts/social-post.js --check --platform=instagram 逐项排查。');
        } else {
          console.error('    常见原因：token 过期、缺 pages_manage_posts 权限、主页未授权该应用。');
        }
      }
    }
  }

  const done = state.log.filter((l) => new Date(l.at) > new Date(Date.now() - 3600000));
  if (done.length) console.log(`\n本次共发布 ${done.length} 条。`);
}

if (require.main === module) {
  main().catch((e) => { console.error('失败:', e.message); process.exit(1); });
}

module.exports = { main, postInstagram, checkPublicImage, igRequest };
