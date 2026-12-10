/**
 * 社媒图卡渲染器
 * 从 data/news.js + i18n/news/{en,zh-hant,ja}.json 生成品牌图卡，输出 JPEG。
 * 尺寸：1080×1350（Instagram / Facebook 竖版）、1200×675（X 横版）
 *
 * 用法（CLI）：
 *   node scripts/social-cards.js --sample            生成样张到 .v/social-cards/
 *   node scripts/social-cards.js --id <itemId>       指定条目出图
 *   node scripts/social-cards.js --id <id> --out <dir>
 *
 * 作为模块：
 *   const cards = require('./social-cards');
 *   await cards.render([{ id, lang, kind, why }], { outDir });
 *
 * 环境变量：
 *   CHROME_PATH   浏览器可执行文件路径（默认自动探测）
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const os = require('os');
const { spawnSync, spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const cands = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium'
  ];
  for (const c of cands) if (fs.existsSync(c)) return c;
  for (const bin of ['google-chrome-stable', 'google-chrome', 'chromium']) {
    const r = spawnSync('which', [bin], { encoding: 'utf8' });
    if (r.status === 0 && r.stdout.trim()) return r.stdout.trim();
  }
  throw new Error('找不到 Chrome，请设置 CHROME_PATH');
}
const CHROME = findChrome();

/* ---------- 数据 ---------- */
function loadNews() {
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'data/news.js'), 'utf8'), ctx);
  return ctx.window.SH_NEWS;
}
function loadLang(lang) {
  const p = path.join(ROOT, 'i18n/news', lang + '.json');
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return { items: {} }; }
}
function trFor(item, lang) {
  const dict = loadLang(lang === 'en' ? 'en' : lang);
  return dict.items[item.id] || { title: item.title, type: item.type, place: item.place, amount: item.amount, summary: item.summary };
}

/* ---------- 标签本地化 ---------- */
const L = {
  en: { kicker: 'Shanghai deal flow', roundupKicker: 'Weekly roundup', roundupTitle: 'The week in <span class="gold">Shanghai deals</span>', why: 'Why it matters', disc: 'Independent advisory · Not a government body' },
  'zh-hant': { kicker: '上海投資動態', roundupKicker: '每週盤點', roundupTitle: '本週 <span class="gold">上海投資</span> 動態', why: '為何值得關注', disc: '獨立顧問團隊 · 非政府機構' },
  ja: { kicker: '上海投資動向', roundupKicker: '週間まとめ', roundupTitle: '<span class="gold">上海</span>の投資動向（週間）', why: '注目ポイント', disc: '独立系アドバイザリー · 政府機関ではありません' }
};

/* ---------- 装饰元素 ---------- */
const SKYLINE = (w) => `
<svg class="skyline" viewBox="0 0 620 260" preserveAspectRatio="xMaxYMax meet" width="${w}">
  <g fill="none" stroke="#d8be86" stroke-width="1.4" stroke-linejoin="round">
    <path d="M0 260V170h44v90M52 260V138h52v122M112 260V196h34v64M154 260V112h58v148M220 260V176h40v84M268 260V146h46v114M322 260V64h54v196M384 260V158h38v102M430 260V120h50v140M488 260V186h34v74M530 260V142h54v118"/>
  </g>
  <g fill="#d8be86">
    <circle cx="349" cy="56" r="3.4"/><circle cx="455" cy="112" r="3.4"/><circle cx="557" cy="134" r="3.4"/>
  </g>
</svg>`;

const BRAND = `
<div class="brandline"><span class="bdot"></span><span class="bname">Shanghai Entry</span></div>`;

const KICKER = (text) => `
<div class="kicker"><span class="rule"></span><span class="kt">${text}</span></div>`;

const FOOT = (right) => `
<div class="foot">
  <span class="url">shanghaientry.com</span>
  <span class="disc">${right}</span>
</div>`;

