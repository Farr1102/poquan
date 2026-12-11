import { display } from "./ledger.mjs";

export const origin = "https://poquan.vortoy.com";
const github = "https://github.com/Farr1102/poquan";
export const privacyText = "本站使用 Cloudflare Web Analytics 统计页面访问，不使用 Cookie，不追踪个人身份。";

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

// Cloudflare Web Analytics：构建期由 build.mjs 从 CWA_TOKEN 注入，缺失时构建失败。
// 全站各页共用同一 token 与同一段 beacon；只用 data-cf-beacon，不落 Cookie。
function analytics(cwaToken) {
  const payload = escapeHtml(JSON.stringify({ token: cwaToken }));
  return `<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='${payload}'></script>`;
}

function masthead() {
  return `<header class="mast">
  <div class="wrap mast-in">
    <a class="brand" href="/">破圈 <span lang="en">Poquan</span></a>
    <nav class="nav" aria-label="主导航">
      <a href="/daily/">今日热词</a>
      <a href="/#index">全部词条</a>
      <a href="${github}">GitHub</a>
    </nav>
  </div>
</header>`;
}

function footer() {
  return `<footer class="foot">
    <div class="wrap foot-in">
      <p>${privacyText}</p>
      <nav class="foot-links" aria-label="页脚">
        <a href="/daily/">今日热词</a>
        <a href="${github}">GitHub</a>
      </nav>
    </div>
  </footer>`;
}

