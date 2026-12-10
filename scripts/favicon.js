/* ============================================================
   favicon  —  scripts/favicon.js
   用站点徽标的同一套视觉生成三个尺寸：
     assets/favicon-32.png        浏览器标签页
     assets/apple-touch-icon.png  iOS 主屏 180
     assets/icon-512.png          搜索结果站点图标 / PWA
   背景透明，圆形之外不留白底——否则深色标签栏上会出现白方块。
   用法：node scripts/favicon.js
   ============================================================ */
const fs = require('fs');
const path = require('path');
const { withChrome } = require('./social-cards');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'assets');
const TMP = path.join(ROOT, '.v');

const GOLD = '#d8be86';

function html(size) {
  /* 小尺寸下环线会和字形抢空间，32px 用更粗的字、更靠内的环 */
  const ring = Math.max(1, Math.round(size * 0.014));
  const inset = Math.round(size * 0.05);
  const font = Math.round(size * (size <= 40 ? 0.62 : 0.58));
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${size}px;height:${size}px;overflow:hidden;background:transparent}
.c{width:${size}px;height:${size}px;border-radius:50%;position:relative;
   background:linear-gradient(152deg,#16456f 0%,#0b2f52 54%,#05192c 100%);
   display:flex;align-items:center;justify-content:center}
.c::after{content:"";position:absolute;inset:${inset}px;border-radius:50%;
   border:${ring}px solid rgba(216,190,134,.52)}
.s{font-family:Georgia,"Times New Roman",serif;color:${GOLD};font-size:${font}px;
   line-height:1;margin-top:${-Math.round(size * 0.035)}px;letter-spacing:-.01em}
</style></head><body><div class="c"><span class="s">S</span></div></body></html>`;
}

const JOBS = [
  [512, 'icon-512.png'],
  [180, 'apple-touch-icon.png'],
  [32, 'favicon-32.png']
];

(async () => {
  await withChrome(async (send) => {
    for (const [size, name] of JOBS) {
      const tmp = path.join(TMP, `fav-${size}.html`);
      fs.writeFileSync(tmp, html(size));
      await send('Emulation.setDeviceMetricsOverride', { width: size, height: size, deviceScaleFactor: 1, mobile: false });
      await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
      await send('Page.navigate', { url: 'file:///' + tmp.replace(/\\/g, '/') });
      await new Promise((r) => setTimeout(r, 1100));
      await send('Runtime.evaluate', { expression: 'document.fonts.ready.then(()=>1)', awaitPromise: true });
      const shot = await send('Page.captureScreenshot', { format: 'png', omitBackground: true, captureBeyondViewport: false });
      fs.writeFileSync(path.join(OUT, name), Buffer.from(shot.data, 'base64'));
      console.log(`✓ ${name}  ${size}×${size}  ${(fs.statSync(path.join(OUT, name)).size / 1024).toFixed(1)} KB`);
    }
  });
})().catch((e) => { console.error(e); process.exit(1); });
