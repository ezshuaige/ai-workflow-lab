# AI Workflow Lab — 极简静态 SEO/GEO 独立站

这是一个**零依赖（无需 `npm install`）**的纯 Node.js 静态站点生成器，专门为学习与实战 **SEO + GEO** 设计。

## 目录结构

- `site.config.json` — 网站名称、域名、作者信息、GA4 ID 配置（改完域名后记得更新这里的 `siteUrl`）
- `content/posts/*.md` — **你发文章的地方**，每新增一个 `.md` 文件就是一篇新文章
- `assets/styles.css` — 全站极简样式表
- `build.mjs` — 一键编译脚本（自动生成全部 HTML、目录 TOC、JSON-LD Schema、`robots.txt`、`sitemap.xml`、`llms.txt`）
- `serve.mjs` — 本地预览服务器
- `dist/` — 编译生成的最终静态网页目录（部署到 Cloudflare Pages 时指向这个目录）

---

## 日常使用（3 条命令）

1. **生成静态网站**：
   ```bash
   node build.mjs
   ```
2. **本地预览效果**：
   ```bash
   node serve.mjs
   ```
   然后在浏览器打开 `http://localhost:4321`。

3. **发新文章**：
   在 `content/posts/` 下新建一个英文文件名（如 `my-first-guide.md`），顶部按现有文章写好 `title`、`description`、`date`、`updated`、`tldr`、`faq`，再运行 `node build.mjs` 即可。

---

## 上线到 Cloudflare Pages（免费）

1. 在 GitHub 新建一个仓库（例如 `ai-workflow-lab`），把本 `site/` 目录推送上去。
2. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com/) → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**，选择你的 GitHub 仓库。
3. 构建设置填写：
   - **Build command**: `node build.mjs`
   - **Build output directory**: `dist`
4. 点击 **Save and Deploy**，约 30 秒后就会获得免费网址（`https://你的项目名.pages.dev`）。
5. 拿到网址（或绑定自定义域名）后，把 `site.config.json` 里的 `siteUrl` 改成正式网址，再推一次 GitHub，最后把正式网址提交到 **Google Search Console** 和 **Bing Webmaster Tools** 即可。
