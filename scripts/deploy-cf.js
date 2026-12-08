#!/usr/bin/env node
/* ============================================================
   Cloudflare Pages 全自动部署  —  scripts/deploy-cf.js

   用法：
     set CLOUDFLARE_API_TOKEN=xxxx   (Windows cmd)
     $env:CLOUDFLARE_API_TOKEN="xx"  (PowerShell)
     node scripts/deploy-cf.js                 # 部署 + 绑域名
     node scripts/deploy-cf.js --check         # 只验证 token 权限，不上传
     node scripts/deploy-cf.js --skip-deploy   # 只绑域名
     node scripts/deploy-cf.js --clean-dns     # 自动清理占位 DNS 记录
     node scripts/deploy-cf.js --dry-run       # 打印将执行的动作，不写入

   所需 token 权限（Custom Token）：
     Account  · Cloudflare Pages      : Edit
     Account  · Account Settings      : Read
     Zone     · DNS                   : Edit
     Zone     · Zone                  : Read
   ============================================================ */
const fs = require('fs');
const path = require('path');

const API = 'https://api.cloudflare.com/client/v4';
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

const DEFAULTS = {
  project: 'shanghai-entry',
  domain: 'shanghaientry.com',
  www: true,
  branch: 'main'
};

const C = {
  ok: (s) => `\x1b[32m${s}\x1b[0m`,
  bad: (s) => `\x1b[31m${s}\x1b[0m`,
  dim: (s) => `\x1b[90m${s}\x1b[0m`,
  b: (s) => `\x1b[1m${s}\x1b[0m`
};

function parseArgs() {
  const a = process.argv.slice(2);
  const o = { ...DEFAULTS, cleanDns: false, dryRun: false, checkOnly: false, skipDeploy: false };
  for (let i = 0; i < a.length; i++) {
    const k = a[i];
    if (k === '--project') o.project = a[++i];
    else if (k === '--domain') o.domain = a[++i];
    else if (k === '--no-www') o.www = false;
    else if (k === '--clean-dns') o.cleanDns = true;
    else if (k === '--dry-run') o.dryRun = true;
    else if (k === '--check') o.checkOnly = true;
    else if (k === '--skip-deploy') o.skipDeploy = true;
  }
  return o;
}

const TOKEN = (process.env.CLOUDFLARE_API_TOKEN || process.env.CF_API_TOKEN || '').trim();

