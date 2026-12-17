#!/usr/bin/env node
/* ============================================================
   投资动态 · 自动采集
   ------------------------------------------------------------
   流程：抓取列表 → 关键词筛选 → 去重 → 抓正文 → 大模型结构化 → 校验 → 写入

   用法：
     node scripts/collect-news.js                    # 采集并直接写入 data/news.js
     node scripts/collect-news.js --dry              # 只打印候选，不写入
     node scripts/collect-news.js --limit 5          # 最多新增 5 条（默认 6）
     node scripts/collect-news.js --verbose          # 打印被过滤的原因

   环境变量：
     DEEPSEEK_API_KEY   必填，用于结构化抽取
     DEEPSEEK_MODEL     可选，默认 deepseek-chat
   ============================================================ */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const DATA_FILE = path.join(ROOT, 'data', 'news.js');
const CAND_FILE = path.join(ROOT, '.v', 'candidates.json');

const API_KEY = (process.env.DEEPSEEK_API_KEY || '').trim();
const MODEL = (process.env.DEEPSEEK_MODEL || 'deepseek-chat').trim();
const API_URL = (process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, '') + '/chat/completions';
const SERPER_KEY = (process.env.SERPER_API_KEY || '').trim();

/* 新鲜度：
   - 检索窗口只取近 3 天，避免每天拿回同一批一周前的旧闻
   - 事件日期距今天超过 4 天的不再收录，避免旧闻占用每天的条数配额 */
const SEARCH_DAYS = 3;
const MAX_AGE_DAYS = 4;
const BJ_OFFSET = 8 * 3600 * 1000;
function bjDate(offsetDays = 0) {
  return new Date(Date.now() + BJ_OFFSET - offsetDays * 86400000).toISOString().slice(0, 10);
}
const FRESH_FLOOR = bjDate(MAX_AGE_DAYS);

const TYPES = ['签约', '拿地', '开工', '投产', '启用', '开园', '运营', '落地', '认定', '政策', '数据', '启动', '揭牌', '预告'];
const INDS = ['ic', 'bio', 'ai', 'energy', 'mfg', 'digital', 'service', 'mixed'];
const AREAS = ['pudong', 'minhang', 'baoshan', 'lingang', 'hongqiao', 'hongkou', 'citywide'];

/* ---------- 数据源 ----------
   主源：Serper（Google 新闻检索，返回真实原文链接与摘要，覆盖各家媒体）
   兜底：官方站点首页，抓不到项目新闻时至少不漏政策类动态 */
const SEARCH_QUERIES = [
  '上海 项目 开工',
  '上海 项目 签约',
  '上海 总部 落地',
  '上海 研发中心 启用',
  '上海 项目 投产',
  '上海 外资 项目',
  // 短词补充：泛词检索常常漏掉标题里不写"项目"两字的稿子
  '上海 签约',
  '上海 揭牌',
  '上海 启用',
  '上海 落户',
  '上海 增资 扩产'
];

const SOURCES = [
  {
    name: '上海市人民政府',
    list: 'https://www.shanghai.gov.cn/nw12344/index.html',
    base: 'https://www.shanghai.gov.cn'
  },
  {
    name: '上海市商务委员会',
    list: 'https://sww.sh.gov.cn',
    base: 'https://sww.sh.gov.cn'
  }
];

/* ---------- 准入规则 ---------- */
// 正向：至少命中一个，才认为与「项目投资落地」有关
const POSITIVE = [
  '开工', '签约', '落地', '投产', '拿地', '启幕', '启用', '开园', '揭牌',
  '增资', '扩产', '扩建', '奠基', '总部', '研发中心', '生产基地', '项目'
];
// 反向：命中即排除（通知公告、人事、活动预告等非项目动态）
const NEGATIVE = [
  '征求意见', '公示', '招聘', '招标', '中标公告', '询价', '采购公告',
  '任免', '人事', '表彰', '名单', '培训', '座谈会', '解读', '问答',
  '申报通知', '受理情况', '信访', '预算', '决算',
  '通告', '通知', '印发', '办法', '规定', '实施细则', '指导意见',
  '管理办法', '若干措施', '工作方案', '行动计划',
  // 招商推介、交流活动类（在上海办会但项目落在别处）
  '推介会', '赴沪', '在沪举行', '在沪举办', '交流会', '对接会', '论坛', '大赛', '颁奖',
  // 非项目动态
  '签约率', '城中村', '楼盘', '榜单', '辩论', '中标', '备忘录', '股价'
];
// 地域：必须与上海相关
const SHANGHAI = ['上海', '沪', '浦东', '张江', '临港', '虹桥', '嘉定', '松江', '闵行', '宝山', '青浦', '奉贤', '金山', '崇明', '黄浦', '静安', '徐汇', '长宁', '普陀', '虹口', '杨浦', '漕河泾', '外高桥', '洋山'];

