import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, "dist");
const POSTS_DIR = path.join(__dirname, "content", "posts");
const ASSETS_DIR = path.join(__dirname, "assets");
const config = JSON.parse(
  fs.readFileSync(path.join(__dirname, "site.config.json"), "utf8")
);

const SITE_URL = config.siteUrl.replace(/\/+$/, "");

function escapeHtml(str = "") {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function slugifyHeading(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

function parseFrontmatter(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!match) return { meta: {}, body: raw };
  const yamlBlock = match[1];
  const body = match[2];
  const meta = {};
  const lines = yamlBlock.split(/\r?\n/);

  let currentArrayKey = null;
  let currentFaq = null;

  for (const line of lines) {
    if (!line.trim()) continue;

    if (currentArrayKey === "faq") {
      const qMatch = line.match(/^\s*-\s+q:\s*(.+)$/);
      if (qMatch) {
        currentFaq = { q: stripQuotes(qMatch[1]), a: "" };
        meta.faq.push(currentFaq);
        continue;
      }
      const aMatch = line.match(/^\s+a:\s*(.+)$/);
      if (aMatch && currentFaq) {
        currentFaq.a = stripQuotes(aMatch[1]);
        continue;
      }
    }

    const keyMatch = line.match(/^([a-zA-Z0-9_]+):\s*(.*)$/);
    if (keyMatch) {
      const key = keyMatch[1];
      const val = keyMatch[2].trim();
      if (key === "faq" && val === "") {
        meta.faq = [];
        currentArrayKey = "faq";
      } else {
        currentArrayKey = null;
        meta[key] = stripQuotes(val);
      }
    }
  }

  return { meta, body };
}

function stripQuotes(str) {
  const s = str.trim();
  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith("'") && s.endsWith("'"))
  ) {
    return s.slice(1, -1);
  }
  return s;
}

function renderInline(text) {
  let html = escapeHtml(text);
  html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  html = html.replace(
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]+)\)/g,
    (_, label, url) => {
      const external = url.startsWith("http")
        ? ' target="_blank" rel="noopener noreferrer"'
        : "";
      return `<a href="${url}"${external}>${label}</a>`;
    }
  );
  return html;
}

function renderMarkdown(md) {
  const lines = md.split(/\r?\n/);
  const out = [];
  const toc = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block
    if (line.trim().startsWith("```")) {
      const codeLines = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      i++;
      out.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
      continue;
    }

    // Headings
    const hMatch = line.match(/^(#{2,3})\s+(.+)$/);
    if (hMatch) {
      const level = hMatch[1].length;
      const text = hMatch[2].trim();
      const id = slugifyHeading(text);
      if (level === 2) {
        toc.push({ id, text });
      }
      out.push(`<h${level} id="${id}">${renderInline(text)}</h${level}>`);
      i++;
      continue;
    }

    // Table
    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])
    ) {
      const parseRow = (row) =>
        row
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((c) => c.trim());

      const headers = parseRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) {
        rows.push(parseRow(lines[i]));
        i++;
      }
      const thead = `<thead><tr>${headers
        .map((h) => `<th>${renderInline(h)}</th>`)
        .join("")}</tr></thead>`;
      const tbody = `<tbody>${rows
        .map(
          (r) =>
            `<tr>${r.map((c) => `<td>${renderInline(c)}</td>`).join("")}</tr>`
        )
        .join("")}</tbody>`;
      out.push(`<div class="table-wrap"><table>${thead}${tbody}</table></div>`);
      continue;
    }

    // Blockquote
    if (line.trim().startsWith(">")) {
      const quoteLines = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      out.push(`<blockquote>${renderInline(quoteLines.join(" "))}</blockquote>`);
      continue;
    }

    // Unordered list
    if (/^\s*[-*]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, ""));
        i++;
      }
      out.push(
        `<ul>${items.map((item) => `<li>${renderInline(item)}</li>`).join("")}</ul>`
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ""));
        i++;
      }
      out.push(
        `<ol>${items.map((item) => `<li>${renderInline(item)}</li>`).join("")}</ol>`
      );
      continue;
    }

    // Standalone image block: ![caption](/assets/...)
    const imgMatch = line.trim().match(/^!\[([^\]]*)\]\((https?:\/\/[^\s)]+|\/[^\s)]+)\)$/);
    if (imgMatch) {
      const alt = escapeHtml(imgMatch[1].trim());
      const src = escapeHtml(imgMatch[2].trim());
      const caption = alt ? `<figcaption>${alt}</figcaption>` : "";
      out.push(
        `<figure class="prose-figure"><img src="${src}" alt="${alt}" loading="lazy" decoding="async" />${caption}</figure>`
      );
      i++;
      continue;
    }

    // Paragraph
    const paraLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith("#") &&
      !lines[i].trim().startsWith(">") &&
      !lines[i].trim().startsWith("```") &&
      !/^!\[([^\]]*)\]\((https?:\/\/[^\s)]+|\/[^\s)]+)\)$/.test(lines[i].trim()) &&
      !/^\s*[-*]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i])
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    out.push(`<p>${renderInline(paraLines.join(" "))}</p>`);
  }

  return { html: out.join("\n"), toc };
}

