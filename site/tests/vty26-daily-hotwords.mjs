// VTY-26 开发侧离线自查：台账校验、同源、唯一网址、sitemap 等式与 lastmod、canonical、统计与隐私。
// 全部在 mktemp -d 干净副本内进行，不修改主工作树。用法：node site/tests/vty26-daily-hotwords.mjs
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { stringify } from "yaml";
import { buildSite, validateLastmod } from "../build.mjs";
import { hotwords, readLedger, shiftDate } from "../ledger.mjs";
import { origin, privacyText, sitemap } from "../pages.mjs";

const root = dirname(dirname(fileURLToPath(import.meta.url))); // site/
const TOKEN = "测试token-abcdef";
const TODAY = "2026-12-10";
let pass = 0;
let fail = 0;
const ok = (label, condition) => {
  if (condition) { pass += 1; console.log(`PASS ${label}`); }
  else { fail += 1; console.log(`FAIL ${label}`); }
};

async function scenario(t) {
  const dir = await mkdtemp(join(tmpdir(), "vty26-"));
  t?.push(dir);
  const pointsDir = join(dir, "points");
  const dailyDir = join(dir, "daily");
  const outDir = join(dir, "public");
  await mkdir(join(pointsDir, "tech"), { recursive: true });
  await mkdir(join(pointsDir, "broad"), { recursive: true });
  await mkdir(dailyDir, { recursive: true });
  const point = (slug, fields = {}) => writeFile(join(pointsDir, "tech", slug.endsWith(".md") ? slug : `${slug}.md`), `---\n${stringify({
    term: fields.term ?? slug, what: "说明", domain: fields.domain ?? ["AI工程"], why: "理由",
    related: fields.related ?? [], entry: "问题？", ...fields,
  })}---\n`);
  const ledger = (date, picked) => writeFile(join(dailyDir, `${date}.yaml`),
    `date: ${date}\npicked:\n${picked.map((r) => [
      `  - term: "${r.term}"`, `    verdict: ${r.verdict}`,
      r.slug ? `    slug: ${r.slug}` : null,
      `    reason: "${r.reason ?? "理由"}"`, `    source: ${r.source ?? "https://github.com/trending"}`,
    ].filter(Boolean).join("\n")).join("\n")}\n`);
  const build = () => buildSite({ pointsDir, outDir, dailyDir, cwaToken: TOKEN, today: TODAY });
  const read = (p) => readFile(join(outDir, p), "utf8");
  return { dir, pointsDir, dailyDir, outDir, point, ledger, build, read };
}

