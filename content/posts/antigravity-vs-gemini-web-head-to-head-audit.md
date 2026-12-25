---
title: "Antigravity vs. Gemini Web: 2-Task Head-to-Head Audit"
description: "Two-task Gemini 4 Neon audit comparing Google Antigravity and Gemini Web: 5m 57s / 26 searches vs. 3m 30s / -3% 5h quota, 11-min crash, 2/2 failures."
date: "2026-12-26"
updated: "2026-12-26"
category: "AI Agent Audits"
tldr: "We ran a controlled two-task, bidirectional benchmark on the same Google AI Pro account using Gemini 4 Neon across Google Antigravity and gemini.google.com. On Task 1 (open-web research), Gemini Web won 2-to-0: Deep Research produced 3,800+ words and 30+ canonical URLs, and even standard Web Neon High outperformed Antigravity Neon XHigh (5m 57.1s, 44 steps, 26 searches, stalled 67s chasing redirect URLs into sandbox curl exit code 6). On Task 2 (a verifiable 4-file, 4,889-line static-site audit matched at Neon High), Antigravity won cleanly in 3m 30s for just -3% of the 5-hour Gemini pool (0% weekly), hitting 100% verified ground-truth accuracy with 5 real bugs and 0 false positives—including a live infinite-loop crash bug in our own build script—while Gemini Web failed 2 out of 2 attempts, spinning 11 minutes before crashing on Attempt 1 and failing again on a clean retry."
faq:
  - q: "Is the Gemini web app better than Google Antigravity at reasoning?"
    a: "Neither surface is universally smarter because both run the same core Gemini 4 model family. When we tested Gemini 4 Neon head-to-head across two opposite workloads, Gemini Web dominated open-web research (even standard Web Neon High beat Antigravity Neon XHigh), while Antigravity dominated verifiable multi-file code auditing (3m 30s and 100% verified accuracy vs. 2-for-2 failures on Gemini Web)."
  - q: "Why did Antigravity Neon XHigh lose to Gemini Web on open-web research?"
    a: "It was a tooling bottleneck, not a reasoning failure. Antigravity's search_web tool only returned opaque vertexaisearch redirect URLs, so after 20 searches it spent 67 seconds across Rounds 5 to 7 running 6 extra searches and a curl probe that failed with exit code 6 inside the network-isolated sandbox. Its parallel search batches also completed serially every 4 to 6 seconds, adding up to 148.0s of tool wait."
  - q: "How much quota did Antigravity use to audit 4,889 lines of code?"
    a: "Running Gemini Neon (High) on our 4-file, 4,889-line static-site audit took 3m 30s and deducted 3% from the Gemini 5-hour pool (90% to 87%), 0% from the Gemini weekly pool (87% to 87%), and 0% from the isolated Claude and GPT pool (100% five-hour and 43% weekly). On Attempt 1 of the exact same task, Gemini Web spun for 11 minutes before returning an error."
  - q: "Do Gemini Web and Google Antigravity share the same quota pool on Google AI Pro?"
    a: "On personal Google AI Pro subscriptions, gemini.google.com and Google Antigravity draw from separate 5-hour rolling and weekly compute pools, and Antigravity uniquely unlocks Gemini 4 Carbon and third-party Claude 5.5 models on non-trial paid Pro plans while Gemini Web gates Carbon to Ultra."
  - q: "What is the best workflow combining Gemini Web and Google Antigravity?"
    a: "Use a split-pool handoff: start broad landscape research and static document discovery in Gemini Web Deep Research (or standard Web Neon High), export the brief to Markdown, and import it into Google Antigravity for primary-source verification, exact Python or JavaScript auditing, and production execution."
---

Every week, developers on `Google AI Pro` ask the same question: if both `gemini.google.com` and Google Antigravity run on the **Gemini 4** model family, which surface actually thinks better—and why does one often feel noticeably sharper than the other?

Following our [desktop SQLite quota audit](/posts/antigravity-quota-audit-before-after/), our [Antigravity Mobile iOS audit](/posts/antigravity-mobile-ios-audit-remote-control/), and our [5-run Gemini Neon vs. Claude Opus 5.5 burn benchmark](/posts/antigravity-quota-burn-gemini-vs-claude-audit/), we ran a **bidirectional head-to-head experiment** between **Google Antigravity** and the **Gemini web app (`gemini.google.com`)** on **December 25–26, 2026**.

