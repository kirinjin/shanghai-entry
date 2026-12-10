/**
 * 品牌封面渲染器（Facebook / X / LinkedIn 主页封面）
 * 输出 1640×624，并生成移动端裁切预览（居中 640×360）检查安全区。
 *
 * 用法：
 *   node scripts/brand-cover.js              出全部方案到 .v/brand/
 *   node scripts/brand-cover.js --pick=1     只出某一版
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, '.v', 'brand');
const { withChrome, shoot } = require('./social-cards');

const W = 1640;
const H = 624;
const NAVY = 'linear-gradient(112deg,#0a2b4a 0%,#0e3659 34%,#0b2f52 62%,#061a2e 100%)';
const GOLD = '#d8be86';
const MUTED = '#9db3c7';

/* 天际线：viewBox 620×260，按需缩放 */
const skyline = (opts = {}) => {
  const { width = 700, opacity = 0.3, stroke = 4, right = -20, bottom = 0, flip = false } = opts;
  return `<svg class="sky" viewBox="0 0 620 260" preserveAspectRatio="xMaxYMax meet"
    style="width:${width}px;opacity:${opacity};right:${right}px;bottom:${bottom}px;${flip ? 'transform:scaleX(-1);' : ''}">
  <g fill="none" stroke="${GOLD}" stroke-width="${stroke}" stroke-linejoin="round">
    <path d="M0 260V170h44v90M52 260V138h52v122M112 260V196h34v64M154 260V112h58v148M220 260V176h40v84M268 260V146h46v114M322 260V64h54v196M384 260V158h38v102M430 260V120h50v140M488 260V186h34v74M530 260V142h54v118"/>
  </g>
  <g fill="${GOLD}">
    <circle cx="349" cy="56" r="10"/><circle cx="455" cy="112" r="10"/><circle cx="557" cy="134" r="10"/>
  </g>
</svg>`;
};

