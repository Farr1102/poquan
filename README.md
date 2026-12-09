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

生成器递归读取两组词条，在 `site/dist/` 生成首页、每条词条的 `/points/<slug>/` 页面、`sitemap.xml` 和 `robots.txt`。构建输出会报告词条数与 sitemap 地址数，后者包含首页。预览命令会启动本地静态站。

维护者在已登录 Cloudflare Wrangler 的环境中执行 `npm run deploy`。Cloudflare Static Assets 直接服务生成的文件，配置里的自定义域名是 `poquan.vortoy.com`。

## 分享卡片图

`site/assets/share.png`（1200×630）是全站通用的分享图，构建时随 `assets/` 一起复制到 `site/dist/assets/`；首页与词条页在 `<head>` 写入 og/twitter 标签，`og:image` 指向 `https://poquan.vortoy.com/assets/share.png`。标签由构建期写入，禁用 JavaScript 时仍在；页面不加载任何脚本用于分享。

图上写死的两个数字按以下口径取数：词条数 = `points/` 下 `.md` 文件数，关联数 = 各词条 `related` 数组元素总数（**有向引用数**；去重后的无向边数只作备查，不用作出图口径）。复核命令：

```bash
find points -name '*.md' | wc -l   # 词条数
# 关联数：遍历每份 frontmatter 的 related 数组求和
```

出图 2026-12-09：词条 64 / 关联 262（有向）（去重无向边 167，仅备查）。**重出图阈值**：词条数或关联数任一较出图时变化超过 10，即重出图并更新本行快照与日期。