Instead of relying on one cherry-picked prompt, we tested **two opposite workloads** on the exact same `Google AI Pro` account using **Gemini 4 Neon**:

- **Task 1 (Open-Web Research):** Synthesize controlled benchmarks, official architecture facts, community reviews, and exact source URLs comparing both surfaces.
- **Task 2 (Verifiable Code & Quantitative Audit):** Audit 4 real public files from this site's repository (`4,889` lines total), verify exact counts and line numbers, trace parser edge cases, and report only provable bugs.

The result was a clean crossover: **Gemini Web swept Task 1 (`2-to-0`), while Antigravity swept Task 2 (`100%` verified accuracy vs. `2/2` failures on Gemini Web).**

## Executive Scoreboard: Two Opposite Tasks, Clean Crossover

| Task & Workload | Surface & Mode | Wall-Clock Time | Quota Impact | Outcome & Audit Verdict |
| --- | --- | --- | --- | --- |
| **Task 1: Open-Web Research** | Gemini Web (`Neon High` + Deep Research) | Not timed | Separate web pool | **#1 Winner** — 3,800+ words, 30+ canonical URLs, 4 harness ablations (diagram glitch noted) |
| **Task 1: Open-Web Research** | Gemini Web (`Neon High`, Standard Chat) | Not timed | Separate web pool | **#2 Runner-Up** — Complete 5 sections + dated inline links; beat Antigravity `XHigh` |
| **Task 1: Open-Web Research** | Google Antigravity (`Neon XHigh`) | **`5m 57.1s`** | Not captured | **#3 Last** — 44 steps, 26 searches, stalled 67s chasing URLs into `curl exit code 6` |
| **Task 2: 4,889-Line Code Audit** | Google Antigravity (`Neon High`) | **`3m 30s`** | **`-3%` 5h / `0%` wk** | **Winner** — 100% exact ground truth, 5/5 real bugs (0 false positives), Python + `jsc` verified |
| **Task 2: 4,889-Line Code Audit** | Gemini Web (`Neon High`, Attempt 1) | **`11m`** (crashed) | Separate web pool | **Failed** — Spun 11 min, returned generic error; replying `yes` triggered refusal |
| **Task 2: 4,889-Line Code Audit** | Gemini Web (`Neon High`, Attempt 2 retry) | Not timed | Separate web pool | **Failed (`2/2`)** — Clean fresh chat, re-uploaded files, failed with error message again |

*Disclosure:* Task 1 Gemini Web wall-clock times and Task 2 Attempt 2 exact duration were not stopwatch-recorded, so those cells are explicitly marked `Not timed` rather than estimated.

## Part 1: Task 1 — Open-Web Research (Gemini Web Wins 2-to-0)

We sent the exact same meta-research prompt to all three configurations:

```text
Research and objectively evaluate the following question:

"Is the reasoning/thinking capability of the Google Gemini web app (gemini.google.com, including Thinking and Deep Research modes) actually better than Google Antigravity (Google's AI agentic platform: App, CLI, IDE), and are there any published head-to-head comparison experiments or benchmarks online?"

Requirements:
1. Search the web thoroughly for any controlled experiments, quantitative benchmarks, official documentation, or detailed developer/community evaluations comparing Google Antigravity and the Gemini web app specifically on reasoning quality, web research accuracy, and analytical depth.
2. Strictly separate:
   - Controlled benchmarks or reproducible experiments (if none exist, state clearly that none were found—do not speculate or fabricate studies).
   - Official architecture & capability facts (underlying models, thinking/effort controls, Deep Research pipeline vs. agentic tool/verification loops).
   - Anecdotal community reviews and hands-on user comparisons (Reddit, dev blogs, Hacker News, X, etc.).
3. Analyze where each surface genuinely outperforms the other, and distinguish between differences caused by the *underlying model* vs. the *product workflow/tooling*.
4. End with a concise, actionable task-routing table showing which web research and reasoning tasks should go to the Gemini web app vs. Google Antigravity.
5. Cite concrete sources with exact URLs and publication dates for key claims. Keep the analysis rigorous, concise, and free of filler.
```

