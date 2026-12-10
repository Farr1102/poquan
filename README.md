# 破圈 Poquan

破圈是一座开源词条库，收集那些遇到之前很难想到要问的概念、工具、现象和行业术语。可以按行业关键词找一个熟悉的词，再顺着关联链接走到陌生的领域。

[浏览破圈](https://poquan.vortoy.com/)

## 贡献一个点

1. 先搜索现有词条，确认这个点还没有收录。
2. 在 `points/tech/` 或 `points/broad/` 中新增一份 Markdown。可按主题建子目录。文件名用小写英文或拼音，单词用连字符分隔，例如 `retrieval-augmented-generation.md`。文件名在整个词条库中唯一，发布后会成为网址的一部分。
3. 文件开头填六个字段。行业标签写具体行业或专业主题，例如「企业知识管理」与「AI 工程」。优先引用三到五个相关词条的文件名（去掉 `.md`）或完整 `term`。
4. 在字段块下面加 `## 来源`，链接到可核对的文档、论文或其他一手材料。用自己的话解释。
5. 本地运行 `npm ci`、`npm test` 和 `npm run build`，然后提 PR，说明新增的点和来源。

| 字段 | 含义 |
| --- | --- |
| `term` | 词条显示名称 |
| `what` | 用一句话解释它是什么，也是页面的搜索描述 |
| `domain` | 一个或多个具体行业或专业关键词 |
| `why` | 它解决什么问题，或在哪些情况下值得知道 |
| `related` | 关联词条的文件名或完整名称，使用数组 |
| `entry` | 一个未学过这个词的人可能会问的问题 |

```markdown
---
term: "RAG"
what: "先从指定资料中找相关片段，再让大模型据此回答。"
domain: ["AI 工程", "企业知识管理"]
why: "资料更新后可以重新检索，无需为每次资料更新重新训练模型。"
related: ["embedding", "vector-database", "reranking"]
entry: "怎么让 AI 根据公司的文档回答问题？"
---

## 来源

- [Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks](https://arxiv.org/abs/2005.11401)
```

已有词条之间自动建立双向链接。尚未收录的关联词会出现在构建提示里，目标词条加入后会自动连上。

## 构建与发布

使用 Node.js 22.12 或更新版本。

```bash
npm ci
npm test
npm run build
npm run preview
```

生成器递归读取两组词条，在 `site/dist/` 生成首页、每条词条的 `/points/<slug>/` 页面、唯一的 `/daily/` 页面、`sitemap.xml` 和 `robots.txt`。构建输出会报告词条数、台账天数、热词数、sitemap 地址数与现算领域/标签数；sitemap 地址数 = 词条数 + 2（首页 + `/daily/`），`/daily/` 带 `lastmod`。预览命令会启动本地静态站。

**构建期注入 CWA token**：`CWA_TOKEN` 环境变量由维护者在部署前提供，`build.mjs` 读取后写入全站 Cloudflare Web Analytics beacon；token 缺失时构建直接失败，不静默产出无统计的页面。

```bash
CWA_TOKEN=<token> npm run build
```

维护者在已登录 Cloudflare Wrangler 的环境中执行 `npm run deploy`（同样需要 `CWA_TOKEN`）。Cloudflare Static Assets 直接服务生成的文件，配置里的自定义域名是 `poquan.vortoy.com`。

## 每日热词台账

`daily/<date>.yaml` 一天一份，`date` 必须与文件名一致，同一天只能有一份。`picked` 3–5 条，每条含 `term`、`verdict`（在库 / 新点 / 丢弃）、`reason`、`source`；`在库` 另需 `slug`，且必须能在 `points/` 下找到对应词条。构建会校验这些约束，任一不满足即失败。

- `/daily/` 按日期倒序显示最近 14 天的台账：`在库` 词链到词条页，`新点`（未入库）为纯文本，`丢弃` 不显示。
- 首页热词模块只读最近 7 天台账，去重后 3–8 个词，静止、位于折叠线以上；超 7 天仍未入库的新点不再显示。两处共用同一份台账与同一套判定，保证同源。
- 不生成 `/daily/<日期>/` 独立页；日期路径返回 404。

## 观察窗与判据

**观察窗起点**：GSC 后台显示的 sitemap 提交日期 —— **待核**（尚未拿到具体日期；不用构建或部署的执行时刻冒充）。拿到后回到本节把本行替换为实际提交日期。

**§6 指标表**（每周一同一时间记一行）：

| 类型 | 指标 | 目标 | 取数方式 |
| --- | --- | --- | --- |
| 供给（主） | 每周入库新点 | ≥ 3 个/周，4 周 ≥ 12 | `points/` 文件数与提交记录 |
| 供给质量 | 候选转化率（进队列 → 入库） | ≥ 50% | 台账 `verdict` 统计 |
| 治偏科 | 新增点里非 AI/技术类占比 | ≥ 40% | 新点 `domain` 归类 |
| 需求（最硬） | GSC 查询词里出现来自热词队列的词 | 4 周内 ≥ 3 个 | GSC 效果报告，记查询词原文与日期 |
| 索引健康 | sitemap 地址数 = 词条数 + 2 | 恒等 | 构建输出 + 线上 sitemap |
| 索引健康 | 「重复/备用网页/noindex」新增 | 0 | GSC 索引页，每周一记 |
| 回访 | `/daily/` 周 PV | 4 周内 ≥ 20 | Cloudflare Web Analytics |
| 回访（间接） | `/points/` 周 PV 是否随热词上线抬升 | 第 2 周起高于第 1 周 | Cloudflare Web Analytics |

**判有效**：供给目标（≥3/周）与需求信号（≥3 个查询词）同时达成。**判无效**：4 周内入库 < 8 个，或 GSC 查询词 0 个来自队列 → 改回按行业清单收点，不再按日。若 4 周后 `/daily/` PV 为 0 而新点产出正常，不算失败，供给价值已成立，回访价值另判。

**周记录行模板**：`日期｜新点数｜转化率｜GSC 收录数｜GSC 查询词｜/daily/ PV｜/points/ PV`。

## 分享卡片图

`site/assets/share.png`（1200×630）是全站通用的分享图，构建时随 `assets/` 一起复制到 `site/dist/assets/`；首页与词条页在 `<head>` 写入 og/twitter 标签，`og:image` 指向 `https://poquan.vortoy.com/assets/share.png`。标签由构建期写入，禁用 JavaScript 时仍在；页面不加载任何脚本用于分享。

图上写死的两个数字按以下口径取数：词条数 = `points/` 下 `.md` 文件数，关联数 = 各词条 `related` 数组元素总数（**有向引用数**；去重后的无向边数只作备查，不用作出图口径）。复核命令：

```bash
find points -name '*.md' | wc -l   # 词条数
# 关联数：遍历每份 frontmatter 的 related 数组求和
```

出图 2026-12-09：词条 64 / 关联 262（有向）（去重无向边 167，仅备查）。**重出图阈值**：词条数或关联数任一较出图时变化超过 10，即重出图并更新本行快照与日期。
