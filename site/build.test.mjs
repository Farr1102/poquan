import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { stringify } from "yaml";
import { buildSite } from "./build.mjs";

const origin = "https://poquan.vortoy.com";
const TEST_TOKEN = "测试token-abcdef";
const TEST_TODAY = "2026-12-10";

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "poquan-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const pointsDir = join(root, "points");
  const dailyDir = join(root, "daily");
  const outDir = join(root, "public");
  await mkdir(dailyDir, { recursive: true });
  // 默认样本台账：与 points 中默认词条同 slug，保证现有测试无需关心台账即可构建。
  await writeFile(join(dailyDir, `${TEST_TODAY}.yaml`), [
    `date: ${TEST_TODAY}`,
    "picked:",
    '  - term: "检索增强生成"',
    "    verdict: 在库",
    "    slug: rag",
    '    reason: "库里已有的样本词"',
    "    source: https://github.com/trending",
    '  - term: "氛围编程"',
    "    verdict: 新点",
    '    reason: "库里还没有的样本词"',
    "    source: https://www.zhihu.com/hot",
    '  - term: "某明星离婚"',
    "    verdict: 丢弃",
    '    reason: "一年后不成立的样本"',
    "    source: https://www.zhihu.com/hot",
    "",
  ].join("\n"));
  const defaults = {
    term: "检索增强生成",
    what: '从资料中找 “证据” & 回答。',
    domain: ["AI 工程", "企业知识管理"],
    why: "资料更新后可以重新检索。",
    related: [],
    entry: "怎么让 AI 根据公司文档回答？",
  };

  return {
    defaults,
    async point(path, fields = {}, body = "") {
      const file = join(pointsDir, path);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, `---\n${stringify({ ...defaults, ...fields })}---\n${body}`);
    },
    build: (siteOrigin, options = {}) => buildSite({ pointsDir, outDir, dailyDir, cwaToken: TEST_TOKEN, today: options.today ?? TEST_TODAY, ...(siteOrigin ? { siteOrigin } : {}) }),
    read: (path) => readFile(join(outDir, path), "utf8"),
    removePoint: (path) => rm(join(pointsDir, path)),
    dailyDir,
    async ledger(date, picked) {
      const file = join(dailyDir, `${date}.yaml`);
      await writeFile(file, `date: ${date}\npicked:\n${picked.map((row) => [
        `  - term: "${row.term}"`,
        `    verdict: ${row.verdict}`,
        row.slug ? `    slug: ${row.slug}` : null,
        `    reason: "${row.reason}"`,
        `    source: ${row.source}`,
      ].filter(Boolean).join("\n")).join("\n")}\n`);
    },
  };
}

const locations = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);

test("nested Markdown pages, reciprocal links and search metadata share the sitemap URLs", async (t) => {
  const site = await fixture(t);
  await site.point("tech/ai/rag.md", { related: ["认知负荷", "uncollected", "rag", "cognitive-load"] },
    "## 来源\n\n- [论文](https://arxiv.org/abs/2005.11401)\n");
  await site.point("broad/education/cognitive-load.MD", { term: "认知负荷", domain: ["学习科学"] });
  await site.point("drafts/draft.md", { term: "草稿" });

  const report = await site.build();
  assert.equal(report.pointCount, 2);
  assert.equal(report.sitemapCount, 4); // 2 词条 + 首页 + /daily/
  assert.deepEqual([...report.unresolved.values()], [["uncollected"]]);
  const ragUrl = `${origin}/points/rag/`;
  const cognitiveUrl = `${origin}/points/cognitive-load/`;
  assert.deepEqual(new Set(locations(await site.read("sitemap.xml"))), new Set([`${origin}/`, `${origin}/daily/`, ragUrl, cognitiveUrl]));
  assert.match(await site.read("robots.txt"), /Sitemap: https:\/\/poquan\.vortoy\.com\/sitemap\.xml/);

  const rag = await site.read("points/rag/index.html");
  const cognitive = await site.read("points/cognitive-load/index.html");
  assert.ok(rag.includes(`<link rel="canonical" href="${ragUrl}">`));
  assert.ok(cognitive.includes(`<link rel="canonical" href="${cognitiveUrl}">`));
  assert.match(rag, /<meta name="description" content="从资料中找 “证据” &amp; 回答。">/);
  assert.equal(rag.match(/href="\/points\/cognitive-load\/"/g).length, 1);
  assert.match(cognitive, /href="\/points\/rag\/"/);
  assert.doesNotMatch(rag, /href="\/points\/uncollected\/"/);
  assert.match(rag, /href="https:\/\/arxiv\.org\/abs\/2005\.11401"/);
  const [term, faq] = [...rag.matchAll(/<script type="application\/ld\+json">([^<]+)<\/script>/g)].map((match) => JSON.parse(match[1]));
  assert.equal(term["@type"], "DefinedTerm");
  assert.equal(term.description, site.defaults.what);
  assert.equal(term.url, ragUrl);
  assert.equal(faq["@type"], "FAQPage");
  assert.equal(faq.mainEntity[0].name, site.defaults.entry);
  assert.equal(faq.mainEntity[0].acceptedAnswer.text, `${site.defaults.what}\n${site.defaults.why}`);
  assert.ok((await site.read("index.html")).includes('href="/points/rag/"'));
});

