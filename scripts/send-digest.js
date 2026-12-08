#!/usr/bin/env node
/* ============================================================
   订阅邮件推送  —  scripts/send-digest.js
   ------------------------------------------------------------
   有新条目时，通过 Resend Broadcast 给订阅者发一封摘要。
   已发过的条目记在 data/digest-sent.json，不会重复打扰。

   环境变量：
     RESEND_API_KEY      re_xxxxxxxx
     RESEND_AUDIENCE_ID  受众 ID
     RESEND_FROM         "Shanghai Entry <digest@shanghaientry.com>"
   用法：
     node scripts/send-digest.js          # 有新条目就发
     node scripts/send-digest.js --dry    # 只生成预览，不发信
     node scripts/send-digest.js --force  # 忽略已发记录，重发最近一批
   ============================================================ */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'data', 'news.js');
const STATE = path.join(ROOT, 'data', 'digest-sent.json');
const PREVIEW = path.join(ROOT, '.v', 'digest-preview.html');
const SITE = 'https://shanghaientry.com';
const MAX_ITEMS = 8;

const args = process.argv.slice(2);
const DRY = args.includes('--dry');
const FORCE = args.includes('--force');

function loadNews() {
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(DATA, 'utf8'), sandbox);
  return sandbox.window.SH_NEWS || { updated: '', items: [] };
}
function loadState() {
  try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { return { ids: [] }; }
}
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

const AREA = {
  pudong: '浦东新区', minhang: '闵行区', baoshan: '宝山区', lingang: '临港新片区',
  hongqiao: '虹桥商务区', hongkou: '虹口区', songjiang: '松江区', jinshan: '金山区',
  fengxian: '奉贤区', citywide: '全市'
};
const TAG_COLOR = {
  '签约': '#7a5f2c', '认定': '#7a5f2c', '落地': '#7a5f2c',
  '开工': '#0b2f52', '拿地': '#0b2f52', '启动': '#0b2f52', '数据': '#0b2f52',
  '投产': '#245642', '启用': '#245642', '开园': '#245642', '运营': '#245642',
  '政策': '#8c1f26', '预告': '#5a6b7c'
};

function fullDate(d) {
  if (!d) return '';
  return d.length === 7 ? d.slice(0, 4) + ' 年 ' + parseInt(d.slice(5, 7), 10) + ' 月'
    : d.slice(0, 4) + '.' + d.slice(5, 7) + '.' + d.slice(8, 10);
}

function itemHtml(it) {
  const color = TAG_COLOR[it.type] || '#0b2f52';
  const meta = [];
  if (it.place) meta.push('地点 ' + esc(it.place));
  else if (AREA[it.area]) meta.push('地点 ' + AREA[it.area]);
  if (it.amount) meta.push('规模 ' + esc(it.amount));
  if (it.source) meta.push('来源 ' + esc(it.source));
  return `
  <tr><td style="padding:0 0 22px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e6e9ee;border-left:3px solid ${color};background:#ffffff;">
      <tr><td style="padding:18px 20px 16px;">
        <div style="font-size:11px;letter-spacing:.08em;color:${color};padding-bottom:8px;">
          <span style="border:1px solid ${color}33;padding:2px 7px;">${esc(it.typeLabel || it.type)}</span>
          <span style="color:#8a97a6;margin-left:8px;">${fullDate(it.date)}</span>
        </div>
        <div style="font-size:16px;line-height:1.5;font-weight:700;color:#0b2f52;padding-bottom:7px;">${esc(it.title)}</div>
        <div style="font-size:13px;line-height:1.75;color:#42566b;">${esc(it.summary)}</div>
        <div style="font-size:11.5px;line-height:1.7;color:#8a97a6;padding-top:10px;">${meta.join('　·　')}</div>
      </td></tr>
    </table>
  </td></tr>`;
}

