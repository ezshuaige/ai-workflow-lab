---
title: "Antigravity Quota Burn: Gemini Neon vs. Claude Opus 5.5 (14x Gap)"
description: "41-session Google Antigravity SQLite audit plus a 5-run live quota burn test: Claude Opus 5.5 burned 14% 5h/7% weekly vs. ~1%/0.25% on Gemini Neon."
date: "2026-12-23"
updated: "2026-12-23"
category: "AI Agent Audits"
tldr: "We audited 7 days of Google Antigravity usage (41 sessions, 1,433 generations, 170.3 MB of SQLite logs) and ran a controlled 5-run read-only benchmark against the live Usage dashboard. Across identical 8-step, 1,381-line code audits, all four Gemini Neon thinking tiers combined burned 4% of the 5-hour pool and 1% of the weekly pool (~1% 5h and ~0.25% weekly per run), whereas a single Claude Opus 5.5 (Medium) run burned 14% of the Claude/GPT 5-hour pool and 7% of the entire weekly pool—with 100% strict isolation between the two pools. Meanwhile, our weekly log audit revealed two silent desktop leaks: tier creep from Medium into High/XHigh and 13 browser subagents consuming 48.0% of all generations while bypassing global GEMINI.md rules."
faq:
  - q: "Does Claude Opus 5.5 burn Google Antigravity quota faster than Gemini Neon?"
    a: "Yes, dramatically faster. On an identical read-only 1,381-line code audit (8 steps, 4 file reads, 3 model generations, 0 errors), four consecutive Gemini Neon runs (Low, Medium, High, and Extra combined) consumed 4% of the Gemini 5-hour pool and 1% of the weekly pool. A single Claude Opus 5.5 (Medium) run on the exact same prompt burned 14% of the Claude and GPT 5-hour pool and 7% of the weekly pool—roughly 14x steeper per run on the 5-hour limit and 28x steeper on the weekly limit."
  - q: "Are the Gemini and Claude/GPT quota pools in Google Antigravity completely isolated?"
    a: "Yes. In our live Usage dashboard test, four consecutive Gemini Neon runs moved the Claude and GPT counters by 0% on both the 5-hour and weekly meters. Conversely, when Claude Opus 5.5 dropped the Claude/GPT pool by 14% (5-hour) and 7% (weekly), both Gemini counters stayed completely unchanged at 91% and 78%."
  - q: "How much do Gemini Neon thinking tiers (Low, Medium, High, Extra) affect speed and quota?"
    a: "On our identical 8-step benchmark, stepping Gemini Neon from Low to Medium to High to Extra increased wall-clock runtime nearly 3x—from 37.3 seconds to 48.2s, 74.0s, and 110.3s—as final-step thinking traces grew from 145 to 902 words. On the integer-rounded Usage gauge, each tier ticked the Gemini 5-hour pool down by 1%, with 1% weekly deducted across all four runs combined."
  - q: "Why do Antigravity browser subagents consume so much quota and storage?"
    a: "Across our 7-day SQLite audit of 41 sessions, 13 browser subagents accounted for 48.0% of all model generations (688 of 1,433) and 65.0% of total database volume (110.7 MB of 170.3 MB, averaging 8.51 MB vs. 2.13 MB for main sessions). Every browser subagent ran on Gemini Hydrogen (High) and loaded global GEMINI.md rules in 0 of 13 runs."
  - q: "Do failed prompts or wrong-workspace file errors still consume Antigravity quota?"
    a: "Yes. Four pre-test runs accidentally sent against the wrong workspace failed immediately with file-not-found errors after 2 to 4 model generations and produced zero usable output, yet still deducted 2% from our Gemini 5-hour pool (99% to 97%) and 1% from the weekly pool (80% to 79%). Always check the active project label before sending remote prompts."
---

When we published our [first Antigravity Desktop SQLite quota audit](/posts/antigravity-quota-audit-before-after/), one critical piece of telemetry was missing: desktop logs show steps, tool calls, and model tiers, but never expose live remaining percentages. One day later, our [hands-on audit of Antigravity Mobile (iOS)](/posts/antigravity-mobile-ios-audit-remote-control/) unlocked the missing half of the puzzle—a live `Usage` dashboard displaying separate **Five Hour** and **Weekly** gauges for **Gemini Models** and **Claude and GPT models**.

