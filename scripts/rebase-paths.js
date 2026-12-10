/* ============================================================
   资源路径修正 — scripts/rebase-paths.js
   列表页原本是 /ja/news.html，引用 ../assets、../data；
   复制成 /ja/news/index.html 后深了一层，相对路径解析到 /ja/assets，
   Cloudflare Pages 找不到时会回落成首页 HTML（不是 404），
   于是 CSS、JS 全部拿到一段 HTML，页面脚本直接失效。

   统一把相对资源引用改成站内绝对路径：/assets/...、/data/...
   ============================================================ */

function rebaseAssets(html) {
  return String(html)
    /* src="../assets/x.js" → src="/assets/x.js" */
    .replace(/((?:href|src)=")\.\.\//g, '$1/')
    /* src="assets/x.js" → src="/assets/x.js" */
    .replace(/((?:href|src)=")(assets|data)\//g, '$1/$2/')
    /* 内联样式里的 url(../assets/...) / url(assets/...) */
    .replace(/url\((?:\.\.\/)?(assets|data)\//g, 'url(/$1/');
}

module.exports = { rebaseAssets };