/* ---------- 模板 ---------- */
function page({ cls, kicker, body, right, skyW }) {
  const v = cls === 'v';
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:100%;height:100%;overflow:hidden}
body{background:linear-gradient(155deg,#0e3659 0%,#0b2f52 42%,#071f37 100%);color:#fff;
 font-family:"Helvetica Neue",Arial,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased;position:relative}
.card{position:absolute;inset:0;padding:${v ? '66px 76px 0' : '48px 60px 0'};display:flex;flex-direction:column}
.brandline{display:flex;align-items:center;gap:${v ? '13px' : '11px'};margin-bottom:${v ? '30px' : '20px'};flex-shrink:0}
.bdot{width:${v ? '9px' : '8px'};height:${v ? '9px' : '8px'};background:#d8be86;display:block;transform:rotate(45deg)}
.bname{font-size:${v ? '14px' : '12px'};letter-spacing:.36em;text-transform:uppercase;color:#d8be86;font-weight:600}
.kicker{display:flex;align-items:center;gap:18px;margin-bottom:${v ? '36px' : '22px'};flex-shrink:0}
.rule{width:${v ? '44px' : '34px'};height:1px;background:rgba(157,179,199,.6);display:block}
.kt{font-size:${v ? '15px' : '13px'};letter-spacing:.28em;color:#9db3c7;text-transform:uppercase;font-weight:400}
.body{flex:1;min-height:0;overflow:hidden;padding-bottom:${v ? '150px' : '96px'};display:flex;flex-direction:column}
h1{font-family:Georgia,"Times New Roman",serif;font-weight:400;line-height:1.16;letter-spacing:-.005em;
 font-size:${v ? '73px' : '52px'};max-width:${v ? '900px' : '700px'};flex-shrink:0}
.gold{color:#d9c08a}
.meta{display:flex;flex-wrap:wrap;gap:${v ? '14px 26px' : '10px 20px'};margin-top:${v ? '34px' : '22px'};flex-shrink:0}
.pill{font-size:${v ? '17px' : '15px'};letter-spacing:.16em;text-transform:uppercase;color:#d8be86;
 border:1px solid rgba(216,190,134,.45);padding:${v ? '8px 16px' : '6px 13px'};border-radius:2px}
.plain{font-size:${v ? '18px' : '16px'};color:#9db3c7;letter-spacing:.02em;display:flex;align-items:center}
.sum{margin-top:${v ? '30px' : '18px'};font-size:${v ? '26px' : '19px'};line-height:1.66;color:#a9bdd0;
 max-width:${v ? '860px' : '640px'};display:-webkit-box;-webkit-box-orient:vertical;overflow:hidden;
 -webkit-line-clamp:${v ? 5 : 4};flex-shrink:0}
.why{margin-top:${v ? '44px' : '20px'};border-top:1px solid rgba(216,190,134,.28);padding-top:${v ? '20px' : '14px'};max-width:${v ? '860px' : '640px'}}
.wl{display:block;font-size:${v ? '13px' : '11px'};letter-spacing:.26em;color:#d8be86;text-transform:uppercase;margin-bottom:10px}
.why p{font-size:${v ? '22px' : '16px'};line-height:1.55;color:#cfe0ee;margin:0}
.foot{position:absolute;left:${v ? '76px' : '60px'};right:${v ? '76px' : '60px'};bottom:${v ? '54px' : '38px'};
 display:flex;justify-content:space-between;align-items:baseline;border-top:1px solid rgba(216,190,134,.26);padding-top:18px}
.url{font-size:${v ? '20px' : '18px'};color:#d8be86;letter-spacing:.04em;font-weight:500}
.disc{font-size:${v ? '12.5px' : '11.5px'};letter-spacing:.2em;color:#6d8199;text-transform:uppercase}
body.h .why{display:none}
.skyline{position:absolute;right:-30px;bottom:${v ? '58px' : '70px'};opacity:${v ? '.16' : '.13'}}
.rows{display:flex;flex-direction:column;gap:${v ? '22px' : '14px'}}
.row{display:flex;gap:${v ? '20px' : '14px'};align-items:baseline}
.idx{font-family:Georgia,serif;font-size:${v ? '22px' : '17px'};color:#d8be86;min-width:${v ? '38px' : '28px'}}
.rt{font-size:${v ? '29px' : '21px'};line-height:1.45;color:#e6eef6}
.rp{font-size:${v ? '17px' : '14px'};color:#8ba3b8;margin-top:4px;letter-spacing:.03em}
</style></head><body class="${cls}">
<div class="card">
${BRAND}
${KICKER(kicker)}
<div class="body">${body}</div>
</div>
${SKYLINE(skyW)}
${FOOT(right)}
<script>
document.fonts.ready.then(function(){
  var b=document.querySelector('.body'),h=document.querySelector('h1');
  if(!h)return; var s=parseFloat(getComputedStyle(h).fontSize);
  var floor=document.body.classList.contains('h')?40:28;
  while(b.scrollHeight>b.clientHeight&&s>floor){s-=2;h.style.fontSize=s+'px';}
});
</script>
</body></html>`;
}

/* 按整句裁剪，避免出现 "to begi…" 这种断句 */
function clipSummary(text, maxChars) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (s.length <= maxChars) return s;
  const parts = s.split(/(?<=[.!?。！？])\s+/).filter(Boolean);
  let out = '';
  for (const p of parts) {
    const cand = out ? out + ' ' + p : p;
    if (cand.length > maxChars) break;
    out = cand;
  }
  if (!out || out.length < maxChars * 0.62) {
    const head = s.slice(0, maxChars);
    const cut = Math.max(head.lastIndexOf(', '), head.lastIndexOf(' — '), head.lastIndexOf('; '), head.lastIndexOf('，'));
    if (cut > maxChars * 0.5) return head.slice(0, cut).replace(/[,;，]$/, '') + '.';
    if (out) return out;
    return head.replace(/\s\S*$/, '') + '…';
  }
  return out;
}

function dealHtml(item, lang, cls, why) {
  const tr = trFor(item, lang);
  const t = L[lang] || L.en;
  const body = `
    <h1>${tr.title}</h1>
    <div class="meta">
      <span class="pill">${tr.type}</span>
      ${tr.place ? `<span class="plain">${tr.place}</span>` : ''}
      ${tr.amount ? `<span class="plain gold">${tr.amount}</span>` : ''}
    </div>
    <div class="sum">${clipSummary(tr.summary, cls === 'v' ? 300 : 200)}</div>
    ${why ? `<div class="why"><span class="wl">${t.why}</span><p>${why}</p></div>` : ''}`;
  return page({ cls, kicker: `${t.kicker} · ${item.date}`, body, right: t.disc, skyW: cls === 'v' ? 760 : 380 });
}

function roundupHtml(items, lang, cls) {
  const t = L[lang] || L.en;
  const trs = items.map((it) => trFor(it, lang));
  const rows = items.map((it, i) => `
    <div class="row"><span class="idx">${String(i + 1).padStart(2, '0')}</span>
      <div><div class="rt">${trs[i].title}</div><div class="rp">${trs[i].type ? String(trs[i].type).toUpperCase() + ' · ' : ''}${trs[i].place || ''}</div></div>
    </div>`).join('');
  const body = `<h1>${t.roundupTitle}</h1><div class="rows" style="margin-top:${cls === 'v' ? 40 : 26}px">${rows}</div>`;
  return page({ cls, kicker: `${t.roundupKicker} · ${items[0] ? items[0].date : ''}`, body, right: t.disc, skyW: cls === 'v' ? 520 : 400 });
}

/* ---------- 渲染 ---------- */
async function withChrome(fn) {
  const port = 9470 + Math.floor(Math.random() * 20);
  const profile = path.join(os.tmpdir(), 'card-' + Date.now());
  const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox', '--no-proxy-server',
    '--hide-scrollbars', '--force-device-scale-factor=1', `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  try {
    /* 轮询等调试端口就绪。原来固定睡 2.2 秒再来一次 fetch，Chrome 起不来时
       这里会一直挂着——CI 上整个部署能卡到超时。改成有限次重试。 */
    let target = null;
    for (let i = 0; i < 25 && !target; i++) {
      await new Promise((r) => setTimeout(r, 800));
      try {
        const r = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1500) });
        if (!r.ok) continue;
        const list = await r.json();
        target = list.find((t) => t.type === 'page');
      } catch { /* 端口还没起来 */ }
    }
    if (!target) throw new Error('Chrome 调试端口无响应（服务端多半没有可用浏览器）');

    const ws = new WebSocket(target.webSocketDebuggerUrl);
    let id = 0;
    const pend = new Map();
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); } };
    await new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('CDP 连接超时')), 15000);
      ws.onopen = () => { clearTimeout(t); res(); };
      ws.onerror = () => { clearTimeout(t); rej(new Error('CDP 连接失败')); };
    });
    const send = (method, params = {}) => new Promise((res, rej) => {
      const i = ++id;
      const t = setTimeout(() => { pend.delete(i); rej(new Error('CDP 超时: ' + method)); }, 25000);
      pend.set(i, (v) => { clearTimeout(t); res(v); });
      ws.send(JSON.stringify({ id: i, method, params }));
    });
    await send('Page.enable');
    await send('Runtime.enable');
    try { await fn(send); } finally { try { ws.close(); } catch { /* ignore */ } }
  } finally {
    try { child.kill(); } catch { /* ignore */ }
  }
}

async function shoot(send, html, out, w, h) {
  const tmp = out.replace(/\.(jpg|png)$/i, '.html');
  fs.writeFileSync(tmp, html);
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'file:///' + tmp.replace(/\\/g, '/') });
  await new Promise((r) => setTimeout(r, 1400));
  await send('Runtime.evaluate', { expression: 'document.fonts.ready.then(()=>1)', awaitPromise: true });
  await new Promise((r) => setTimeout(r, 500));
  const isPng = /\.png$/i.test(out);
  const shot = await send('Page.captureScreenshot', isPng
    ? { format: 'png', captureBeyondViewport: false }
    : { format: 'jpeg', quality: 92, captureBeyondViewport: false });
  fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
  return out;
}