Combining both instruments on **December 23, 2026**, we ran a two-part empirical investigation on a single `Google AI Pro` account:

1. **A strictly controlled 5-run quota burn benchmark** pitting all four `Gemini Neon` thinking tiers (`Low`, `Medium`, `High`, `Extra`) head-to-head against `Claude Opus 5.5 (Medium)` on the exact same read-only codebase audit.
2. **A 7-day production SQLite audit** (`2026-12-16` through `2026-12-23`) covering **41 newly opened sessions**, **1,433 model generations**, and **170.3 MB** of local trajectory logs.

The numbers surprised us—especially how quickly a single fast Claude Opus run eats through a weekly budget compared with four full Gemini runs combined.

## Part 1: Controlled Quota Burn Benchmark (Gemini Neon vs. Claude Opus 5.5)

To eliminate workflow variance, we paired Antigravity Mobile Remote Control to our local macOS static-site workspace, opened a **brand-new empty conversation** for every run, verified the live `Usage` screen before and after each run, and cross-checked every single session's local SQLite trajectory afterward (strictly read-only) to confirm identical execution.

Every one of the five runs received the exact same read-only prompt:

```text
Read site/build.mjs completely and inspect site/dist/sitemap.xml and site/dist/rss.xml. Do NOT edit any files or run any shell commands. Output a concise Markdown table of 6 concrete technical SEO/GEO observations (with exact line numbers from site/build.mjs), followed by a 3-bullet priority summary.
```

Across all five runs, the local SQLite logs confirmed **perfect execution parity**:

- **Identical workload:** Every run read all **1,381 lines** across the exact same three files (`site/build.mjs` 1,319 lines in two chunks, `site/dist/sitemap.xml` 35 lines, and `site/dist/rss.xml` 27 lines).
- **Identical trajectory shape:** Every run took **exactly 8 steps**, **4 `read_file` tool calls**, **3 model generations**, **0 shell commands**, **0 file edits**, and **0 errors**.
- **Identical output compliance:** Every run produced a valid 6-row Markdown table citing exact line numbers from `build.mjs`, followed by a 3-bullet priority summary.

Here are the verified SQLite execution metrics alongside the live `Usage` pool readings captured across the 7-minute test window:

| Stage / Run | Model & Thinking Tier | Wall-Clock Time (Final Turn) | Steps / Reads / Gens | Final Output (DB Size) | Gemini 5h / Weekly | Claude & GPT 5h / Weekly |
| --- | --- | --- | --- | --- | --- | --- |
| **Baseline** | Before test starts | — | — | — | `95%` (4h 35m) / `79%` (5d 22h) | `100%` / `50%` (6d) |
| **Run 1** | `Gemini Neon (Low)` | **37.3s** (23.4s) | 8 / 4 / 3 | 402 words (736 KB) | `94%` (**-1%**) / `79%` (`0%`) | `100%` (`0%`) / `50%` (`0%`) |
| **Run 2** | `Gemini Neon (Medium)` | **48.2s** (36.1s) | 8 / 4 / 3 | 399 words (736 KB) | `93%` (**-1%**) / `79%` (`0%`) | `100%` (`0%`) / `50%` (`0%`) |
| **Run 3** | `Gemini Neon (High)` | **74.0s** (55.4s) | 8 / 4 / 3 | 534 words (768 KB) | `92%` (**-1%**) / `78%` (**-1%**) | `100%` (`0%`) / `50%` (`0%`) |
| **Run 4** | `Gemini Neon (Extra)` | **110.3s** (96.6s) | 8 / 4 / 3 | 614 words (800 KB) | `91%` (**-1%**) / `78%` (`0%`) | `100%` (`0%`) / `50%` (`0%`) |
| **Run 5** | **`Claude Opus 5.5 (Medium)`** | **36.3s** (29.5s) | 8 / 4 / 3 | 505 words (704 KB) | `91%` (`0%`) / `78%` (`0%`) | **`86%` (-14%, 4h 59m) / `43%` (-7%)** |