function page(inner, extraCss = '') {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${W}px;height:${H}px;overflow:hidden}
body{background:${NAVY};position:relative;font-family:"Helvetica Neue",Arial,sans-serif;-webkit-font-smoothing:antialiased;color:#fff}
.sky{position:absolute}
.vignette{position:absolute;inset:0;background:radial-gradient(ellipse at 30% 45%,rgba(78,132,181,.34) 0%,rgba(78,132,181,0) 58%)}
${extraCss}
</style></head><body><div class="vignette"></div>${inner}</body></html>`;
}

/* 1 — 单行字标，落在手机安全区（中间 1110px）以内 */
function variant1() {
  const bandTop = skyline({ width: 1720, opacity: 0.1, stroke: 5, right: -50, bottom: -92 });
  return page(
    `<div class="c">${bandTop}
      <div class="inner">
        <div class="name">Shanghai Entry</div>
        <div class="line"></div>
        <div class="sub">FDI Navigation · Market Entry · Shanghai</div>
      </div>
    </div>
    <div class="corner">shanghaientry.com</div>`,
    `.c{position:absolute;inset:0;display:flex;align-items:center;justify-content:center}
     .inner{position:relative;text-align:center;z-index:2;margin-top:-10px}
     .inner::before{content:"";position:absolute;inset:-150px -280px;z-index:-1;
       background:radial-gradient(ellipse at center,rgba(6,22,40,.8) 0%,rgba(6,22,40,.38) 50%,rgba(6,22,40,0) 75%)}
     .name{font-family:Georgia,"Times New Roman",serif;font-size:130px;letter-spacing:.05em;color:${GOLD};
       text-indent:.06em;line-height:1.1}
     .line{width:128px;height:2px;background:${GOLD};margin:34px auto 28px;opacity:.82}
     .sub{font-size:24px;letter-spacing:.26em;color:${MUTED};text-transform:uppercase;text-indent:.3em}
     .corner{position:absolute;right:52px;bottom:38px;font-size:19px;letter-spacing:.12em;color:rgba(216,190,134,.72);z-index:2}`
  );
}

/* 2 — 符号 + 字标 + 主张，层次更完整 */
function variant2() {
  const band = skyline({ width: 1720, opacity: 0.085, stroke: 4.6, right: -50, bottom: -86 });
  return page(
    `${band}
     <div class="c">
       <div class="inner">
         <div class="dia"></div>
         <div class="mk">Shanghai Entry</div>
         <div class="line"></div>
         <div class="h">Where foreign capital<br>meets <em>Shanghai</em>.</div>
       </div>
     </div>
     <div class="corner">shanghaientry.com</div>`,
    `.c{position:absolute;inset:0;display:flex;align-items:center;justify-content:center}
     .inner{position:relative;text-align:center;z-index:2}
     .inner::before{content:"";position:absolute;inset:-130px -240px;z-index:-1;
       background:radial-gradient(ellipse at center,rgba(6,22,40,.82) 0%,rgba(6,22,40,.4) 52%,rgba(6,22,40,0) 78%)}
     .dia{width:22px;height:22px;background:${GOLD};transform:rotate(45deg);margin:0 auto 26px}
     .mk{font-family:Georgia,"Times New Roman",serif;font-size:66px;letter-spacing:.18em;color:${GOLD};
       text-indent:.18em;line-height:1}
     .line{width:104px;height:1px;background:rgba(216,190,134,.6);margin:30px auto 26px}
     .h{font-family:Georgia,"Times New Roman",serif;font-size:34px;line-height:1.36;color:#eaf2f9}
     .h em{font-style:italic;color:${GOLD}}
     .corner{position:absolute;right:52px;bottom:38px;font-size:19px;letter-spacing:.12em;color:rgba(216,190,134,.72);z-index:2}`
  );
}

const VARIANTS = { 1: variant1, 2: variant2 };
const NAMES = { 1: '居中字标', 2: '左文右楼' };

const b64 = (f) => 'data:' + (/\.png$/i.test(f) ? 'image/png' : 'image/jpeg') + ';base64,' + fs.readFileSync(f).toString('base64');

/* 移动端裁切预览：FB 手机端只显示中间 640×360 附近 */
/* 移动端裁切预览：手机视窗 640×360（16:9），图片按高度铺满后左右各裁一截
   scale = 360 / 624 → 图宽 946，居中裁 640，两侧各丢 153 屏幕像素（原图 265px）
   故真实安全区为中间 1640-530 = 1110px */
const MOBILE_W = 640;
const MOBILE_H = 360;
const M_SCALE = MOBILE_H / H;
const M_IMG_W = W * M_SCALE;
const M_LEFT = -(M_IMG_W - MOBILE_W) / 2;

function mobilePreview(files) {
  const rows = files.map((f) => {
    const src = b64(f.file);
    return `<div class="row">
      <div class="lab">${NAMES[f.key]}</div>
      <div class="col"><div class="cap">桌面 820×312 等效（完整 ${W}×${H}）</div><img class="full" src="${src}"></div>
      <div class="col"><div class="cap">手机 640×360 裁切 · 安全区 ≈ 中间 1110px</div>
        <div class="crop"><img src="${src}"><div class="safe"></div></div></div>
    </div>`;
  }).join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
*{margin:0;padding:0;box-sizing:border-box}
body{background:#f4f2ee;font-family:"Helvetica Neue",Arial,sans-serif;padding:32px 40px;width:1560px}
.row{display:flex;align-items:center;gap:26px;margin-bottom:26px}
.lab{width:86px;font-size:13px;letter-spacing:.16em;color:#5a6b7c;flex-shrink:0}
.col{display:flex;flex-direction:column;gap:8px}
.cap{font-size:11px;color:#8a97a6;letter-spacing:.06em}
.full{width:640px;display:block;border:1px solid #ddd8cf}
.crop{width:${MOBILE_W}px;height:${MOBILE_H}px;overflow:hidden;position:relative;border:1px solid #ddd8cf;background:#0b2f52}
.crop img{position:absolute;width:${M_IMG_W}px;height:${MOBILE_H}px;left:${M_LEFT}px;top:0;display:block}
.safe{position:absolute;inset:0;border:1px dashed rgba(216,190,134,.0)}
</style></head><body>${rows}</body></html>`;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const pick = (process.argv.find((a) => a.startsWith('--pick=')) || '').split('=')[1];
  const keys = pick ? pick.split(',') : Object.keys(VARIANTS);

  const list = [];
  await withChrome(async (send) => {
    for (const k of keys) {
      if (!VARIANTS[k]) { console.log('未知方案', k); continue; }
      const out = path.join(OUT, `cover-${k}.png`);
      await shoot(send, VARIANTS[k](), out, W, H);
      list.push({ key: k, file: out });
      console.log(`✓ cover-${k}.png  ${(fs.statSync(out).size / 1024).toFixed(0)} KB`);
    }
    const pOut = path.join(OUT, 'cover-preview.jpg');
    await shoot(send, mobilePreview(list), pOut, 1560, 980);
    console.log('✓ cover-preview.jpg');
  });

  console.log('\n输出目录：', path.relative(ROOT, OUT));
})().catch((e) => { console.error('失败:', e.message); process.exit(1); });
