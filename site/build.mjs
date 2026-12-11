import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import MarkdownIt from "markdown-it";
import { parseDocument } from "yaml";
import {
  dailyPage, homePage, notFoundPage, origin,
  pointPage, pointPath, privacyText, sitemap,
} from "./pages.mjs";
import { beijingToday, hotwords, normalize, readLedger } from "./ledger.mjs";

const siteDir = dirname(fileURLToPath(import.meta.url));
const markdown = new MarkdownIt({ html: false });
const markdownExtension = /\.(?:md|markdown)$/i;
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

async function markdownFiles(directory, optional = false) {
  const entries = await readdir(directory, { withFileTypes: true }).catch((error) => {
    if (optional && error.code === "ENOENT") return [];
    throw error;
  });

  const paths = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) paths.push(...await markdownFiles(path));
    else if (entry.isFile() && markdownExtension.test(entry.name)) paths.push(path);
  }
  return paths;
}

function fieldText(value, name) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${name} 必须是非空文字`);
  return value.trim();
}

function fieldList(value, name) {
  if (!Array.isArray(value)) throw new Error(`${name} 必须是数组`);
  return [...new Set(value.map((item) => fieldText(item, name)))];
}

function readPoint(source, name) {
  const lines = source.replace(/^\uFEFF/, "").split(/\r?\n/);
  const end = lines.findIndex((line, index) => index > 0 && line.trimEnd() === "---");
  if (lines[0]?.trimEnd() !== "---" || end < 0) throw new Error("缺少 YAML frontmatter");

  const slug = name.split("/").pop().replace(markdownExtension, "");
  if (!slugPattern.test(slug)) throw new Error("文件名必须使用小写英文、数字和连字符");

  const document = parseDocument(lines.slice(1, end).join("\n"));
  if (document.errors.length) throw document.errors[0];
  const fields = document.toJS({ maxAliasCount: 0 });
  const domain = fieldList(fields?.domain, "domain");
  if (!domain.length) throw new Error("domain 至少需要一个行业或专业关键词");

  return {
    name,
    slug,
    term: fieldText(fields.term, "term"),
    what: fieldText(fields.what, "what"),
    domain,
    why: fieldText(fields.why, "why"),
    related: fieldList(fields.related, "related"),
    entry: fieldText(fields.entry, "entry"),
    body: markdown.render(lines.slice(end + 1).join("\n")),
  };
}

async function readPoints(directory) {
  const groups = await Promise.all(["tech", "broad"].map((group) => markdownFiles(join(directory, group), true)));
  const points = new Map();
  for (const path of groups.flat().sort()) {
    const name = relative(directory, path);
    try {
      const point = readPoint(await readFile(path, "utf8"), name);
      const previous = points.get(point.slug);
      if (previous) throw new Error(`文件名与 ${previous.name} 重复，两个词条会占用同一个网址`);
      points.set(point.slug, point);
    } catch (error) {
      throw new Error(`points/${name} · ${error.message}`, { cause: error });
    }
  }
  return points;
}

// 现算统计：主领域 = 每个词条 domain 首项去重；标签 = 全部 domain 去重并集。
function siteStats(points) {
  const first = new Set();
  const labels = new Set();
  for (const point of points.values()) {
    if (point.domain[0]) first.add(point.domain[0]);
    for (const domain of point.domain) labels.add(domain);
  }
  return { pointCount: points.size, domainCount: first.size, labelCount: labels.size };
}

const normalizeLink = normalize;

function linkPoints(points) {
  const terms = new Map();
  const links = new Map();
  const unresolved = new Map();
  for (const point of points.values()) {
    const term = normalizeLink(point.term);
    terms.set(term, terms.has(term) ? null : point);
    links.set(point.slug, new Set());
  }

  for (const point of points.values()) {
    const missing = [];
    for (const reference of point.related) {
      const key = normalizeLink(reference);
      const match = points.get(key) ?? terms.get(key);
      if (!match) {
        missing.push(reference);
      } else if (match !== point) {
        links.get(point.slug).add(match);
        links.get(match.slug).add(point);
      }
    }
    if (missing.length) unresolved.set(point.name, missing);
  }
  return { links, unresolved };
}

// 校验：在库 slug 必须指向真实词条。报错带台账文件名。
function validateLedgerSlugs(days, points) {
  for (const day of days) {
    for (const item of day.items) {
      if (item.verdict === "在库" && !points.has(item.slug)) {
        throw new Error(`${day.file} · verdict=在库 的 slug「${item.slug}」在 points/ 中不存在`);
      }
    }
  }
}

// 校验：sitemap 地址数 = 词条数 + 2（首页 + /daily/）。
function validateSitemapCount(urls, pointCount) {
  const expected = pointCount + 2;
  if (urls.length !== expected) throw new Error(`sitemap 地址数 ${urls.length} ≠ 词条数 ${pointCount} + 2 = ${expected}`);
}

// 校验：/daily/ 的 lastmod 必须等于最近台账日期；写错时报错并给出实际与期望。
// QA 在 mktemp 副本内把 /daily/ 的 lastmod 逻辑写错后构建，应在此非零退出。
export function validateLastmod(sitemapXml, expected) {
  const block = [...sitemapXml.matchAll(/<url>([\s\S]*?)<\/url>/g)]
    .map((match) => match[1])
    .find((chunk) => chunk.includes("/daily/</loc>"));
  const match = block && /<lastmod>([^<]+)<\/lastmod>/.exec(block);
  const actual = match ? match[1] : "(缺失)";
  if (actual !== expected) throw new Error(`/daily/ lastmod 实际「${actual}」≠ 期望「${expected}」`);
}

async function writeBuild(outDir, pages) {
  const parent = dirname(outDir);
  await mkdir(parent, { recursive: true });
  const staging = await mkdtemp(join(parent, ".poquan-build-"));
  const next = join(staging, "public");
  const previous = join(staging, "previous");
  let hasPrevious = false;
  let keepBackup = false;

  try {
    await cp(join(siteDir, "assets"), join(next, "assets"), { recursive: true });
    for (const [path, content] of pages) {
      const file = join(next, path);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, content, "utf8");
    }

    try {
      await rename(outDir, previous);
      hasPrevious = true;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }

    try {
      await rename(next, outDir);
    } catch (error) {
      if (hasPrevious) {
        await rename(previous, outDir).catch((restoreError) => {
          keepBackup = true;
          throw new AggregateError([error, restoreError], `无法替换生成目录，上一版保存在 ${previous}`);
        });
      }
      throw error;
    }
  } finally {
    if (!keepBackup) await rm(staging, { recursive: true, force: true });
  }
}

export async function buildSite({
  pointsDir,
  outDir,
  dailyDir = join(siteDir, "..", "daily"),
  today = beijingToday(),
  cwaToken,
  siteOrigin = origin,
}) {
  if (typeof cwaToken !== "string" || !cwaToken.trim()) {
    throw new Error("缺少 CWA_TOKEN：Cloudflare Web Analytics token 必须在构建期通过环境变量注入");
  }

  const points = await readPoints(pointsDir);
  const days = await readLedger(dailyDir);
  validateLedgerSlugs(days, points);

  const { links, unresolved } = linkPoints(points);
  const ordered = [...points.values()].sort((a, b) => a.term.localeCompare(b.term, "zh-Hans") || a.slug.localeCompare(b.slug));
  const pointsByTerm = new Map();
  for (const point of points.values()) pointsByTerm.set(normalize(point.term), point.slug);

  const lastmod = days[0]?.date ?? ""; // days 已按日期倒序，最近日期在前
  // VTY-54：显示日期一律取最新台账日；构建日 today 只用于热词窗口与「最近十四天」过滤。
  // 台账断档（latest < today）与未来台账（latest > today）都要可断言，告警由返回值携带，CLI 只负责打印。
  const displayDate = lastmod || today;
  const stale = Boolean(lastmod) && lastmod < today;
  const futureLedger = Boolean(lastmod) && lastmod > today;
  const warnings = [];
  if (stale) warnings.push(`台账断档：最新 ${lastmod}，缺 ${today}`);
  if (futureLedger) warnings.push(`台账日期晚于构建日：最新 ${lastmod}，构建日 ${today}`);
  const urls = [
    { path: "/" },
    { path: "/daily/", lastmod },
    ...ordered.map((point) => ({ path: pointPath(point) })),
  ];
  validateSitemapCount(urls, points.size);
  const sitemapXml = sitemap(urls, siteOrigin);
  validateLastmod(sitemapXml, lastmod);

  const stats = siteStats(points);
  const words = hotwords(days, today, pointsByTerm);
  // 最近 14 天：day.date 不晚于今天，且与今天相差不超过 13 天（含今天共 14 个自然日）。
  const recent = days.filter((day) => {
    const age = (new Date(`${today}T00:00:00Z`) - new Date(`${day.date}T00:00:00Z`)) / 86400000;
    return age >= 0 && age <= 13;
  });
  const pages = [
    ["index.html", homePage(ordered, { siteOrigin, cwaToken, words, today: displayDate, stats, stale })],
    ["daily/index.html", dailyPage(recent, { siteOrigin, cwaToken, today: displayDate, pointsByTerm, stale })],
    ["404.html", notFoundPage({ siteOrigin, cwaToken })],
    ["sitemap.xml", sitemapXml],
    ["robots.txt", `User-agent: *\nAllow: /\n\nSitemap: ${siteOrigin}/sitemap.xml\n`],
    ...ordered.map((point) => [join("points", point.slug, "index.html"), pointPage(point, [...links.get(point.slug)], { siteOrigin, cwaToken })]),
  ];

  await writeBuild(outDir, pages);
  return {
    pointCount: ordered.length,
    sitemapCount: urls.length,
    ledgerDays: days.length,
    lastmod,
    displayDate,
    stale,
    warnings,
    hotwords: words.length,
    stats,
    unresolved,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = await buildSite({
      pointsDir: join(siteDir, "..", "points"),
      outDir: join(siteDir, "dist"),
      cwaToken: process.env.CWA_TOKEN,
    });
    console.log(`已生成 ${result.pointCount} 条词条、${result.ledgerDays} 天台账、热词 ${result.hotwords} 个。sitemap 共 ${result.sitemapCount} 个地址（含首页与 /daily/），/daily/ lastmod=${result.lastmod}。`);
    console.log(`现算：${result.stats.domainCount} 个领域、${result.stats.labelCount} 个标签、${result.stats.pointCount} 个词条。隐私说明：${privacyText}`);
    // VTY-54：台账断档/未来台账的告警，退出码仍为 0（不阻塞其它修复的部署）。
    for (const warning of result.warnings) console.log(warning);
    for (const [file, refs] of result.unresolved) {
      console.warn(`points/${file} 的关联词暂未匹配到唯一词条 · ${refs.join("、")}`);
    }
  } catch (error) {
    console.error(error.stack ?? error.message);
    process.exitCode = 1;
  }
}