async function cf(method, ep, opts = {}) {
  const headers = { Authorization: `Bearer ${TOKEN}` };
  let body;
  if (opts.form) {
    body = opts.form;
  } else if (opts.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.json);
  }
  const res = await fetch(API + ep, { method, headers, body });
  const txt = await res.text();
  let data;
  try { data = JSON.parse(txt); } catch { data = { success: false, raw: txt.slice(0, 500) }; }
  if (!res.ok || data.success === false) {
    const detail = (data.errors && data.errors.length)
      ? data.errors.map((e) => `[${e.code}] ${e.message}`).join('; ')
      : (data.raw || `HTTP ${res.status}`);
    const err = new Error(`${method} ${ep} → ${detail}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data.result;
}

function walk(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, base, out);
    else out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const opt = parseArgs();

  console.log(C.b('\n=== Cloudflare Pages 自动部署 ==='));
  console.log(C.dim(`project=${opt.project}  domain=${opt.domain}  www=${opt.www}  branch=${opt.branch}`));
  if (opt.dryRun) console.log(C.dim('（dry-run：只打印，不写入）'));

  if (!TOKEN) {
    console.log(C.bad('\n缺少 CLOUDFLARE_API_TOKEN。'));
    console.log('PowerShell:  $env:CLOUDFLARE_API_TOKEN="你的token"');
    console.log('cmd:         set CLOUDFLARE_API_TOKEN=你的token\n');
    process.exit(1);
  }

  // 1. token 自检 + 账号
  const verify = await cf('GET', '/user/tokens/verify');
  console.log(`${C.ok('✔')} token 有效  ${C.dim(verify.status)}`);

  let accounts = [];
  try {
    accounts = await cf('GET', '/accounts?per_page=50');
  } catch (e) {
    console.log(C.bad('✘ 无法列出账号，token 缺少 Account Settings:Read 或该权限范围不对'));
    throw e;
  }
  if (!accounts.length) throw new Error('该 token 下没有任何账号');
  const envAid = (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  const acct = envAid ? accounts.find((a) => a.id === envAid) : accounts[0];
  if (!acct) throw new Error(`找不到账号 ${envAid}`);
  console.log(`${C.ok('✔')} 账号  ${acct.name}  ${C.dim(acct.id)}`);
  const aid = acct.id;

  // 2. 项目存在性
  let project = null;
  try {
    project = await cf('GET', `/accounts/${aid}/pages/projects/${opt.project}`);
    console.log(`${C.ok('✔')} Pages 项目已存在: ${project.name}`);
  } catch (e) {
    if (e.status === 404) {
      console.log(C.dim(`· Pages 项目 ${opt.project} 不存在，稍后创建`));
    } else {
      console.log(C.bad('✘ 读取 Pages 项目失败，token 可能缺少 Cloudflare Pages:Edit'));
      throw e;
    }
  }

  if (opt.checkOnly) {
    // 只检查 zone 权限
    try {
      const zones = await cf('GET', `/zones?name=${opt.domain}`);
      console.log(`${C.ok('✔')} zone 命中: ${zones.length ? zones[0].name + ' ' + zones[0].id : '无（域名可能不在本账号）'}`);
    } catch (e) {
      console.log(C.bad('✘ 无法读取 zone，token 缺少 Zone:Read'));
    }
    console.log(C.b('\n权限自检结束。去掉 --check 即可正式部署。\n'));
    return;
  }

  // 3. 创建项目
  if (!project) {
    if (opt.dryRun) {
      console.log(C.dim(`[dry-run] 将创建 Pages 项目 ${opt.project}`));
    } else {
      project = await cf('POST', `/accounts/${aid}/pages/projects`, {
        json: { name: opt.project, production_branch: opt.branch }
      });
      console.log(`${C.ok('✔')} 已创建 Pages 项目 ${project.name}`);
    }
  }

  // 4. 上传
  if (!opt.skipDeploy) {
    if (!fs.existsSync(path.join(DIST, 'index.html'))) {
      throw new Error('dist/index.html 不存在，先运行 node scripts/build-dist.js && node scripts/seo.js');
    }
    const rels = walk(DIST);
    const bytes = rels.reduce((s, r) => s + fs.statSync(path.join(DIST, r)).size, 0);
    console.log(`\n${C.b('上传')} ${rels.length} 个文件 / ${(bytes / 1024).toFixed(0)} KB`);

    if (opt.dryRun) {
      console.log(C.dim('[dry-run] 跳过上传'));
    } else {
      // Cloudflare 要求 multipart 里带 manifest（路径→blake3 哈希），自己拼极易出错，
      // 因此统一走官方 wrangler。首次使用前需：npm install wrangler
      const wranglerBin = path.join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
      if (!fs.existsSync(wranglerBin)) {
        throw new Error('未找到 wrangler，先运行： npm install wrangler');
      }
      const { spawnSync } = require('child_process');
      const r = spawnSync(
        process.execPath,
        [wranglerBin, 'pages', 'deploy', DIST,
         '--project-name=' + opt.project,
         '--branch=' + opt.branch,
         '--commit-dirty=true'],
        { stdio: 'inherit', env: Object.assign({}, process.env, { CLOUDFLARE_ACCOUNT_ID: aid }) }
      );
      if (r.status !== 0) throw new Error('wrangler 上传失败，见上方日志');
      console.log(`${C.ok('✔')} 已部署（分支 ${opt.branch}）`);
    }
  }

  // 5. 域名：zone 信息 + 冲突记录
  let zoneId = null;
  try {
    const zones = await cf('GET', `/zones?name=${opt.domain}`);
    if (zones.length) {
      zoneId = zones[0].id;
      console.log(`\n${C.ok('✔')} zone ${zones[0].name}  ${C.dim(zoneId)}`);
    } else {
      console.log(C.bad(`\n✘ 账号下找不到 zone ${opt.domain}`));
      console.log('  域名若不在该 Cloudflare 账号，需先把 NS 转过来，或在下面手动加 CNAME。');
    }
  } catch (e) {
    console.log(C.dim('\n· 无法读取 zone（token 缺 Zone:Read），跳过 DNS 冲突检查'));
  }

  if (zoneId) {
    const recs = await cf('GET', `/zones/${zoneId}/dns_records?per_page=100`);
    const hosts = [opt.domain, ...(opt.www ? [`www.${opt.domain}`] : [])];
    const conflicts = recs.filter((r) => {
      const n = r.name.toLowerCase();
      if (!hosts.includes(n)) return false;
      if (r.type === 'CNAME' && /\.pages\.dev$/i.test(r.content)) return false; // 已指向 Pages
      return ['A', 'AAAA', 'CNAME'].includes(r.type);
    });
    if (conflicts.length) {
      console.log(`\n${C.b('发现会阻断绑定的 DNS 记录')}`);
      conflicts.forEach((r) => console.log(`  ${r.type.padEnd(5)} ${r.name} → ${r.content}`));
      if (opt.cleanDns && !opt.dryRun) {
        for (const r of conflicts) {
          await cf('DELETE', `/zones/${zoneId}/dns_records/${r.id}`);
          console.log(C.ok(`  ✔ 已删除 ${r.type} ${r.name}`));
        }
      } else if (!opt.cleanDns) {
        console.log(C.dim('  加 --clean-dns 可自动删除（多为注册商留下的占位记录）'));
      }
    }
  }

  // 6. 绑定域名
  const toBind = [];
  if (!opt.skipDeploy || true) {
    toBind.push(opt.domain);
    if (opt.www) toBind.push(`www.${opt.domain}`);
  }
  console.log(`\n${C.b('绑定域名')}`);
  for (const host of toBind) {
    if (opt.dryRun) { console.log(C.dim(`[dry-run] 绑定 ${host}`)); continue; }
    try {
      await cf('POST', `/accounts/${aid}/pages/projects/${opt.project}/domains`, { json: { name: host } });
      console.log(`${C.ok('✔')} ${host} 已提交绑定`);
    } catch (e) {
      const msg = JSON.stringify(e.data || {});
      if (e.status === 409 || /already|exist|duplicate/i.test(msg)) {
        console.log(C.dim(`· ${host} 已绑定，跳过`));
      } else {
        console.log(C.bad(`✘ ${host} 绑定失败：${e.message}`));
      }
    }
  }

  // 6.5 补齐 DNS —— Pages 的"绑定域名"API 不会自动写 CNAME（实测），缺记录域名就解析不到
  if (zoneId && !opt.dryRun) {
    const recs2 = await cf('GET', `/zones/${zoneId}/dns_records?per_page=100`).catch(() => []);
    for (const host of toBind) {
      const has = recs2.some((r) =>
        r.name.toLowerCase() === host.toLowerCase() && ['A', 'AAAA', 'CNAME'].includes(r.type));
      if (has) continue;
      try {
        await cf('POST', `/zones/${zoneId}/dns_records`, {
          json: {
            type: 'CNAME',
            name: host,
            content: `${opt.project}.pages.dev`,
            proxied: true,
            ttl: 1,
            comment: 'pages auto'
          }
        });
        console.log(`${C.ok('✔')} 已补 DNS：CNAME ${host} → ${opt.project}.pages.dev`);
      } catch (e) {
        console.log(C.bad(`✘ 补 DNS 失败 ${host}：${e.message}`));
      }
    }
  }

  // 7. 等待证书签发
  if (!opt.dryRun) {
    console.log(`\n${C.dim('等待证书签发（最多 90 秒）…')}`);
    for (let i = 0; i < 9; i++) {
      await sleep(10000);
      try {
        const list = await cf('GET', `/accounts/${aid}/pages/projects/${opt.project}/domains`);
        const st = list.map((d) => `${d.name}=${d.status}`).join('  ');
        process.stdout.write(`\r  ${C.dim(st)}            `);
        const ready = list.filter((d) => toBind.includes(d.name)).every((d) => d.status === 'active');
        if (ready) { console.log(`\n${C.ok('✔')} 域名全部 active`); break; }
      } catch { /* 忽略轮询错误 */ }
    }
  }

  console.log(`\n${C.b('完成')}`);
  console.log(`  预览地址  https://${opt.project}.pages.dev`);
  console.log(`  正式地址  https://${opt.domain}`);
  console.log(C.dim('  提示：DNS 生效通常 1–5 分钟；此后每次更新只需重跑本命令。\n'));
}

main().catch((e) => {
  console.error(`\n${C.bad('✘ 失败：')}${e.message}`);
  if (e.status === 403) console.log(C.dim('  403 多为 token 权限不足，请对照脚本顶部的权限清单。'));
  process.exit(1);
});
