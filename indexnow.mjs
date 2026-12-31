import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = path.join(__dirname, "site.config.json");
const SITEMAP_PATH = path.join(__dirname, "dist", "sitemap.xml");
const INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow";

function loadConfig() {
  const config = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
  const siteUrl = String(config.siteUrl || "").replace(/\/+$/, "");
  const indexNowKey = String(config.indexNowKey || "").trim();
  if (!siteUrl) throw new Error("Missing siteUrl in site.config.json");
  if (!/^[a-zA-Z0-9-]{8,128}$/.test(indexNowKey)) {
    throw new Error("Missing or invalid indexNowKey in site.config.json");
  }
  return {
    siteUrl,
    host: new URL(siteUrl).host,
    key: indexNowKey,
    keyLocation: `${siteUrl}/${indexNowKey}.txt`,
  };
}

function readSitemapUrls() {
  if (!fs.existsSync(SITEMAP_PATH)) {
    throw new Error(`Sitemap not found at ${SITEMAP_PATH}. Run "node build.mjs" first.`);
  }
  const xml = fs.readFileSync(SITEMAP_PATH, "utf8");
  const urls = [];
  const re = /<loc>([^<]+)<\/loc>/g;
  let match;
  while ((match = re.exec(xml)) !== null) {
    urls.push(match[1].trim());
  }
  return [...new Set(urls)];
}

function resolveUrlsFromGit(siteUrl) {
  let diffOutput = "";
  try {
    diffOutput = execSync("git diff --name-only HEAD~1 HEAD", {
      cwd: __dirname,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  } catch {
    return readSitemapUrls();
  }

  if (!diffOutput) return [];

  const changedFiles = diffOutput.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const urls = new Set();
  let structuralChange = false;

  for (const file of changedFiles) {
    const postMatch = file.match(/^content\/posts\/([^/]+)\.md$/);
    if (postMatch) {
      const slug = postMatch[1];
      const absPost = path.join(__dirname, file);
      if (fs.existsSync(absPost)) {
        urls.add(`${siteUrl}/posts/${slug}/`);
      }
      urls.add(`${siteUrl}/`);
      urls.add(`${siteUrl}/articles/`);
      continue;
    }

    if (file === "build.mjs" || file === "site.config.json") {
      structuralChange = true;
    }
  }

  if (urls.size > 0) {
    return [...urls];
  }
  if (structuralChange) {
    return readSitemapUrls();
  }
  return [];
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchStatus(url) {
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      headers: { "User-Agent": "aiworkflownotes-indexnow/1.0" },
      signal: AbortSignal.timeout(10000),
    });
    const text = await res.text();
    return { status: res.status, text };
  } catch (err) {
    return { status: 0, text: "", error: err.message };
  }
}

async function waitForDeployment({ keyLocation, key, urlList }, maxWaitSec = 120) {
  const deadline = Date.now() + maxWaitSec * 1000;
  const urlsToVerify = urlList.slice(0, 10);
  let attempt = 0;

  while (Date.now() < deadline) {
    attempt++;
    const keyRes = await fetchStatus(keyLocation);
    const keyReady = keyRes.status === 200 && keyRes.text.trim() === key;

    let pagesReady = true;
    let pendingUrl = null;
    if (keyReady) {
      for (const u of urlsToVerify) {
        const res = await fetchStatus(u);
        if (res.status !== 200) {
          pagesReady = false;
          pendingUrl = `${u} (HTTP ${res.status})`;
          break;
        }
      }
    }

    if (keyReady && pagesReady) {
      console.log(`[IndexNow] Live deployment verified on attempt ${attempt} (${keyLocation} + ${urlsToVerify.length} URL(s) returned HTTP 200).`);
      return;
    }

    const reason = !keyReady
      ? `key file not live yet (${keyLocation} -> HTTP ${keyRes.status})`
      : `page not live yet: ${pendingUrl}`;
    console.log(`[IndexNow] Waiting for Cloudflare Pages deploy (attempt ${attempt}): ${reason}`);
    await sleep(5000);
  }

  throw new Error(`Timed out after ${maxWaitSec}s waiting for live deployment (${keyLocation}).`);
}

async function submitToIndexNow({ host, key, keyLocation, urlList, dryRun }) {
  const payload = {
    host,
    key,
    keyLocation,
    urlList,
  };

  console.log(`[IndexNow] Target endpoint: ${INDEXNOW_ENDPOINT}`);
  console.log(`[IndexNow] Key location:    ${keyLocation}`);
  console.log(`[IndexNow] URLs (${urlList.length}):`);
  for (const u of urlList) {
    console.log(`  - ${u}`);
  }

  if (dryRun) {
    console.log("[IndexNow] Dry run enabled; skipping network POST.");
    return;
  }

  const res = await fetch(INDEXNOW_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json; charset=utf-8",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  });

  const body = await res.text();
  if (res.status === 200 || res.status === 202) {
    console.log(`[IndexNow] SUCCESS (HTTP ${res.status})${body ? `: ${body}` : ""}`);
    return;
  }

  throw new Error(`IndexNow submission failed (HTTP ${res.status}): ${body || res.statusText}`);
}

async function main() {
  const args = process.argv.slice(2);
  const fromGit = args.includes("--from-git");
  const allFlag = args.includes("--all");
  const waitFlag = args.includes("--wait");
  const dryRun = args.includes("--dry-run");
  const explicitUrls = args.filter((a) => a.startsWith("http://") || a.startsWith("https://"));

  const { siteUrl, host, key, keyLocation } = loadConfig();

  let urlList = [];
  if (explicitUrls.length > 0) {
    urlList = [...new Set(explicitUrls)];
  } else if (fromGit && !allFlag) {
    urlList = resolveUrlsFromGit(siteUrl);
  } else {
    urlList = readSitemapUrls();
  }

  if (urlList.length === 0) {
    console.log("[IndexNow] No changed content URLs to submit; exiting cleanly.");
    return;
  }

  if (waitFlag) {
    await waitForDeployment({ keyLocation, key, urlList }, 120);
  }

  await submitToIndexNow({ host, key, keyLocation, urlList, dryRun });
}

main().catch((err) => {
  console.error(`[IndexNow] ERROR: ${err.message}`);
  process.exit(1);
});
