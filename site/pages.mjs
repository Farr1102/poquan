export const origin = "https://poquan.vortoy.com";
const github = "https://github.com/Farr1102/poquan";

const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHtml = (value) => value.replace(/[&<>"']/g, (character) => entities[character]);
export const pointPath = ({ slug }) => `/points/${slug}/`;

function jsonLd(data) {
  const json = JSON.stringify({ "@context": "https://schema.org", ...data }).replaceAll("<", "\\u003c");
  return `<script type="application/ld+json">${json}</script>`;
}

const shareImage = "/assets/share.png";
const shareSiteName = "破圈 Poquan";
const shareLocale = "zh_CN";
const shareImageAlt = "破圈 Poquan 概念词条库";
const shareImageWidth = 1200;
const shareImageHeight = 630;

// og:url 与 canonical 共用同一个由 origin + path 生成的 url，禁止另写一份字符串。
// siteOrigin 允许构建期注入测试 origin（build.test.mjs 负例），默认沿用模块常量 origin。
function shareTags({ siteOrigin, path, ogTitle, ogDescription, ogType }) {
  const url = `${siteOrigin}${path}`;
  const image = `${siteOrigin}${shareImage}`;
  return `<meta property="og:title" content="${escapeHtml(ogTitle)}">
    <meta property="og:description" content="${escapeHtml(ogDescription)}">
    <meta property="og:url" content="${escapeHtml(url)}">
    <meta property="og:site_name" content="${escapeHtml(shareSiteName)}">
    <meta property="og:type" content="${ogType}">
    <meta property="og:locale" content="${shareLocale}">
    <meta property="og:image" content="${escapeHtml(image)}">
    <meta property="og:image:width" content="${shareImageWidth}">
    <meta property="og:image:height" content="${shareImageHeight}">
    <meta property="og:image:alt" content="${escapeHtml(shareImageAlt)}">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${escapeHtml(ogTitle)}">
    <meta name="twitter:description" content="${escapeHtml(ogDescription)}">
    <meta name="twitter:image" content="${escapeHtml(image)}">`;
}

function layout({ title, description, path, content, structuredData = [], search = false, share, siteOrigin = origin }) {
  const canonical = path ? `${siteOrigin}${path}` : null;
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(description)}">
    ${canonical ? `<link rel="canonical" href="${canonical}">` : '<meta name="robots" content="noindex">'}
    ${share ? shareTags({ siteOrigin, path, ogTitle: share.ogTitle, ogDescription: share.ogDescription, ogType: share.ogType }) : ""}
    <link rel="stylesheet" href="/assets/styles.css">
    ${structuredData.map(jsonLd).join("\n    ")}
    ${search ? '<script type="module" src="/assets/filter.js"></script>' : ""}
  </head>
  <body>
    <header class="masthead">
      <div class="wrap masthead-inner">
        <a class="wordmark" href="/">破圈 <span lang="en">Poquan</span></a>
        <a class="github-link" href="${github}">GitHub</a>
      </div>
    </header>
    ${content}
  </body>
</html>
`;
}

function domainList(domains) {
  return `<ul class="domains" role="list" aria-label="所属领域">
    ${domains.map((domain) => `<li>${escapeHtml(domain)}</li>`).join("")}
  </ul>`;
}

function card(point) {
  const keywords = [point.term, point.slug, point.what, point.entry, ...point.domain].join(" ");
  return `<li class="card" data-keywords="${escapeHtml(keywords)}" data-domains="${escapeHtml(JSON.stringify(point.domain))}">
    <a href="${pointPath(point)}">
      <h2>${escapeHtml(point.term)}</h2>
      <p>${escapeHtml(point.what)}</p>
      ${domainList(point.domain)}
    </a>
  </li>`;
}

export function homePage(points, siteOrigin = origin) {
  const description = "破圈是一座开源词条库。按行业关键词找到熟悉的词，沿关联词条去发现新的领域。";
  const domains = [...new Set(points.flatMap((point) => point.domain))].sort((a, b) => a.localeCompare(b, "zh-Hans"));
  const filters = points.length ? `<section class="filters" aria-label="筛选词条" hidden>
    <label for="query">搜索词条
      <input id="query" type="search" placeholder="词名、问题或行业关键词">
    </label>
    <label for="domain">行业与领域
      <select id="domain">
        <option value="">全部领域</option>
        ${domains.map((domain) => `<option value="${escapeHtml(domain)}">${escapeHtml(domain)}</option>`).join("\n        ")}
      </select>
    </label>
    <output id="count" for="query domain" aria-live="polite">${points.length} 个词条</output>
  </section>
  <p id="no-results" class="empty" hidden>没有找到匹配的词条。</p>
  <ul class="collection" role="list" aria-label="词条">${points.map(card).join("\n    ")}</ul>`
    : '<p class="empty">词条正在收集。<a href="https://github.com/Farr1102/poquan#贡献一个点">贡献第一个词条</a></p>';

  return layout({
    title: "破圈 Poquan",
    description,
    path: "/",
    siteOrigin,
    share: { ogTitle: "破圈 Poquan · 概念词条库", ogDescription: description, ogType: "website" },
    search: points.length > 0,
    content: `<main class="wrap library">
      <section class="intro">
        <h1>从熟悉的词，<br>走进陌生的领域。</h1>
        <p>${description}</p>
      </section>
      ${filters}
    </main>`,
  });
}

export function pointPage(point, related, siteOrigin = origin) {
  const path = pointPath(point);
  const url = siteOrigin + path;
  const { term, what, domain, why, entry, body } = point;
  const relatedContent = related.length ? `<section class="related" aria-labelledby="related-heading">
    <h2 id="related-heading">相关词条</h2>
    <ul role="list">
      ${related.map((item) => `<li><a href="${pointPath(item)}">${escapeHtml(item.term)}</a></li>`).join("\n      ")}
    </ul>
  </section>` : "";

  return layout({
    title: `${term} | 破圈 Poquan`,
    description: what,
    path,
    siteOrigin,
    // og:title 独立拼装，用中点『·』，不复用用竖线的 <title>。
    share: { ogTitle: `${term} · 破圈 Poquan`, ogDescription: what, ogType: "article" },
    structuredData: [
      { "@type": "DefinedTerm", "@id": `${url}#term`, url, name: term, description: what, inDefinedTermSet: `${siteOrigin}/` },
      { "@type": "FAQPage", "@id": `${url}#faq`, url, mainEntity: [{
        "@type": "Question", name: entry, acceptedAnswer: { "@type": "Answer", text: `${what}\n${why}` },
      }] },
    ],
    content: `<main class="wrap detail">
      <a class="back" href="/">← 全部词条</a>
      <article>
        <h1>${escapeHtml(term)}</h1>
        ${domainList(domain)}
        <section class="answer" aria-labelledby="entry">
          <h2 id="entry">${escapeHtml(entry)}</h2>
          <p class="definition">${escapeHtml(what)}</p>
          <p>${escapeHtml(why)}</p>
        </section>
        ${body.trim() ? `<div class="notes">${body}</div>` : ""}
      </article>
      ${relatedContent}
    </main>`,
  });
}

export function notFoundPage() {
  return layout({
    title: "找不到词条 | 破圈 Poquan",
    description: "这个页面不存在。",
    content: '<main class="wrap detail"><h1>找不到词条</h1><a class="back" href="/">← 查看全部词条</a></main>',
  });
}

export function sitemap(paths, siteOrigin = origin) {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths
    .map((path) => `  <url><loc>${escapeHtml(siteOrigin + path)}</loc></url>`).join("\n")}\n</urlset>\n`;
}