const cleanups = [];
try {
  // ---- 正常场景：AC-02/03/04/05/06/08/10 基线 ----
  const s = await scenario(cleanups);
  await s.point("rag", { term: "RAG（检索增强生成）" });
  await s.point("goodharts-law", { term: "古德哈特定律", domain: ["绩效管理"] });
  await s.point("evals", { term: "评测集（Evals）" });
  await s.ledger(TODAY, [
    { term: "RAG（检索增强生成）", verdict: "在库", slug: "rag" },
    { term: "氛围编程", verdict: "新点" },
    { term: "某明星离婚", verdict: "丢弃" },
  ]);
  await s.ledger(shiftDate(TODAY, -1), [
    { term: "古德哈特定律", verdict: "在库", slug: "goodharts-law" },
    { term: "心流状态", verdict: "新点" },
    { term: "另一个丢弃", verdict: "丢弃" },
  ]);
  await s.ledger(shiftDate(TODAY, -12), [
    { term: "脑机接口热度", verdict: "新点" },
    { term: "沉没成本", verdict: "新点" },
    { term: "又一个丢弃", verdict: "丢弃" },
  ]);
  const report = await s.build();
  ok("AC-05 sitemap = 词条+2", report.sitemapCount === 3 + 2);
  ok("AC-05 lastmod = 最近台账日", report.lastmod === TODAY);
  ok("AC-01 台账天数=3", report.ledgerDays === 3);

  const home = await s.read("index.html");
  const daily = await s.read("daily/index.html");
  const rag = await s.read("points/rag/index.html");

  // AC-04 唯一新网址
  const dailyIndexes = [];
  const walk = async (d) => { for (const e of await readdir(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) await walk(p); else if (e.name === "index.html" && p.includes("daily")) dailyIndexes.push(p); } };
  await walk(s.outDir);
  ok("AC-04 daily 相关 index.html 恰好 1 个", dailyIndexes.length === 1 && dailyIndexes[0].endsWith(join("daily", "index.html")));
  const pointIndexes = (await readdir(join(s.outDir, "points"), { withFileTypes: true })).filter((e) => e.isDirectory()).length;
  ok("AC-04 points 页数=词条数", pointIndexes === 3);

  // AC-06 canonical 自指
  ok("AC-06 / canonical 自指", home.includes(`<link rel="canonical" href="${origin}/">`));
  ok("AC-06 /daily/ canonical 带斜杠自指", daily.includes(`<link rel="canonical" href="${origin}/daily/">`));
  ok("AC-06 /points/rag/ canonical 自指", rag.includes(`<link rel="canonical" href="${origin}/points/rag/">`));
  const robots = await s.read("robots.txt");
  ok("AC-06 robots Allow + sitemap", /User-agent: \*\nAllow: \//.test(robots) && robots.includes(`${origin}/sitemap.xml`));
  ok("AC-06 三页无 noindex", ![home, daily, rag].some((h) => h.includes('name="robots" content="noindex"')));

  // AC-08 beacon 与隐私
  for (const [name, html] of [["首页", home], ["daily", daily], ["词条", rag]]) {
    ok(`AC-08 ${name} beacon 恰好 1 次`, (html.match(/cloudflareinsights\.com\/beacon\.min\.js/g) ?? []).length === 1);
    ok(`AC-08 ${name} token 注入`, html.includes(TOKEN));
    ok(`AC-08 ${name} 隐私说明原文`, html.includes(privacyText));
  }

  // AC-02 /daily/ 内容
  ok("AC-02 /daily/ 三天倒序", ["2026-12-10", "2026-12-09", "2026-11-28"].every((d) => daily.includes(d)));
  ok("AC-02 丢弃词不出现", !daily.includes("某明星离婚") && !daily.includes("另一个丢弃"));
  ok("AC-02 在库词有链接", daily.includes('href="/points/rag/"') && daily.includes('href="/points/goodharts-law/"'));
  ok("AC-02 新点纯文本无 href", !/<a[^>]*>氛围编程<\/a>/.test(daily));

  // AC-03 首页热词模块静止
  const todayBlock = home.match(/<section class="today"[\s\S]*?<\/section>/)?.[0] ?? "";
  const wordItems = [...todayBlock.matchAll(/<li[ >]/g)].length;
  ok("AC-03 热词模块 3–8 个词", wordItems >= 3 && wordItems <= 8);
  ok("AC-03 热词有 /daily/ 入口", todayBlock.includes('href="/daily/"'));
  ok("AC-03 无 aria-hidden 复制轨道", !/aria-hidden[^>]*>\s*(RAG|评测集|氛围编程)/.test(home));
  ok("AC-03 stylesheet 无横向位移动画", !/(@keyframes[^}]*\b(transform|translate|left|top)\b)/.test(await readFile(join(root, "assets", "styles.css"), "utf8")));

  // AC-10 同源：首页词都能在最近 7 天 /daily/ 找到；超 7 天未入库新点不进首页
  const sevenDays = [TODAY, shiftDate(TODAY, -1)];
  const recentHome = hotwords(await readLedger(s.dailyDir), TODAY,
    new Map([["rag（检索增强生成）", "rag"], ["古德哈特定律", "goodharts-law"]]));
  ok("AC-10 首页每个词都来自最近 7 天", recentHome.every((w) => sevenDays.includes(w.date)));
  ok("AC-10 超 7 天未入库新点不进首页", !recentHome.some((w) => w.term === "脑机接口热度" || w.term === "沉没成本"));
  ok("AC-10 丢弃词不进首页", !recentHome.some((w) => w.term.includes("离婚") || w.term.includes("丢弃")));

  // ---- AC-01 四种破坏（各自 mktemp 副本，非零退出并报文件名）----
  const cases = [
    ["坏 slug", async (x) => { await x.ledger(TODAY, [{ term: "RAG（检索增强生成）", verdict: "在库", slug: "不存在" }, { term: "氛围编程", verdict: "新点" }, { term: "丢弃1", verdict: "丢弃" }]); }, /2026-12-10\.yaml/],
    ["picked 改 2 条", async (x) => { await x.ledger(TODAY, [{ term: "氛围编程", verdict: "新点" }, { term: "丢弃1", verdict: "丢弃" }]); }, /2026-12-10\.yaml.*picked/],
    ["同日两份台账", async (x) => { await x.ledger(TODAY, [{ term: "氛围编程", verdict: "新点" }, { term: "心流状态", verdict: "新点" }, { term: "丢弃1", verdict: "丢弃" }]); await writeFile(join(x.dailyDir, `${TODAY}.yml`), `date: ${TODAY}\npicked:\n[]\n`); }, /重复|2026-12-10/],
    ["date 与文件名不一致", async (x) => { await writeFile(join(x.dailyDir, `${TODAY}.yaml`), `date: 2026-12-09\npicked:\n  - term: 氛围编程\n    verdict: 新点\n    reason: r\n    source: https://x.com\n  - term: 心流\n    verdict: 新点\n    reason: r\n    source: https://x.com\n  - term: 丢\n    verdict: 丢弃\n    reason: r\n    source: https://x.com\n`); }, /不一致/],
  ];
  for (const [label, mutate, pattern] of cases) {
    const x = await scenario(cleanups);
    await x.point("rag", { term: "RAG（检索增强生成）" });
    await x.ledger(shiftDate(TODAY, -1), [{ term: "古德哈特定律", verdict: "新点" }, { term: "心流状态", verdict: "新点" }, { term: "丢弃2", verdict: "丢弃" }]);
    await mutate(x);
    let threw = null;
    try { await x.build(); } catch (error) { threw = error; }
    ok(`AC-01 ${label} 非零退出`, threw !== null);
    ok(`AC-01 ${label} 报出文件名/原因`, threw !== null && pattern.test(threw.message));
  }

  // ---- AC-05 lastmod 写错负例 ----
  const wrongXml = sitemap([{ path: "/daily/", lastmod: "1999-01-01" }], origin);
  let lastmodErr = null;
  try { validateLastmod(wrongXml, TODAY); } catch (error) { lastmodErr = error; }
  ok("AC-05 lastmod 写错非零退出并报实际/期望", lastmodErr !== null && /实际.*期望/.test(lastmodErr.message));

} catch (error) {
  fail += 1;
  console.log(`FAIL 运行异常：${error.stack ?? error.message}`);
} finally {
  await Promise.all(cleanups.map((dir) => rm(dir, { recursive: true, force: true })));
}

console.log(`\n${fail === 0 ? "PASS" : "FAIL"} ${pass}/${pass + fail}`);
if (fail > 0) process.exitCode = 1;
