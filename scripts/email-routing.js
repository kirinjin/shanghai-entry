#!/usr/bin/env node
/* ============================================================
   域名邮箱（Cloudflare Email Routing）  —  scripts/email-routing.js

   用法：
     $env:CLOUDFLARE_API_TOKEN="xx"
     node scripts/email-routing.js --to kairuitanyuan@gmail.com --from hello
     node scripts/email-routing.js --status          # 只看现状
     node scripts/email-routing.js --to x@y.com --from hello,info

   作用：把 hello@shanghaientry.com 的来信免费转发到你的 Gmail，
        收发仍走 Gmail，不需要另外买邮箱服务。

   所需 token 权限追加：
     Zone · Email Routing Rules : Edit
     Zone · DNS                 : Edit
     Account · Email Routing Addresses : Edit
   ============================================================ */
const fs = require('fs');
const path = require('path');

const API = 'https://api.cloudflare.com/client/v4';
const TOKEN = (process.env.CLOUDFLARE_API_TOKEN || process.env.CF_API_TOKEN || '').trim();

const C = {
  ok: (s) => `\x1b[32m${s}\x1b[0m`,
  bad: (s) => `\x1b[31m${s}\x1b[0m`,
  dim: (s) => `\x1b[90m${s}\x1b[0m`,
  b: (s) => `\x1b[1m${s}\x1b[0m`
};

function parseArgs() {
  const a = process.argv.slice(2);
  const o = { domain: 'shanghaientry.com', to: '', from: 'hello', statusOnly: false };
  for (let i = 0; i < a.length; i++) {
    const k = a[i];
    if (k === '--domain') o.domain = a[++i];
    else if (k === '--to') o.to = a[++i];
    else if (k === '--from') o.from = a[++i];
    else if (k === '--status') o.statusOnly = true;
  }
  return o;
}

async function cf(method, ep, opts = {}) {
  const headers = { Authorization: `Bearer ${TOKEN}` };
  let body;
  if (opts.json !== undefined) {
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

async function main() {
  const opt = parseArgs();
  if (!TOKEN) {
    console.log(C.bad('缺少 CLOUDFLARE_API_TOKEN'));
    process.exit(1);
  }

  const acct = (await cf('GET', '/accounts?per_page=50'))[0];
  if (!acct) throw new Error('token 下无账号');
  const aid = acct.id;

  const zones = await cf('GET', `/zones?name=${opt.domain}`);
  if (!zones.length) throw new Error(`账号下找不到 zone ${opt.domain}`);
  const zid = zones[0].id;

  console.log(C.b('\n=== Email Routing ==='));
  console.log(C.dim(`zone ${opt.domain}  ${zid}`));

  // 现状
  let routing = null;
  try { routing = await cf('GET', `/zones/${zid}/email/routing`); } catch { /* 未启用 */ }
  console.log(`状态: ${routing && routing.enabled ? C.ok('已启用') : C.dim('未启用')}`);

  let rules = [];
  try { rules = await cf('GET', `/zones/${zid}/email/routing/rules`); } catch { /* 无权限 */ }
  if (rules.length) {
    console.log('现有规则:');
    rules.forEach((r) => {
      const m = (r.matchers || []).map((x) => x.value).join(',');
      const a = (r.actions || []).map((x) => x.value).join(',');
      console.log(`  ${r.enabled ? '√' : '×'} ${m} → ${a}`);
    });
  }

  if (opt.statusOnly) { console.log(''); return; }
  if (!opt.to) throw new Error('请用 --to 指定转发目标邮箱');

  // 目标地址：需要先在账号级注册并完成邮件验证
  let addrs = [];
  try { addrs = await cf('GET', `/accounts/${aid}/email/routing/addresses`); } catch { /* 无权限 */ }
  let dest = addrs.find((a) => a.email.toLowerCase() === opt.to.toLowerCase());
  if (!dest) {
    dest = await cf('POST', `/accounts/${aid}/email/routing/addresses`, { json: { email: opt.to } });
    console.log(`${C.ok('✔')} 已提交目标地址 ${opt.to}`);
    console.log(C.bad('  ⚠ 去该邮箱点击 Cloudflare 发来的验证邮件，否则转发不会生效'));
  } else {
    console.log(`${C.ok('✔')} 目标地址已存在  ${dest.email}  ${C.dim(dest.verified ? 'verified' : '未验证')}`);
  }

  // 启用（自动写入 MX / SPF）
  // 注意：GET /email/routing 需要 Zone Settings:Read，token 常常读不到，
  // 因此以「MX 是否已指向 Cloudflare」作为启用判据，避免重复 enable 报错。
  let enabled = !!(routing && routing.enabled);
  if (!enabled) {
    const mx = await cf('GET', `/zones/${zid}/dns_records?type=MX&per_page=50`).catch(() => []);
    const hasCf = mx.some((r) => /mx\.cloudflare\.net$/i.test(r.content));
    if (hasCf) {
      enabled = true;
      console.log(C.dim('· MX 已指向 Cloudflare，判定为已启用'));
    }
  }

  if (!enabled) {
    try {
      await cf('POST', `/zones/${zid}/email/routing/dns`);
      console.log(`${C.ok('✔')} 已启用 Email Routing（MX/SPF 自动写入）`);
    } catch (e) {
      console.log(C.bad('✘ 启用失败：' + e.message));
      console.log(C.dim('  若已有其他邮箱服务，启用会覆盖 MX，本脚本到此停手。'));
      throw e;
    }
  }

  // 规则
  const locals = String(opt.from).split(',').map((s) => s.trim()).filter(Boolean);
  for (const name of locals) {
    const addr = name.includes('@') ? name : `${name}@${opt.domain}`;
    const exist = rules.find((r) =>
      (r.matchers || []).some((m) => String(m.value).toLowerCase() === addr.toLowerCase()));
    if (exist) { console.log(C.dim(`· ${addr} 已有规则，跳过`)); continue; }
    await cf('POST', `/zones/${zid}/email/routing/rules`, {
      json: {
        name: `${addr} → ${opt.to}`,
        enabled: true,
        matchers: [{ type: 'literal', field: 'to', value: addr }],
        actions: [{ type: 'forward', value: [opt.to] }]
      }
    });
    console.log(`${C.ok('✔')} ${addr} → ${opt.to}`);
  }

  // 收尾提示
  const recs = await cf('GET', `/zones/${zid}/dns_records?per_page=100`).catch(() => []);
  const mx = recs.filter((r) => r.type === 'MX');
  console.log(`\n${C.b('MX 记录')} ${mx.length ? mx.map((r) => `${r.name}→${r.content}`).join(', ') : '（无）'}`);
  console.log(C.dim('\n验证：从任意邮箱发一封到 hello@' + opt.domain + '，应转发到 ' + opt.to + '（首次可能进垃圾箱）\n'));
}

main().catch((e) => {
  console.error(`\n${C.bad('✘ 失败：')}${e.message}`);
  process.exit(1);
});