const ogFields = [
  "og:title", "og:description", "og:url", "og:site_name", "og:type",
  "og:locale", "og:image", "og:image:width", "og:image:height", "og:image:alt",
];
const twitterFields = ["twitter:card", "twitter:title", "twitter:description", "twitter:image"];

function metaValue(html, attr, key) {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = html.match(new RegExp(`<meta ${attr}="${escaped}" content="([^"]*)">`));
  return match?.[1];
}

function canonicalValue(html) {
  return html.match(/<link rel="canonical" href="([^"]*)">/)?.[1];
}

test("home and detail pages carry build-time share metadata with origin-derived URLs", async (t) => {
  const site = await fixture(t);
  await site.point("tech/ai/rag.md");
  await site.build();

  const home = await site.read("index.html");
  const rag = await site.read("points/rag/index.html");

  // AC-01 / AC-02：首页与词条页各 10 项 og；正则含下划线，og:site_name 不被截断。
  for (const html of [home, rag]) {
    const found = new Set([...html.matchAll(/og:[a-z:_]+/g)].map((match) => match[0]));
    assert.deepEqual([...found].sort(), [...ogFields].sort());
    assert.equal(found.size, 10);
  }

  // AC-05：twitter 4 项，且 title/description/image 复用 og 同值。
  assert.equal(metaValue(home, "name", "twitter:card"), "summary_large_image");
  for (const html of [home, rag]) {
    for (const field of twitterFields) assert.notEqual(metaValue(html, "name", field), undefined, field);
    assert.equal(metaValue(html, "name", "twitter:title"), metaValue(html, "property", "og:title"));
    assert.equal(metaValue(html, "name", "twitter:description"), metaValue(html, "property", "og:description"));
    assert.equal(metaValue(html, "name", "twitter:image"), metaValue(html, "property", "og:image"));
  }

  assert.equal(metaValue(home, "property", "og:type"), "website");
  assert.equal(metaValue(rag, "property", "og:type"), "article");

  // AC-02：og:title 独立拼装，中点『·』、不含竖线『|』，不复用竖线的 <title>。
  assert.equal(metaValue(rag, "property", "og:title"), "检索增强生成 · 破圈 Poquan");
  assert.doesNotMatch(metaValue(rag, "property", "og:title"), /\|/);
  assert.match(rag, /<title>检索增强生成 \| 破圈 Poquan<\/title>/);
  assert.equal(metaValue(home, "property", "og:title"), "破圈 Poquan · 概念词条库");

  // AC-03：og:url 与 canonical 逐字相等；词条页带尾斜杠。
  for (const [html, expected] of [[home, `${origin}/`], [rag, `${origin}/points/rag/`]]) {
    assert.equal(metaValue(html, "property", "og:url"), canonicalValue(html));
    assert.equal(canonicalValue(html), expected);
  }

  // AC-04：og:image 绝对地址，指向 share.png，无相对片段。
  for (const html of [home, rag]) {
    const image = metaValue(html, "property", "og:image");
    assert.equal(image, `${origin}/assets/share.png`);
    assert.match(image, /^https:\/\//);
    assert.doesNotMatch(image, /\.\./);
  }
  assert.equal(metaValue(home, "property", "og:image:width"), "1200");
  assert.equal(metaValue(home, "property", "og:image:height"), "630");
});

test("share metadata follows an injected test origin and recovers without source edits", async (t) => {
  const site = await fixture(t);
  await site.point("tech/ai/rag.md");
  const testOrigin = "https://vty27-test.example";

  await site.build(testOrigin);
  const injected = await site.read("points/rag/index.html");
  assert.equal(metaValue(injected, "property", "og:url"), `${testOrigin}/points/rag/`);
  assert.equal(metaValue(injected, "property", "og:image"), `${testOrigin}/assets/share.png`);
  assert.equal(canonicalValue(injected), `${testOrigin}/points/rag/`);

  await site.build();
  const restored = await site.read("points/rag/index.html");
  assert.equal(metaValue(restored, "property", "og:url"), `${origin}/points/rag/`);
  assert.equal(metaValue(restored, "property", "og:image"), `${origin}/assets/share.png`);

  // 源码常量未被手工改写，无残留。
  const pagesSource = await readFile(new URL("./pages.mjs", import.meta.url), "utf8");
  assert.ok(pagesSource.includes(`export const origin = "${origin}";`));
});

test("a stale ledger shows the ledger date, marks both pages stale and reports it without blocking", async (t) => {
  const site = await fixture(t);
  await site.point("tech/ai/rag.md");
  // 台账最新日 = TEST_TODAY（2026-12-10）；注入构建日 2026-12-11 构造断档。
  const buildDay = "2026-12-11";
  const staleReport = await site.build(undefined, { today: buildDay });
  const staleHome = await site.read("index.html");
  const staleDaily = await site.read("daily/index.html");
  const staleCount = (html) => html.match(/data-stale="true"/g)?.length ?? 0;

  // ① 两处日期取台账日，且不出现构建日。
  assert.match(staleHome, new RegExp(`<time datetime="${TEST_TODAY}">${TEST_TODAY}</time>`));
  assert.ok(staleDaily.includes(`更新至 ${TEST_TODAY}。`));
  assert.doesNotMatch(staleHome, new RegExp(buildDay));
  assert.doesNotMatch(staleDaily, new RegExp(buildDay));

  // ② 两处 data-stale="true" 各 1，文案含「还没有更新」与台账日。
  assert.equal(staleCount(staleHome), 1);
  assert.equal(staleCount(staleDaily), 1);
  for (const html of [staleHome, staleDaily]) {
    assert.match(html, new RegExp(`还没有更新[^<]*${TEST_TODAY}`));
    // 说明不进抓取侧字段，也不进 sitemap。
    assert.doesNotMatch(html.match(/<title>[^<]*<\/title>/)?.[0] ?? "", /还没有更新|data-stale/);
    assert.doesNotMatch(metaValue(html, "name", "description") ?? "", /还没有更新|data-stale/);
    assert.doesNotMatch(metaValue(html, "property", "og:description") ?? "", /还没有更新|data-stale/);
    assert.doesNotMatch(metaValue(html, "name", "twitter:description") ?? "", /还没有更新|data-stale/);
  }
  assert.doesNotMatch(await site.read("sitemap.xml"), /还没有更新|data-stale/);

  // ③ warnings 含断档告警行（同时含台账日与构建日）。
  assert.equal(staleReport.stale, true);
  assert.equal(staleReport.warnings.length, 1);
  assert.equal(staleReport.warnings[0], `台账断档：最新 ${TEST_TODAY}，缺 ${buildDay}`);

  // ④ 反向自证：today 等于台账日时 data-stale 变 0、warnings 为空。
  const normalReport = await site.build(undefined, { today: TEST_TODAY });
  assert.equal(staleCount(await site.read("index.html")), 0);
  assert.equal(staleCount(await site.read("daily/index.html")), 0);
  assert.deepEqual(normalReport.warnings, []);

  // 边界：台账日期晚于构建日时单独告警、不算断档（不渲染说明）。
  const futureReport = await site.build(undefined, { today: "2026-12-09" });
  assert.deepEqual(futureReport.warnings, [`台账日期晚于构建日：最新 ${TEST_TODAY}，构建日 2026-12-09`]);
  assert.equal(staleCount(await site.read("index.html")), 0);
  assert.equal(staleCount(await site.read("daily/index.html")), 0);
});

test("an invalid contribution keeps the last valid build and a deleted point leaves no stale page", async (t) => {
  const site = await fixture(t);
  await site.point("tech/rag.md");
  await site.build();
  await site.point("broad/nested/rag.md");
  await assert.rejects(site.build(), /points\/tech\/rag\.md.*重复/);
  assert.equal(locations(await site.read("sitemap.xml")).length, 3); // 2 词条 + 首页 + /daily/
  await site.removePoint("broad/nested/rag.md");
  await site.point("tech/rag.md", { domain: [] });
  await assert.rejects(site.build(), /points\/tech\/rag\.md.*domain/);
  await site.removePoint("tech/rag.md");
  // 默认台账里的在库 slug=rag 已无对应词条，改为无在库条目后再构建空库。
  await site.ledger(TEST_TODAY, [
    { term: "氛围编程", verdict: "新点", reason: "样本", source: "https://www.zhihu.com/hot" },
    { term: "某明星离婚", verdict: "丢弃", reason: "样本", source: "https://www.zhihu.com/hot" },
    { term: "另一个新点", verdict: "新点", reason: "样本", source: "https://news.ycombinator.com/" },
  ]);
  assert.equal((await site.build()).sitemapCount, 2); // 0 词条 + 首页 + /daily/
  await assert.rejects(site.read("points/rag/index.html"), { code: "ENOENT" });
});