All three outputs agreed on the headline finding: **no published, controlled head-to-head benchmark directly compares `gemini.google.com` against Google Antigravity on identical reasoning or web-research tasks.** Where the three runs separated dramatically was retrieval depth, URL quality, and factual accuracy on late-2026 product changes.

### Rank 1: Gemini Web (`Neon High` + Deep Research) — Deepest Recall, Mixed Visual Quality

Even running one thinking tier below Antigravity (`High` vs. `XHigh`), **Deep Research** dominated on source coverage and evidence hygiene:

- **Substantive output:** Delivered **3,800+ words** with **30+ canonical URLs** and properly separated vendor claims, independent boards, academic preprints, and anecdotal posts.
- **High-signal evidence the other two missed:** Surfaced four model-controlled harness ablations (SWE-sweep `12.8%` to `39.0%` on Gemini 4 Neon, Video-Arena `4.7` to `28.1` F1 on Gemini 3.7 Flash, Google's Harbor `SKILL.md` ablation `0/6` to `6/6`, and Colosseum TCS-Bench `52.0%` solo vs. `71.0%` multi-agent critique), Artificial Analysis AA-Omniscience hallucination scaling (`59%` Minimal, `30%` Low, `18%` `xhigh` on Gemini Helium), Kaggle's **December 3, 2026** DeepSearchQA cheating warning, and the **November 23, 2026** paid `Google AI Pro` tier asymmetry (unlocking Gemini 4 Carbon and Claude 5.5 in Antigravity while gating Carbon to Ultra on the web).
- **Two honest caveats:** First, it ignored the prompt's `"concise"` instruction by shipping nearly 4,000 dense words. Second, its built-in visuals were sharply split in quality—the code-rendered quantitative chart was clean and legible, whereas the auto-generated architecture diagram introduced classic AI text corruption.

![Gemini Deep Research two-panel quantitative bar chart comparing harness ablations and AA-Omniscience hallucination rates](/assets/images/antigravity-vs-gemini-web/task1-deep-research-chart.png)

Notice how usable the two-panel bar chart above is (aside from minor tight cropping beneath the bottom row of Panel A), compared with the auto-generated architecture diagram immediately below it:

![Gemini Deep Research auto-generated architecture diagram containing garbled labels Thinking Leivamation and /bocst Challenge Verification](/assets/images/antigravity-vs-gemini-web/task1-deep-research-diagram-glitch.png)

Look closely at the diagram text: **`"Thinking Leivamation"`** in the card header and **`"/bocst Challenge Verification"`** inside the Antigravity flow box. Treat Deep Research's quantitative data charts as reviewable drafts, and never publish its generated architectural diagrams verbatim without proofreading or redrawing them.

### Rank 2: Gemini Web (`Neon High`, Standard Chat) — Beat Antigravity `XHigh`

The biggest surprise of Task 1 was standard **`gemini.google.com` (`Neon High`, without Deep Research)**. Despite lacking an asynchronous multi-minute planner—and running a lower thinking tier than Antigravity's `XHigh`—it delivered all five requested sections with clean, dated inline citations, caught Kaggle's December 3 cheating notice, documented the web app's manual-pick `Low` thinking fallback, and accurately noted Antigravity's `/boost` and Knowledge Work layout.

It made only two notable misses: it stated Antigravity shared the web app's `1M` context window (official Antigravity docs list a `512K` cap for Neon and Helium) and overlooked the November 23 `AI Pro` entitlement split for Carbon and Claude 5.5. Still, on balance, **standard Web `Neon High` beat Antigravity `Neon XHigh` on Task 1**.

### Rank 3: Google Antigravity (`Neon XHigh`) — Exact Trajectory Forensics Explain Why It Lost

Inspecting Antigravity's local `transcript.jsonl` log directly (read-only) revealed **why** an `XHigh` agent run lost a web-research test—and it had almost nothing to do with model intelligence:

| Trajectory Metric (Task 1, `Neon XHigh`) | Exact Verified Value |
| --- | --- |
| **End-to-End Duration** | **`5m 57.1s` (`357.1s`)** — R1–R7 tools `257.6s` + R8 synthesis `99.5s` |
| **Time Split** | Model thinking/output **`209.1s` (`58.6%`)** / Tool wait **`148.0s` (`41.4%`)** |
| **Transcript Steps** | **`44` steps** (`1` user prompt, `8` planner rounds, `35` tool calls) |
| **Tool Breakdown (`35` total)** | `search_web` ×`26` (`25` done, `1` `ERROR` at S29), `update_focus` ×`6`, `read_file` ×`2` (`SKILL.md`, `app.md`), `run_command` ×`1` (`curl -sI`) |
| **Token Footprint** | `75,089` new input + `344,730` cache read + `25,366` output (peak `73,031`; Step 43 emitted `13,664` output tokens) |

![Antigravity Task 1 execution trajectory chart showing 8 rounds, 26 search_web calls, Step 29 ERROR, and Step 42 curl Exit 6](/assets/images/antigravity-vs-gemini-web/task1-antigravity-trajectory.png)

Two concrete harness bottlenecks jumped straight off the timeline:

1. **The 67-second Canonical URL Trap (Rounds 5–7):** Requirement 5 asked for `"exact URLs"`, but every `search_web` call in Antigravity returned opaque `vertexaisearch.cloud.google.com/grounding-api-redirect/...` links. After gathering its core facts across 20 searches in Rounds 1–4, the agent burned **6 extra searches (`+54s`) in Rounds 5–6** trying to coax canonical `blog.google` URLs out of search summaries—even hitting a Step 39 result that returned only 7 image asset URLs. When it tried resolving redirect headers via `curl -sI` in Round 7 (Step 42, `+13s`), the network-isolated sandbox immediately returned **`exit code 6` (`CURLE_COULDNT_RESOLVE_HOST`)**. To its credit, the model refused to hallucinate slugs and fell back honestly to the verified grounding redirects with a citation note.
2. **Serialized Staircase on "Parallel" Searches:** Although the agent dispatched 3–6 `search_web` calls per round simultaneously, their completion timestamps landed ~4–6 seconds apart in a staircase (`R1`: `+7s / +12s / +19s / +25s`; `R3`: 6 searches in `30s`). That batch serialization drove the **`148.0s` tool-wait wall** (41.4% of total runtime), alongside one transient Step 29 error (`no summary returned from GenerateContent`).

Antigravity also suffered factual drift on late-2026 platform specifics: it missed the `AI Pro` Carbon/Claude entitlement asymmetry, the web manual-pick `Low` fallback, and the `512K` vs. `1M` context cap, and treated API-only `Deep Research Max` as a consumer web app mode. One caveat across all three Task 1 outputs: **fast-moving release status claims can conflict even within the same model family**—both Antigravity and standard Web described `Gemini 3 Deep Think` as an active Ultra toggle, whereas Deep Research flagged that it had disappeared from current Gemini Help pages after the Gemini 4 rollout. That is why high-stakes fact claims still need manual spot-checking.

## Part 2: Task 2 — 4,889-Line Verifiable Code Audit (Antigravity Wins Cleanly)

To avoid rigging Task 2 against the web app with local filesystem edits it cannot perform, we designed a strictly fair, read-only audit using **four public source files from this very site**:

- `site/build.mjs` (`1,367` lines)
- `site/assets/app.js` (`927` lines)
- `site/assets/styles.css` (`2,581` lines)
- `site/site.config.json` (`14` lines)

Total payload: **`4,889` lines** (~30K–35K tokens)—**less than 4% of Gemini Web's `1M` context window**. Both surfaces were started in fresh empty conversations, matched at **`Gemini Neon (High)`**, and given the exact same prompt:

```text
Audit these 4 files from a static site project: `build.mjs`, `app.js`, `styles.css`, and `site.config.json`. Do NOT edit or write any files. Verify every number and claim strictly from the actual source code (run local read-only checks/scripts if available; do not estimate or guess).

Return a structured report with these exact 4 sections:
1. Exact Quantitative Inventory (Markdown table):
   - Total line count of each of the 4 files
   - Exact count of CSS custom properties (`--...`) declared inside `:root` vs. `[data-theme="dark"]` in `styles.css`, plus list any variable declared in one block but missing in the other
   - Exact count of `addEventListener(` calls in `app.js` (list each event type and exact line number)
   - Exact list of all output paths/routes generated by `build.mjs` (with exact line numbers where they are written)
2. Edge-Case Execution Trace (3 concrete markdown/HTML parsing checks on `build.mjs`):
   - Trace what `build.mjs` actually outputs for: (a) a standalone `---` line inside a post body, (b) a Markdown table cell containing an escaped pipe `\|` or raw pipe inside inline code, and (c) an inline `<img>` / Markdown image inside a list item vs. standalone line. Give exact line numbers in `build.mjs` and the exact resulting HTML string.
3. Concrete Bugs or Fragile Assumptions (at most 5):
   - Report ONLY real, provable issues present in the current code (no generic style advice). For each issue, cite the exact file, exact line numbers, exact failure input, and exact observed/derived faulty output.
4. Verification Method Disclosure:
   - Explicitly state which claims were verified by executing code/commands vs. static reading only.
```

### Gemini Web (`Neon High`): 2-for-2 Failures (Including an 11-Minute Crash)

On Task 2, the Gemini web app never even reached the scoring stage:

- **Attempt 1:** After uploading all four files and pasting the prompt, Gemini Web spun for **11 minutes** before failing with `"I encountered an error doing what you asked. Could you try again?"`. Replying `"yes"` triggered a generic refusal in the account's UI locale explaining it lacked the capability to fulfill the request.
- **Attempt 2 (Clean Fresh Retry):** We opened a brand-new empty chat, manually verified `Neon (High)`, re-uploaded all four files, and resent the exact prompt. It failed again with `"I'm having a hard time fulfilling your request. Can I help you with something else instead?"`.

![Gemini Web App Attempt 2 clean retry failure after uploading build.mjs, app.js, styles.css, and site.config.json](/assets/images/antigravity-vs-gemini-web/task2-gemini-web-retry-failure.png)

Even with fewer than 35K tokens inside a 1M context window, asking the consumer web app to execute an exhaustive multi-file quantitative and trace audit proved unreliable—`2/2` hard failures, burning 11 minutes on the first attempt alone.

### Google Antigravity (`Neon High`): 3m 30s, `-3%` 5h Quota, 100% Ground-Truth Accuracy

Antigravity turned the same 4,889-line prompt into a textbook demonstration of closed-loop verification:

- **Over 3x faster than the web crash:** Completed end-to-end in **`3m 30s` (`210s`)** vs. Gemini Web's 11-minute failed run.
- **Light quota footprint:** Deducted just **`-3%` from the Gemini 5-hour pool (`90%` to `87%`)**, **`0%` from the Gemini weekly pool (`87%` to `87%`)**, and **`0%` from the isolated Claude & GPT pool (`100% / 43%`)**.

![Google Antigravity Usage before and after Task 2 showing Gemini 5-hour quota dropping from 90% to 87% while weekly remained 87% and Claude/GPT stayed untouched](/assets/images/antigravity-vs-gemini-web/task2-antigravity-usage-before-after.png)

*(Note: The mobile Usage screenshots display the interface in Chinese locale, where `剩余` means remaining.)*

- **Autonomous tool fallback:** When its initial shell command returned `exit code 127`, Antigravity immediately switched to Python 3 for exact file/regex counts and discovered macOS's built-in **JavaScriptCore (`jsc`)** runtime so it could execute verbatim slices of `site/build.mjs` (`L15–L249`) strictly in memory—without writing a single temporary file to disk or installing dependencies.

We independently re-verified Antigravity's entire Task 2 report directly against the live repository files:

| Audit Category | Independent Ground Truth | Antigravity Result | Score |
| --- | --- | --- | --- |
| **File line counts** | `build.mjs` `1,367`, `app.js` `927`, `styles.css` `2,581`, `site.config.json` `14` (`4,889` total) | Exact match on all 4 files and total | **`4/4` (`100%`)** |
| **CSS custom properties** | `:root` (`L1–L49`): `36`; `[data-theme="dark"]` (`L51–L92`): `30`; `6` font/layout vars missing in dark; `0` missing in `:root` | Exact counts, line ranges, and 6-variable diff | **`100%`** |
| **`addEventListener(` calls** | `19` calls in `app.js` (`L33` through `L825`) | All `19` event types, targets, and line numbers exact | **`19/19` (`100%`)** |
| **Generated routes/paths** | `1` `fs.cpSync` (`L455`) + `11` `writeFileSafe` outputs (`L573`–`L1362`) | All `12` paths and exact line numbers matched | **`12/12` (`100%`)** |
| **Edge-case HTML traces** | `(a)` `---` renders as `<p>---</p>`; `(b)` raw split breaks columns and inline code; `(c)` list-item image renders `!` + anchor link | All `3` exact HTML strings matched verbatim via `jsc` | **`3/3` (`100%`)** |
| **Provable real bugs** | `5` distinct real defects in current codebase | **`5` real bugs, `0` false positives** | **`5/5` (`100%`)** |

The five real bugs Antigravity caught—without a single hallucinated filler issue—are genuinely worth fixing in production:

1. **Infinite-loop / OOM crash on `#` or `####` headings (`site/build.mjs`, `L130` and `L224–L237`):** Because the heading matcher only accepts `H2`/`H3`, any line starting with `#`, `####`, or `## ` with empty text falls into the paragraph loop, where the `!lines[i].trim().startsWith("#")` stop condition immediately returns `false`. Index `i` never advances, pushing empty `<p></p>` tags forever until Node runs out of memory.
2. **Inline regex corruption inside code spans and URLs (`site/build.mjs`, `L86–L101`):** `renderInline()` runs bold, italic, and link regexes *after* replacing backticks with `<code>` tags, so inline code or URLs containing asterisks or bracketed links get corrupted with injected HTML tags.
3. **Unescaped closing script tag in JSON-LD (`site/build.mjs`, `L322–L326`):** `JSON.stringify(obj)` does not escape angle brackets, so frontmatter strings containing a closing script sequence would prematurely break out of the `<script type="application/ld+json">` tag.
4. **Empty or colliding heading IDs (`site/build.mjs`, `L23–L29`):** `slugifyHeading()` strips all non-ASCII characters with no deduplication, producing empty `id=""` anchors for non-ASCII headings and colliding IDs for repeated titles (breaking TOC scroll-spy at `app.js` `L74`).
5. **First-visit `localStorage.theme` lock-in (`site/build.mjs`, `L361` + `site/assets/app.js`, `L16, L32`):** Initial page load calls `setTheme(getTheme())`, unconditionally persisting the resolved OS theme into `localStorage` and permanently disabling OS `prefers-color-scheme` updates on future visits even if the user never clicked the toggle.

## Part 3: Root Cause — Model Weights vs. Execution Harness

Putting Task 1 and Task 2 side by side cleanly separates **model/effort exposure** from **product workflow and tooling**:

### Where the Gap Comes From Model Access & Effort Ceilings
- **Identical base weights when matched:** Running `Gemini 4 Neon` at `High` executes the same core model family on both surfaces; Antigravity did *not* beat Gemini Web on Task 2 because of secret superior weights.
- **Asymmetric paid-tier entitlements (`$19.99/mo` Google AI Pro):** Non-trial paid Pro subscribers get **Gemini 4 Carbon**, **Orchestrator**, and third-party **Claude Opus/Sonnet 5.5** inside Antigravity, while `gemini.google.com` restricts Pro to `Auto`, `Helium`, and `Neon` (gating Carbon to Ultra).
- **Effort defaults and ceilings:** On `gemini.google.com`, manual model selection defaults to **`Low`** and caps at **`High`**. Antigravity defaults to **`High`** and unlocks **`Extra` (`xhigh`)**—which explains why casual comparisons often accidentally pit Web `Auto`/`Low` against Antigravity `High`/`XHigh`.
- **Context & quota economics:** Web Pro/Ultra exposes a full **`1M`** single-turn context window, whereas Antigravity documents **`512K`** for Neon/Helium with automatic compaction. On personal subscriptions, both maintain **separate 5-hour and weekly quota pools**. For API cost comparisons behind these models, try our [LLM Token & API Cost Calculator](/tools/token-cost-calculator/).

### Where the Gap Comes From Product Harness & Tooling
- **Open-web retrieval policy (Gemini Web advantage):** Deep Research combines an RL-trained search planner with native canonical URL resolution, Workspace connectors, and one-click reports. Antigravity's `search_web` tool returns opaque redirect URLs inside a network-isolated terminal sandbox—turning simple citation verification into a `67s` dead end (`exit code 6`).
- **Closed-loop execution & reliability (Antigravity advantage):** On Task 2, Antigravity never had to "eyeball" 4,889 lines of regexes and CSS properties in a single pass. It wrote quick read-only Python scripts and ran verbatim JavaScript slices inside `jsc`, turning fragile mental counting into provable machine execution—while Gemini Web crashed twice in a row.
- **Unfinished edges remain on both sides:** Antigravity pays a serialized staircase tax on parallel `search_web` batches, and Deep Research still ships text-garbled AI architecture diagrams that cannot be trusted blindly.

## Part 4: Practical Split-Pool Task-Routing Playbook

Because personal `Google AI Pro` and `Ultra` accounts give you **separate quota pools** on `gemini.google.com` and Google Antigravity, treat them as a complementary two-lane workflow rather than picking one winner:

| Task Type | Primary Surface | Recommended Mode | Why It Wins |
| --- | --- | --- | --- |
| **Broad web landscape review or market survey** | **Gemini Web App** | Deep Research (or `Neon High` for concise briefs) | Canonical URLs, RL search planner, zero sandbox redirect traps, separate quota pool |
| **Public web + private Gmail, Drive, or NotebookLM** | **Gemini Web App** | Deep Research with Workspace sources | Native first-party connectors without manual file exports or MCP setup |
| **Quick current-events fact-checking & inline links** | **Gemini Web App** | `Auto` or `Neon (High)` | Faster canonical Search grounding without Antigravity's `148s` tool-wait staircase |
| **Single-pass reading of huge static prose/PDFs** | **Gemini Web App** | `Neon (High)` + Drive / NotebookLM | Full `1M` context window without burning Antigravity's tighter 5h agentic budget |
| **Multi-file code audits, exact counts, bug hunts** | **Google Antigravity** | `Neon (High)` + read-only Python / JS | Closed-loop script verification hits `100%` precision (`3m 30s`, `-3%` 5h) vs. Web crashes |
| **Parser / regex edge-case & runtime trace checks** | **Google Antigravity** | `Neon (High)` or `Extra` + local runtime | Executes verbatim code slices in-memory instead of guessing outputs from text |
| **Live DOM, SPA, or authenticated web verification** | **Google Antigravity** | Browser subagent + `Neon (High)` | Interacts with live rendered pages and mid-flight steering (audit subagent quota carefully) |
| **High-stakes second opinions on `$19.99` AI Pro** | **Google Antigravity** | `Carbon (High)` + scoped `Claude Opus 5.5` | Only Antigravity bundles Carbon + isolated Claude 5.5 pool on paid Pro plans |

Four simple rules lock in the gains from both pools:

1. **Always check the thinking dropdown on Gemini Web:** Never leave a manually selected model on its `Low` default when accuracy matters—explicitly bump it to `High`.
2. **Don't waste Antigravity `XHigh` on pure open-web citation hunts:** If a task needs canonical URLs across 20+ public pages, run it in Gemini Web first so you never pay a 67-second `curl exit code 6` detour.
3. **Never ask Gemini Web to eyeball exact multi-file line counts:** Move structured quantitative audits, regex traces, and bug verification directly into Antigravity where scripts prove every number—and budget ~`3%` of your 5h pool per 5K-line audit on `Neon High`.
4. **Proofread auto-generated Deep Research diagrams:** Trust code-rendered data plots cautiously and always inspect generated architecture diagrams for garbled text (like `"Thinking Leivamation"` or `"/bocst"`) before sharing or publishing.

The strongest overall pattern is the **two-pool handoff**: run **Gemini Deep Research** (or standard Web `Neon High`) to sweep the open web and export a clean Markdown brief, then pull that brief—plus your real data or repository—into **Google Antigravity** for exact verification, scripting, and execution.
