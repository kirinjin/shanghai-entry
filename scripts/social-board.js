#!/usr/bin/env node
/* ============================================================
   手动发布台  —  scripts/social-board.js
   ------------------------------------------------------------
   不需要 Facebook 开发者账号：把最近几天的图卡和文案摊在一张
   本地网页上，看图 → 复制文案 → 存图 → 贴到 Facebook 主页。

   图片以 base64 内嵌，单文件自包含，随便拷到哪都能打开。

   用法：
     node scripts/social-board.js              最近 10 天，最多 8 条
     node scripts/social-board.js --days 14 --max 12
     node scripts/social-board.js --all        不限天数
   ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const cards = require('./social-cards');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, '.v', 'social-out');
const BOARD = path.join(ROOT, '.v', 'social-board.html');

const args = process.argv.slice(2);
const argVal = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? parseInt(args[i + 1], 10) || def : def;
};
const DAYS = args.includes('--all') ? 9999 : argVal('--days', 10);
const MAX = argVal('--max', 8);

const loadJSON = (p, fb) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fb; } };

function today() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date());
}
const daysAgo = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function card({ it, copy, img, sent, enTitle }) {
  const b64 = fs.existsSync(img) ? fs.readFileSync(img).toString('base64') : '';
  return `
  <article class="item${sent ? ' is-sent' : ''}">
    <div class="pic">
      ${b64 ? `<img src="data:image/jpeg;base64,${b64}" alt="">` : '<div class="noimg">图卡缺失</div>'}
      <span class="badge">${sent ? '已发布' : '待发布'}</span>
    </div>
    <div class="side">
      <div class="meta">
        <span class="pill">${esc(it.type)}</span>
        <span>${esc(it.date)}</span>
        ${copy.place ? `<span>${esc(copy.place)}</span>` : ''}
      </div>
      <h2>${esc(enTitle || it.title)}</h2>
      <p class="zh">${esc(it.title)}</p>
      <textarea class="cap" spellcheck="false">${esc(copy.caption || '')}</textarea>
      <div class="acts">
        <button class="btn primary" data-copy="${it.id}">复制文案</button>
        <button class="btn" data-save="${it.id}">另存图片</button>
        <span class="hint" id="hint-${it.id}"></span>
      </div>
      <div class="x"><span class="xl">X 版（无链接）</span><textarea class="xt">${esc(copy.x_text || '')}</textarea></div>
    </div>
  </article>`;
}

(async () => {
  const news = cards.loadNews();
  const copy = loadJSON(path.join(ROOT, 'data', 'social-copy.json'), { items: {} });
  const sent = new Set(loadJSON(path.join(ROOT, 'data', 'social-sent.json'), { ids: [] }).ids || []);
  const t = today();

  const picks = (news.items || [])
    .filter((i) => i.type !== '预告' && i.date && daysAgo(i.date, t) <= DAYS)
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .slice(0, MAX);

  fs.mkdirSync(OUT, { recursive: true });

  // 缺图的先补出来
  const need = picks.filter((it) => !fs.existsSync(path.join(OUT, `${it.id}-v-1080x1350.jpg`)));
  if (need.length) {
    console.log(`渲染 ${need.length} 张图卡…`);
    await cards.render(need.map((it) => ({ id: it.id, lang: 'en', cls: 'v', name: it.id + '-v' })), { outDir: OUT });
  }

  const items = picks.map((it) => ({
    it,
    copy: (copy.items || {})[it.id] || { caption: `${it.title}\n\n${it.summary || ''}`, x_text: it.title, place: it.place },
    img: path.join(OUT, `${it.id}-v-1080x1350.jpg`),
    sent: sent.has(it.id),
    enTitle: ((loadJSON(path.join(ROOT, 'i18n', 'news', 'en.json'), { items: {} }).items || {})[it.id] || {}).title || ''
  }));

  const html = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
<title>社媒发布台 · Shanghai Entry</title>
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{background:#f4f2ee;color:#233649;font-family:"Helvetica Neue",Arial,"Microsoft YaHei",sans-serif;padding:32px 28px 60px}
.wrap{max-width:1180px;margin:0 auto}
.top{border-bottom:1px solid #ddd8cf;padding-bottom:22px;margin-bottom:26px;display:flex;justify-content:space-between;align-items:flex-end;gap:20px;flex-wrap:wrap}
.top h1{font-family:Georgia,serif;font-size:26px;color:#0b2f52;font-weight:400;letter-spacing:.02em}
.top .sub{font-size:13px;color:#6b7c8d;margin-top:8px;line-height:1.7}
.top .sub b{color:#0b2f52}
.stat{font-size:12px;letter-spacing:.14em;color:#8a97a6;text-transform:uppercase}
.item{display:grid;grid-template-columns:300px 1fr;gap:26px;background:#fff;border:1px solid #e6e9ee;padding:20px;margin-bottom:20px;align-items:start}
.item.is-sent{opacity:.55}
.pic{position:relative;background:#0b2f52}
.pic img{width:100%;display:block}
.noimg{height:375px;display:flex;align-items:center;justify-content:center;color:#8aa0b5;font-size:13px}
.badge{position:absolute;top:10px;left:10px;font-size:11px;letter-spacing:.14em;background:rgba(216,190,134,.94);color:#0b2f52;padding:4px 9px}
.is-sent .badge{background:#cfd8e0}
.side{display:flex;flex-direction:column;min-width:0}
.meta{display:flex;gap:14px;align-items:center;font-size:12px;color:#8a97a6;letter-spacing:.06em;margin-bottom:10px}
.pill{border:1px solid #d8be86;color:#8a6d33;padding:2px 8px;font-size:11px;letter-spacing:.1em}
h2{font-size:17px;line-height:1.5;color:#0b2f52;font-weight:600;margin-bottom:6px}
.zh{font-size:12.5px;color:#8a97a6;margin-bottom:14px;line-height:1.6}
textarea{width:100%;border:1px solid #e2e6ec;background:#fbfaf8;font-family:inherit;font-size:13.5px;line-height:1.75;color:#33475b;padding:12px 14px;resize:none;outline:none;overflow:hidden}
textarea:focus{border-color:#c8b07c;background:#fff}
.cap{min-height:120px}
.acts{display:flex;gap:10px;align-items:center;margin:12px 0 4px}
.btn{border:1px solid #c9d2db;background:#fff;color:#0b2f52;font-size:12.5px;padding:7px 14px;cursor:pointer;letter-spacing:.04em}
.btn:hover{border-color:#0b2f52}
.btn.primary{background:#0b2f52;border-color:#0b2f52;color:#fff}
.hint{font-size:12px;color:#7d9a6e}
.x{margin-top:12px;border-top:1px dashed #e2e6ec;padding-top:10px}
.xl{font-size:11px;letter-spacing:.16em;color:#a0906c;text-transform:uppercase;display:block;margin-bottom:6px}
.xt{min-height:58px;font-size:12.5px;color:#5a6b7c}
.steps{background:#fff;border:1px solid #e6e9ee;border-left:3px solid #d8be86;padding:16px 20px;margin-bottom:24px;font-size:13px;line-height:1.85;color:#42566b}
.steps b{color:#0b2f52}
@media(max-width:900px){.item{grid-template-columns:1fr}}
</style></head><body><div class="wrap">
<div class="top">
  <div>
    <h1>社媒发布台</h1>
    <div class="sub">最近 ${DAYS === 9999 ? '全部' : DAYS} 天 · 共 ${items.length} 条 · 待发 ${items.filter((i) => !i.sent).length} 条</div>
  </div>
  <div class="stat">Shanghai Entry · Deal Flow</div>
</div>

<div class="steps">
  <b>怎么发</b>：① 点「复制文案」→ ② 点「另存图片」存到相册 → ③ 打开 Facebook 主页「创建帖子」→ 粘贴文案、选图 → 发布。<br>
  想一次排一周：用 <b>business.facebook.com</b> → 内容 → 创建帖子 → 右下「排定」选时间，不需要开发者账号。
</div>

${items.map(card).join('')}
</div>
<script>
function fitAll() {
  document.querySelectorAll('textarea').forEach(function (t) {
    t.style.height = 'auto';
    t.style.height = (t.scrollHeight + 2) + 'px';
  });
}
window.addEventListener('load', fitAll);
fitAll();

document.addEventListener('click', function (e) {
  var b = e.target.closest('[data-copy],[data-save]'); if (!b) return;
  var id = b.dataset.copy || b.dataset.save;
  var hint = document.getElementById('hint-' + id);
  var art = b.closest('.item');

  if (b.dataset.copy) {
    var ta = art.querySelector('.cap');
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (err) {}
    if (!ok && navigator.clipboard) { navigator.clipboard.writeText(ta.value); ok = true; }
    hint.textContent = ok ? '已复制' : '请手动全选复制';
    setTimeout(function () { hint.textContent = ''; }, 2200);
    return;
  }

  if (b.dataset.save) {
    var img = art.querySelector('.pic img'); if (!img) return;
    var a = document.createElement('a');
    a.href = img.src; a.download = id + '.jpg';
    document.body.appendChild(a); a.click(); a.remove();
    hint.textContent = '已存到下载目录';
    setTimeout(function () { hint.textContent = ''; }, 2200);
  }
});
</script>
</body></html>`;

  fs.writeFileSync(BOARD, html, 'utf8');
  console.log(`✓ ${path.relative(ROOT, BOARD)}  （${items.length} 条，${(html.length / 1024 / 1024).toFixed(1)} MB）`);
})().catch((e) => { console.error('失败:', e.message); process.exit(1); });
