# Instagram 自动发布 · 开通与运维

图卡和文案已经在流水线里跑通了（`/social/` 素材页 + `feed.json`），
剩下只差一个能发帖的授权。这份文档是把它接通的最短路径。

---

## 先认清两件事

**1. 大陆网络到不了 Meta 接口。** 实测 `graph.instagram.com` 与 `graph.facebook.com`
在本地都连不上（`api.github.com` 正常）。所以：

- 拿令牌的那几个页面（`developers.facebook.com`）需要能访问外网
- 自检和发布**只能在 GitHub Actions 里跑**，本机跑一定报「无法连接」
- 图床（`shanghaientry.com`）不受影响，Cloudflare 全球可达

**2. 自己的账号不需要审核。** 只给自己一个账号发帖，应用停在「开发模式」即可，
不用提交 App Review，不用企业验证。那些流程只在「帮别人的账号发帖」时才需要。

---

## 开通步骤

### 1. 把账号转成专业账号

Instagram App → 设置 → 账号类型和工具 → 切换到专业账号 → 选「商业」或「创作者」。

免费，随时可切回个人号。**个人账号调不了发布接口**，这一步跳不过去。
如果还没有 Instagram 账号，得先注册一个。

### 2. 建 Meta 应用

1. 打开 `developers.facebook.com` → 我的应用 → 创建应用
2. 类型选**商业（Business）**——别的类型没有 Instagram 发布接口
3. 进「应用设置 → 基本信息」，填隐私政策网址（用 `https://shanghaientry.com/privacy` 即可）

### 3. 添加 Instagram 产品，选「Instagram 登录」

在应用面板里找到 Instagram 产品 → 添加 → 选择 **API setup with Instagram Login**
（不是 Facebook Login）。

这条路径的好处：**不需要 Facebook 主页**。你的 FB 可以继续搁置。

需要的两个权限：

| 权限 | 作用 |
|---|---|
| `instagram_business_basic` | 读账号基本信息 |
| `instagram_business_content_publish` | 发帖 |

### 4. 生成令牌

在 Instagram 产品的「API setup with Instagram Login」区块里：

1. 把要发帖的 Instagram 账号加进 **Instagram testers / 已添加的账号**
2. 点「Generate token」，勾上上面两个权限
3. 复制拿到的一串令牌 —— 这个只有 **1 小时** 有效期，下一步马上换

### 5. 换 60 天长期令牌

在项目根目录，用应用密钥换长期令牌（应用密钥在「应用设置 → 基本信息 → 应用密钥」）：

```bash
# PowerShell
$env:IG_APP_SECRET="应用密钥"
node scripts/ig-token.js --exchange "刚复制的1小时令牌"
```

脚本会打印一串 60 天有效的新令牌，并写入 `data/ig-token-meta.json`（只存到期时间，
**不存令牌本身**）。

### 6. 查账号 ID

```bash
$env:IG_TOKEN="上一步的60天令牌"
node scripts/ig-token.js --whoami
```

输出里的 `账号 ID` 就是 `IG_USER_ID`。同时会告诉你账号是不是专业账号。

> 这一步和上一步都需要能访问 Meta，本机不通就在能访问的机器上跑，
> 或者直接在 Actions 里跑（见下面「运维」）。

### 7. 填进 GitHub Secrets

仓库 → Settings → Secrets and variables → Actions → New repository secret：

| 名称 | 值 |
|---|---|
| `IG_USER_ID` | 第 6 步的账号 ID |
| `IG_TOKEN` | 第 5 步的 60 天令牌 |

### 8. 在 Actions 里验证

Actions → **社媒自动发布** → Run workflow：

- `platform` 填 `instagram`
- `check` 填 `1`

跑完看日志，四项都应打勾：令牌有效 / 账号是专业账号 / 图床可访问 / 配额未满。
通过了就把 `check` 清空、正常跑一次，当天就会发出一条。

---

## 每天自动做什么

`social.yml` 每天北京时间 10:00 跑一次：

1. 有新动态就生成文案（模型只写「钩子」和「判断句」，正文结构由脚本拼）
2. 补出缺失的图卡，写进 `dist/social/`，部署后就是公网图床
3. 挑一条最近 10 天内、该平台还没发过的，发布
4. 回写 `data/social-sent.json`，同一平台不会重复发

**Instagram 与 Facebook 的已发记录是分开的**，各自独立推进，互不影响。

### 两个刻意的设计

**图卡没上线就不发。** Instagram 要求传 `image_url`，它会自己去抓图。
新条目的图卡要等本次部署完才可访问，所以发布前会先 HEAD 一下：
不是 `image/jpeg` 就跳过，等下一轮。这样宁可晚一天，也不会发失败。

> 顺带防了一个坑：Cloudflare Pages 对不存在的路径会回退首页 HTML 并返回 **200**。
> 只查状态码会把「假 200」当成图片存在，所以这里查的是 `content-type`。

**正文不放链接。** Instagram 正文里的网址不可点击，放上去只是浪费字数。
IG 版文案改成 `Full detail and sources in bio → shanghaientry.com`，
**主页 bio 里记得放这个链接**，否则流量全丢了。

---

## 60 天续期

令牌到期不会通知，只会让发布静默失败。所以：

- 流水线每天会检查 `data/ig-token-meta.json`，剩 10 天时在日志里打警告
- 续期命令（**签发满 24 小时后才能续**）：

```bash
$env:IG_TOKEN="当前令牌"
node scripts/ig-token.js --refresh
```

拿到新令牌后更新 GitHub 的 `IG_TOKEN` 即可，`IG_USER_ID` 不用动。

建议每 50 天做一次。到期没续的话，重新走第 4–7 步。

---

## 故障对照

| 现象 | 原因 | 处理 |
|---|---|---|
| `无法连接 graph.instagram.com` | 本机网络到不了 Meta | 在 Actions 里跑 |
| `Invalid OAuth access token` | 令牌过期或复制不全 | 重新换令牌 |
| `The user is not an Instagram professional account` | 还是个人号 | 第 1 步 |
| `Media ID is not available` | 容器没就绪就发布了 | 脚本已轮询，重跑一次 |
| `Only photo or video can be accepted as media type` | 图片 URL 返回的不是图 | 确认图卡已部署，`--check` 看图床那项 |
| `Rate limit exceeded` | 24 小时 100 条配额用尽 | 次日再发 |
| `(#10) Application does not have permission` | 权限没勾全 | 重新生成令牌，勾两个 publish 权限 |

---

## 还没做的

- **Story / Reels**：接口支持，但目前图卡是 4:5 静态图，做 Reels 需要另出一版 9:16 视频，工作量不小
- **Carousel 多图**：一条动态的多张图拼轮播，接口支持（一个 container 带 children），要看内容值不值
- **自动回复评论**：需要 `instagram_business_manage_comments`，属于运营动作，先不做