function layout({ title, description, path, content, structuredData = [], search = false, share, siteOrigin = origin, cwaToken }) {
  const canonical = path ? `${siteOrigin}${path}` : null;
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(description)}">
    <meta name="theme-color" content="#10162B">
    ${canonical ? `<link rel="canonical" href="${canonical}">` : '<meta name="robots" content="noindex">'}
    ${share ? shareTags({ siteOrigin, path, ogTitle: share.ogTitle, ogDescription: share.ogDescription, ogType: share.ogType }) : ""}
    <link rel="stylesheet" href="/assets/styles.css">
    ${structuredData.map(jsonLd).join("\n    ")}
    ${search ? '<script type="module" src="/assets/filter.js"></script>' : ""}
    ${analytics(cwaToken)}
  </head>
  <body>
    ${masthead()}
    ${content}
    ${footer()}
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
      <span class="dot" aria-hidden="true"></span>
      <span class="term">${escapeHtml(point.term)}</span>
      <span class="what">${escapeHtml(point.what)}</span>
      <span class="dom">${escapeHtml(point.domain[0])}</span>
    </a>
  </li>`;
}

// 关系图节点全部来自真实词条：中心取被 related 引用最多的点，邻居取其 related 中能匹配到的真实词条。
// 三色语义：tech 青、cross 琥珀（唯一跨域点）、broad 珊瑚；全静态 SVG，无 animation、无 aria-hidden 复制轨道。
function relationMap(pointList) {
  const points = new Map(pointList.map((point) => [point.slug, point]));
  const list = [...points.values()];
  if (!list.length) return "";
  const counts = new Map(list.map((point) => [point.slug, 0]));
  for (const point of list) {
    for (const reference of point.related) {
      const match = points.get(reference) ?? [...points.values()].find((candidate) => candidate.term === reference);
      if (match) counts.set(match.slug, (counts.get(match.slug) ?? 0) + 1);
    }
  }
  const hub = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const hubPoint = points.get(hub);
  const neighbors = [];
  const seen = new Set([hub]);
  for (const reference of hubPoint.related) {
    const match = points.get(reference) ?? [...points.values()].find((candidate) => candidate.term === reference);
    if (!match || seen.has(match.slug)) continue;
    seen.add(match.slug);
    neighbors.push(match);
    if (neighbors.length >= 6) break;
  }
  if (!neighbors.length) return "";
  const hubDomain = hubPoint.domain[0];
  const crossIndex = neighbors.findIndex((point) => point.domain[0] !== hubDomain);
  const center = { x: 300, y: 250 };
  const radius = 165;
  const nodes = neighbors.map((point, index) => {
    const angle = (-Math.PI / 2) + (index * 2 * Math.PI / neighbors.length);
    const cross = index === crossIndex;
    return {
      point,
      x: Math.round(center.x + radius * Math.cos(angle)),
      y: Math.round(center.y + radius * Math.sin(angle)),
      cross,
      line: cross ? "cross" : (point.domain[0] === hubDomain ? "tech" : "broad"),
    };
  });
  const edges = nodes.map((node) => `<line x1="${center.x}" y1="${center.y}" x2="${node.x}" y2="${node.y}" class="edge${node.cross ? " cross-edge" : ""}"/>`).join("\n    ");
  const dots = nodes.map((node) => `<a href="${pointPath(node.point)}" class="node ${node.line}" aria-label="${escapeHtml(node.point.term)}">
      <circle cx="${node.x}" cy="${node.y}" r="${node.cross ? 8 : 5}"/>
      <text x="${node.x}" y="${node.y - 14}" text-anchor="middle" class="node-label${node.cross ? " strong" : ""}">${escapeHtml(node.point.term)}</text>
    </a>`).join("\n    ");
  const crossTerm = crossIndex >= 0 ? neighbors[crossIndex].term : null;
  const note = crossTerm
    ? `${hubPoint.term} 被 ${hubPoint.related.length} 个词条引用，是库里最密的一处。琥珀色那条边跨到「${escapeHtml(crossTerm)}」所在的领域，是真实的关联。`
    : `${hubPoint.term} 被 ${hubPoint.related.length} 个词条引用，是库里最密的一处。`;
  return `<div class="map">
      <svg class="star-map" viewBox="0 40 600 440" role="img" aria-label="关系图：${escapeHtml(hubPoint.term)} 与 ${neighbors.length} 个词条相连${crossTerm ? `，其中${escapeHtml(crossTerm)}是跨出去的那一步` : ""}">
        <circle cx="${center.x}" cy="${center.y}" r="196" class="boundary"/>
        <circle cx="${center.x}" cy="${center.y}" r="120" class="inner-ring"/>
    ${edges}
    <a href="${pointPath(hubPoint)}" class="node tech hub">
      <circle cx="${center.x}" cy="${center.y}" r="9"/>
      <text x="${center.x}" y="${center.y + 34}" text-anchor="middle" class="node-label strong">${escapeHtml(hubPoint.term)}</text>
    </a>
    ${dots}
      </svg>
      <p class="map-note">${note}</p>
    </div>`;
}

function staleNote(date) {
  // VTY-54：台账断档时的一句说明。文案写死（AC-02 字符串级判据）：必含「还没有更新」与最新台账日。
  return `<p class="notes" data-stale="true">今天还没有更新，先看最近一期 ${escapeHtml(date)}。</p>`;
}

function todaySection(words, date, stale = false) {
  const items = words.map((word) => {
    if (word.slug) {
      return `<li><a href="/points/${escapeHtml(word.slug)}/">${escapeHtml(word.term)}</a></li>`;
    }
    return `<li class="pending"><span class="pending-word">${escapeHtml(word.term)}</span>${word.collecting ? '<span class="collecting">在收</span>' : ""}</li>`;
  }).join("");
  return `<section class="today" aria-label="今日热词">
    <div class="wrap today-in">
      <p class="today-label">今日热词 <time datetime="${date}">${date}</time></p>
      <ul class="today-list" role="list">${items}</ul>
      <a class="today-all" href="/daily/">全部热词 →</a>
      ${stale ? staleNote(date) : ""}
    </div>
  </section>`;
}

export function homePage(points, { siteOrigin = origin, cwaToken, words = [], today = "", stats = {}, stale = false } = {}) {
  const description = "破圈是一座开源概念词条库：把重复出现的概念收成词条，沿关联词条从一个熟悉的词走进陌生的领域。";
  const pointCount = stats.pointCount ?? points.length;
  const domainCount = stats.domainCount ?? 0;
  const labelCount = stats.labelCount ?? 0;
  const filters = points.length ? `<form class="filters" role="search" aria-label="筛选词条" hidden>
    <label class="sr" for="query">搜索词条</label>
    <input id="query" type="search" placeholder="搜一个词，或一个答不上的问题">
    <label class="sr" for="domain">行业与领域</label>
    <select id="domain">
      <option value="">全部领域</option>
      ${[...new Set(points.flatMap((point) => point.domain))].sort((a, b) => a.localeCompare(b, "zh-Hans")).map((domain) => `<option value="${escapeHtml(domain)}">${escapeHtml(domain)}</option>`).join("\n      ")}
    </select>
    <output id="count" for="query domain" aria-live="polite">${pointCount} 个词条</output>
  </form>` : "";
  const collection = points.length
    ? `<p id="no-results" class="empty" hidden>没有找到匹配的词条。</p>
  <ul class="collection" role="list" aria-label="词条">${points.map(card).join("\n    ")}</ul>`
    : '<p class="empty">词条正在收集。<a href="https://github.com/Farr1102/poquan#贡献一个点">贡献第一个词条</a></p>';

  return layout({
    title: "破圈 Poquan · 从熟悉的词走进陌生的领域",
    description,
    path: "/",
    siteOrigin,
    cwaToken,
    share: { ogTitle: "破圈 Poquan · 概念词条库", ogDescription: description, ogType: "website" },
    search: points.length > 0,
    content: `<main>
      <section class="hero">
        <div class="wrap hero-in">
          <div class="hero-copy">
            <h1>从熟悉的词，<br>走进陌生的领域。</h1>
            <p class="lede">${domainCount} 个领域、${labelCount} 个标签、${pointCount} 个词条。搜一个你答不上来的词，看它连到哪儿。</p>
            ${filters}
          </div>
          ${relationMap(points)}
        </div>
      </section>
      ${todaySection(words, today, stale)}
      <section class="index" id="index">
        <div class="wrap">
          <div class="index-head">
            <h2>全部词条</h2>
            <p class="index-meta">按行业关键词找熟悉的词，沿关联链接走到陌生领域。</p>
          </div>
          ${collection}
        </div>
      </section>
    </main>`,
  });
}

export function dailyPage(days, { siteOrigin = origin, cwaToken, today = "", pointsByTerm = new Map(), stale = false } = {}) {
  const blocks = days.map((day) => {
    const rows = day.items.map((item) => {
      const state = display(item, pointsByTerm);
      if (!state.show) return "";
      if (state.slug) {
        return `<li><a href="/points/${escapeHtml(state.slug)}/">${escapeHtml(item.term)}</a> <span class="vtag">${escapeHtml(state.label)}</span><span class="why">${escapeHtml(item.reason)}</span><span class="src">${escapeHtml(item.sourceHost)}</span></li>`;
      }
      return `<li><span class="term">${escapeHtml(item.term)}</span> <span class="vtag">${escapeHtml(state.label)}</span><span class="why">${escapeHtml(item.reason)}</span><span class="src">${escapeHtml(item.sourceHost)}</span></li>`;
    }).filter(Boolean).join("");
    return `<section class="day" aria-labelledby="day-${day.date}">
      <h2 id="day-${day.date}"><time datetime="${day.date}">${day.date}</time></h2>
      <ul role="list">${rows}</ul>
    </section>`;
  }).join("\n");
  const description = "破圈每日热词：每天从公开榜单里挑出值得留下的概念，记下判定与理由，最近十四天可回看。";
  return layout({
    title: "今日热词 · 破圈 Poquan",
    description,
    path: "/daily/",
    siteOrigin,
    cwaToken,
    share: { ogTitle: "今日热词 · 破圈 Poquan", ogDescription: description, ogType: "website" },
    content: `<main class="wrap daily">
      <div class="daily-head">
        <h1>今日热词</h1>
        <p>每天从公开榜单里挑出值得留下的概念，记下判定与理由。最近十四天，按日期倒序。更新至 ${escapeHtml(today)}。</p>
        ${stale ? staleNote(today) : ""}
        <a class="back" href="/">← 全部词条</a>
      </div>
      ${blocks || '<p class="empty">最近十四天还没有台账。</p>'}
    </main>`,
  });
}

export function pointPage(point, related, { siteOrigin = origin, cwaToken } = {}) {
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
    cwaToken,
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

export function notFoundPage({ siteOrigin = origin, cwaToken } = {}) {
  return layout({
    title: "找不到词条 | 破圈 Poquan",
    description: "这个页面不存在。",
    siteOrigin,
    cwaToken,
    content: '<main class="wrap detail"><h1>找不到词条</h1><a class="back" href="/">← 查看全部词条</a></main>',
  });
}

// paths 元素可为字符串（无 lastmod）或 { path, lastmod }。首页与词条页 loc 逐字不变。
export function sitemap(paths, siteOrigin = origin) {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths
    .map((entry) => {
      const path = typeof entry === "string" ? entry : entry.path;
      const lastmod = typeof entry === "string" || !entry.lastmod ? "" : `<lastmod>${escapeHtml(entry.lastmod)}</lastmod>`;
      return `  <url><loc>${escapeHtml(siteOrigin + path)}</loc>${lastmod}</url>`;
    }).join("\n")}\n</urlset>\n`;
}