/**
 * 批量出图
 * @param {Array<{id,lang,cls,why,kind,items}>} jobs
 * @param {{outDir:string}} opts
 * @returns {Promise<Array<{name,file,width,height}>>}
 */
async function render(jobs, opts = {}) {
  const outDir = opts.outDir || path.join(ROOT, '.v', 'social-cards');
  fs.mkdirSync(outDir, { recursive: true });
  const news = loadNews();
  const byId = new Map((news.items || []).map((i) => [i.id, i]));
  const results = [];

  await withChrome(async (send) => {
    for (const j of jobs) {
      const cls = j.cls || 'v';
      const v = cls === 'v';
      const [w, h] = v ? [1080, 1350] : [1200, 675];
      let html;
      if (j.kind === 'roundup') {
        html = roundupHtml(j.items, j.lang || 'en', cls);
      } else {
        const item = byId.get(j.id);
        if (!item) throw new Error('找不到条目 ' + j.id);
        html = dealHtml(item, j.lang || 'en', cls, j.why || '');
      }
      const name = j.name || `${j.id}-${cls}`;
      const out = path.join(outDir, `${name}-${w}x${h}.jpg`);
      await shoot(send, html, out, w, h);
      results.push({ name, file: out, width: w, height: h });
    }
  });
  return results;
}