function buildHtml(items, updated) {
  return `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>投资动态</title></head>
<body style="margin:0;padding:0;background:#f4f2ee;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f2ee;">
  <tr><td align="center" style="padding:26px 14px 40px;">
    <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:100%;background:#ffffff;">
      <tr><td style="background:#0b2f52;padding:26px 30px 24px;">
        <div style="font-family:Georgia,serif;font-size:11px;letter-spacing:.22em;color:#d8be86;">SHANGHAI ENTRY</div>
        <div style="font-size:21px;font-weight:700;color:#ffffff;padding-top:8px;line-height:1.4;">上海投资动态 · 本轮新增 ${items.length} 条</div>
        <div style="font-size:12px;color:#9fb0c2;padding-top:6px;">数据核对至 ${updated}　·　Shanghai Deal Flow</div>
      </td></tr>
      <tr><td style="padding:26px 30px 0;">
        <div style="font-size:13px;line-height:1.8;color:#42566b;">
          以下是最近一轮核对后新增的签约、开工、投产与认定类项目。条目均来自政府发布与主流媒体公开信息，
          完整筛选与出处见站内投资动态页。
        </div>
      </td></tr>
      <tr><td style="padding:22px 30px 0;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          ${items.map(itemHtml).join('')}
        </table>
      </td></tr>
      <tr><td style="padding:8px 30px 30px;">
        <a href="${SITE}/news" style="display:inline-block;background:#0b2f52;color:#ffffff;text-decoration:none;padding:12px 22px;font-size:13px;">查看完整投资动态 →</a>
      </td></tr>
      <tr><td style="border-top:1px solid #e6e9ee;padding:18px 30px 26px;">
        <div style="font-size:11.5px;line-height:1.8;color:#8a97a6;">
          你收到这封邮件，是因为在 ${SITE} 订阅了投资动态。<br>
          本站由独立顾问团队运营，与任何政府部门、园区开发主体均无隶属、授权或代理关系。<br>
          <a href="{{{RESEND_UNSUBSCRIBE_URL}}}" style="color:#8a97a6;text-decoration:underline;">退订</a>
        </div>
      </td></tr>
    </table>
  </td></tr>
</table>
</body></html>`;
}

async function main() {
  const data = loadNews();
  const state = loadState();
  const sent = new Set(FORCE ? [] : (state.ids || []));

  const items = (data.items || [])
    .filter(it => it.type !== '预告' && !sent.has(it.id))
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .slice(0, MAX_ITEMS);

  console.log('待推送条目:', items.length, '| 已发记录:', sent.size);

  if (!items.length) {
    console.log('没有新条目，跳过发信。');
    return;
  }

  const html = buildHtml(items, data.updated || '');
  fs.mkdirSync(path.dirname(PREVIEW), { recursive: true });
  fs.writeFileSync(PREVIEW, html, 'utf8');
  console.log('预览已写入 .v/digest-preview.html');

  if (DRY) { console.log('[dry-run] 未发信'); return; }

  const key = process.env.RESEND_API_KEY;
  const audience = process.env.RESEND_AUDIENCE_ID;
  const from = process.env.RESEND_FROM || 'Shanghai Entry <digest@shanghaientry.com>';
  if (!key || !audience) {
    console.log('未配置 RESEND_API_KEY / RESEND_AUDIENCE_ID，跳过发信（不算失败）。');
    return;
  }

  const subject = '上海投资动态：新增 ' + items.length + ' 个项目（' + fullDate(data.updated) + '）';
  const api = (p, body) => fetch('https://api.resend.com' + p, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });

  const created = await api('/broadcasts', {
    audience_id: audience,
    from,
    reply_to: process.env.RESEND_REPLY_TO || 'hello@shanghaientry.com',
    subject,
    html,
    name: 'digest-' + (data.updated || '').replace(/-/g, '')
  });
  const cj = await created.json().catch(() => ({}));
  if (!created.ok) {
    console.error('创建广播失败:', created.status, JSON.stringify(cj).slice(0, 400));
    process.exit(1);
  }

  const sentRes = await api('/broadcasts/' + cj.id + '/send', {});
  if (!sentRes.ok) {
    const sj = await sentRes.json().catch(() => ({}));
    console.error('发送失败:', sentRes.status, JSON.stringify(sj).slice(0, 400));
    process.exit(1);
  }

  const ids = Array.from(new Set((state.ids || []).concat(items.map(it => it.id)))).slice(-500);
  fs.writeFileSync(STATE, JSON.stringify({ updated: data.updated, ids }, null, 2) + '\n', 'utf8');
  console.log('已发送广播', cj.id, '·', items.length, '条');
}

main().catch(err => { console.error('失败:', err.message); process.exit(1); });
