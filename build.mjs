import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { verifySources, verifyDist, formatErrors } from "./verify.mjs";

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
  const slug = String(text || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s+/g, "-");
  return /[\p{L}\p{N}]/u.test(slug) ? slug : "section";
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
  const placeholders = [];
  const stash = (fragment) => {
    const token = `\uE000${placeholders.length}\uE001`;
    placeholders.push(fragment);
    return token;
  };
  const restore = (str) =>
    str.replace(/\uE000(\d+)\uE001/g, (match, idx) => {
      const val = placeholders[Number(idx)];
      return val !== undefined ? val : match;
    });

  // 1. Protect inline code spans first so *, **, and [label](url) inside backticks are untouched
  html = html.replace(/`([^`]+)`/g, (_, code) => stash(`<code>${code}</code>`));

  // 2. Parse Markdown links before emphasis so URLs containing * or ** are never corrupted,
  //    while still allowing emphasis and protected code spans inside the visible link label.
  html = html.replace(
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]+)\)/g,
    (_, label, url) => {
      const formattedLabel = restore(
        label
          .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
          .replace(/\*([^*]+)\*/g, "<em>$1</em>")
      );
      const external = url.startsWith("http")
        ? ' target="_blank" rel="noopener noreferrer"'
        : "";
      return stash(`<a href="${url}"${external}>${formattedLabel}</a>`);
    }
  );

  // 3. Apply bold and italic to remaining prose outside code spans and link hrefs
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/\*([^*]+)\*/g, "<em>$1</em>");

  // 4. Restore stashed code spans and links
  return restore(html);
}

function renderMarkdown(md) {
  const lines = md.split(/\r?\n/);
  const out = [];
  const toc = [];
  const usedHeadingIds = new Set();
  const makeHeadingId = (text) => {
    const base = slugifyHeading(text);
    let candidate = base;
    let suffix = 2;
    while (usedHeadingIds.has(candidate)) {
      candidate = `${base}-${suffix}`;
      suffix++;
    }
    usedHeadingIds.add(candidate);
    return candidate;
  };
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

    // Headings (# through ######)
    const hMatch = line.trim().match(/^(#{1,6})\s+(.+)$/);
    if (hMatch) {
      const level = hMatch[1].length;
      const text = hMatch[2].trim();
      const id = makeHeadingId(text);
      if (level === 2) {
        toc.push({ id, text });
      }
      out.push(`<h${level} id="${escapeHtml(id)}">${renderInline(text)}</h${level}>`);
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
      !/^#{1,6}\s+/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith(">") &&
      !lines[i].trim().startsWith("```") &&
      !/^!\[([^\]]*)\]\((https?:\/\/[^\s)]+|\/[^\s)]+)\)$/.test(lines[i].trim()) &&
      !/^\s*[-*]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i])
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    if (paraLines.length === 0) {
      // Defensive guarantee: always consume at least one line so unconsumed block-like prefixes cannot loop forever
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

function cfAnalyticsSnippet() {
  const token = String(config.cfWebAnalyticsToken || "").trim();
  if (!token) return "";
  let prodHost = "aiworkflownotes.com";
  try {
    prodHost = new URL(SITE_URL).hostname;
  } catch {
    // fallback to default host
  }
  const beaconAttr = JSON.stringify({ token });
  return `
  <script>
    (function(){try{if(window.location.hostname!==${JSON.stringify(prodHost)})return;if(localStorage.getItem('cf_no_track')==='1')return;var s=document.createElement('script');s.type='module';s.defer=true;s.src='https://static.cloudflareinsights.com/beacon.min.js';s.setAttribute('data-cf-beacon',${JSON.stringify(beaconAttr)});document.head.appendChild(s);}catch(e){}})();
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

function escapeXml(str = "") {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function toRfc822(iso = "") {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? new Date().toUTCString() : d.toUTCString();
}

function formatDate(iso = "") {
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(iso);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const idx = Number(m[2]) - 1;
  return `${months[idx] || m[2]} ${Number(m[3])}, ${m[1]}`;
}

function serializeJsonLd(obj) {
  return JSON.stringify(obj)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function renderLayout({
  title,
  description,
  canonicalPath,
  imagePath = "/assets/images/theme/hero-glass.webp",
  schemaList = [],
  content,
  reading = false,
  showProgress = false,
  noindex = false,
  skipAnalytics = false,
}) {
  const suffixedTitle = `${title} | ${config.siteName}`;
  const fullTitle =
    canonicalPath === "/"
      ? `${config.siteName} — ${title}`
      : canonicalPath.startsWith("/posts/") && suffixedTitle.length > 70
        ? title
        : suffixedTitle;
  const canonicalUrl = `${SITE_URL}${canonicalPath}`;
  const ogImageUrl = imagePath.startsWith("http") ? imagePath : `${SITE_URL}${imagePath}`;
  const schemaHtml = schemaList
    .map(
      (obj) =>
        `<script type="application/ld+json">${serializeJsonLd(obj)}</script>`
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
  ${noindex ? '<meta name="robots" content="noindex, nofollow">\n  ' : ""}<link rel="canonical" href="${escapeHtml(canonicalUrl)}">
  <meta property="og:type" content="${canonicalPath.startsWith("/posts/") ? "article" : "website"}">
  <meta property="og:site_name" content="${escapeHtml(config.siteName)}">
  <meta property="og:title" content="${escapeHtml(fullTitle)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}">
  <meta property="og:image" content="${escapeHtml(ogImageUrl)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(fullTitle)}">
  <meta name="twitter:description" content="${escapeHtml(description)}">
  <meta name="twitter:image" content="${escapeHtml(ogImageUrl)}">
  <link rel="alternate" type="application/rss+xml" title="${escapeHtml(config.siteName)} RSS Feed" href="${SITE_URL}/rss.xml">
  <link rel="icon" type="image/svg+xml" href="/assets/favicon.svg">
  <script>
    (function(){try{var t=localStorage.getItem('theme');if(t!=='dark'&&t!=='light'){t=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}document.documentElement.setAttribute('data-theme',t);}catch(e){}})();
  </script>
  <link rel="stylesheet" href="/assets/styles.css">
  ${schemaHtml}${skipAnalytics ? "" : `${gaSnippet()}${cfAnalyticsSnippet()}`}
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
        <a href="/rss.xml">RSS</a>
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
    const firstImgMatch = body.match(/^!\[[^\]]*\]\((https?:\/\/[^\s)]+|\/[^\s)]+)\)$/m);
    const image = meta.image || (firstImgMatch ? firstImgMatch[1] : "/assets/images/theme/hero-glass.webp");
    return {
      slug,
      urlPath: `/posts/${slug}/`,
      title: meta.title || slug,
      description: meta.description || "",
      date: meta.date || new Date().toISOString().slice(0, 10),
      updated: meta.updated || meta.date || new Date().toISOString().slice(0, 10),
      category: meta.category || "AI Guides",
      tldr: meta.tldr || "",
      image,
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
  const sourceCheck = verifySources({
    postsDir: POSTS_DIR,
    siteDir: __dirname,
  });
  if (!sourceCheck.ok) {
    console.error(
      `\n[BUILD ABORTED] 源码硬校验未通过，共发现 ${sourceCheck.errors.length} 处违规项：\n`
    );
    console.error(formatErrors(sourceCheck.errors));
    process.exitCode = 1;
    return false;
  }

  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(DIST_DIR, { recursive: true });

  // Copy assets
  if (fs.existsSync(ASSETS_DIR)) {
    fs.cpSync(ASSETS_DIR, path.join(DIST_DIR, "assets"), { recursive: true });
  }

  const posts = loadPosts();
  const today = new Date().toISOString().slice(0, 10);
  const TOOLS_LASTMOD = "2026-12-23";
  const STATIC_TRUST_LASTMOD = "2026-12-22";
  const sitemapUrls = [];

  // 1. Homepage (Curated front page: Hero + Lead Audit + Recent Rows + Utility Spotlight — zero duplication)
  const categories = Array.from(new Set(posts.map((p) => p.category)));
  const latestUpdate = posts[0]?.updated || today;
  const homeLastmod = latestUpdate > TOOLS_LASTMOD ? latestUpdate : TOOLS_LASTMOD;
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
        <p>Estimate English &amp; CJK prompt token counts, switch verified December 2026 presets across GPT-6.3 Astra, Claude Opus/Sonnet 5.6, Gemini 4 Carbon/Neon/Hydrogen, and DeepSeek V4, and inspect input vs. output spend.</p>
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
  sitemapUrls.push({ loc: `${SITE_URL}/`, lastmod: homeLastmod });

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
              .map((item) => `<li><a href="#${escapeHtml(item.id)}">${escapeHtml(item.text)}</a></li>`)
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

    const postImageUrl = post.image.startsWith("http") ? post.image : `${SITE_URL}${post.image}`;
    const articleSchema = {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: post.title,
      description: post.description,
      image: [postImageUrl],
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

    const relatedPosts = posts
      .filter((p) => p.slug !== post.slug)
      .sort((a, b) => {
        const aSame = a.category === post.category ? 0 : 1;
        const bSame = b.category === post.category ? 0 : 1;
        if (aSame !== bSame) return aSame - bSame;
        return a.date < b.date ? 1 : -1;
      })
      .slice(0, 3);

    const relatedHtml = `
        <section class="related-notes" aria-labelledby="related-heading">
          <div class="related-head">
            <h2 id="related-heading">Continue Reading</h2>
            <a class="section-more" href="/articles/">All notes →</a>
          </div>
          <div class="related-grid">
            ${relatedPosts
              .map(
                (r) => `<a class="related-card" href="${r.urlPath}">
              <div class="related-meta"><span class="tag">${escapeHtml(r.category)}</span><span class="mono">${escapeHtml(formatDate(r.updated))}</span></div>
              <h3>${escapeHtml(r.title)}</h3>
              <p>${escapeHtml(r.description)}</p>
            </a>`
              )
              .join("")}
            <a class="related-card related-card--tool" href="/tools/token-cost-calculator/">
              <div class="related-meta"><span class="tag ok">Free Tool</span><span class="mono">2026 Models</span></div>
              <h3>LLM Token &amp; API Cost Calculator</h3>
              <p>Estimate prompt tokens and compare Dec 2026 API rates across GPT-6.3 Astra, Claude 5.6, Gemini 4, and DeepSeek V4.</p>
            </a>
          </div>
        </section>`;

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
        <section class="comments-section" id="discussion" data-slug="${escapeHtml(post.slug)}" data-turnstile-sitekey="${escapeHtml(config.turnstileSiteKey || "")}" aria-labelledby="discussion-heading">
          <div class="comments-head">
            <div class="comments-title-row">
              <h2 id="discussion-heading">Discussion</h2>
              <span class="comments-count mono" id="commentsCount">0 comments</span>
            </div>
            <p class="comments-subtitle">Questions, reproduction notes, or a different test result? Share below — no account required.</p>
          </div>

          <div class="comments-list" id="commentsList" aria-live="polite">
            <p class="comments-placeholder">Loading discussion…</p>
          </div>

          <form class="comment-form" id="commentForm" novalidate>
            <div class="comment-reply-banner" id="commentReplyBanner" hidden>
              <span>Replying to <strong id="commentReplyName"></strong></span>
              <button type="button" class="comment-reply-cancel" id="commentReplyCancel">Cancel</button>
            </div>
            <input type="hidden" name="parent_id" id="commentParentId" value="">
            <div class="hp-field" aria-hidden="true">
              <label for="commentWebsite">Website</label>
              <input id="commentWebsite" name="website" type="text" tabindex="-1" autocomplete="off">
            </div>
            <div class="comment-form-grid">
              <div class="comment-field">
                <label for="commentAuthorName">Name <span aria-hidden="true">*</span></label>
                <input id="commentAuthorName" name="author_name" type="text" required maxlength="60" autocomplete="name" placeholder="Your name or handle">
              </div>
              <div class="comment-field">
                <label for="commentAuthorEmail">Email <span class="field-opt">(optional, never published)</span></label>
                <input id="commentAuthorEmail" name="author_email" type="email" maxlength="120" autocomplete="email" placeholder="you@example.com">
              </div>
            </div>
            <div class="comment-field">
              <div class="comment-label-row">
                <label for="commentBody">Comment <span aria-hidden="true">*</span></label>
                <span class="comment-char-count mono" id="commentCharCount">0 / 2000</span>
              </div>
              <textarea id="commentBody" name="body" rows="4" required minlength="2" maxlength="2000" placeholder="Share a follow-up question, benchmark note, or feedback on this audit…"></textarea>
            </div>
            <div class="comment-form-foot">
              <div class="comment-turnstile" id="turnstileMount"></div>
              <button type="submit" class="pill-primary comment-submit" id="commentSubmitBtn">Post comment</button>
            </div>
            <p class="comment-status" id="commentStatus" role="status" aria-live="polite" hidden></p>
          </form>
        </section>
        ${relatedHtml}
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
        imagePath: post.image,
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
          <span class="mono">Updated ${escapeHtml(formatDate(TOOLS_LASTMOD))}</span>
        </div>
        <h2><a href="/tools/token-cost-calculator/">LLM Token &amp; API Cost Calculator</a></h2>
        <p>Paste any English or CJK prompt to estimate token counts, switch verified December 2026 presets (GPT-6.3 Astra, GPT-6.2 Sol, Claude 5.6, Gemini 4, DeepSeek V4), and inspect input vs. output monthly API spend.</p>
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
  sitemapUrls.push({ loc: `${SITE_URL}/tools/`, lastmod: TOOLS_LASTMOD });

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
          <time datetime="${TOOLS_LASTMOD}">Updated ${escapeHtml(formatDate(TOOLS_LASTMOD))}</time>
        </div>
      </header>
      <div class="tldr-box">
        <strong>How it works</strong>
        Paste your prompt below to estimate English and CJK token counts and calculate per-request and monthly API costs across December 2026 flagship and budget models (GPT-6, Claude 5, Gemini 4, DeepSeek V4).
      </div>
      <div class="tool-workspace">
        <img class="tool-workspace-art" src="/assets/images/theme/lead-prism.webp" alt="" width="1152" height="864" loading="lazy" decoding="async" aria-hidden="true">
        <section class="tool-panel">
          <div class="tool-toolbar">
            <div class="seg-tabs preset-group" role="group" aria-label="Quick model presets">
              <button type="button" class="seg-tab preset-btn is-active" data-preset="gpt-6.3-astra">GPT-6.3 Astra</button>
              <button type="button" class="seg-tab preset-btn" data-preset="claude-sonnet-5-6">Claude Sonnet 5.6</button>
              <button type="button" class="seg-tab preset-btn" data-preset="gemini-4-neon">Gemini 4 Neon</button>
              <button type="button" class="seg-tab preset-btn" data-preset="deepseek-v4.1-flash-peak">DeepSeek V4.1 Flash</button>
            </div>
            <div class="tool-actions">
              <button type="button" class="tool-action-btn" id="loadSampleBtn">Load sample</button>
              <button type="button" class="tool-action-btn" id="clearPromptBtn">Clear</button>
            </div>
          </div>
          <div class="tool-field" style="margin-bottom: 14px;">
            <label for="modelPreset"><span>All model presets (Dec 2026 official rates)</span><span class="mono" id="presetNote">Cached in $0.40 · Batch 50% off</span></label>
            <select id="modelPreset" aria-label="Select LLM model pricing preset">
              <optgroup label="OpenAI (GPT-6 Family, Standard &lt;272K)">
                <option value="gpt-6.3-astra" data-in="8.00" data-out="40.00" data-note="Cached in $0.40 · Batch 50% off" selected>GPT-6.3 Astra — $8.00 / $40.00 per 1M</option>
                <option value="gpt-6.2-sol" data-in="2.00" data-out="10.00" data-note="Cached in $0.10 · Batch 50% off">GPT-6.2 Sol — $2.00 / $10.00 per 1M</option>
                <option value="gpt-6.1-terra" data-in="1.00" data-out="5.00" data-note="Cached in $0.05 · Batch 50% off">GPT-6.1 Terra — $1.00 / $5.00 per 1M</option>
                <option value="gpt-6-luna" data-in="0.10" data-out="0.50" data-note="Cached in $0.01 · Batch 50% off">GPT-6 Luna — $0.10 / $0.50 per 1M</option>
              </optgroup>
              <optgroup label="Anthropic (Claude 5 Family, 1M Context)">
                <option value="claude-fable-5-2" data-in="8.00" data-out="40.00" data-note="Cached in $0.20 · Batch 50% off">Claude Fable 5.2 — $8.00 / $40.00 per 1M</option>
                <option value="claude-opus-5-6" data-in="4.00" data-out="20.00" data-note="Cached in $0.20 · Batch 50% off">Claude Opus 5.6 — $4.00 / $20.00 per 1M</option>
                <option value="claude-sonnet-5-6" data-in="2.00" data-out="10.00" data-note="1M ctx · Batch 50% off">Claude Sonnet 5.6 — $2.00 / $10.00 per 1M</option>
                <option value="claude-haiku-5-5" data-in="0.10" data-out="0.50" data-note="&lt;=100K ctx ($0.50/$2.50 &gt;100K)">Claude Haiku 5.5 (&lt;=100K) — $0.10 / $0.50 per 1M</option>
              </optgroup>
              <optgroup label="Google Gemini (Gemini 4 & 3.x, Paid Tier)">
                <option value="gemini-4-carbon" data-in="4.00" data-out="20.00" data-note="Thinking billed as output · Batch 50% off">Gemini 4 Carbon — $4.00 / $20.00 per 1M</option>
                <option value="gemini-4-neon" data-in="3.00" data-out="15.00" data-note="Thinking billed as output · Batch 50% off">Gemini 4 Neon — $3.00 / $15.00 per 1M</option>
                <option value="gemini-4-hydrogen" data-in="1.50" data-out="7.50" data-note="Thinking billed as output · Batch 50% off">Gemini 4 Hydrogen — $1.50 / $7.50 per 1M</option>
                <option value="gemini-3.8-flash" data-in="0.75" data-out="3.75" data-note="Intro rate thru Dec 31, 2026 ($1.50/$7.50 from Jan 1)">Gemini 3.8 Flash (Intro) — $0.75 / $3.75 per 1M</option>
                <option value="gemini-3.5-flash-lite" data-in="0.30" data-out="2.50" data-note="Lightweight tier · Batch 50% off">Gemini 3.5 Flash-Lite — $0.30 / $2.50 per 1M</option>
              </optgroup>
              <optgroup label="DeepSeek (V4 Family, 1M Context)">
                <option value="deepseek-v4-pro-peak" data-in="1.32" data-out="3.96" data-note="Peak UTC · Off-peak $0.66/$1.98 · Cache $0.044">DeepSeek-V4-Pro (Peak) — $1.32 / $3.96 per 1M</option>
                <option value="deepseek-v4-pro-offpeak" data-in="0.66" data-out="1.98" data-note="Off-peak (50% off) · Cache hit $0.022">DeepSeek-V4-Pro (Off-Peak) — $0.66 / $1.98 per 1M</option>
                <option value="deepseek-v4.1-flash-peak" data-in="0.30" data-out="1.20" data-note="Peak UTC · Off-peak $0.15/$0.60 · Cache $0.006">DeepSeek-V4.1-Flash (Peak) — $0.30 / $1.20 per 1M</option>
                <option value="deepseek-v4.1-flash-offpeak" data-in="0.15" data-out="0.60" data-note="Off-peak (50% off) · Cache hit $0.003">DeepSeek-V4.1-Flash (Off-Peak) — $0.15 / $0.60 per 1M</option>
              </optgroup>
              <option value="custom" data-in="" data-out="" data-note="Manual rate override">Custom pricing…</option>
            </select>
          </div>
          <div class="tool-field">
            <label for="promptInput"><span>Paste your prompt or sample text</span><span class="mono" id="wordCount">0 words</span></label>
            <textarea id="promptInput" rows="6" placeholder="Paste any prompt, system instruction, or article draft here..."></textarea>
          </div>
          <div class="tool-grid">
            <div class="tool-field">
              <label for="inputPrice">Input price ($ / 1M tokens)</label>
              <input id="inputPrice" type="number" step="0.01" min="0" value="8.00">
            </div>
            <div class="tool-field">
              <label for="outputPrice">Output price ($ / 1M tokens)</label>
              <input id="outputPrice" type="number" step="0.01" min="0" value="40.00">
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
        <h2 id="dec-2026-api-pricing-table">LLM API Pricing Reference (December 2026)</h2>
        <p>Standard published pay-as-you-go rates per 1 million tokens (short-context standard tier, USD). Verify provider pricing pages for long-context multipliers, cache-write fees, and regional surcharges before budgeting production workloads.</p>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Provider</th>
                <th>Model</th>
                <th>Input / 1M</th>
                <th>Output / 1M</th>
                <th>Caching &amp; Discount Notes</th>
              </tr>
            </thead>
            <tbody>
              <tr><td>OpenAI</td><td><strong>GPT-6.3 Astra</strong></td><td>$8.00</td><td>$40.00</td><td>Cached in $0.40; Batch 50% off; &gt;272K context scales up</td></tr>
              <tr><td>OpenAI</td><td><strong>GPT-6.2 Sol</strong></td><td>$2.00</td><td>$10.00</td><td>Cached in $0.10; Batch 50% off</td></tr>
              <tr><td>OpenAI</td><td><strong>GPT-6.1 Terra</strong></td><td>$1.00</td><td>$5.00</td><td>Cached in $0.05; Batch 50% off</td></tr>
              <tr><td>OpenAI</td><td><strong>GPT-6 Luna</strong></td><td>$0.10</td><td>$0.50</td><td>Cached in $0.01; Batch 50% off</td></tr>
              <tr><td>Anthropic</td><td><strong>Claude Fable 5.2</strong></td><td>$8.00</td><td>$40.00</td><td>1M ctx; Cached in $0.20; Batch 50% off</td></tr>
              <tr><td>Anthropic</td><td><strong>Claude Opus 5.6</strong></td><td>$4.00</td><td>$20.00</td><td>1M ctx; Cached in $0.20; Batch 50% off</td></tr>
              <tr><td>Anthropic</td><td><strong>Claude Sonnet 5.6</strong></td><td>$2.00</td><td>$10.00</td><td>1M ctx; Batch 50% off</td></tr>
              <tr><td>Anthropic</td><td><strong>Claude Haiku 5.5</strong></td><td>$0.10</td><td>$0.50</td><td>&lt;=100K ctx ($0.50 / $2.50 above 100K)</td></tr>
              <tr><td>Google</td><td><strong>Gemini 4 Carbon</strong></td><td>$4.00</td><td>$20.00</td><td>Thinking billed as output; Batch 50% off</td></tr>
              <tr><td>Google</td><td><strong>Gemini 4 Neon</strong></td><td>$3.00</td><td>$15.00</td><td>Thinking billed as output; Batch 50% off</td></tr>
              <tr><td>Google</td><td><strong>Gemini 4 Hydrogen</strong></td><td>$1.50</td><td>$7.50</td><td>Free tier available; Batch 50% off</td></tr>
              <tr><td>Google</td><td><strong>Gemini 3.8 Flash</strong></td><td>$0.75</td><td>$3.75</td><td>Intro rate thru Dec 31, 2026 ($1.50 / $7.50 from Jan 1, 2027)</td></tr>
              <tr><td>Google</td><td><strong>Gemini 3.5 Flash-Lite</strong></td><td>$0.30</td><td>$2.50</td><td>Lightweight tier; Batch 50% off</td></tr>
              <tr><td>DeepSeek</td><td><strong>DeepSeek-V4-Pro</strong></td><td>$1.32</td><td>$3.96</td><td>Peak UTC; Off-peak $0.66 / $1.98; Cache hit $0.044 / $0.022</td></tr>
              <tr><td>DeepSeek</td><td><strong>DeepSeek-V4.1-Flash</strong></td><td>$0.30</td><td>$1.20</td><td>Peak UTC; Off-peak $0.15 / $0.60; Cache hit $0.006 / $0.003</td></tr>
            </tbody>
          </table>
        </div>
        <h2 id="how-tokens-are-estimated">How Token Estimation Works</h2>
        <p>Most modern large language models use subword tokenizers (such as BPE). As a practical rule of thumb: <strong>1 English word is roughly 1.3 tokens</strong> (about 4 characters per token), while <strong>Chinese, Japanese, and Korean characters typically average 1.5 to 2 tokens per character</strong> depending on the tokenizer.</p>
        <h2 id="tips-to-reduce-api-cost">3 Practical Ways to Lower LLM API Spend</h2>
        <ul>
          <li><strong>Trim repeated system prompts and protect cache hits:</strong> Prefix caching cuts repeated input costs by 90%–98% across GPT-6, Claude 5, Gemini 4, and DeepSeek V4—avoid mid-session model switching that invalidates caches.</li>
          <li><strong>Cap output and reasoning tokens:</strong> Output (and thinking) tokens cost 3x to 5x more than input tokens across flagship models. Step reasoning effort down to Low or Medium for routine tasks.</li>
          <li><strong>Route by task complexity:</strong> Use budget models (GPT-6 Luna, Claude Haiku 5.5, Gemini 3.5 Flash-Lite, DeepSeek-V4.1-Flash) for extraction and formatting, and reserve flagship tiers (GPT-6.3 Astra, Claude Opus/Fable, Gemini 4 Carbon) for hard synthesis.</li>
        </ul>
      </div>
      <section class="faq-section">
        <h2>Frequently Asked Questions</h2>
        <details class="faq-item" open>
          <summary>Is my pasted text sent to any server?</summary>
          <div class="faq-answer"><p>No. All token estimates and cost calculations run 100% locally in your browser using JavaScript.</p></div>
        </details>
        <details class="faq-item">
          <summary>How often are the model pricing presets updated?</summary>
          <div class="faq-answer"><p>Presets reflect published December 2026 standard API rates for OpenAI GPT-6, Anthropic Claude 5, Google Gemini 4/3.x, and DeepSeek V4. You can also overwrite the input and output rate boxes manually for any custom or cached tier.</p></div>
        </details>
        <details class="faq-item">
          <summary>Why do actual billed tokens differ slightly from estimates?</summary>
          <div class="faq-answer"><p>Each model provider uses its own tokenizer vocabulary, and reasoning models bill hidden thinking tokens at output rates. This calculator gives a fast planning estimate within roughly 10–15% of exact billed tokens.</p></div>
        </details>
      </section>
    </article>
    <script>
      const els = {
        text: document.getElementById('promptInput'),
        presetSelect: document.getElementById('modelPreset'),
        presetNote: document.getElementById('presetNote'),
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
      const presetBtns = Array.from(document.querySelectorAll('.preset-btn[data-preset]'));
      function applyPreset(presetId) {
        const opt = els.presetSelect.querySelector('option[value="' + presetId + '"]');
        if (!opt) return;
        els.presetSelect.value = presetId;
        presetBtns.forEach((b) => b.classList.toggle('is-active', b.getAttribute('data-preset') === presetId));
        const inVal = opt.getAttribute('data-in');
        const outVal = opt.getAttribute('data-out');
        if (inVal !== '' && outVal !== '') {
          els.inPrice.value = inVal;
          els.outPrice.value = outVal;
        }
        els.presetNote.textContent = opt.getAttribute('data-note') || '';
        update();
      }
      presetBtns.forEach((btn) => {
        btn.addEventListener('click', () => applyPreset(btn.getAttribute('data-preset')));
      });
      els.presetSelect.addEventListener('change', () => applyPreset(els.presetSelect.value));
      [els.inPrice, els.outPrice].forEach((el) => {
        el.addEventListener('input', () => {
          presetBtns.forEach((b) => b.classList.remove('is-active'));
          els.presetSelect.value = 'custom';
          els.presetNote.textContent = 'Manual rate override';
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
      title: "LLM Token & API Cost Calculator (2026 Models)",
      description: "Free local token counter & Dec 2026 LLM API cost calculator for GPT-6.3 Astra, GPT-6.2 Sol, Claude Opus/Sonnet 5.6, Gemini 4 Carbon/Neon, and DeepSeek V4.",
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
        {
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_URL}/` },
            { "@type": "ListItem", position: 2, name: "Tools", item: `${SITE_URL}/tools/` },
            { "@type": "ListItem", position: 3, name: "LLM Token & API Cost Calculator", item: `${SITE_URL}/tools/token-cost-calculator/` },
          ],
        },
        {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: [
            {
              "@type": "Question",
              name: "Is my pasted text sent to any server?",
              acceptedAnswer: {
                "@type": "Answer",
                text: "No. All token estimates and cost calculations run 100% locally in your browser using JavaScript.",
              },
            },
            {
              "@type": "Question",
              name: "How often are the model pricing presets updated?",
              acceptedAnswer: {
                "@type": "Answer",
                text: "Presets reflect published December 2026 standard API rates for OpenAI GPT-6, Anthropic Claude 5, Google Gemini 4/3.x, and DeepSeek V4. You can also overwrite the input and output rate boxes manually for any custom or cached tier.",
              },
            },
            {
              "@type": "Question",
              name: "Why do actual billed tokens differ slightly from estimates?",
              acceptedAnswer: {
                "@type": "Answer",
                text: "Each model provider uses its own tokenizer vocabulary, and reasoning models bill hidden thinking tokens at output rates. This calculator gives a fast planning estimate within roughly 10-15% of exact billed tokens.",
              },
            },
          ],
        },
      ],
      content: toolPageContent,
    })
  );
  sitemapUrls.push({ loc: `${SITE_URL}/tools/token-cost-calculator/`, lastmod: TOOLS_LASTMOD });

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
  sitemapUrls.push({ loc: `${SITE_URL}/about/`, lastmod: STATIC_TRUST_LASTMOD });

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
          <p>Last updated: ${escapeHtml(formatDate(STATIC_TRUST_LASTMOD))}</p>
          <p>${escapeHtml(config.siteName)} is a static informational website. Our browser-based tools run locally on your device and do not send your pasted inputs to our servers.</p>
          <p>If you post a comment on an article, we store your display name, optional email address (kept private and never displayed publicly), comment text, and a salted one-way hash of your IP address strictly for spam and rate-limit protection. Article comment forms are protected by Cloudflare Turnstile.</p>
          <p>We may use privacy-friendly analytics (such as Cloudflare Web Analytics or Google Analytics) to understand aggregate page traffic and improve content quality.</p>
        </article>
      `,
    })
  );
  sitemapUrls.push({ loc: `${SITE_URL}/privacy/`, lastmod: STATIC_TRUST_LASTMOD });

  // 5b. Owner self-visit opt-out toggle page (noindex, excluded from sitemap.xml & llms.txt)
  writeFileSafe(
    path.join(DIST_DIR, "no-track", "index.html"),
    renderLayout({
      title: "Self-Visit Opt-Out",
      description: `Local browser opt-out switch for ${config.siteName} Cloudflare Web Analytics.`,
      canonicalPath: "/no-track/",
      reading: true,
      noindex: true,
      skipAnalytics: true,
      content: `
        <article class="prose">
          <h1>Self-Visit Analytics Opt-Out</h1>
          <p>Toggle <code>localStorage.cf_no_track</code> on this browser so your own desktop or mobile previews are excluded from Cloudflare Web Analytics.</p>
          <div id="noTrackCard" style="margin:1.5rem 0;padding:1.25rem 1.5rem;border:1px solid var(--border, #d8d5cf);border-radius:14px;background:var(--surface, rgba(127,127,127,0.06));">
            <p style="margin:0 0 0.5rem;font-size:0.95rem;opacity:0.8;">Current Host: <code id="noTrackHost">—</code></p>
            <p id="noTrackStatus" style="margin:0 0 1rem;font-size:1.05rem;font-weight:600;">Checking local storage...</p>
            <div style="display:flex;gap:0.75rem;flex-wrap:wrap;">
              <button type="button" id="noTrackToggleBtn" style="padding:0.65rem 1.2rem;border-radius:10px;border:none;background:var(--accent, #5b3df5);color:#fff;font-size:0.95rem;font-weight:600;cursor:pointer;">Toggle Opt-Out</button>
              <a href="/" style="display:inline-flex;align-items:center;padding:0.65rem 1rem;border-radius:10px;border:1px solid var(--border, #d8d5cf);text-decoration:none;font-size:0.95rem;">Back to Home</a>
            </div>
          </div>
          <p style="font-size:0.9rem;opacity:0.8;">Guard rules: Cloudflare beacon loads only when <code>window.location.hostname === 'aiworkflownotes.com'</code> and <code>localStorage.getItem('cf_no_track') !== '1'</code>. This page itself never loads the beacon and carries <code>noindex, nofollow</code>.</p>
        </article>
        <script>
          (function(){
            var KEY = 'cf_no_track';
            var hostEl = document.getElementById('noTrackHost');
            var statusEl = document.getElementById('noTrackStatus');
            var btn = document.getElementById('noTrackToggleBtn');
            var params = new URLSearchParams(window.location.search);
            try {
              if (params.get('enable') === '1') localStorage.setItem(KEY, '1');
              if (params.get('disable') === '1') localStorage.removeItem(KEY);
            } catch (e) {}
            function render() {
              hostEl.textContent = window.location.hostname || '(local file)';
              var optedOut = false;
              try { optedOut = localStorage.getItem(KEY) === '1'; } catch (e) {}
              if (optedOut) {
                statusEl.textContent = 'Opt-out ENABLED (cf_no_track = 1) — this browser will NOT be tracked.';
                btn.textContent = 'Disable Opt-Out (Resume Tracking)';
              } else {
                statusEl.textContent = 'Opt-out DISABLED — visits on aiworkflownotes.com WILL be tracked.';
                btn.textContent = 'Enable Opt-Out (Exclude This Browser)';
              }
            }
            btn.addEventListener('click', function(){
              try {
                if (localStorage.getItem(KEY) === '1') {
                  localStorage.removeItem(KEY);
                } else {
                  localStorage.setItem(KEY, '1');
                }
              } catch (e) {
                alert('localStorage is unavailable in this browser context.');
              }
              render();
            });
            render();
          })();
        </script>
      `,
    })
  );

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
- [LLM Token & API Cost Calculator (2026 Models)](${SITE_URL}/tools/token-cost-calculator/): Estimate English & CJK token counts and monthly API costs across Dec 2026 presets (GPT-6.3 Astra, GPT-6.2 Sol, Claude Opus/Sonnet 5.6, Gemini 4 Carbon/Neon/Hydrogen, DeepSeek V4).
`;
  writeFileSafe(path.join(DIST_DIR, "llms.txt"), llmsTxt);

  // 9. rss.xml (RSS 2.0 feed for readers & aggregators)
  const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml(config.siteName)}</title>
    <link>${escapeXml(SITE_URL)}/</link>
    <description>${escapeXml(config.description)}</description>
    <language>${escapeXml(config.language)}</language>
    <lastBuildDate>${toRfc822(latestUpdate)}</lastBuildDate>
    <atom:link href="${escapeXml(SITE_URL)}/rss.xml" rel="self" type="application/rss+xml" />