function gaSnippet() {
  if (!config.gaMeasurementId) return "";
  const id = escapeHtml(config.gaMeasurementId);
  return `
  <script async src="https://www.googletagmanager.com/gtag/js?id=${id}"></script>
  <script>
    window.dataLayer = window.dataLayer || [];
    function gtag(){dataLayer.push(arguments);}
    gtag('js', new Date());
    gtag('config', '${id}');
  </script>`;
}

function estimateReadMinutes(text) {
  const words = String(text || "")
    .replace(/[`#>*_\-\[\]()]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.max(1, Math.round(words / 220));
}

function getInitials(name = "") {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() || "")
      .join("") || "AL"
  );
}

function formatDate(iso = "") {
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(iso);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const idx = Number(m[2]) - 1;
  return `${months[idx] || m[2]} ${Number(m[3])}, ${m[1]}`;
}

function renderLayout({
  title,
  description,
  canonicalPath,
  schemaList = [],
  content,
  reading = false,
  showProgress = false,
}) {
  const fullTitle =
    canonicalPath === "/" ? `${config.siteName} — ${title}` : `${title} | ${config.siteName}`;
  const canonicalUrl = `${SITE_URL}${canonicalPath}`;
  const schemaHtml = schemaList
    .map(
      (obj) =>
        `<script type="application/ld+json">${JSON.stringify(obj)}</script>`
    )
    .join("\n  ");

  const navCurrent = (href) => {
    if (href === "/articles/") {
      return canonicalPath === "/articles/" || canonicalPath.startsWith("/posts/")
        ? ' aria-current="page"'
        : "";
    }
    return canonicalPath.startsWith(href) ? ' aria-current="page"' : "";
  };

  return `<!doctype html>
<html lang="${escapeHtml(config.language)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(fullTitle)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}">
  <meta property="og:type" content="${canonicalPath.startsWith("/posts/") ? "article" : "website"}">
  <meta property="og:title" content="${escapeHtml(fullTitle)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}">
  <meta name="twitter:card" content="summary">
  <link rel="icon" type="image/svg+xml" href="/assets/favicon.svg">
  <script>
    (function(){try{var t=localStorage.getItem('theme');if(!t){t=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}document.documentElement.setAttribute('data-theme',t);}catch(e){}})();
  </script>
  <link rel="stylesheet" href="/assets/styles.css">
  ${schemaHtml}${gaSnippet()}
</head>
<body>
  ${showProgress ? '<div class="reading-progress" id="readingProgress" aria-hidden="true"></div>' : ""}
  <header class="site-header">
    <div class="container header-inner">
      <a class="brand" href="/">
        <span class="brand-mark" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 9h8M8 13h5M8 17h3"/><circle cx="16.5" cy="16.5" r="1.5" fill="var(--accent)" stroke="none"/></svg>
        </span>
        <span>${escapeHtml(config.siteName)}</span>
      </a>
      <div class="header-right">
        <nav class="site-nav" aria-label="Main navigation">
          <a href="/articles/"${navCurrent("/articles/")}>Articles</a>
          <a href="/tools/"${navCurrent("/tools/")}>Tools</a>
          <a href="/about/"${navCurrent("/about/")}>About</a>
        </nav>
        <button class="theme-toggle" id="themeToggle" type="button" aria-label="Toggle color theme" title="Toggle light/dark mode">
          <svg class="icon-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>
          <svg class="icon-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line></svg>
        </button>
      </div>
    </div>
  </header>
  <main class="container${reading ? " container--reading" : ""}">
    ${content}
  </main>
  <footer class="site-footer">
    <div class="container footer-inner">
      <div>&copy; ${new Date().getFullYear()} ${escapeHtml(config.siteName)}. First-hand AI workflow audits &amp; open tools.</div>
      <div class="footer-links">
        <a href="/articles/">Articles</a>
        <a href="/tools/">Tools</a>
        <a href="/about/">About</a>
        <a href="/privacy/">Privacy</a>
        <a href="/sitemap.xml">Sitemap</a>
        <a href="/llms.txt">llms.txt</a>
      </div>
    </div>
  </footer>
  <button class="back-to-top" id="backToTop" type="button" aria-label="Back to top" title="Back to top">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 15l-6-6-6 6"/></svg>
  </button>
  <script src="/assets/app.js" defer></script>
</body>
</html>`;
}

function writeFileSafe(targetPath, content) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, content, "utf8");
}

function loadPosts() {
  if (!fs.existsSync(POSTS_DIR)) return [];
  const files = fs
    .readdirSync(POSTS_DIR)
    .filter((f) => f.endsWith(".md"))
    .sort();

  const posts = files.map((file) => {
    const slug = file.replace(/\.md$/, "");
    const raw = fs.readFileSync(path.join(POSTS_DIR, file), "utf8");
    const { meta, body } = parseFrontmatter(raw);
    const { html, toc } = renderMarkdown(body);
    return {
      slug,
      urlPath: `/posts/${slug}/`,
      title: meta.title || slug,
      description: meta.description || "",
      date: meta.date || new Date().toISOString().slice(0, 10),
      updated: meta.updated || meta.date || new Date().toISOString().slice(0, 10),
      category: meta.category || "AI Guides",
      tldr: meta.tldr || "",
      faq: Array.isArray(meta.faq) ? meta.faq : [],
      readMinutes: estimateReadMinutes(body),
      html,
      toc,
    };
  });

  posts.sort((a, b) => (a.date < b.date ? 1 : -1));
  return posts;
}

function build() {
  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(DIST_DIR, { recursive: true });

  // Copy assets
  if (fs.existsSync(ASSETS_DIR)) {
    fs.cpSync(ASSETS_DIR, path.join(DIST_DIR, "assets"), { recursive: true });
  }

  const posts = loadPosts();
  const today = new Date().toISOString().slice(0, 10);
  const sitemapUrls = [];

  // 1. Homepage (Curated front page: Hero + Lead Audit + Recent Rows + Utility Spotlight — zero duplication)
  const categories = Array.from(new Set(posts.map((p) => p.category)));
  const latestUpdate = posts[0]?.updated || today;
  const leadPost = posts[0];
  const recentPosts = posts.slice(1, 7);
  const HOME_RECENT_CAP = 7; // 1 lead + 6 recent rows

  function renderEditorialRow(p, includeSearchData = false) {
    const searchAttr = includeSearchData
      ? ` data-search="${escapeHtml(`${p.title} ${p.description} ${p.category}`)}"`
      : "";
    return `
      <article class="editorial-row" data-category="${escapeHtml(p.category)}"${searchAttr}>
        <div class="row-meta">
          <time class="row-date" datetime="${escapeHtml(p.updated)}">${escapeHtml(formatDate(p.updated))}</time>
          <span class="tag">${escapeHtml(p.category)}</span>
          <span class="row-readtime mono">${p.readMinutes} min read</span>
        </div>
        <div class="row-main">
          <h3 class="row-title"><a href="${p.urlPath}">${escapeHtml(p.title)}</a></h3>
          <p class="row-desc">${escapeHtml(p.description)}</p>
        </div>
        <span class="row-arrow" aria-hidden="true">→</span>
      </article>`;
  }

  const leadSectionHtml = leadPost
    ? `
      <article class="lead-story">
        <div class="lead-copy">
          <div class="meta-line">
            <span class="tag accent">Latest Audit</span>
            <time datetime="${escapeHtml(leadPost.updated)}">${escapeHtml(formatDate(leadPost.updated))}</time>
            <span class="meta-sep" aria-hidden="true">·</span>
            <span class="mono">${leadPost.readMinutes} min read</span>
          </div>
          <h3 class="lead-title"><a href="${leadPost.urlPath}">${escapeHtml(leadPost.title)}</a></h3>
          <p class="lead-desc">${escapeHtml(leadPost.description)}</p>
          <span class="lead-cta" aria-hidden="true">Read full audit →</span>
        </div>
        <div class="lead-visual" aria-hidden="true">
          <img class="lead-visual-art" src="/assets/images/theme/lead-prism.webp" alt="" width="1152" height="864" loading="lazy" decoding="async">
          <div class="lead-visual-top mono">
            <span>NOTE ${String(posts.length).padStart(2, "0")}</span>
            <span class="lead-visual-badge">${escapeHtml(leadPost.category)}</span>
          </div>
          <div class="lead-visual-card">
            <div class="lead-visual-label">Key Takeaway</div>
            <div class="lead-visual-quote">${escapeHtml(leadPost.tldr || leadPost.description)}</div>
          </div>
        </div>
      </article>`
    : "";

  const recentListHtml =
    recentPosts.length > 0
      ? `<div class="editorial-list">${recentPosts.map((p) => renderEditorialRow(p, false)).join("")}</div>`
      : "";

  const archiveOverflowHtml =
    posts.length > HOME_RECENT_CAP
      ? `<div class="archive-cta-bar"><a class="pill-subtle" href="/articles/">Browse all ${posts.length} field notes →</a></div>`
      : "";

  const homeContent = `
    <section class="hero-stage" id="heroStage">
      <img class="hero-art" id="heroArtImg" src="/assets/images/theme/hero-glass.webp" alt="" width="1344" height="756" decoding="async" fetchpriority="high" aria-hidden="true">
      <canvas class="hero-canvas" id="heroArtCanvas" aria-hidden="true"></canvas>
      <div class="hero-veil" aria-hidden="true"></div>
      <div class="hero-inner">
        <div class="hero-eyebrow">
          <span class="hero-eyebrow-dot" aria-hidden="true"></span>
          <span>Independent AI Research · Updated ${escapeHtml(formatDate(latestUpdate))}</span>
        </div>
        <h1 class="hero-h1">Field notes on <span class="hero-grad">real AI workflows.</span></h1>
        <p class="hero-lead">First-hand agent quota audits, token-cost measurements, and workflow guardrails — documented directly from live session logs, never marketing claims.</p>
        <div class="hero-actions">
          <a class="pill-primary" href="${leadPost ? leadPost.urlPath : "/articles/"}">Read latest audit →</a>
          <a class="pill-glass" href="/tools/token-cost-calculator/">Token Cost Calculator</a>
        </div>
      </div>
    </section>

    <section aria-labelledby="latest-heading">
      <div class="section-bar">
        <h2 id="latest-heading">Latest Field Notes</h2>
        <a class="section-more" href="/articles/">All articles (${posts.length}) →</a>
      </div>
      ${leadSectionHtml}
      ${recentListHtml}
      ${archiveOverflowHtml}
    </section>

    <section class="utility-spotlight" aria-labelledby="tool-spotlight-heading">
      <img class="utility-art" src="/assets/images/theme/utility-ribbon.webp" alt="" width="1344" height="756" loading="lazy" decoding="async" aria-hidden="true">
      <div class="utility-veil" aria-hidden="true"></div>
      <div class="utility-copy">
        <div class="utility-kicker">Free Local Utility</div>
        <h2 id="tool-spotlight-heading">LLM Token &amp; API Cost Calculator</h2>
        <p>Estimate English &amp; CJK prompt token counts, switch real pricing presets across GPT-4o mini, Gemini 2.5 Flash, Claude Sonnet, and DeepSeek V3, and inspect input vs. output spend.</p>
        <div class="utility-actions">
          <a class="pill-primary" href="/tools/token-cost-calculator/">Open Calculator →</a>
          <span class="utility-note">100% browser-only · zero uploads</span>
        </div>
      </div>
    </section>
  `;

  writeFileSafe(
    path.join(DIST_DIR, "index.html"),
    renderLayout({
      title: config.tagline,
      description: config.description,
      canonicalPath: "/",
      schemaList: [
        {
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: config.siteName,
          url: `${SITE_URL}/`,
          description: config.description,
        },
      ],
      content: homeContent,
    })
  );
  sitemapUrls.push({ loc: `${SITE_URL}/`, lastmod: today });

  // 1b. Dedicated Scalable Articles Archive Page (/articles/)
  const archiveFilterHtml =
    categories.length > 1
      ? `<div class="seg-tabs" role="group" aria-label="Filter articles by category">
          <button type="button" class="seg-tab is-active" data-filter="all" aria-pressed="true">All (${posts.length})</button>
          ${categories
            .map((cat) => {
              const count = posts.filter((p) => p.category === cat).length;
              return `<button type="button" class="seg-tab" data-filter="${escapeHtml(cat)}" aria-pressed="false">${escapeHtml(cat)} (${count})</button>`;
            })
            .join("")}
        </div>`
      : `<div class="seg-tabs" role="group" aria-label="Article categories">
          <button type="button" class="seg-tab is-active" data-filter="all" aria-pressed="true">All (${posts.length})</button>
        </div>`;

  const articlesArchiveContent = `
    <header class="page-header">
      <h1>All Field Notes</h1>
      <p>Every hands-on AI workflow audit, quota benchmark, and comparison note — searchable by topic and filterable by category.</p>
    </header>
    <div class="archive-controls">
      <div class="search-box">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input class="search-input" id="archiveSearch" type="search" placeholder="Search notes by keyword or tool…" aria-label="Search field notes">
      </div>
      ${archiveFilterHtml}
    </div>
    <div class="archive-status mono" id="archiveStatus">Showing ${posts.length} of ${posts.length} field notes</div>
    <div class="editorial-list" id="archiveList">
      ${posts.map((p) => renderEditorialRow(p, true)).join("")}
    </div>
    <div class="archive-empty" id="archiveEmpty" hidden>No field notes match that filter. Try clearing your search query.</div>
    <div class="archive-cta-bar">
      <button type="button" class="pill-subtle" id="archiveLoadMore" hidden>Show more notes</button>
    </div>
  `;

  writeFileSafe(
    path.join(DIST_DIR, "articles", "index.html"),
    renderLayout({
      title: "All Field Notes",
      description: `Complete archive of first-hand AI workflow audits, quota measurements, and engineering notes from ${config.siteName}.`,
      canonicalPath: "/articles/",
      schemaList: [
        {
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: `All Field Notes — ${config.siteName}`,
          url: `${SITE_URL}/articles/`,
          description: `Complete archive of hands-on AI workflow audits and notes from ${config.siteName}.`,
        },
      ],
      content: articlesArchiveContent,
    })
  );
  sitemapUrls.push({ loc: `${SITE_URL}/articles/`, lastmod: latestUpdate });

  // 2. Article pages
  for (const post of posts) {
    const tocHtml =
      post.toc.length > 0
        ? `<nav class="toc" aria-label="Table of contents">
            <div class="toc-title">On this page</div>
            <ul>${post.toc
              .map((item) => `<li><a href="#${item.id}">${escapeHtml(item.text)}</a></li>`)
              .join("")}</ul>
          </nav>`
        : "";

    const tldrHtml = post.tldr
      ? `<div class="tldr-box"><strong>Key Takeaway (TL;DR)</strong>${renderInline(post.tldr)}</div>`
      : "";

    const faqHtml =
      post.faq.length > 0
        ? `<section class="faq-section" id="faq">
            <h2>Frequently Asked Questions</h2>
            ${post.faq
              .map(
                (item, idx) => `<details class="faq-item"${idx === 0 ? " open" : ""}>
                  <summary>${escapeHtml(item.q)}</summary>
                  <div class="faq-answer"><p>${renderInline(item.a)}</p></div>
                </details>`
              )
              .join("")}
          </section>`
        : "";

    const articleSchema = {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: post.title,
      description: post.description,
      datePublished: post.date,
      dateModified: post.updated,
      author: {
        "@type": "Person",
        name: config.author.name,
      },
      publisher: {
        "@type": "Organization",
        name: config.siteName,
      },
      mainEntityOfPage: `${SITE_URL}${post.urlPath}`,
    };

    const breadcrumbSchema = {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_URL}/` },
        { "@type": "ListItem", position: 2, name: "Articles", item: `${SITE_URL}/articles/` },
        {
          "@type": "ListItem",
          position: 3,
          name: post.title,
          item: `${SITE_URL}${post.urlPath}`,
        },
      ],
    };

    const schemaList = [articleSchema, breadcrumbSchema];
    if (post.faq.length > 0) {
      schemaList.push({
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: post.faq.map((item) => ({
          "@type": "Question",
          name: item.q,
          acceptedAnswer: {
            "@type": "Answer",
            text: item.a,
          },
        })),
      });
    }

    const hasToc = post.toc.length > 0;
    const articleBody = `
      <div class="breadcrumb"><a href="/">Home</a> <span aria-hidden="true">/</span> <a href="/articles/">Articles</a> <span aria-hidden="true">/</span> <span>${escapeHtml(post.category)}</span></div>
      <article>
        <header class="article-header">
          <h1>${escapeHtml(post.title)}</h1>
          <div class="article-meta">
            <span>By <strong>${escapeHtml(config.author.name)}</strong></span>
            <span class="meta-sep" aria-hidden="true">·</span>
            <time datetime="${escapeHtml(post.updated)}">Updated ${escapeHtml(formatDate(post.updated))}</time>
            <span class="meta-sep" aria-hidden="true">·</span>
            <span class="mono">${post.readMinutes} min read</span>
          </div>
        </header>
        ${tldrHtml}
        <div class="prose">
          ${post.html}
        </div>
        ${faqHtml}
        <aside class="author-box">
          <div class="author-avatar" aria-hidden="true">${escapeHtml(getInitials(config.author.name))}</div>
          <div>
            <strong>About ${escapeHtml(config.author.name)}</strong>
            <p>${escapeHtml(config.author.bio)}</p>
          </div>
        </aside>
        <div class="article-back">
          <a class="section-more" href="/articles/">← Back to all field notes</a>
        </div>
      </article>
    `;

    const articleContent = hasToc
      ? `<div class="article-layout">
          <div class="article-main">${articleBody}</div>
          <aside class="article-aside">${tocHtml}</aside>
        </div>`
      : articleBody;

    writeFileSafe(
      path.join(DIST_DIR, "posts", post.slug, "index.html"),
      renderLayout({
        title: post.title,
        description: post.description,
        canonicalPath: post.urlPath,
        schemaList,
        content: articleContent,
        reading: !hasToc,
        showProgress: true,
      })
    );
    sitemapUrls.push({ loc: `${SITE_URL}${post.urlPath}`, lastmod: post.updated });
  }

  // 3. Tools index page
  const toolsIndexContent = `
    <header class="page-header">
      <h1>Free AI Micro-Tools</h1>
      <p>Fast, browser-only utilities built directly from bottlenecks uncovered during our AI workflow audits — zero sign-up and zero server uploads.</p>
    </header>
    <section class="tools-grid">
      <article class="tool-card">
        <div class="meta-line" style="margin-bottom:0">
          <span class="tag ok">100% Local</span>
          <span class="mono">Updated ${escapeHtml(formatDate(today))}</span>
        </div>
        <h2><a href="/tools/token-cost-calculator/">LLM Token &amp; API Cost Calculator</a></h2>
        <p>Paste any English or CJK prompt to estimate token counts, switch real pricing presets (GPT-4o mini, Gemini 2.5 Flash, Claude Sonnet, DeepSeek V3), and inspect input vs. output monthly API spend.</p>
        <span class="tool-card-foot" aria-hidden="true">Open calculator →</span>
      </article>
    </section>
  `;
  writeFileSafe(
    path.join(DIST_DIR, "tools", "index.html"),
    renderLayout({
      title: "Free AI Micro-Tools",
      description: "Lightweight, free browser-based utilities for AI builders and writers.",
      canonicalPath: "/tools/",
      content: toolsIndexContent,
    })
  );
  sitemapUrls.push({ loc: `${SITE_URL}/tools/`, lastmod: today });

  // 4. Interactive Mini-Tool page (Tool-based SEO example)
  const toolPageContent = `
    <div class="breadcrumb"><a href="/">Home</a> <span aria-hidden="true">/</span> <a href="/tools/">Tools</a> <span aria-hidden="true">/</span> <span>Token &amp; Cost Calculator</span></div>
    <article>
      <header class="article-header">
        <h1>LLM Token &amp; API Cost Calculator</h1>
        <div class="article-meta">
          <span class="tag ok">Runs 100% locally</span>
          <span class="meta-sep" aria-hidden="true">·</span>
          <span>Your text never leaves your device</span>
          <span class="meta-sep" aria-hidden="true">·</span>
          <time datetime="${today}">Updated ${escapeHtml(formatDate(today))}</time>
        </div>
      </header>
      <div class="tldr-box">
        <strong>How it works</strong>
        Paste your prompt below to estimate English and CJK token counts and calculate per-request and monthly API costs instantly.
      </div>
      <div class="tool-workspace">
        <img class="tool-workspace-art" src="/assets/images/theme/lead-prism.webp" alt="" width="1152" height="864" loading="lazy" decoding="async" aria-hidden="true">
        <section class="tool-panel">
          <div class="tool-toolbar">
            <div class="seg-tabs preset-group" role="group" aria-label="Model pricing presets">
              <button type="button" class="seg-tab preset-btn is-active" data-in="0.15" data-out="0.60">GPT-4o mini</button>
              <button type="button" class="seg-tab preset-btn" data-in="0.30" data-out="2.50">Gemini 2.5 Flash</button>
              <button type="button" class="seg-tab preset-btn" data-in="3.00" data-out="15.00">Claude Sonnet</button>
              <button type="button" class="seg-tab preset-btn" data-in="0.27" data-out="1.10">DeepSeek V3</button>
            </div>
            <div class="tool-actions">
              <button type="button" class="tool-action-btn" id="loadSampleBtn">Load sample</button>
              <button type="button" class="tool-action-btn" id="clearPromptBtn">Clear</button>
            </div>
          </div>
          <div class="tool-field">
            <label for="promptInput"><span>Paste your prompt or sample text</span><span class="mono" id="wordCount">0 words</span></label>
            <textarea id="promptInput" rows="6" placeholder="Paste any prompt, system instruction, or article draft here..."></textarea>
          </div>
          <div class="tool-grid">
            <div class="tool-field">
              <label for="inputPrice">Input price ($ / 1M tokens)</label>
              <input id="inputPrice" type="number" step="0.01" min="0" value="0.15">
            </div>
            <div class="tool-field">
              <label for="outputPrice">Output price ($ / 1M tokens)</label>
              <input id="outputPrice" type="number" step="0.01" min="0" value="0.60">
            </div>
            <div class="tool-field">
              <label for="outputTokens"><span>Expected output tokens</span><span class="mono" id="outTokensBadge">600</span></label>
              <input id="outputTokens" type="number" step="50" min="0" value="600">
              <input id="outputTokensRange" type="range" min="0" max="8000" step="50" value="600" aria-label="Expected output tokens slider">
            </div>
            <div class="tool-field">
              <label for="monthlyCalls"><span>Requests per month</span><span class="mono" id="callsBadge">1,000</span></label>
              <input id="monthlyCalls" type="number" step="100" min="1" value="1000">
              <input id="monthlyCallsRange" type="range" min="100" max="50000" step="100" value="1000" aria-label="Requests per month slider">
            </div>
          </div>
          <div class="tool-stats">
            <div class="stat-card">
              <div class="stat-label">Characters</div>
              <div class="stat-value mono" id="charCount">0</div>
            </div>
            <div class="stat-card">
              <div class="stat-label">Estimated Input Tokens</div>
              <div class="stat-value mono" id="tokenCount">0</div>
            </div>
            <div class="stat-card">
              <div class="stat-label">Cost per Request</div>
              <div class="stat-value mono" id="reqCost">$0.0000</div>
            </div>
            <div class="stat-card stat-card--accent">
              <div class="stat-label">Estimated Monthly Cost</div>
              <div class="stat-value mono" id="monthlyCost">$0.00</div>
            </div>
          </div>
          <div class="cost-breakdown">
            <div class="cost-breakdown-head">
              <strong>Input vs. Output Cost Split</strong>
              <span class="mono" id="splitSummary">Input 0% · Output 100%</span>
            </div>
            <div class="cost-bar-track" aria-hidden="true">
              <div class="cost-bar-in" id="inBar" style="width: 0%"></div>
              <div class="cost-bar-out" id="outBar" style="width: 100%"></div>
            </div>
            <div class="cost-legend">
              <span><span class="legend-dot" style="background: #5b3df5"></span>Input: <strong class="mono" id="inMonthly">$0.00</strong>/mo</span>
              <span><span class="legend-dot" style="background: #c084fc"></span>Output: <strong class="mono" id="outMonthly">$0.00</strong>/mo</span>
            </div>
          </div>
        </section>
      </div>
      <div class="prose">
        <h2 id="how-tokens-are-estimated">How Token Estimation Works</h2>
        <p>Most modern large language models use subword tokenizers (such as BPE). As a practical rule of thumb: <strong>1 English word is roughly 1.3 tokens</strong> (about 4 characters per token), while <strong>Chinese, Japanese, and Korean characters typically average 1.5 to 2 tokens per character</strong> depending on the tokenizer.</p>
        <h2 id="tips-to-reduce-api-cost">3 Practical Ways to Lower LLM API Spend</h2>
        <ul>
          <li><strong>Trim repeated system prompts:</strong> Keep instructions concise and use prompt caching when available.</li>
          <li><strong>Cap output tokens:</strong> Output tokens usually cost 3x to 5x more than input tokens. Ask for structured, concise outputs.</li>
          <li><strong>Route by task complexity:</strong> Use lightweight flash/mini models for classification and extraction, and reserve flagship reasoning models for complex synthesis.</li>
        </ul>
      </div>
      <section class="faq-section">
        <h2>Frequently Asked Questions</h2>
        <details class="faq-item" open>
          <summary>Is my pasted text sent to any server?</summary>
          <div class="faq-answer"><p>No. All token estimates and cost calculations run 100% locally in your browser using JavaScript.</p></div>
        </details>
        <details class="faq-item">
          <summary>Why do actual billed tokens differ slightly from estimates?</summary>
          <div class="faq-answer"><p>Each model provider uses its own tokenizer vocabulary. This calculator gives a fast planning estimate within roughly 10–15% of exact billed tokens.</p></div>
        </details>
      </section>
    </article>
    <script>
      const els = {
        text: document.getElementById('promptInput'),
        inPrice: document.getElementById('inputPrice'),
        outTokens: document.getElementById('outputTokens'),
        outTokensRange: document.getElementById('outputTokensRange'),
        outTokensBadge: document.getElementById('outTokensBadge'),
        outPrice: document.getElementById('outputPrice'),
        calls: document.getElementById('monthlyCalls'),
        callsRange: document.getElementById('monthlyCallsRange'),
        callsBadge: document.getElementById('callsBadge'),
        wordCount: document.getElementById('wordCount'),
        charCount: document.getElementById('charCount'),
        tokenCount: document.getElementById('tokenCount'),
        reqCost: document.getElementById('reqCost'),
        monthlyCost: document.getElementById('monthlyCost'),
        inBar: document.getElementById('inBar'),
        outBar: document.getElementById('outBar'),
        inMonthly: document.getElementById('inMonthly'),
        outMonthly: document.getElementById('outMonthly'),
        splitSummary: document.getElementById('splitSummary')
      };
      const presetBtns = Array.from(document.querySelectorAll('.preset-btn[data-in]'));
      presetBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
          presetBtns.forEach((b) => b.classList.remove('is-active'));
          btn.classList.add('is-active');
          els.inPrice.value = btn.getAttribute('data-in');
          els.outPrice.value = btn.getAttribute('data-out');
          update();
        });
      });
      [els.inPrice, els.outPrice].forEach((el) => {
        el.addEventListener('input', () => {
          presetBtns.forEach((b) => b.classList.remove('is-active'));
        });
      });
      document.getElementById('loadSampleBtn').addEventListener('click', () => {
        els.text.value = "You are an AI workflow researcher auditing an agent's tool-call efficiency. Analyze the attached session log, group redundant shell commands and repeated file reads, and output a concise JSON summary with estimated token savings and top 3 actionable guardrails.";
        update();
      });
      document.getElementById('clearPromptBtn').addEventListener('click', () => {
        els.text.value = '';
        update();
      });
      els.outTokensRange.addEventListener('input', () => {
        els.outTokens.value = els.outTokensRange.value;
        update();
      });
      els.callsRange.addEventListener('input', () => {
        els.calls.value = els.callsRange.value;
        update();
      });
      function estimateTokens(str) {
        if (!str) return 0;
        const cjk = (str.match(/[\\u4e00-\\u9fff\\u3040-\\u30ff\\uac00-\\ud7af]/g) || []).length;
        const nonCjk = str.length - cjk;
        return Math.ceil(nonCjk / 4 + cjk * 1.6);
      }
      function update() {
        const text = els.text.value;
        const words = text.trim() ? text.trim().split(/\\s+/).length : 0;
        const inTokens = estimateTokens(text);
        const outTokens = Math.max(0, Number(els.outTokens.value) || 0);
        const inPrice = Math.max(0, Number(els.inPrice.value) || 0);
        const outPrice = Math.max(0, Number(els.outPrice.value) || 0);
        const calls = Math.max(1, Number(els.calls.value) || 1);
        els.outTokensRange.value = Math.min(8000, outTokens);
        els.callsRange.value = Math.min(50000, calls);
        els.outTokensBadge.textContent = outTokens.toLocaleString();
        els.callsBadge.textContent = calls.toLocaleString();
        els.wordCount.textContent = words.toLocaleString() + (words === 1 ? ' word' : ' words');
        const inCostReq = (inTokens / 1e6) * inPrice;
        const outCostReq = (outTokens / 1e6) * outPrice;
        const costPerReq = inCostReq + outCostReq;
        const totalMonthly = costPerReq * calls;
        const inMo = inCostReq * calls;
        const outMo = outCostReq * calls;
        const inPct = totalMonthly > 0 ? Math.round((inMo / totalMonthly) * 100) : 0;
        const outPct = totalMonthly > 0 ? 100 - inPct : 0;
        els.charCount.textContent = text.length.toLocaleString();
        els.tokenCount.textContent = inTokens.toLocaleString();
        els.reqCost.textContent = '$' + costPerReq.toFixed(4);
        els.monthlyCost.textContent = '$' + totalMonthly.toFixed(2);
        els.inMonthly.textContent = '$' + inMo.toFixed(2);
        els.outMonthly.textContent = '$' + outMo.toFixed(2);
        els.inBar.style.width = inPct + '%';
        els.outBar.style.width = outPct + '%';
        els.splitSummary.textContent = 'Input ' + inPct + '% · Output ' + outPct + '%';
      }
      ['input', 'change'].forEach((evt) => {
        [els.text, els.inPrice, els.outTokens, els.outPrice, els.calls].forEach((el) => el.addEventListener(evt, update));
      });
      update();
    </script>
  `;

  writeFileSafe(
    path.join(DIST_DIR, "tools", "token-cost-calculator", "index.html"),
    renderLayout({
      title: "LLM Token & API Cost Calculator",
      description: "Free browser-based calculator to estimate English & CJK LLM token counts and monthly API costs.",
      canonicalPath: "/tools/token-cost-calculator/",
      schemaList: [
        {
          "@context": "https://schema.org",
          "@type": "WebApplication",
          name: "LLM Token & API Cost Calculator",
          applicationCategory: "DeveloperApplication",
          operatingSystem: "Any",
          offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        },
      ],
      content: toolPageContent,
    })
  );
  sitemapUrls.push({ loc: `${SITE_URL}/tools/token-cost-calculator/`, lastmod: today });

  // 5. About & Privacy pages (E-E-A-T trust pages)
  writeFileSafe(
    path.join(DIST_DIR, "about", "index.html"),
    renderLayout({
      title: "About",
      description: `About ${config.siteName} and ${config.author.name}.`,
      canonicalPath: "/about/",
      reading: true,
      content: `
        <article class="prose">
          <h1>About ${escapeHtml(config.siteName)}</h1>
          <p>${escapeHtml(config.description)}</p>
          <h2>What We Actually Test</h2>
          <ul>
            <li><strong>Agent token &amp; quota audits:</strong> Measuring real tool-call counts, shell overhead, and context bloat from actual session logs rather than guessing from marketing docs.</li>
            <li><strong>Practical workflow guardrails:</strong> Documenting before-and-after rule changes with reproducible numbers so builders can cut wasted tokens and retries.</li>
            <li><strong>Lightweight browser utilities:</strong> Building fast, client-side tools (like our Token &amp; API Cost Calculator) directly from needs uncovered during audits.</li>
          </ul>
          <h2>Editorial Standards</h2>
          <ul>
            <li><strong>Hands-on logs first:</strong> Every workflow and comparison is verified directly rather than recycled from press releases.</li>
            <li><strong>Clear structure:</strong> Every note leads with a concise takeaway, structured comparison tables, and clear limitations.</li>
            <li><strong>Transparent dates:</strong> Pages display exact last-updated dates so readers and search engines know when measurements were taken.</li>
          </ul>
          <h2>Author</h2>
          <p><strong>${escapeHtml(config.author.name)}</strong> — ${escapeHtml(config.author.role)}. ${escapeHtml(config.author.bio)}</p>
        </article>
      `,
    })
  );
  sitemapUrls.push({ loc: `${SITE_URL}/about/`, lastmod: today });

  writeFileSafe(
    path.join(DIST_DIR, "privacy", "index.html"),
    renderLayout({
      title: "Privacy Policy",
      description: `Privacy policy for ${config.siteName}.`,
      canonicalPath: "/privacy/",
      reading: true,
      content: `
        <article class="prose">
          <h1>Privacy Policy</h1>
          <p>Last updated: ${escapeHtml(formatDate(today))}</p>
          <p>${escapeHtml(config.siteName)} is a static informational website. Our browser-based tools run locally on your device and do not send your pasted inputs to our servers.</p>
          <p>We may use privacy-friendly analytics (such as Cloudflare Web Analytics or Google Analytics) to understand aggregate page traffic and improve content quality.</p>
        </article>
      `,
    })
  );
  sitemapUrls.push({ loc: `${SITE_URL}/privacy/`, lastmod: today });

  // 6. robots.txt
  const robotsTxt = `User-agent: *
Allow: /

Sitemap: ${SITE_URL}/sitemap.xml
`;
  writeFileSafe(path.join(DIST_DIR, "robots.txt"), robotsTxt);

  // 7. sitemap.xml
  const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapUrls
  .map(
    (u) => `  <url>
    <loc>${escapeHtml(u.loc)}</loc>
    <lastmod>${u.lastmod}</lastmod>
  </url>`
  )
  .join("\n")}
</urlset>
`;
  writeFileSafe(path.join(DIST_DIR, "sitemap.xml"), sitemapXml);

  // 8. llms.txt (AI-friendly site summary)
  const llmsTxt = `# ${config.siteName}

> ${config.description}

## Guides
${posts.map((p) => `- [${p.title}](${SITE_URL}${p.urlPath}): ${p.description}`).join("\n")}

## Free Tools
- [LLM Token & API Cost Calculator](${SITE_URL}/tools/token-cost-calculator/): Estimate prompt token counts and monthly LLM API costs in the browser.
`;
  writeFileSafe(path.join(DIST_DIR, "llms.txt"), llmsTxt);

  console.log(`Built ${posts.length} posts + static pages into ${DIST_DIR}`);
}

build();
