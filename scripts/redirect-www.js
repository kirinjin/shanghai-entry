#!/usr/bin/env node
/* ============================================================
   www → 主域 301  —  scripts/redirect-www.js

   用 Cloudflare Redirect Rules（Rulesets API）把
   https://www.shanghaientry.com/*  301 到  https://shanghaientry.com/*

   用法：
     $env:CLOUDFLARE_API_TOKEN="xx"
     node scripts/redirect-www.js            # 创建/更新规则
     node scripts/redirect-www.js --status   # 只看现状
     node scripts/redirect-www.js --delete   # 删除本脚本创建的规则

   所需 token 权限（在现有 token 里追加一个 policy 即可，token 值不变）：
     Zone · Config : Edit
   ============================================================ */
const API = 'https://api.cloudflare.com/client/v4';
const TOKEN = (process.env.CLOUDFLARE_API_TOKEN || process.env.CF_API_TOKEN || '').trim();

const DOMAIN = 'shanghaientry.com';
const WWW = `www.${DOMAIN}`;
const PHASE = 'http_request_dynamic_redirect';
const RULE_DESC = 'www to apex';

const C = {
  ok: (s) => `\x1b[32m${s}\x1b[0m`,
  bad: (s) => `\x1b[31m${s}\x1b[0m`,
  dim: (s) => `\x1b[90m${s}\x1b[0m`,
  b: (s) => `\x1b[1m${s}\x1b[0m`
};

const flag = (name) => process.argv.includes(name);

async function cf(method, ep, json) {
  const headers = { Authorization: `Bearer ${TOKEN}` };
  let body;
  if (json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  }
  const res = await fetch(API + ep, { method, headers, body });
  const txt = await res.text();
  let data;
  try { data = JSON.parse(txt); } catch { data = { success: false, raw: txt.slice(0, 400) }; }
  if (!res.ok || data.success === false) {
    const detail = (data.errors && data.errors.length)
      ? data.errors.map((e) => `[${e.code}] ${e.message}`).join('; ')
      : (data.raw || `HTTP ${res.status}`);
    const err = new Error(`${method} ${ep} → ${detail}`);
    err.status = res.status;
    throw err;
  }
  return data.result;
}

function buildRule() {
  return {
    action: 'redirect',
    description: RULE_DESC,
    enabled: true,
    expression: `(http.host eq "${WWW}")`,
    action_parameters: {
      from_value: {
        status_code: 301,
        // 保留原路径（不含 host），查询串一并带过去
        target_url: { expression: `concat("https://${DOMAIN}", http.request.uri.path)` },
        preserve_query_string: true
      }
    }
  };
}

async function main() {
  if (!TOKEN) { console.log(C.bad('缺少 CLOUDFLARE_API_TOKEN')); process.exit(1); }

  const zones = await cf('GET', `/zones?name=${DOMAIN}`);
  if (!zones.length) throw new Error(`找不到 zone ${DOMAIN}`);
  const zid = zones[0].id;
  console.log(C.b('\n=== www → 主域 301 ==='));
  console.log(C.dim(`zone ${DOMAIN}  ${zid}`));

  // 找 dynamic redirect 的 entrypoint
  let sets = [];
  try {
    sets = await cf('GET', `/zones/${zid}/rulesets?per_page=50`);
  } catch (e) {
    if (e.status === 403 || /Authentication error/i.test(e.message)) {
      console.log(C.bad('\n✘ token 缺少 Rulesets 权限（Zone · Config : Edit）'));
      console.log(C.dim('  补权限后重跑本命令，token 值不会变。'));
      process.exit(2);
    }
    throw e;
  }
  const entry = sets.find((s) => s.phase === PHASE);

  if (flag('--status')) {
    if (!entry) { console.log(C.dim('尚无 redirect 规则集')); return; }
    const full = await cf('GET', `/zones/${zid}/rulesets/${entry.id}`);
    (full.rules || []).forEach((r) =>
      console.log(`  ${r.enabled ? '√' : '×'} ${r.expression} → ${JSON.stringify(r.action_parameters && r.action_parameters.from_value || {})}`));
    return;
  }

  if (!entry) {
    // 首次：创建 entrypoint 规则集
    const created = await cf('POST', `/zones/${zid}/rulesets`, {
      name: 'Redirect rules',
      kind: 'zone',
      phase: PHASE,
      rules: [buildRule()]
    });
    console.log(`${C.ok('✔')} 已创建规则集 ${created.id}`);
    console.log(`${C.ok('✔')} ${WWW}/* → 301 https://${DOMAIN}/*`);
    return;
  }

  const full = await cf('GET', `/zones/${zid}/rulesets/${entry.id}`);
  const rules = (full.rules || []).filter((r) => r.description !== RULE_DESC);

  if (flag('--delete')) {
    await cf('PUT', `/zones/${zid}/rulesets/${entry.id}`, {
      name: full.name,
      kind: full.kind,
      phase: PHASE,
      rules
    });
    console.log(`${C.ok('✔')} 已移除「${RULE_DESC}」规则`);
    return;
  }

  rules.push(buildRule());
  await cf('PUT', `/zones/${zid}/rulesets/${entry.id}`, {
    name: full.name,
    kind: full.kind,
    phase: PHASE,
    rules
  });
  console.log(`${C.ok('✔')} 已写入规则（共 ${rules.length} 条）`);
  console.log(`${C.ok('✔')} ${WWW}/* → 301 https://${DOMAIN}/*`);
  console.log(C.dim('\n验证（约 10 秒后生效）：'));
  console.log(C.dim(`  curl -sI --noproxy '*' --resolve "${WWW}:443:<CF IP>" https://${WWW}/parks | grep -i location\n`));
}

main().catch((e) => {
  console.error(`\n${C.bad('✘ 失败：')}${e.message}`);
  process.exit(1);
});
