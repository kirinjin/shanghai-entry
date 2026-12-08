// 列出某页尚未翻译的键：node scripts/pending.js <page> [lang]
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const I18N = path.join(ROOT, 'i18n');
const page = process.argv[2];
const lang = process.argv[3] || 'en';
const byPage = JSON.parse(fs.readFileSync(path.join(I18N, '_keys.by-page.json'), 'utf8'));
const dir = path.join(I18N, lang);
const dict = {};
if (fs.existsSync(dir)) fs.readdirSync(dir).filter(f => f.endsWith('.json')).forEach(f => {
  Object.assign(dict, JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
});
const single = path.join(I18N, lang + '.json');
if (fs.existsSync(single)) Object.assign(dict, JSON.parse(fs.readFileSync(single, 'utf8')));
const pending = (byPage[page] || []).filter(k => dict[k] === undefined);
console.log(JSON.stringify(pending, null, 1));
console.error('[pending] ' + page + ': ' + pending.length + ' / ' + (byPage[page] || []).length);
