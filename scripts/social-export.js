#!/usr/bin/env node
/* ============================================================
   社媒素材托管  —  scripts/social-export.js
   ------------------------------------------------------------
   把图卡和文案导出成「公网可访问」的一套东西，供三类用途：
     1. Instagram / LinkedIn 等平台要求传 image_url，需要稳定公网图片地址
     2. 手机上直接开素材页取图、复制文案，手动发帖
     3. 任何后续自动化读 feed.json 即可，不必再碰渲染逻辑

   产出（构建产物 dist/social/，不进 Git——图卡是派生产物）：
     dist/social/<id>.jpg     1080×1350 竖版图卡
     dist/social/feed.json    结构化清单（图片绝对地址 + 各平台文案）
     dist/social/index.html   素材页（noindex，不进搜索索引）

   渲染过一次的图卡缓存到 .v/social-cache/，重跑只补新增的，
   CI 里可用 actions/cache 挂这个目录，避免每次部署重渲染全部。

   用法：
     node scripts/social-export.js                全部条目，缺图才渲染
     node scripts/social-export.js --max 12       只导最近 12 条
     node scripts/social-export.js --force        全部重新出图
     node scripts/social-export.js --no-render    只重写 feed.json 与素材页
   ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DIR = path.join(ROOT, 'dist', 'social');
const CACHE = path.join(ROOT, '.v', 'social-cache');
const SITE = 'https://shanghaientry.com';
const RENDER_TMP = path.join(ROOT, '.v', 'social-out');

const args = process.argv.slice(2);
const FORCE = args.includes('--force');
const NO_RENDER = args.includes('--no-render');
const maxIdx = args.indexOf('--max');
const MAX = maxIdx >= 0 ? parseInt(args[maxIdx + 1], 10) || 0 : 0;

const loadJSON = (p, fb) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fb; } };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function loadNews() {
  const vm = require('vm');
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'data', 'news.js'), 'utf8'), ctx);
  return ctx.window.SH_NEWS || { items: [] };
}

function main() {
  const news = loadNews();
  const copy = loadJSON(path.join(ROOT, 'data', 'social-copy.json'), { items: {} }).items || {};

  /* 已发状态按平台分开读：两个平台进度不同，素材页要能分别显示。
     老格式（只有 ids 数组）当作 Facebook 的记录。 */
  const state = loadJSON(path.join(ROOT, 'data', 'social-sent.json'), {});
  const idsOf = (p) => {
    const box = (state.platforms || {})[p];
    if (box && Array.isArray(box.ids)) return new Set(box.ids);
    if (p === 'facebook' && Array.isArray(state.ids)) return new Set(state.ids);
    return new Set();
  };
  const sentFB = idsOf('facebook');
  const sentIG = idsOf('instagram');

  fs.mkdirSync(DIR, { recursive: true });
  fs.mkdirSync(CACHE, { recursive: true });

  let items = (news.items || [])
    .filter((i) => i.type !== '预告')
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  if (MAX) items = items.slice(0, MAX);

  /* ---------- 1. 补出缺失的图卡（先查缓存，缓存没有再渲染） ---------- */
  const need = [];
  let fromCache = 0;
  if (!NO_RENDER) {
    for (const i of items) {
      const target = path.join(DIR, i.id + '.jpg');
      if (!FORCE && fs.existsSync(target)) continue;
      const cached = path.join(CACHE, i.id + '.jpg');
      if (!FORCE && fs.existsSync(cached)) {
        fs.copyFileSync(cached, target);
        fromCache += 1;
        continue;
      }
      need.push(i);
    }
  }

  let rendered = 0;
  if (need.length) {
    console.log(`出图 ${need.length} 张（缓存复用 ${fromCache} 张，已有 ${items.length - need.length - fromCache} 张）…`);
    /* 惰性加载：没有浏览器时 social-cards 在模块顶层就会抛错，
       那会把整个导出一起带走。这里降级成「出不了图，但页面照常生成」。 */
    let pending = null;
    try {
      const cards = require('./social-cards');
      const jobs = need.map((i) => ({
        id: i.id, lang: 'en', cls: 'v', name: i.id,
        why: (copy[i.id] && copy[i.id].why) || ''
      }));
      pending = cards.render(jobs, { outDir: RENDER_TMP });
    } catch (e) {
      console.error('⚠ 无法渲染图卡（本机或 CI 没有可用 Chrome）:', e.message);
      console.error('  feed.json 与素材页照常生成，缺图条目在页面上会是空白。');
      finish();
      return;
    }
    pending.then((list) => {
      for (const r of list) {
        const name = r.name + '.jpg';
        fs.copyFileSync(r.file, path.join(DIR, name));
        fs.copyFileSync(r.file, path.join(CACHE, name));
      }
      rendered = list.length;
      finish();
    }).catch((e) => { console.error('⚠ 出图失败:', e.message); finish(); });
  } else {
    finish();
  }

  function finish() {
    /* ---------- 2. feed.json ---------- */
    const feed = {
      site: SITE,
      generated: new Date().toISOString(),
      items: items.map((i) => {
        const c = copy[i.id] || {};
        return {
          id: i.id,
          date: i.date,
          type: i.type,
          place: i.place,
          title: i.title,
          hook: c.hook || i.title,
          why: c.why || '',
          caption: c.caption || '',
          ig_caption: c.ig_caption || '',
          x_text: c.x_text || '',
          copy_source: c.source || 'none',
          image: `${SITE}/social/${i.id}.jpg`,
          page: `${SITE}/news/${i.id}/`,
          sent: sentFB.has(i.id) || sentIG.has(i.id),
          sent_fb: sentFB.has(i.id),
          sent_ig: sentIG.has(i.id)
        };
      })
    };
    fs.writeFileSync(path.join(DIR, 'feed.json'), JSON.stringify(feed, null, 2) + '\n', 'utf8');
    fs.writeFileSync(path.join(DIR, 'index.html'), board(feed), 'utf8');

    const pending = feed.items.filter((x) => !x.sent).length;
    console.log(`✓ social/ 就绪：${feed.items.length} 条（待发 ${pending}，已发 ${feed.items.length - pending}），本次新出图 ${rendered} 张`);
    console.log('  图片地址示例:', feed.items[0] ? feed.items[0].image : '(无条目)');
  }
}