module.exports = { render, loadNews, trFor, dealHtml, roundupHtml, withChrome, shoot, CHROME };

/* ---------- CLI ---------- */
if (require.main === module) {
  (async () => {
    const args = process.argv.slice(2);
    const idArg = (args.find((a) => a.startsWith('--id=')) || '').split('=')[1];
    const outArg = (args.find((a) => a.startsWith('--out=')) || '').split('=')[1];
    const news = loadNews();
    const items = news.items.filter((i) => i.type !== '预告');
    const jobs = [];

    if (idArg) {
      const it = news.items.find((x) => x.id === idArg);
      if (!it) { console.log('找不到条目', idArg); process.exit(1); }
      jobs.push({ id: it.id, lang: 'en', cls: 'v' }, { id: it.id, lang: 'en', cls: 'h' });
    } else {
      const WHY = {
        '2026-12-04-lingang-commercial': 'Twelve projects across four sectors — Lin-gang is adding a consumer and culture layer on top of its industrial base.',
        '2026-12-03-yanmu': 'A RMB 1.16bn atomic-level optics plant puts Songjiang on the map for precision-instrument supply chains.',
        '2026-12-02-igus': 'An Asia-Pacific headquarters plant, not just a sales office — Fengxian is moving up the value chain.'
      };
      jobs.push({ id: items[0].id, lang: 'en', cls: 'v', why: WHY[items[0].id] || '', name: 'sample-deal-v' });
      jobs.push({ id: items[0].id, lang: 'en', cls: 'h', why: WHY[items[0].id] || '', name: 'sample-deal-h' });
      const it2 = items.find((x) => x.id === '2026-12-03-yanmu') || items[1];
      jobs.push({ id: it2.id, lang: 'en', cls: 'v', why: WHY[it2.id] || '', name: 'sample-deal2-v' });
      jobs.push({ id: it2.id, lang: 'zh-hant', cls: 'v', why: '此類精密光學項目落滬，反映上海在高端製造供應鏈上的招商重點。', name: 'sample-deal2-zh-hant-v' });
      jobs.push({ kind: 'roundup', items: items.slice(0, 7), lang: 'en', cls: 'v', name: 'sample-roundup-v' });
    }

    const res = await render(jobs, outArg ? { outDir: outArg } : {});
    for (const r of res) console.log('✓', path.relative(ROOT, r.file));
    console.log('\n输出目录：', path.relative(ROOT, path.dirname(res[0].file)));
  })().catch((e) => { console.error('失败:', e.message); process.exit(1); });
}