/* ---------- 工具 ---------- */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchText(url, retry = 2) {
  for (let i = 0; i <= retry; i++) {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36',
          'Accept-Language': 'zh-CN,zh;q=0.9'
        },
        signal: AbortSignal.timeout(25000)
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const buf = Buffer.from(await res.arrayBuffer());
      // 政府站有 GBK 编码的，统一转 UTF-8
      const ct = res.headers.get('content-type') || '';
      if (/gb18030|gbk|gb2312/i.test(ct)) {
        try { return new TextDecoder('gb18030').decode(buf); } catch (e) { /* 忽略 */ }
      }
      return buf.toString('utf8');
    } catch (e) {
      if (i === retry) throw e;
      await sleep(1200 * (i + 1));
    }
  }
}

function textOf(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function dateFromUrl(url) {
  let m = url.match(/\/(20\d{2})(\d{2})(\d{2})\//);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = url.match(/\/(20\d{2})-(\d{2})-(\d{2})\//);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = url.match(/\/(20\d{2})(\d{2})\//);
  if (m) return `${m[1]}-${m[2]}-01`;
  return null;
}

/* ---------- Serper 新闻检索 ---------- */
function parseSerperDate(s, fallback) {
  if (!s) return fallback;
  const t = String(s).trim();
  const today = new Date();
  const base = new Date(today.getTime() + 8 * 3600 * 1000); // 按北京时间算
  const ymd = (d) => d.toISOString().slice(0, 10);
  let m;
  if ((m = t.match(/(\d+)\s*(minute|hour)/i))) return ymd(base);
  if ((m = t.match(/(\d+)\s*day/i))) return ymd(new Date(base.getTime() - parseInt(m[1], 10) * 86400000));
  if ((m = t.match(/(\d+)\s*week/i))) return ymd(new Date(base.getTime() - parseInt(m[1], 10) * 7 * 86400000));
  if (/yesterday/i.test(t)) return ymd(new Date(base.getTime() - 86400000));
  if ((m = t.match(/(\d{4})[-年\/](\d{1,2})[-月\/](\d{1,2})/))) {
    return `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
  }
  return fallback;
}

/* 搜索结果里的 source 有时直接是域名，换成站上已经在用的媒体名 */
const SOURCE_ALIAS = {
  'parkworld.net': '园区世界',
  'thepaper.cn': '澎湃新闻',
  'm.thepaper.cn': '澎湃新闻',
  'xinmin.cn': '新民晚报',
  'wap.xinmin.cn': '新民晚报',
  'jfdaily.com.cn': '上观新闻',
  'www.jfdaily.com.cn': '上观新闻',
  'sina.com.cn': '新浪财经',
  'finance.sina.com.cn': '新浪财经',
  'sohu.com': '搜狐',
  'm.sohu.com': '搜狐',
  '163.com': '网易',
  'thepaper': '澎湃新闻'
};

function cleanSource(raw, url) {
  let v = String(raw || '').replace(/\s+/g, '').trim();
  const looksDomain = !v || /^https?:\/\//i.test(v) || /^[\w.-]+\.(com|cn|net|org|gov)(\.cn)?$/i.test(v);
  if (!looksDomain) return v;
  let host = '';
  try { host = new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { /* ignore */ }
  return SOURCE_ALIAS[host] || SOURCE_ALIAS[String(raw || '').toLowerCase()] || (host ? host.replace(/\.[a-z.]+$/, '') : '媒体报道');
}

async function fetchSerper(query, days = SEARCH_DAYS) {
  if (!SERPER_KEY) return [];
  const res = await fetch('https://google.serper.dev/news', {
    method: 'POST',
    headers: { 'X-API-KEY': SERPER_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ q: query, gl: 'cn', hl: 'zh-cn', num: 20, tbs: 'qdr:d' + days }),
    signal: AbortSignal.timeout(30000)
  });
  if (!res.ok) throw new Error('Serper ' + res.status + ' ' + (await res.text()).slice(0, 120));
  const json = await res.json();
  const today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  return (json.news || []).map((n) => ({
    title: String(n.title || '').replace(/\s*[-–|]\s*[^-–|]{2,20}$/, '').trim(),
    url: n.link,
    date: parseSerperDate(n.date, today),
    source: cleanSource(n.source, n.link),
    snippet: (n.snippet || '').replace(/\s+/g, ' ').trim()
  })).filter((x) => x.title && x.url);
}

/* ---------- 列表提取（通用启发式） ---------- */function extractList(html, base) {
  const out = [];
  const seen = new Set();
  const re = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]{0,220}?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    let href = m[1].trim();
    const title = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (!title || title.length < 10 || title.length > 90) continue;
    if (/^(更多|首页|下一页|上一页|返回|登录|注册|English|简|繁)/.test(title)) continue;
    if (!/\.s?html?|\.htm|\/20\d{6}\//.test(href)) continue;
    if (/^(javascript:|#|mailto:)/i.test(href)) continue;
    if (seen.has(href)) continue;

    let date = dateFromUrl(href);
    if (!date) {
      const around = html.slice(Math.max(0, m.index - 300), m.index + m[0].length + 300);
      const dm = around.match(/(20\d{2})[-年\/.](\d{1,2})[-月\/.](\d{1,2})/);
      if (dm) date = `${dm[1]}-${String(dm[2]).padStart(2, '0')}-${String(dm[3]).padStart(2, '0')}`;
    }
    if (!date) continue;

    if (!/^https?:/i.test(href)) href = href.startsWith('/') ? base + href : base + '/' + href;
    seen.add(href);
    out.push({ title, url: href, date });
  }
  return out;
}

/* ---------- 正文提取 ---------- */
function extractArticle(html) {
  // 优先取常见正文容器，否则退回全文密度最高的连续段落
  const containers = [
    /<div[^>]+class=["'][^"']*(?:article|content|TRS_Editor|detail|zoom|txt)[^"']*["'][^>]*>([\s\S]*?)<\/div>/i,
    /<article[^>]*>([\s\S]*?)<\/article>/i
  ];
  let body = '';
  for (const c of containers) {
    const m = html.match(c);
    if (m && textOf(m[1]).length > body.length) body = textOf(m[1]);
  }
  if (body.length < 120) body = textOf(html);
  return body.slice(0, 2200);
}

/* ---------- 准入判断 ---------- */
function judge(item) {
  if (!SHANGHAI.some((k) => item.title.includes(k))) return '非上海地域';
  const neg = NEGATIVE.find((k) => item.title.includes(k));
  if (neg) return '排除词:' + neg;
  const pos = POSITIVE.find((k) => item.title.includes(k));
  if (!pos) return '无投资类关键词';
  if (item.date < FRESH_FLOOR) return '日期过旧(' + item.date + ')';
  return null;
}

/* ---------- 同一事件去重 ----------
   各家媒体转同一条稿时标题措辞差别很大（"西段-I码头" / "西一段" / "西Ⅰ段"），
   按整串字符集比相似度挡不住，一个事件能进八九条。
   做法：先剥掉通用词和标点，再比「标题二元组覆盖率」——
   同一事件共享实体名（"小洋山北""西段"），覆盖率通常 ≥0.45；
   不同事件哪怕同区、同类型（如张江两家企业同日启用），剥完通用词只剩实体名，覆盖率很低。 */
const GENERIC_WORDS = [
  '上海市', '上海港', '上海', '中国', '我国', '国内', '全球', '首家', '首座', '正式',
  '项目', '工程', '建设', '投资', '亿元', '万元', '有限公司', '公司', '集团', '股份',
  '国际', '中心', '研发', '创新', '生产基地', '基地', '产业园', '园区', '产业',
  '签约', '落地', '开工', '投产', '启用', '竣工', '建成', '开园', '揭牌', '奠基',
  '启动', '运营', '扩产', '增资', '扩建', '拿地', '认定', '政策', '数据', '预告',
  '新增', '通过能力', '万标箱', '标准箱', '吞吐量', '集装箱', '码头',
  '的', '在', '于', '将', '等', '已', '全面', '加速', '助力', '推动', '发展', '合作'
];
function stripTitle(t) {
  let s = String(t || '').replace(/[\s，。、；：""''（）()《》\-—·,.!?！？:;"'|]/g, '').toLowerCase();
  for (const g of GENERIC_WORDS) s = s.split(g).join('');
  return s;
}
function bigrams(s) {
  const out = new Set();
  for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2));
  return out;
}
function titleCover(a, b) {
  const A = bigrams(stripTitle(a)), B = bigrams(stripTitle(b));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / Math.min(A.size, B.size);
}
function normDate(d) {
  const s = String(d || '');
  if (/^\d{4}-\d{2}$/.test(s)) return s + '-01';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  return '9999-99-99';
}
function dayDiff(a, b) {
  const t1 = Date.parse(normDate(a)), t2 = Date.parse(normDate(b));
  if (isNaN(t1) || isNaN(t2)) return 9999;
  return Math.abs(t1 - t2) / 86400000;
}
/* a / b 形如 { title, date, area? }；area 未知时只按标题+日期判断 */
function sameEvent(a, b) {
  const cover = titleCover(a.title, b.title);
  if (cover < 0.25) return false;
  const dd = dayDiff(a.date, b.date);
  if (dd > 45) return false;
  if (a.area && b.area && a.area !== b.area) return false;
  if (cover >= 0.45) return true;
  return dd <= 1; // 0.25~0.45：只有同一天/差一天的近似标题才算同一事件
}

function loadExisting() {
  if (!fs.existsSync(DATA_FILE)) return { updated: '', items: [] };
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(DATA_FILE, 'utf8'), sandbox, { filename: DATA_FILE });
  return JSON.parse(JSON.stringify(sandbox.window.SH_NEWS || { updated: '', items: [] }));
}

/* ---------- 大模型结构化 ---------- */
const SYSTEM_PROMPT = `你是上海产业投资领域的资深编辑。你的任务是把一条政府或媒体新闻，判断并整理成结构化的「投资项目动态」记录。

判断标准（keep=true 才收录）：
- 必须是在上海落地的具体产业项目或企业投资行为：签约、拿地、开工、投产、启用、开园、揭牌、增资扩产、总部或研发中心设立。
- 必须有明确主体（企业名或项目名）和明确地点（上海某区/园区）。
- 不收录：政策文件、规划发布、会议活动、人事任免、招商推介会、消费促销、纯统计数据、外地项目。

字段要求：
- date: 事件发生日期，格式 YYYY-MM-DD；无法确定就用新闻发布日期。
- type: 必须是 签约/拿地/开工/投产/启用/开园/运营/落地/认定/政策/数据/启动/揭牌/预告 之一。
- ind: 产业，必须是 ic(集成电路) / bio(生物医药) / ai(人工智能) / energy(新能源与新材料) / mfg(高端制造) / digital(数字经济) / service(现代服务) / mixed(综合) 之一。
- area: 区域，必须是 pudong(浦东) / minhang(闵行) / baoshan(宝山) / lingang(临港) / hongqiao(虹桥) / hongkou(虹口) / citywide(全市或其他) 之一。
- foreign: 是否为外资企业项目（true/false）。
- title: 20-32 字中文标题，格式「主体 + 动作 + 地点」，不要用「据悉」「近日」开头。
- summary: 80-130 字中文摘要，写清投资额、用地面积、建筑面积、产能或产值、建设内容。只能使用原文出现的信息，不要补充原文没有的数字。
- place: 格式「区 · 园区/镇」，例如「浦东新区 · 张江」。
- amount: 投资额或用地规模，例如「10 亿元」「用地 43.37 亩」；原文没有就给空字符串。

若信息不足或不符合收录标准，返回 {"keep": false, "reason": "简短原因"}。
只输出 JSON，不要任何解释文字。`;

async function structure(item) {
  const content = `标题：${item.title}
发布日期：${item.date}
来源：${item.source}
正文：
${item.body}`;

  const body = {
    model: MODEL,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content }
    ],
    temperature: 0.2,
    max_tokens: 900,
    response_format: { type: 'json_object' }
  };

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + API_KEY },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(90000)
      });
      if (!res.ok) {
        const t = await res.text();
        throw new Error('API ' + res.status + ' ' + t.slice(0, 200));
      }
      const json = await res.json();
      const txt = json.choices?.[0]?.message?.content || '';
      const parsed = JSON.parse(txt.replace(/^```json\s*|```$/g, '').trim());
      return parsed;
    } catch (e) {
      if (attempt === 2) throw e;
      await sleep(2000 * (attempt + 1));
    }
  }
}

/* ---------- 校验（防幻觉） ---------- */
function validate(rec, item) {
  const errs = [];
  if (!rec || rec.keep === false) return ['模型判定不收录：' + (rec?.reason || '')];
  if (!rec.title || rec.title.length < 8 || rec.title.length > 60) errs.push('标题长度异常');
  if (!rec.summary || rec.summary.length < 40 || rec.summary.length > 240) errs.push('摘要长度异常');
  if (!TYPES.includes(rec.type)) errs.push('type 非法:' + rec.type);
  if (!INDS.includes(rec.ind)) errs.push('ind 非法:' + rec.ind);
  if (!AREAS.includes(rec.area)) errs.push('area 非法:' + rec.area);
  if (!/^\d{4}-\d{2}(-\d{2})?$/.test(rec.date || '')) errs.push('date 非法');

  // 金额必须能在原文中找到同样的数字，避免模型编造
  if (rec.amount) {
    const nums = (rec.amount.match(/[\d.]+/g) || []).filter((n) => n.length >= 2);
    const src = item.body + item.title;
    const fake = nums.filter((n) => !src.includes(n));
    if (fake.length) errs.push('金额数字未在原文出现:' + fake.join('/'));
  }
  // 摘要里的关键数字也要能在原文找到
  const sumNums = (rec.summary.match(/\d+(?:\.\d+)?/g) || []).filter((n) => n.length >= 2);
  const fakeSum = sumNums.filter((n) => !(item.body + item.title).includes(n)).slice(0, 3);
  if (fakeSum.length) errs.push('摘要数字未在原文出现:' + fakeSum.join('/'));

  return errs;
}

/* ---------- 主流程 ---------- */
async function main() {
  const args = process.argv.slice(2);
  const dry = args.includes('--dry');
  const verbose = args.includes('--verbose');
  const li = args.indexOf('--limit');
  const limit = li > -1 ? parseInt(args[li + 1], 10) || 6 : 6;

  if (!API_KEY && !dry) {
    console.error('缺少环境变量 DEEPSEEK_API_KEY，无法做结构化抽取。');
    console.error('调试抓取可用：node scripts/collect-news.js --dry');
    process.exit(1);
  }

  const existing = loadExisting();
  const knownUrls = new Set(existing.items.map((i) => i.sourceUrl).filter(Boolean));

  console.log('现有条目：' + existing.items.length + ' 条，最新 ' + (existing.items[0]?.date || '-'));
  console.log('只收 ' + FRESH_FLOOR + ' 及以后的动态（近 ' + MAX_AGE_DAYS + ' 天），检索窗口 ' + SEARCH_DAYS + ' 天');

  /* 1. 抓列表：先用 Serper 检索全网新闻，再用官方站兜底 */
  const pool = [];

  if (SERPER_KEY) {
    for (const q of SEARCH_QUERIES) {
      try {
        const list = await fetchSerper(q);
        console.log(`· 检索「${q}」：${list.length} 条`);
        pool.push(...list);
        await sleep(350);
      } catch (e) {
        console.log(`· 检索「${q}」失败：${e.message}`);
      }
    }
  } else {
    console.log('· 未配置 SERPER_API_KEY，仅使用官方站兜底（覆盖面很小）');
  }

  for (const src of SOURCES) {
    try {
      const html = await fetchText(src.list);
      const list = extractList(html, src.base).map((x) => ({ ...x, source: src.name }));
      console.log(`· ${src.name}：列表 ${list.length} 条`);
      pool.push(...list);
    } catch (e) {
      console.log(`· ${src.name}：抓取失败（${e.message}），跳过`);
    }
  }

  /* 2. 初筛（新鲜度 + 地域/关键词 + 同事件去重） */
  const picked = [];
  for (const it of pool) {
    const why = judge(it);
    if (why) { if (verbose) console.log(`  跳过「${it.title.slice(0, 26)}」→ ${why}`); continue; }
    if (knownUrls.has(it.url)) {
      if (verbose) console.log(`  跳过「${it.title.slice(0, 26)}」→ 链接已收录`);
      continue;
    }
    const dup = existing.items.find((e) => sameEvent(it, e));
    if (dup) {
      if (verbose) console.log(`  跳过「${it.title.slice(0, 26)}」→ 同事件已收录（${dup.title.slice(0, 20)}）`);
      continue;
    }
    picked.push(it);
  }
  // 新的排前面：每天名额有限，优先给最近发生的动态
  picked.sort((a, b) => normDate(b.date).localeCompare(normDate(a.date)));
  console.log(`初筛后候选：${picked.length} 条`);

  if (picked.length === 0) {
    console.log('没有新候选，结束。');
    fs.mkdirSync(path.dirname(CAND_FILE), { recursive: true });
    fs.writeFileSync(CAND_FILE, '[]', 'utf8');
    return;
  }

  // 同批次去重：同一事件多家媒体转载只留日期最新的那条（已按日期倒序）
  const uniq = [];
  for (const it of picked) {
    const dup = uniq.find((u) => sameEvent(it, u));
    if (dup) {
      if (verbose) console.log(`  跳过「${it.title.slice(0, 26)}」→ 与同批「${dup.title.slice(0, 20)}」同事件`);
      continue;
    }
    uniq.push(it);
  }
  console.log(`同事件去重后：${uniq.length} 条`);

  /* 3. 抓正文 + 结构化 */
  const accepted = [];
  for (const it of uniq) {
    if (accepted.length >= limit) break;
    try {
      try {
        const html = await fetchText(it.url);
        it.body = extractArticle(html);
      } catch (e) {
        it.body = '';
      }
      // 正文抓不到（付费墙/反爬）时退回检索摘要，摘要里通常含投资额
      if (it.body.length < 150 && it.snippet) it.body = it.snippet;
      if (it.body.length < 100) {
        if (verbose) console.log(`  跳过「${it.title.slice(0, 26)}」→ 正文过短`);
        continue;
      }
      if (dry) {
        console.log('  [dry] ' + it.date + ' ' + it.title.slice(0, 40));
        accepted.push({ ...it, _raw: true });
        continue;
      }
      const rec = await structure(it);
      const errs = validate(rec, it);
      if (errs.length) {
        console.log(`  丢弃「${it.title.slice(0, 24)}」→ ${errs.join('；')}`);
        continue;
      }
      const entry = {
        // 模型改写后的标题 + 日期还不够区分来源，id 用链接哈希，避免同尾号的链接撞 id
        id: rec.date + '-' + crypto.createHash('sha1').update(String(it.url)).digest('hex').slice(0, 8),
        date: rec.date,
        type: rec.type,
        ind: rec.ind,
        area: rec.area,
        foreign: !!rec.foreign,
        title: rec.title,
        summary: rec.summary,
        place: rec.place || '',
        amount: rec.amount || '',
        source: it.source + ' · ' + it.date,
        sourceUrl: it.url
      };
      // 结构化之后标题已统一成「主体+动作+地点」，再和现有/本批条目比一次同事件
      const clash = existing.items.concat(accepted).find((e) => sameEvent(entry, e));
      if (clash) {
        console.log(`  丢弃「${entry.title.slice(0, 24)}」→ 与已收录「${clash.title.slice(0, 22)}」是同一事件`);
        continue;
      }
      accepted.push(entry);
      console.log(`  ✓ ${entry.date} ${entry.type}｜${entry.title}`);
      await sleep(600);
    } catch (e) {
      console.log(`  丢弃「${it.title.slice(0, 24)}」→ ${e.message}`);
    }
  }

  fs.mkdirSync(path.dirname(CAND_FILE), { recursive: true });
  fs.writeFileSync(CAND_FILE, JSON.stringify(accepted, null, 2), 'utf8');
  console.log(`\n合格 ${accepted.length} 条 → ${CAND_FILE}`);

  if (dry || accepted.length === 0) return;

  /* 4. 写入 data/news.js */
  const all = existing.items.concat(accepted);
  all.sort((a, b) => {
    const af = a.type === '预告' ? 1 : 0, bf = b.type === '预告' ? 1 : 0;
    if (af !== bf) return af - bf;
    const ka = a.date.length === 7 ? a.date + '-01' : a.date;
    const kb = b.date.length === 7 ? b.date + '-01' : b.date;
    return kb.localeCompare(ka);
  });
  const out = {
    updated: new Date().toISOString().slice(0, 10),
    items: all
  };
  const header = `/* ============================================================
   投资上海 · 外商服务导航  —  投资动态数据源
   ------------------------------------------------------------
   自动维护：GitHub Actions 每日运行 scripts/collect-news.js
   手工追加：node scripts/update-news.js --add <json>
   日期支持精确到日（2026-12-01）或到月（2026-11）。
   ============================================================ */

`;
  fs.writeFileSync(DATA_FILE, header + 'window.SH_NEWS = ' + JSON.stringify(out, null, 2) + ';\n', 'utf8');
  console.log(`已写入 data/news.js，共 ${all.length} 条（新增 ${accepted.length}）。`);
}

main().catch((e) => {
  console.error('采集失败：' + e.message);
  process.exit(1);
});