/* ---------- 素材页 ---------- */
function board(feed) {
  const data = JSON.stringify({
    items: feed.items.map((x) => ({
      id: x.id, date: x.date, type: x.type, place: x.place,
      hook: x.hook, why: x.why,
      caption: x.caption, ig_caption: x.ig_caption, x_text: x.x_text,
      image: x.image.replace(SITE + '/social/', './'),
      page: x.page,
      sent: x.sent, sent_fb: x.sent_fb, sent_ig: x.sent_ig,
      copy_source: x.copy_source
    }))
  }).replace(/</g, '\\u003c');

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>社媒素材库 · Shanghai Entry</title>
<style>
:root{--ink:#101d2c;--navy:#0b2f52;--gold:#b08d4f;--paper:#f8f6f1;--line:#e4dfd4;--muted:#6b7785}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);
  font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;
  -webkit-font-smoothing:antialiased}
header{background:var(--navy);color:#fff;padding:26px 20px 22px}
header .wrap{max-width:1180px;margin:0 auto;display:flex;flex-wrap:wrap;gap:14px;align-items:baseline;justify-content:space-between}
h1{margin:0;font-size:17px;letter-spacing:.16em;text-transform:uppercase;font-weight:600}
h1 span{color:#d8be86}
.hint{margin:6px 0 0;font-size:13px;color:#a9c0d4;line-height:1.6;max-width:640px}
.notice{margin:10px 0 0;font-size:12.5px;line-height:1.6;padding:8px 12px;border-radius:7px;
  background:rgba(176,141,79,.16);border:1px solid rgba(216,190,134,.4);color:#e8d5ae;max-width:640px}
.stat{font-size:13px;color:#a9c0d4;white-space:nowrap}
.stat b{color:#d8be86;font-size:15px}
.bar{position:sticky;top:0;z-index:5;background:rgba(248,246,241,.94);
  backdrop-filter:blur(8px);border-bottom:1px solid var(--line);padding:10px 20px}
.bar .wrap{max-width:1180px;margin:0 auto;display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.tab{border:1px solid var(--line);background:#fff;color:var(--ink);padding:6px 14px;border-radius:999px;
  font-size:13px;cursor:pointer;transition:.15s}
.tab:hover{border-color:var(--gold)}
.tab.on{background:var(--navy);border-color:var(--navy);color:#fff}
main{max-width:1180px;margin:0 auto;padding:20px;display:grid;gap:20px;
  grid-template-columns:repeat(auto-fill,minmax(330px,1fr))}
.card{background:#fff;border:1px solid var(--line);border-radius:12px;overflow:hidden;display:flex;flex-direction:column}
.card.done{opacity:.62}
.pic{position:relative;background:#0b2f52}
.pic img{display:block;width:100%;height:auto}
.badge{position:absolute;top:10px;left:10px;font-size:11px;letter-spacing:.1em;padding:3px 9px;
  border-radius:999px;background:rgba(11,47,82,.86);color:#d8be86;text-transform:uppercase}
.card.done .badge{background:rgba(47,107,82,.9);color:#dff0e7}
.body{padding:13px 14px 15px;display:flex;flex-direction:column;gap:9px;flex:1}
.meta{font-size:11px;letter-spacing:.09em;color:var(--muted);text-transform:uppercase}
.hook{margin:0;font-size:14px;line-height:1.5;font-weight:600}
.why{margin:0;font-size:13px;line-height:1.55;color:#38505f;border-left:2px solid var(--gold);padding-left:9px}
.why.empty{color:#a3adb7;font-style:italic;border-color:var(--line);font-size:12px}
.plats{display:flex;gap:12px;font-size:11px;letter-spacing:.08em;color:#b0b8c0}
.plats span.ok{color:#2f6b52;font-weight:600}
.switch{display:flex;gap:6px;font-size:12px}
.switch button{border:1px solid var(--line);background:#fff;padding:4px 10px;border-radius:6px;cursor:pointer;color:var(--muted)}
.switch button.on{background:#eef2f6;border-color:#c3cfda;color:var(--ink)}
pre{margin:0;background:#f4f2ec;border:1px solid var(--line);border-radius:8px;padding:10px;
  font-size:12px;line-height:1.55;white-space:pre-wrap;word-break:break-word;max-height:190px;overflow:auto;
  font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.acts{display:flex;gap:8px;margin-top:auto;padding-top:4px;flex-wrap:wrap}
.btn{flex:1;min-width:96px;text-align:center;text-decoration:none;font-size:12.5px;padding:8px 10px;
  border-radius:7px;border:1px solid var(--navy);background:var(--navy);color:#fff;cursor:pointer;transition:.15s}
.btn.ghost{background:#fff;color:var(--navy)}
.btn:hover{opacity:.88}
.toast{position:fixed;left:50%;bottom:26px;transform:translate(-50%,20px);background:var(--ink);color:#fff;
  padding:10px 18px;border-radius:8px;font-size:13px;opacity:0;transition:.25s;pointer-events:none;z-index:20}
.toast.show{opacity:1;transform:translate(-50%,0)}
footer{max-width:1180px;margin:0 auto;padding:8px 20px 44px;font-size:12px;color:var(--muted);line-height:1.7}
.empty-note{max-width:1180px;margin:0 auto;padding:40px 20px;color:var(--muted);font-size:14px}
@media(max-width:520px){
  header{padding:20px 16px 18px} main{padding:14px;gap:14px;grid-template-columns:1fr}
  .hint{font-size:12.5px}
}
</style>
</head>
<body>
<header>
  <div class="wrap">
    <div>
      <h1>Shanghai <span>Entry</span> · 社媒素材库</h1>
      <p class="hint">选一条 → 下载图卡 → 复制文案 → 发到 Instagram / Facebook / LinkedIn。图卡与文案同源，改一次全平台一致。</p>
      <p class="hint" style="margin-top:4px">Instagram 正文里的网址不可点，所以 IG 版把链接换成了「link in bio」——主页 bio 记得放 <b>shanghaientry.com/news</b>。</p>
      <p class="notice" id="notice" hidden></p>
    </div>
    <div class="stat"><b id="s-pending">0</b> 待发 · <b id="s-total">0</b> 总计</div>
  </div>
</header>

<div class="bar">
  <div class="wrap">
    <button class="tab on" data-f="pending">待发</button>
    <button class="tab" data-f="all">全部</button>
    <button class="tab" data-f="sent">已发</button>
    <button class="tab" data-f="ready">有判断句</button>
  </div>
</div>

<main id="grid"></main>
<footer>
  图卡 1080×1350，由 <code>scripts/social-cards.js</code> 渲染；文案由 <code>scripts/social-copy.js</code> 生成。
  本页 <code>noindex</code>，不进搜索索引。<code>feed.json</code> 提供同样的结构化数据，供自动化直接调用。
</footer>
<div class="toast" id="toast"></div>

<script>
const FEED = ${data};
const grid = document.getElementById('grid');
const toast = document.getElementById('toast');
let filter = 'pending';

function say(msg){ toast.textContent = msg; toast.classList.add('show');
  clearTimeout(say._t); say._t = setTimeout(()=>toast.classList.remove('show'), 1600); }

async function copy(text){
  try{ await navigator.clipboard.writeText(text); say('已复制'); return true; }
  catch(e){
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position='fixed'; ta.style.opacity='0';
    document.body.appendChild(ta); ta.select();
    let ok=false; try{ ok = document.execCommand('copy'); }catch(_){}
    document.body.removeChild(ta);
    say(ok ? '已复制' : '复制失败，请手动选中'); return ok;
  }
}

function matches(it){
  if(filter==='pending') return !it.sent;
  if(filter==='sent') return it.sent;
  if(filter==='ready') return !!it.why;
  return true;
}

function card(it){
  const el = document.createElement('article');
  el.className = 'card' + (it.sent ? ' done' : '');
  el.innerHTML =
    '<div class="pic"><img loading="lazy" src="' + it.image + '" alt="">' +
      '<span class="badge">' + (it.sent ? '已发' : '待发') + '</span></div>' +
    '<div class="body">' +
      '<div class="meta">' + it.date + (it.place ? ' · ' + it.place : '') + (it.type ? ' · ' + it.type : '') + '</div>' +
      '<p class="hook">' + it.hook + '</p>' +
      (it.why ? '<p class="why">' + it.why + '</p>' : '<p class="why empty">— 无判断句</p>') +
      '<div class="plats"><span class="' + (it.sent_ig ? 'ok' : '') + '">IG ' + (it.sent_ig ? '✓' : '—') + '</span>' +
        '<span class="' + (it.sent_fb ? 'ok' : '') + '">FB ' + (it.sent_fb ? '✓' : '—') + '</span></div>' +
      '<div class="switch"><button data-k="ig" class="on">Instagram</button><button data-k="fb">Facebook</button><button data-k="x">X / 短版</button></div>' +
      '<pre class="txt"></pre>' +
      '<div class="acts">' +
        '<a class="btn" href="' + it.image + '" download>下载图卡</a>' +
        '<a class="btn ghost" href="' + it.page + '" target="_blank" rel="noopener">看原文</a>' +
      '</div>' +
    '</div>';

  const pre = el.querySelector('.txt');
  const textOf = (k) => k === 'x' ? (it.x_text || it.hook)
    : k === 'ig' ? (it.ig_caption || it.caption || it.hook)
    : (it.caption || it.hook);
  const setTxt = (k) => { pre.textContent = textOf(k); };
  setTxt('ig');
  pre.addEventListener('click', () => copy(pre.textContent));

  el.querySelectorAll('.switch button').forEach(b => {
    b.addEventListener('click', () => {
      el.querySelectorAll('.switch button').forEach(x => x.classList.remove('on'));
      b.classList.add('on');
      setTxt(b.dataset.k);
    });
  });
  return el;
}

function render(){
  const list = FEED.items.filter(matches);
  grid.innerHTML = '';
  if(!list.length){
    grid.insertAdjacentHTML('beforebegin','');
    const p = document.createElement('p');
    p.className='empty-note'; p.textContent='这个筛选下没有条目。';
    grid.appendChild(p); return;
  }
  list.forEach(it => grid.appendChild(card(it)));
}

document.querySelectorAll('.tab').forEach(t => {
  t.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(x => x.classList.remove('on'));
    t.classList.add('on'); filter = t.dataset.f; render();
  });
});

document.getElementById('s-total').textContent = FEED.items.length;
document.getElementById('s-pending').textContent = FEED.items.filter(x=>!x.sent).length;

const noWhy = FEED.items.filter(x=>!x.why).length;
if(noWhy){
  const n = document.getElementById('notice');
  n.hidden = false;
  n.textContent = noWhy + ' 条文案只有标题和摘要，缺「为什么值得关注」这句判断。配好模型密钥后重跑 scripts/social-copy.js --force 即可补齐。';
}
render();
</script>
</body>
</html>
`;
}

if (require.main === module) main();
module.exports = { main };
