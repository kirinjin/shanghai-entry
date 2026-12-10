#!/usr/bin/env node
/* ============================================================
   IndexNow 主动推送  —  scripts/indexnow.js

   为什么有这个东西：
     Google / Bing 发现新站的唯一途径是「有人链过来」或者「站长主动申报」。
     新站零外链时，搜索引擎可能几周都不来。IndexNow 是一条完全不需要
     账号的主动通道：在站点根放一个 <key>.txt，然后 POST 一批 URL 过去，
     Bing / Yandex / Naver / Seznam 会立刻排队抓取。

   用法：
     node scripts/indexnow.js --key         # 生成 key 并写入 dist/<key>.txt
     node scripts/indexnow.js --submit      # 推送 sitemap 里全部 URL
     node scripts/indexnow.js --submit --urls "https://a,https://b"   # 只推指定 URL
     node scripts/indexnow.js --submit --dry-run                     # 只打印不发

   注意：key 文件必须能公网访问，且部署完成后才能 submit。
   ============================================================ */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const KEYFILE = path.join(ROOT, 'data', 'indexnow-key.txt');
const ORIGIN = 'https://shanghaientry.com';
const HOST = 'shanghaientry.com';

const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const val = (f, d = '') => {
  const i = argv.indexOf(f);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d;
};

/* IndexNow 要求 key 为 8–128 位，只允许 a-z A-Z 0-9 与 - */
function ensureKey() {
  if (fs.existsSync(KEYFILE)) {
    const k = fs.readFileSync(KEYFILE, 'utf8').trim();
    if (/^[A-Za-z0-9-]{8,128}$/.test(k)) return k;
    console.warn('已有 key 格式不合法，重新生成');
  }
  const k = crypto.randomBytes(16).toString('hex'); // 32 位小写十六进制
  fs.mkdirSync(path.dirname(KEYFILE), { recursive: true });
  fs.writeFileSync(KEYFILE, k + '\n');
  console.log('生成 key:', k);
  return k;
}

function writeKeyFile(key) {
  fs.mkdirSync(DIST, { recursive: true });
  const p = path.join(DIST, `${key}.txt`);
  fs.writeFileSync(p, key);
  console.log('已写入', path.relative(ROOT, p), '→', `${ORIGIN}/${key}.txt`);
  return p;
}

/* 从 dist/sitemap.xml 取 URL（本地文件优先，保证与本次构建一致） */
function urlsFromSitemap() {
  const p = path.join(DIST, 'sitemap.xml');
  if (!fs.existsSync(p)) throw new Error('找不到 dist/sitemap.xml，请先构建');
  const xml = fs.readFileSync(p, 'utf8');
  const out = [];
  const re = /<loc>\s*([^<\s]+)\s*<\/loc>/g;
  let m;
  while ((m = re.exec(xml))) out.push(m[1].replace(/&amp;/g, '&'));
  return out;
}

const ENDPOINTS = [
  'https://api.indexnow.org/indexnow',
  'https://www.bing.com/indexnow',
  'https://yandex.com/indexnow',
  'https://search.seznam.cz/indexnow',
  'https://searchadvisor.naver.com/indexnow'
];

async function postOne(endpoint, body) {
  try {
    const r = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(body)
    });
    const txt = (await r.text()).slice(0, 160).replace(/\s+/g, ' ');
    return { endpoint, status: r.status, ok: r.ok || r.status === 202, note: txt };
  } catch (e) {
    return { endpoint, status: 0, ok: false, note: e.message };
  }
}

(async () => {
  const key = ensureKey();

  if (has('--key') || (!has('--submit'))) {
    writeKeyFile(key);
    console.log('\n下一步：部署后执行  node scripts/indexnow.js --submit');
    if (!has('--submit')) return;
  } else {
    // submit 时若 dist 里没有 key 文件，补一份，避免推了却验证不过
    writeKeyFile(key);
  }

  if (!has('--submit')) return;

  let urls;
  const custom = val('--urls', '');
  if (custom) {
    urls = custom.split(',').map((s) => s.trim()).filter(Boolean);
  } else {
    urls = urlsFromSitemap();
  }
  console.log(`\n待推送 ${urls.length} 个 URL`);

  if (has('--dry-run')) {
    urls.slice(0, 5).forEach((u) => console.log('  ·', u));
    if (urls.length > 5) console.log(`  … 另 ${urls.length - 5} 个`);
    return;
  }

  const body = {
    host: HOST,
    key,
    keyLocation: `${ORIGIN}/${key}.txt`,
    urlList: urls
  };

  const results = await Promise.all(ENDPOINTS.map((e) => postOne(e, body)));
  console.log('');
  for (const r of results) {
    const mark = r.ok ? '✓' : '✗';
    console.log(`  ${mark} ${r.status || 'ERR'}  ${r.endpoint}`);
    if (r.note) console.log(`     ${r.note}`);
  }

  const okCount = results.filter((r) => r.ok).length;
  console.log(`\n完成：${okCount}/${results.length} 个端点接受推送`);

  // 记一笔，便于以后看「什么时候推过哪些」
  const logFile = path.join(ROOT, 'data', 'indexnow-log.json');
  let log = [];
  try { log = JSON.parse(fs.readFileSync(logFile, 'utf8')); } catch {}
  log.push({
    at: new Date().toISOString(),
    key,
    count: urls.length,
    accepted: results.filter((r) => r.ok).map((r) => r.endpoint)
  });
  fs.writeFileSync(logFile, JSON.stringify(log.slice(-50), null, 2));
})().catch((e) => { console.error('失败:', e.message); process.exit(1); });