Look at the three live `Usage` screenshots captured at the start, after all four Gemini runs, and immediately after the single Claude Opus run:

![Baseline Antigravity Usage screen before the 5-run benchmark showing Gemini at 95% five-hour and 79% weekly, and Claude and GPT at 100% five-hour and 50% weekly](/assets/images/antigravity-quota-burn/usage-baseline-before-test.png)

![Antigravity Usage screen after all four Gemini Neon thinking tiers finished: Gemini moved to 91% five-hour and 78% weekly while Claude and GPT remained untouched at 100% and 50%](/assets/images/antigravity-quota-burn/usage-after-4-gemini-runs.png)

![Antigravity Usage screen immediately after a single Claude Opus 5.5 Medium run: Claude and GPT plunged to 86% five-hour and 43% weekly while Gemini stayed unchanged at 91% and 78%](/assets/images/antigravity-quota-burn/usage-after-1-claude-opus-run.png)

### Finding 1: The 14x Five-Hour and 28x Weekly Burn Gap

Put side by side, the pool drain is not a subtle difference—it is an order-of-magnitude gap:

- **All four Gemini Neon runs combined** (`Low` + `Medium` + `High` + `Extra`, totaling 12 model generations across 4 separate conversations) consumed **4%** of the Gemini 5-hour pool (`95%` to `91%`) and **1%** of the Gemini weekly pool (`79%` to `78%`). That averages roughly **1% of the 5-hour pool** and **~0.25% of the weekly pool** per complete audit.
- **One single `Claude Opus 5.5 (Medium)` run** (just 3 model generations in 36.3 seconds) immediately triggered the 5-hour countdown timer (`4 hours, 59 minutes`) and burned **14%** of the Claude and GPT 5-hour pool (`100%` to `86%`) plus **7%** of the entire weekly pool (`50%` to `43%`).

That means a single Claude Opus 5.5 run consumed **3.5x more 5-hour quota** (`14%` vs. `4%`) and **7x more weekly quota** (`7%` vs. `1%`) than **four full Gemini Neon runs put together**—or roughly **14x more per run on the 5-hour gauge** and **~28x more per run on the weekly gauge**.

> **Measurement precision note:** Because the `Usage` UI rounds percentages to whole integers, individual Gemini runs likely sat somewhere around `0.7%–1.3%` on the 5-hour bar and `0.15%–0.4%` on the weekly bar (which only ticked down once across all four runs). Even allowing for integer-rounding bounds, Claude Opus 5.5's `-14%` five-hour and `-7%` weekly drop is far beyond rounding noise. At `7%` weekly per 3-generation read-only prompt, **roughly 14 comparable tasks would drain an entire week's Claude and GPT allocation**.

If you want to compare the underlying per-million-token economics behind heavy flagship models versus lighter workhorse tiers, you can run side-by-side API estimates in our browser-based [LLM Token & API Cost Calculator](/tools/token-cost-calculator/).

### Finding 2: Gemini Thinking Tiers Scale Latency Nearly 3x—While Claude Feels Deceptively Fast

Extracting step-level timestamps from the local SQLite trajectories revealed a second pattern you cannot see from the `Usage` screen alone:

- Stepping `Gemini Neon` from `Low` to `Medium` to `High` to `Extra` did **not** change step count (`8`), file reads (`4`), or model generations (`3`). Instead, it scaled internal reasoning depth inside the final synthesis turn: final-step thinking traces expanded monotonically from **145 words (`Low`)** to **275 words (`Medium`)**, **498 words (`High`)**, and **902 words (`Extra`)**.
- That extra thinking stretched the final turn from **23.4 seconds (`Low`)** to **36.1s (`Medium`)**, **55.4s (`High`)**, and **96.6s (`Extra`)**, pushing total runtime from **37.3s to 110.3s (2.96x slower)** while expanding visible report length from **402 to 614 words** and DB size from **736 KB to 800 KB**.
- Ironically, **`Claude Opus 5.5 (Medium)` was the fastest run of all five at 36.3 seconds** (narrowly beating even `Gemini Neon Low` at 37.3s) with crisp, well-structured output (505 words, 704 KB DB). Because Opus responds so quickly, it is easy to fire off several multi-turn prompts without realizing each one is carving double-digit chunks out of your 5-hour pool.

