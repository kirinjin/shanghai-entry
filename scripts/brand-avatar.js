/**
 * 品牌头像渲染器
 * 输出 Facebook / X / Instagram 可用的正方形头像（1024×1024 PNG）
 * 并生成一张小尺寸对比图，检查信息流里的辨识度。
 *
 * 用法：
 *   node scripts/brand-avatar.js              出全部方案到 .v/brand/
 *   node scripts/brand-avatar.js --pick=a     只出某一版（可逗号分隔）
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, '.v', 'brand');
const { withChrome, shoot } = require('./social-cards');

const NAVY = 'linear-gradient(160deg,#0e3659 0%,#0b2f52 48%,#071f37 100%)';
const GOLD = '#d8be86';

const SKYLINE_INNER = `
<svg class="sky" viewBox="0 0 620 260" preserveAspectRatio="xMidYMax meet">
  <g fill="none" stroke="${GOLD}" stroke-width="6" stroke-linejoin="round">
    <path d="M0 260V170h44v90M52 260V138h52v122M112 260V196h34v64M154 260V112h58v148M220 260V176h40v84M268 260V146h46v114M322 260V64h54v196M384 260V158h38v102M430 260V120h50v140M488 260V186h34v74M530 260V142h54v118"/>
  </g>
  <g fill="${GOLD}">
    <circle cx="349" cy="56" r="11"/><circle cx="455" cy="112" r="11"/><circle cx="557" cy="134" r="11"/>
  </g>
</svg>`;

function page(inner, extraCss = '') {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:1024px;height:1024px;overflow:hidden}
body{background:${NAVY};position:relative;font-family:"Helvetica Neue",Arial,sans-serif;-webkit-font-smoothing:antialiased}
.glow{position:absolute;inset:0;background:radial-gradient(circle at 50% 42%,rgba(63,116,163,.55) 0%,rgba(63,116,163,0) 60%)}
.ring{position:absolute;inset:100px;border:2px solid rgba(216,190,134,.42);border-radius:50%}
.center{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center}
${extraCss}
</style></head><body><div class="glow"></div>${inner}</body></html>`;
}

/* A — 单字 S，最小尺寸下最稳 */
function variantA() {
  return page(
    `<div class="ring"></div>
     <div class="center"><span class="s">S</span><span class="sl"></span></div>`,
    `.s{font-family:Georgia,"Times New Roman",serif;font-size:540px;line-height:.84;color:${GOLD};margin-top:-34px;letter-spacing:-.02em}
     .sl{width:132px;height:3px;background:rgba(216,190,134,.75);margin-top:26px}`
  );
}

/* B — 金色菱形，最像符号 / 商标 */
function variantB() {
  return page(
    `<div class="ring"></div>
     <div class="center"><div class="dia"><div class="dot"></div></div></div>`,
    `.dia{width:330px;height:330px;border:3px solid ${GOLD};transform:rotate(45deg);display:flex;align-items:center;justify-content:center}
     .dot{width:96px;height:96px;background:${GOLD}}`
  );
}

/* C — 天际线圆徽，信息量最大 */
function variantC() {
  return page(
    `<div class="ring"></div>
     <div class="center"><div class="wc"><div class="t">SHANGHAI</div><div class="skywrap">${SKYLINE_INNER}</div></div></div>`,
    `.wc{width:610px;display:flex;flex-direction:column;align-items:center;gap:10px}
     .t{font-size:35px;letter-spacing:.5em;color:${GOLD};text-indent:.5em;font-weight:600}
     .skywrap{width:610px;height:250px;overflow:hidden;opacity:.95}
     .sky{width:610px;height:256px;display:block}`
  );
}

/* D — SE 双字母 */
function variantD() {
  return page(
    `<div class="ring"></div>
     <div class="center"><span class="se">SE</span><span class="line"></span><span class="sub">SHANGHAI ENTRY</span></div>`,
    `.se{font-family:Georgia,"Times New Roman",serif;font-size:400px;line-height:1;color:${GOLD};letter-spacing:-.06em;margin-top:-20px}
     .line{width:280px;height:2px;background:rgba(216,190,134,.5);margin:32px 0 26px}
     .sub{font-size:26px;letter-spacing:.32em;color:#9db3c7;text-indent:.32em}`
  );
}

const VARIANTS = { a: variantA, b: variantB, c: variantC, d: variantD };
const NAMES = { a: 'S 字', b: '菱形', c: '天际线', d: 'SE 双字母' };

const b64 = (f) => 'data:image/png;base64,' + fs.readFileSync(f).toString('base64');

/* 小尺寸对比：180 / 96 / 40px 三档圆形裁切 */
function strip(list) {
  const cols = list.map((v) => `
    <div class="col">
      <div class="big"><img src="${b64(v.file)}"></div>
      <div class="mid"><img src="${b64(v.file)}"></div>
      <div class="small"><img src="${b64(v.file)}"></div>
      <div class="cap">${NAMES[v.key] || v.key}</div>
    </div>`).join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
*{margin:0;padding:0;box-sizing:border-box}
body{background:#f4f2ee;font-family:"Helvetica Neue",Arial,sans-serif;padding:36px 44px 28px}
.row{display:flex;gap:58px;align-items:flex-end}
.col{display:flex;flex-direction:column;align-items:center;gap:16px}
.big,.mid,.small{border-radius:50%;overflow:hidden;flex-shrink:0}
.big{width:170px;height:170px}.mid{width:96px;height:96px}.small{width:40px;height:40px}
img{width:100%;height:100%;display:block}
.cap{font-size:12px;letter-spacing:.22em;color:#5a6b7c}
</style></head><body><div class="row">${cols}</div></body></html>`;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const pick = (process.argv.find((a) => a.startsWith('--pick=')) || '').split('=')[1];
  const keys = pick ? pick.split(',') : Object.keys(VARIANTS);

  const list = [];
  await withChrome(async (send) => {
    for (const k of keys) {
      if (!VARIANTS[k]) { console.log('未知方案', k); continue; }
      const out = path.join(OUT, `avatar-${k}.png`);
      await shoot(send, VARIANTS[k](), out, 1024, 1024);
      const size = fs.statSync(out).size;
      list.push({ key: k, file: out });
      console.log(`✓ avatar-${k}.png  ${(size / 1024).toFixed(0)} KB`);
    }
    const sOut = path.join(OUT, 'avatar-sizes.jpg');
    await shoot(send, strip(list), sOut, 1180, 420);
    console.log('✓ avatar-sizes.jpg');
  });

  console.log('\n输出目录：', path.relative(ROOT, OUT));
})().catch((e) => { console.error('失败:', e.message); process.exit(1); });