${posts
  .map(
    (p) => `    <item>
      <title>${escapeXml(p.title)}</title>
      <link>${escapeXml(`${SITE_URL}${p.urlPath}`)}</link>
      <guid isPermaLink="true">${escapeXml(`${SITE_URL}${p.urlPath}`)}</guid>
      <pubDate>${toRfc822(p.date)}</pubDate>
      <category>${escapeXml(p.category)}</category>
      <description>${escapeXml(p.description)}</description>
    </item>`
  )
  .join("\n")}
  </channel>
</rss>
`;
  writeFileSafe(path.join(DIST_DIR, "rss.xml"), rssXml);

  // 10. IndexNow key verification file (Bing / Yandex automatic indexing)
  const indexNowKey = String(config.indexNowKey || "").trim();
  if (indexNowKey) {
    if (!/^[a-zA-Z0-9-]{8,128}$/.test(indexNowKey)) {
      throw new Error(`Invalid indexNowKey in site.config.json: ${indexNowKey}`);
    }
    writeFileSafe(path.join(DIST_DIR, `${indexNowKey}.txt`), indexNowKey);
  }

  const distCheck = verifyDist({
    postsDir: POSTS_DIR,
    distDir: DIST_DIR,
    siteUrl: SITE_URL,
  });
  if (!distCheck.ok) {
    console.error(
      `\n[BUILD VERIFY FAILED] 产物验收未通过，共发现 ${distCheck.errors.length} 处问题：\n`
    );
    console.error(formatErrors(distCheck.errors));
    process.exitCode = 1;
    return false;
  }

  const s = sourceCheck.stats;
  const d = distCheck.stats;
  console.log(`Built ${posts.length} posts + static pages into ${DIST_DIR}`);
  console.log(
    `[VERIFY PASSED] Sources: ${s.postsChecked} posts, ${s.imagesChecked} raster images (0 EXIF) | Dist: ${d.postsVerified} posts in HTML/sitemap.xml/llms.txt, ${d.htmlFilesScanned} HTML files, ${d.jsonLdParsed} JSON-LD blocks parsed, ${d.linksChecked} internal links/assets checked (0 broken).`
  );
  return true;
}

export { slugifyHeading, renderInline, renderMarkdown, serializeJsonLd, build };

const isMain =
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) ===
    fs.realpathSync(fileURLToPath(import.meta.url));
if (isMain) {
  build();
}