### Finding 3: 100% Strict Dual-Pool Isolation Confirmed

Our live screenshots also settled a common question among Antigravity subscribers: **do Gemini runs ever bleed into the Claude/GPT pool, or vice versa?**

No. Across four consecutive Gemini Neon conversations (`-4%` five-hour, `-1%` weekly), the Claude and GPT pool remained frozen at `100% / 50%`. When Claude Opus 5.5 dropped its own pool by `-14% / -7%`, both Gemini counters stayed pinned at `91% / 78%`.

In practice, that makes the Claude/GPT pool a genuine **isolated emergency lane** whenever Gemini hits an `HTTP 429` wall—provided you treat it as a surgical reserve rather than a default daily driver.

### Bonus Finding: Wrong-Workspace Failures Still Drain Quota

Minutes before our clean 5-run benchmark, we accidentally dispatched four pre-test runs while the remote session was pointed at the wrong workspace. Local SQLite logs confirmed every pre-run hit immediate `file does not exist` read errors—ranging from **6 steps / 2 generations / 14.8s** up to **15 steps / 4 generations / 45.0s** (10 failed read attempts on the `High` tier as the agent tried probing alternate paths)—and produced zero usable audit tables.

Yet checking `Usage` afterward showed those four failed attempts still deducted **2%** from the Gemini 5-hour pool (`99%` to `97%`) and **1%** from the weekly pool (`80%` to `79%`). Before launching any Remote Control prompt from your phone, double-check the active project header so you never burn quota on `No project` or a stale workspace.

## Part 2: Seven-Day Production Audit (41 Sessions, 1,433 Generations)

Controlled benchmarks tell you what a single task costs; production logs tell you where your weekly quota actually disappears.

We audited every local SQLite conversation opened inside a strict 7-day window (**`2026-12-16` to `2026-12-23`**), excluding one older multi-week thread opened on December 10 so the window stayed clean. Across those 7 days, our real workflow logged **41 sessions** (28 main sessions + 13 subagent sessions), **1,433 model generations**, and **170.3 MB** of SQLite data.

| Model & Thinking Tier | Sessions | Generations (Share) | Active Dates | `GEMINI.md` Loaded | Observed Workload Profile |
| --- | --- | --- | --- | --- | --- |
| `Gemini Hydrogen (High)` | 13 (all subagents) | **688 (48.0%)** | Dec 18 – Dec 22 | **0 / 13 (0%)** | Hidden browser subagent calls for web dashboard checks and live page verification; 110.7 MB total DB (8.51 MB avg, 4.0x main sessions) |
| `Gemini Neon (Medium)` | 13 main | 373 (26.0%) | Dec 16 – Dec 19 | 13 / 13 (100%) | Long-form technical review, SEO/GEO research, first audit article drafting, and initial site build |
| `Gemini Neon (High)` | 11 main | 238 (16.6%) | Dec 20 – Dec 22 | 11 / 11 (100%) | Traffic data analysis, site development, and configuration—plus trivial tasks like version checks and 2-turn Q&A |
| `Gemini Neon (XHigh)` | 3 main | 78 (5.4%) | Dec 22 – Dec 23 | 3 / 3 (100%) | Complex frontend CSS/WebGL interaction redesign (30 min, 144 steps, 88 tool calls) and deep SEO strategy review |
| `Gemini Carbon (Medium)` | 3 main | 56 (3.9%) | Dec 16 – Dec 17 | 3 / 3 (100%) | Deep technical manuscript logic review (16–24 generations per session, 0 errors) |
| `Claude / GPT` | 0 | 0 (0.0%) | — | — | Not used in routine weekly workflow prior to the Dec 23 burn benchmark |

Structured error events across all 41 sessions remained low overall: **1 `HTTP 429`** (triggered inside a Dec 18 browser subagent), **5 `HTTP 503`** (3 inside subagents, 2 in main sessions), **8 `EOF`**, and **4 `CANCELED`**.

Two systemic patterns jumped straight out of the weekly table.

### Leak 1: Silent Tier Creep

Look at the active dates in the table above:

