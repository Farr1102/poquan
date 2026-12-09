import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import MarkdownIt from "markdown-it";
import { parseDocument } from "yaml";
import { homePage, notFoundPage, origin, pointPage, pointPath, sitemap } from "./pages.mjs";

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

  const slug = basename(name).replace(markdownExtension, "");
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

const normalize = (text) => text.normalize("NFKC").trim().toLowerCase();

function linkPoints(points) {
  const terms = new Map();
  const links = new Map();
  const unresolved = new Map();
  for (const point of points.values()) {
    const term = normalize(point.term);
    terms.set(term, terms.has(term) ? null : point);
    links.set(point.slug, new Set());
  }

  for (const point of points.values()) {
    const missing = [];
    for (const reference of point.related) {
      const key = normalize(reference);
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

export async function buildSite({ pointsDir, outDir, siteOrigin = origin }) {
  const points = await readPoints(pointsDir);
  const { links, unresolved } = linkPoints(points);
  const ordered = [...points.values()].sort((a, b) => a.term.localeCompare(b.term, "zh-Hans") || a.slug.localeCompare(b.slug));
  const urls = ["/", ...ordered.map(pointPath)];
  const pages = [
    ["index.html", homePage(ordered, siteOrigin)],
    ["404.html", notFoundPage()],
    ["sitemap.xml", sitemap(urls, siteOrigin)],
    ["robots.txt", `User-agent: *\nAllow: /\n\nSitemap: ${siteOrigin}/sitemap.xml\n`],
    ...ordered.map((point) => [join("points", point.slug, "index.html"), pointPage(point, [...links.get(point.slug)], siteOrigin)]),
  ];

  await writeBuild(outDir, pages);
  return { pointCount: ordered.length, sitemapCount: urls.length, unresolved };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = await buildSite({ pointsDir: join(siteDir, "..", "points"), outDir: join(siteDir, "dist") });
    console.log(`已生成 ${result.pointCount} 条词条。sitemap 共 ${result.sitemapCount} 个地址（含首页）。`);
    for (const [file, refs] of result.unresolved) {
      console.warn(`points/${file} 的关联词暂未匹配到唯一词条 · ${refs.join("、")}`);
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
