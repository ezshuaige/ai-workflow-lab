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

    // Paragraph
    const paraLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith("#") &&
      !lines[i].trim().startsWith(">") &&
      !lines[i].trim().startsWith("```") &&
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

function renderLayout({ title, description, canonicalPath, schemaList = [], content }) {
  const fullTitle =
    canonicalPath === "/" ? `${config.siteName} — ${title}` : `${title} | ${config.siteName}`;
  const canonicalUrl = `${SITE_URL}${canonicalPath}`;
  const schemaHtml = schemaList
    .map(
      (obj) =>
        `<script type="application/ld+json">${JSON.stringify(obj)}</script>`
    )
    .join("\n  ");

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
  <link rel="stylesheet" href="/assets/styles.css">
  ${schemaHtml}${gaSnippet()}
</head>
<body>
  <header class="site-header">
    <div class="container header-inner">
      <a class="brand" href="/">${escapeHtml(config.siteName)}</a>
      <nav class="site-nav" aria-label="Main navigation">
        <a href="/">Articles</a>
        <a href="/tools/">Tools</a>
        <a href="/about/">About</a>
      </nav>
    </div>
  </header>
  <main class="container">
    ${content}
  </main>
  <footer class="site-footer">
    <div class="container footer-inner">
      <div>&copy; ${new Date().getFullYear()} ${escapeHtml(config.siteName)}. Built for clarity, speed, and open web research.</div>
      <div class="footer-links">
        <a href="/about/">About</a>
        <a href="/privacy/">Privacy</a>
        <a href="/sitemap.xml">Sitemap</a>
        <a href="/llms.txt">llms.txt</a>
      </div>
    </div>
  </footer>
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

  // 1. Homepage
  const homeContent = `
    <section class="hero">
      <h1>${escapeHtml(config.siteName)}</h1>
      <p>${escapeHtml(config.tagline)}</p>
    </section>
    <h2 class="section-title">Latest Guides &amp; Comparisons</h2>
    <div class="card-list">
      ${posts
        .map(
          (p) => `
        <article class="card">
          <div class="card-meta"><span class="badge">${escapeHtml(p.category)}</span>Updated ${escapeHtml(p.updated)}</div>
          <h2><a href="${p.urlPath}">${escapeHtml(p.title)}</a></h2>
          <p>${escapeHtml(p.description)}</p>
        </article>`
        )
        .join("")}
    </div>
    <h2 class="section-title">Free AI Micro-Tools</h2>
    <div class="card-list">
      <article class="card">
        <div class="card-meta"><span class="badge">Free Utility</span>Interactive Calculator</div>
        <h3><a href="/tools/token-cost-calculator/">LLM Token &amp; API Cost Calculator</a></h3>
        <p>Estimate prompt token counts and compare input/output API costs across major AI models directly in your browser.</p>
      </article>
    </div>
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
                (item) => `<div class="faq-item">
                  <h3>${escapeHtml(item.q)}</h3>
                  <p>${renderInline(item.a)}</p>
                </div>`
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
        {
          "@type": "ListItem",
          position: 2,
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

    const articleContent = `
      <div class="breadcrumb"><a href="/">Home</a> / ${escapeHtml(post.category)}</div>
      <article>
        <header class="article-header">
          <h1>${escapeHtml(post.title)}</h1>
          <div class="article-meta">
            <span>By <strong>${escapeHtml(config.author.name)}</strong></span>
            <span>Published: ${escapeHtml(post.date)}</span>
            <span>Last updated: ${escapeHtml(post.updated)}</span>
          </div>
        </header>
        ${tldrHtml}
        ${tocHtml}
        <div class="prose">
          ${post.html}
        </div>
        ${faqHtml}
        <aside class="author-box">
          <strong>About ${escapeHtml(config.author.name)}</strong>
          <p>${escapeHtml(config.author.bio)}</p>
        </aside>
      </article>
    `;

    writeFileSafe(
      path.join(DIST_DIR, "posts", post.slug, "index.html"),
      renderLayout({
        title: post.title,
        description: post.description,
        canonicalPath: post.urlPath,
        schemaList,
        content: articleContent,
      })
    );
    sitemapUrls.push({ loc: `${SITE_URL}${post.urlPath}`, lastmod: post.updated });
  }

  // 3. Tools index page
  const toolsIndexContent = `
    <section class="hero">
      <h1>Free AI Micro-Tools</h1>
      <p>Fast, browser-based utilities with zero sign-up required.</p>
    </section>
    <div class="card-list">
      <article class="card">
        <div class="card-meta"><span class="badge">Free Utility</span>Updated ${today}</div>
        <h2><a href="/tools/token-cost-calculator/">LLM Token &amp; API Cost Calculator</a></h2>
        <p>Paste any prompt or draft to estimate token count and monthly API cost across popular LLM pricing tiers.</p>
      </article>
    </div>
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
    <div class="breadcrumb"><a href="/">Home</a> / <a href="/tools/">Tools</a> / Token &amp; Cost Calculator</div>
    <article>
      <header class="article-header">
        <h1>LLM Token &amp; API Cost Calculator</h1>
        <div class="article-meta">
          <span>Free browser-only tool (your text never leaves your device)</span>
          <span>Updated: ${today}</span>
        </div>
      </header>
      <div class="tldr-box">
        <strong>How it works</strong>
        Paste your prompt below to estimate English and CJK token counts and calculate per-request and monthly API costs instantly.
      </div>
      <section class="tool-panel">
        <div class="tool-field">
          <label for="promptInput">Paste your prompt or sample text</label>
          <textarea id="promptInput" rows="6" placeholder="Paste any prompt, system instruction, or article draft here..."></textarea>
        </div>
        <div class="tool-grid">
          <div class="tool-field">
            <label for="inputPrice">Input price ($ per 1M tokens)</label>
            <input id="inputPrice" type="number" step="0.01" min="0" value="0.50">
          </div>
          <div class="tool-field">
            <label for="outputTokens">Expected output tokens</label>
            <input id="outputTokens" type="number" step="50" min="0" value="600">
          </div>
          <div class="tool-field">
            <label for="outputPrice">Output price ($ per 1M tokens)</label>
            <input id="outputPrice" type="number" step="0.01" min="0" value="2.00">
          </div>
          <div class="tool-field">
            <label for="monthlyCalls">Requests per month</label>
            <input id="monthlyCalls" type="number" step="100" min="1" value="1000">
          </div>
        </div>
        <div class="tool-stats">
          <div class="stat-card">
            <div class="stat-label">Characters</div>
            <div class="stat-value" id="charCount">0</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Estimated Input Tokens</div>
            <div class="stat-value" id="tokenCount">0</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Cost per Request</div>
            <div class="stat-value" id="reqCost">$0.0000</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Estimated Monthly Cost</div>
            <div class="stat-value" id="monthlyCost">$0.00</div>
          </div>
        </div>
      </section>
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
        <div class="faq-item">
          <h3>Is my pasted text sent to any server?</h3>
          <p>No. All token estimates and cost calculations run 100% locally in your browser using JavaScript.</p>
        </div>
        <div class="faq-item">
          <h3>Why do actual billed tokens differ slightly from estimates?</h3>
          <p>Each model provider uses its own tokenizer vocabulary. This calculator gives a fast planning estimate within roughly 10–15% of exact billed tokens.</p>
        </div>
      </section>
    </article>
    <script>
      const els = {
        text: document.getElementById('promptInput'),
        inPrice: document.getElementById('inputPrice'),
        outTokens: document.getElementById('outputTokens'),
        outPrice: document.getElementById('outputPrice'),
        calls: document.getElementById('monthlyCalls'),
        charCount: document.getElementById('charCount'),
        tokenCount: document.getElementById('tokenCount'),
        reqCost: document.getElementById('reqCost'),
        monthlyCost: document.getElementById('monthlyCost')
      };
      function estimateTokens(str) {
        if (!str) return 0;
        const cjk = (str.match(/[\\u4e00-\\u9fff\\u3040-\\u30ff\\uac00-\\ud7af]/g) || []).length;
        const nonCjk = str.length - cjk;
        return Math.ceil(nonCjk / 4 + cjk * 1.6);
      }
      function update() {
        const text = els.text.value;
        const inTokens = estimateTokens(text);
        const outTokens = Math.max(0, Number(els.outTokens.value) || 0);
        const inPrice = Math.max(0, Number(els.inPrice.value) || 0);
        const outPrice = Math.max(0, Number(els.outPrice.value) || 0);
        const calls = Math.max(1, Number(els.calls.value) || 1);
        const costPerReq = (inTokens / 1e6) * inPrice + (outTokens / 1e6) * outPrice;
        els.charCount.textContent = text.length.toLocaleString();
        els.tokenCount.textContent = inTokens.toLocaleString();
        els.reqCost.textContent = '$' + costPerReq.toFixed(4);
        els.monthlyCost.textContent = '$' + (costPerReq * calls).toFixed(2);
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
      content: `
        <article class="prose">
          <h1>About ${escapeHtml(config.siteName)}</h1>
          <p>${escapeHtml(config.description)}</p>
          <h2>Editorial Standards</h2>
          <ul>
            <li><strong>Hands-on testing first:</strong> Every workflow and comparison is verified directly rather than recycled from press releases.</li>
            <li><strong>Clear structure:</strong> Every guide leads with a concise takeaway, structured comparison tables, and clear limitations.</li>
            <li><strong>Transparent updates:</strong> Pages display exact last-updated dates so readers and search engines know when data was checked.</li>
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
      content: `
        <article class="prose">
          <h1>Privacy Policy</h1>
          <p>Last updated: ${today}</p>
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
