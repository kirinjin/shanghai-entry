#!/usr/bin/env node
/* ============================================================
   Instagram 令牌工具  —  scripts/ig-token.js
   ------------------------------------------------------------
   Instagram 的长期令牌有效期 60 天，到期不会通知，只会让发布静默失败。
   这个脚本负责三件事：换长期令牌、刷新长期令牌、查账号 ID。

   环境变量：
     IG_APP_SECRET   Meta 应用密钥（仅 --exchange 需要；别提交进仓库）
     IG_TOKEN        现有长期令牌（--refresh / --whoami 用）
     IG_USER_ID      已有账号 ID 时用于校验

   用法：
     node scripts/ig-token.js --whoami             # 查账号 ID / 类型 / 粉丝
     node scripts/ig-token.js --exchange <短令牌>   # 探索器给的 1 小时令牌换 60 天
     node scripts/ig-token.js --refresh            # 续期现有令牌（每 50 天跑一次）

   安全：令牌只打印到终端，不落盘。磁盘上只记录到期时间。
   ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const IG_META = path.join(ROOT, 'data', 'ig-token-meta.json');
const HOST = 'https://graph.instagram.com';

const args = process.argv.slice(2);
const WHOAMI = args.includes('--whoami');
const REFRESH = args.includes('--refresh');
const exchangeIdx = args.indexOf('--exchange');
const EXCHANGE = exchangeIdx >= 0 ? (args[exchangeIdx + 1] || '').trim() : '';

const APP_SECRET = (process.env.IG_APP_SECRET || '').trim();
const TOKEN = (process.env.IG_TOKEN || '').trim();
const VER = (process.env.IG_GRAPH_VERSION || 'v23.0').trim();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(url, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url);
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.error) {
        const e = j.error || {};
        throw Object.assign(new Error(e.message || `HTTP ${r.status}`), { code: e.code });
      }
      return j;
    } catch (e) {
      last = e;
      if (e.code && e.code < 500) throw e;   // 4xx 是配置问题，重试无意义
      if (i < tries - 1) await sleep(1500 * (i + 1));
    }
  }
  throw last;
}

function recordMeta(extra) {
  const prev = (() => { try { return JSON.parse(fs.readFileSync(IG_META, 'utf8')); } catch { return {}; } })();
  const meta = Object.assign({}, prev, extra, { checked_at: new Date().toISOString() });
  fs.writeFileSync(IG_META, JSON.stringify(meta, null, 2) + '\n', 'utf8');
  return meta;
}

function reportToken(tok, expiresIn, label) {
  const days = Math.round(expiresIn / 86400);
  const until = new Date(Date.now() + expiresIn * 1000).toISOString();
  recordMeta({ expires_at: until, expires_in_days: days, last_action: label });
  console.log(`\n✓ ${label}成功`);
  console.log(`  有效期：${days} 天（到 ${until.slice(0, 10)}）`);
  console.log('\n新的令牌（复制到 GitHub → Settings → Secrets → IG_TOKEN）：\n');
  console.log(tok);
  console.log('\n提醒：60 天后会失效。到期前 50 天用 --refresh 续期，或把这条命令记在日历上。');
}

async function whoami() {
  if (!TOKEN) {
    console.error('需要 IG_TOKEN 环境变量。');
    console.error('  PowerShell:  $env:IG_TOKEN="你的令牌"; node scripts/ig-token.js --whoami');
    process.exit(1);
  }
  const me = await call(`${HOST}/${VER}/me?fields=user_id,username,account_type,media_count,followers_count&access_token=${encodeURIComponent(TOKEN)}`);
  console.log('Instagram 账号信息\n');
  console.log('  用户名   @' + (me.username || '?'));
  console.log('  账号 ID  ' + (me.user_id || me.id));
  console.log('  类型     ' + (me.account_type || '?'));
  console.log('  帖子数   ' + (me.media_count ?? '?'));
  console.log('  粉丝     ' + (me.followers_count ?? '?'));

  const type = String(me.account_type || '').toUpperCase();
  if (type === 'PERSONAL') {
    console.log('\n✗ 这是个人账号，API 只能发商业/创作者账号。');
    console.log('  Instagram App → 设置 → 账号类型和工具 → 切换为专业账号（免费，可随时切回）。');
  } else {
    console.log('\n✓ 专业账号，可以发布。');
    console.log('  把上面的账号 ID 填进 GitHub → Settings → Secrets → IG_USER_ID');
  }
  recordMeta({ username: me.username, user_id: me.user_id || me.id, account_type: me.account_type });
}

async function exchange(shortTok) {
  if (!APP_SECRET) {
    console.error('需要 IG_APP_SECRET（Meta 应用 → 应用设置 → 基本信息 → 应用密钥）。');
    process.exit(1);
  }
  const j = await call(`${HOST}/access_token?grant_type=ig_exchange_token&client_secret=${encodeURIComponent(APP_SECRET)}&access_token=${encodeURIComponent(shortTok)}`);
  if (!j.access_token) throw new Error('未返回 access_token：' + JSON.stringify(j).slice(0, 200));
  reportToken(j.access_token, j.expires_in || 60 * 86400, '短期令牌换长期令牌');
}

async function refresh() {
  if (!TOKEN) {
    console.error('需要 IG_TOKEN 环境变量（当前的长期令牌）。');
    process.exit(1);
  }
  /* 只有「签发满 24 小时且未过期」的令牌才能续期，太新会被拒。 */
  try {
    const j = await call(`${HOST}/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(TOKEN)}`);
    if (!j.access_token) throw new Error('未返回 access_token');
    reportToken(j.access_token, j.expires_in || 60 * 86400, '令牌续期');
  } catch (e) {
    console.error('\n✗ 续期失败:', e.message);
    console.error('  令牌签发不足 24 小时、或已过期，都无法续期。');
    console.error('  重新走一遍：探索器生成新令牌 → --exchange → 填进 IG_TOKEN。');
    process.exit(1);
  }
}

(async () => {
  if (WHOAMI) return whoami();
  if (EXCHANGE) return exchange(EXCHANGE);
  if (REFRESH) return refresh();
  console.log(`Instagram 令牌工具

  node scripts/ig-token.js --whoami            查账号 ID / 类型 / 粉丝
  node scripts/ig-token.js --exchange <短令牌>  1 小时令牌换 60 天
  node scripts/ig-token.js --refresh           续期（每 50 天一次）`);
})().catch((e) => { console.error('失败:', e.message); process.exit(1); });