- **December 16–19:** **100% of main sessions** stayed disciplined on `Medium` (`Gemini Neon Medium` and `Gemini Carbon Medium`), right after we deployed our global quota rules.
- **December 20–23:** **100% of main sessions** drifted upward into `High` and `XHigh`—zero main sessions ran on `Medium` or `Low`.

Why did that happen? Not because every task suddenly demanded heavy reasoning. Once we switched to `High` or `XHigh` for a tough frontend layout redesign (and installed Antigravity Mobile, which defaults to `Gemini Neon + Effort: High`), the sticky selector kept subsequent lightweight chats—including two-turn follow-ups and simple `node -v` checks—parked on `High`. You rarely notice Silent Tier Creep until your 5-hour gauge starts falling faster than expected.

### Leak 2: The 48% Browser Subagent Black Hole—And Our Zero-LLM Fix

In our [first Antigravity audit](/posts/antigravity-quota-audit-before-after/), we caught two browser subagents ignoring global `GEMINI.md` rules and generating all post-rule High-tier calls. One full week later, the pattern scaled right along with our daily workflow:

- **13 browser subagents** (every single one dispatched on `Gemini Hydrogen (High)` with **`0 / 13` `GEMINI.md` coverage**) burned **688 of 1,433 total generations (48.0%)** and generated **110.7 MB of 170.3 MB total SQLite volume (65.0%)**.
- Average SQLite footprint hit **8.51 MB per browser subagent**, exactly **4.0x heavier** than our **2.13 MB** main-session average—largely because screenshot frames, DOM trees, and multi-click retries bloat every turn.
- One single Dec 21 analytics dashboard inspection subagent ran **260 steps, 120 model generations, and 15.72 MB** just to click through web dashboards and read traffic tables.

Instead of trying to prompt-engineer browser agents into behaving cheaply, we solved the problem at the architecture layer: **we replaced daily browser dashboard checks with a lightweight local script calling official APIs directly** (Cloudflare GraphQL Analytics API, Google Search Console API, and Bing Webmaster API). That eliminated repetitive vision-agent runs completely—**0 LLM tokens, 0 screenshots, 0 browser subagents**, and structured daily metrics in seconds.

## Practical Quota Allocation Playbook

Based on both our 41-session production audit and our controlled 5-run burn benchmark, here is the model and tier routing table we now use across Desktop and Mobile:

| Daily Task Type | Recommended Choice | Why It Fits |
| --- | --- | --- |
| Quick questions, mobile checks, tiny self-contained scripts | **`Gemini Neon (Low)`** | Fastest Gemini tier (37.3s in our benchmark), ~1% 5h burn, zero bloat |
| Routine code reading, editing, research, and article drafting | **`Gemini Neon (Medium)`** | Balanced thinking depth (48.2s) without High/XHigh latency overhead |
| Complex multi-file refactors, WebGL/CSS architecture, deep audits | **`Gemini Neon (High)` or `Extra`** | Reserve deliberately; step back down to `Medium` as soon as the task ends |
| Hard second opinion or `HTTP 429` emergency lane | **`Claude Opus 5.5 (Medium)`** | 100% isolated pool and fast (36.3s), but budget tightly at ~14% 5h / ~7% weekly per multi-file read |
| Recurring analytics dashboards, indexing checks, or web polling | **Zero-LLM local API script** | Eliminates the 48% browser subagent black hole and 4.0x SQLite bloat entirely |

Four quick weekly guardrails keep both pools healthy without constant babysitting:

1. **Reset the tier after heavy sessions:** Treat `High` and `XHigh` like a power tool—step back down to `Medium` (or `Low` on mobile) before starting your next casual thread to block Silent Tier Creep.
2. **Audit before dispatching browser subagents:** If a website exposes an official API, CLI, or RSS/JSON feed, spend 10 minutes writing a local zero-token script instead of paying 100+ High-tier vision generations every week.
3. **Treat Claude Opus 5.5 as a scoped reserve:** Keep prompts tightly bounded and single-shot when using the Claude/GPT pool; avoid letting casual exploratory loops burn 7% of your weekly quota per turn.
4. **Verify workspace context before hitting Send on Mobile:** A misrouted prompt still consumes real quota even when every `read_file` call errors out on step two.
