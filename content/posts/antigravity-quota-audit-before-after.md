---
title: "Antigravity Quota Audit: Cutting High-Tier Calls from 97% to 35% — And the Browser Subagent Blind Spot"
description: "An empirical SQLite audit of 33 Google Antigravity Desktop sessions (before vs. after adding a global GEMINI.md ruleset). Includes the full comparison table, copy-paste rules, read-only audit commands, and our exclusive finding: browser subagents ignore global GEMINI.md and accounted for 100% of post-rule High-tier calls."
date: "2026-12-19"
updated: "2026-12-19"
category: "AI Agent Audits"
tldr: "After hitting a 166-hour HTTP 429 quota wall in Google Antigravity Desktop, we audited local SQLite session databases before (8 sessions) and after (25 sessions) deploying a single 1.7 KB global GEMINI.md ruleset. Average steps per session fell 56.3% (184.1 to 80.4), chained shell commands dropped from 52.0% to 28.4%, image reads dropped 94.0%, and HTTP 429 events fell from 1 to 0. Most importantly, we uncovered a hidden quota leak: 100% of our 23 post-rule main sessions stayed on Medium tier and loaded GEMINI.md, while just 2 browser subagents skipped GEMINI.md entirely and generated all 277 High-tier calls (35.2% of all generations and 47.2% of total DB size)."
faq:
  - q: "Does adding a global ~/.gemini/config/GEMINI.md file apply to Antigravity browser subagents?"
    a: "In our audit of Antigravity Desktop v2.38.0 across 25 post-rule sessions, the full GEMINI.md ruleset appeared in the prompt context snapshots of all 23 main sessions, but in 0 of 2 browser subagent sessions. Both browser subagents also defaulted to Gemini 4 Hydrogen (High) even though every parent main session ran on Medium."
  - q: "Why did total steps and total generations go up after optimization while per-session averages dropped?"
    a: "Because this was a real-world workflow audit rather than a controlled A/B lab benchmark. The baseline window covered 8 sessions over ~5.55 days (1.4 sessions/day), whereas the post-rule window covered 25 sessions over ~3.34 days (7.5 sessions/day). Per-session size, steps, generations, and tool calls all dropped by 46% to 60%, while total volume rose with higher daily usage."
  - q: "Can you read exact token counts or remaining 5-hour quota percentages from Antigravity Desktop SQLite databases?"
    a: "No. Local SQLite files under ~/.gemini/antigravity/conversations/*.db store steps, tool calls, model/tier labels, and error payloads, but do not store input/output token counts, prompt cache hit rates, or remaining quota percentages. Desktop logs also do not record background safety pre-check calls."
  - q: "Why should you avoid chained shell commands like &&, pipes, and 2>/dev/null in Antigravity?"
    a: "In our baseline, 52.0% of unique shell commands were chained or redirected; after adding GEMINI.md rules, that share fell to 28.4% globally (19.4% per-session). External community reports (GitHub issue #1886) document that chained shell commands can trigger cloud safety pre-checks and fallback large-model reviews, though Antigravity Desktop logs do not let us verify pre-check counts locally."
  - q: "When searching gen_metadata for HTTP 429 or deadline errors, why do simple grep queries overcount?"
    a: "Because gen_metadata rows can contain full prompt context snapshots—including your GEMINI.md rules (which mention 429/503) and project documents (which may contain the word deadline). In our post-rule dataset, literal keyword matching flagged 21 deadline rows that were actually manuscript prose; structured protobuf error fields showed 0 real deadline timeouts and 0 real HTTP 429 errors."
---

On December 6, 2026, midway through a video-analysis session in Google Antigravity Desktop, the agent stopped dead with a wall-hit error:

```text
HTTP 429 Too Many Requests
RESOURCE_EXHAUSTED (code 429): Individual quota reached.
Please upgrade your subscription to increase your limits. Resets in ~166h.
```

A 166-hour cooldown is nearly seven full days. Worse, Antigravity Desktop does not export a token ledger or a per-session quota breakdown, so it is easy to guess wildly about what actually burned the weekly pool.

Instead of guessing, we ran a read-only forensic audit of Antigravity's local SQLite session databases (`~/.gemini/antigravity/conversations/*.db`) before and after deploying a single 1,754-byte global rules file (`~/.gemini/config/GEMINI.md`) on December 15, 2026.

The audit surfaced clear behavioral shifts—and one unexpected architectural blind spot that would have stayed invisible without inspecting the raw databases: **every single High-tier generation after optimization came from `browser` subagents that never loaded our global `GEMINI.md` file.**

## What the Local SQLite Audit Revealed (Before vs. After)

We audited two real-world macOS workspaces using the same read-only SQLite extraction methodology:

- **Before (Baseline — Test Machine A):** 8 sessions (6 main + 2 untitled browser subagents), Dec 4–10, 2026 (~5.55 days), Antigravity Desktop v2.38.0 to v2.40.0.
- **After (Post-Rule — Test Machine B):** 25 sessions (23 main + 2 untitled browser subagents), Dec 15–19, 2026 (~3.34 days), Antigravity Desktop v2.38.0. All 12 pre-rule sessions on Machine B (Dec 4–13) were excluded from the "After" bucket and kept separately as a same-machine sanity check.

Because these are two different machines with different workloads and observation windows, **this is not a controlled A/B experiment**. Look at both the per-session averages and the unmeasured boundaries in the table below.

| Metric | Before Baseline (Machine A, 8 sessions, Dec 4–10) | After Ruleset (Machine B, 25 sessions, Dec 15–19) | Change / Notes |
| --- | --- | --- | --- |
| Sessions audited | 8 (6 main + 2 subagent) | 25 (23 main + 2 subagent) | +212.5% (higher daily cadence) |
| Observation window (derived) | ~5.55 days (1.4 sessions/day) | ~3.34 days (7.5 sessions/day) | Different density & workload |
| Total SQLite DB size | 73,924,608 B (~70.5 MiB) | 91,717,632 B (~87.5 MiB) | +24.1% total |
| **Avg DB size per session** | **~8.8 MiB** | **~3.50 MiB** | **-60.3%** |
| Total steps (`steps` rows) | 1,473 | 2,011 | +36.5% total |
| **Avg steps per session** | **184.1** | **80.4** | **-56.3%** |
| Max steps in one session | 328 (Session #6) | 492 (Browser Subagent #1) | +50.0% (outlier was a subagent) |
| User messages (`step_type=14`) | 89 (avg 11.1) | 111 (avg 4.4) | Avg -60.1% |
| Model generations (`gen_metadata`) | 606 (avg 75.8) | 788 (avg 31.5) | Avg -58.4% |
| **High thinking tier** | **588 (97.0%)** | **277 (35.2%)** | **-61.8 pp (100% from subagents)** |
| **Medium thinking tier** | **17 (2.8%)** | **511 (64.8%)** | **+62.0 pp (100% of main sessions)** |
| Low thinking tier | 1 (0.2%) | 0 (0.0%) | -0.2 pp |
| Tool calls (unique `call_id`) | 609 (avg 76.1) | 1,010 (avg 40.4) | Avg -46.9% |
| Unique shell commands (global dedup) | 148 (avg 18.5) | 109 (avg 4.4; 165 per-session sum) | -26.4% global unique |
| **Chained/redirected shell commands** | **77 / 148 (52.0%)** | **31 / 109 (28.4%)** | **-23.6 pp (19.4% per-session)** |
| **Image reads (`read_file`)** | **50 calls / 46 unique** | **3 calls / 2 unique** | **-94.0% calls / -95.7% images** |
| Sessions with `plan_execute:true` | 3 / 8 (37.5%) | 0 / 25 (0.0%) | -37.5 pp |
| Quota HTTP 429 events | 1 (Dec 6, ~166h reset) | 0 (structured error field) | No weekly lockout after rules |
| HTTP 503 / UNAVAILABLE | 10 | 1 (Browser Subagent #1) | Structured error count |
| unexpected EOF / request EOF | 2 / Not separately tracked | 3 / 5 | `step_type=17` errors: 18 vs 28 |
| 5h & weekly quota % curves | Not measured | Not measured | No UI export or `agy` CLI |
| Input/output/thinking tokens & cache hits | Not measured | Not measured | Not stored in local SQLite DB |
| Background safety pre-check calls | Not measured | Not measured | Desktop logs show 0 entries |

Notice the same-machine sanity check too: before December 15, Machine B's own 12 pre-rule sessions (Dec 4–13) were *already* mostly Medium (67.9% Medium, 29.5% High, 0.4% Low, plus 2.3% Claude Opus 5.5 Low), with 53.4% chained shell commands (63/118), 102 image reads, 128.0 average steps, 10.9 MiB average DB size, and 2 HTTP 429 errors. Even on Machine B alone, deploying `GEMINI.md` coincided with chained shell commands dropping from 53.4% to 28.4% (19.4% per-session), average session size shrinking from 10.9 MiB to 3.5 MiB, and HTTP 429 errors dropping from 2 to 0.

## The Exclusive Finding: Browser Subagents Skip Global GEMINI.md and Run 100% High-Tier

If you only glance at the headline number—High-tier calls dropping from 97.0% to 35.2%—you might assume we still ran High tier on a third of our normal work. We didn't.

When we split the 25 post-rule sessions into **main sessions** vs. **`browser` subagent sessions**, the distribution was completely bimodal:

| Session Type (Post-Rule, Dec 15–19) | Sessions | Total DB Size | Steps | User Messages | Generations | Model & Thinking Tier | Tool Calls | Loaded `GEMINI.md`? |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Main sessions | 23 | 48.5 MiB (52.8%) | 1,418 (70.5%) | 111 | 511 (64.8%) | Neon Medium 415, Carbon Medium 96 (**100% Medium**) | 741 (73.4%) | **23 / 23 (100%)** |
| Browser subagent sessions | 2 | 43.3 MiB (47.2%) | 593 (29.5%) | 0 | 277 (35.2%) | Hydrogen High 277 (**100% High**) | 269 (26.6%) | **0 / 2 (0%)** |
| **Total** | **25** | **87.5 MiB** | **2,011** | **111** | **788** | **511 Medium / 277 High** | **1,010** | **23 / 25** |

Look closely at what just **two** untitled `browser` subagent sessions (`Browser Subagent #1` spawned by `Session #20`, and `Browser Subagent #2` spawned by `Session #22`) did:

1. **Zero `GEMINI.md` inheritance:** We checked the final full-context prompt snapshot in `gen_metadata` for all 37 sessions on Machine B. All 23 post-rule main sessions contained the exact global rules text. Neither `browser` subagent contained it.
2. **100% of post-rule High-tier usage:** Every single one of the 277 High-tier generations (`Gemini 4 Hydrogen (High)`) came from those two browser subagents (230 in Subagent #1, 47 in Subagent #2). All 511 main-session generations stayed strictly on Medium.
3. **Massive hidden footprint:** Those 2 subagents accounted for **47.2% of total database bytes** (43.3 MiB out of 87.5 MiB) and **35.2% of all model generations**. `Browser Subagent #1` alone reached 492 steps, 230 generations, 221 tool calls, and 35.6 MiB—larger than any single session in our entire baseline.
4. **The only post-rule HTTP 503:** The lone `HTTP 503 UNAVAILABLE` (`No capacity available for model gemini-4-hydrogen-tiered-high`) occurred inside `Browser Subagent #1`.

> **Practical takeaway:** Even if you lock your main Antigravity UI to Medium and write strict global rules in `GEMINI.md`, spawning a `browser` subagent can silently bypass both your tier choice and your global rules—burning High-tier Hydrogen calls in the background while your main chat looks frugal.

## 5 Root Causes Behind Rapid Antigravity Quota Drain

Combining our local SQLite measurements with documented platform behavior, five patterns stood out in the baseline before we hit the 166-hour 429 lockout.

### 1. Defaulting to High Thinking Tier (97.0% in Baseline)

In the Machine A baseline, **588 out of 606 generations (97.0%)** ran on High thinking tier (468 Hydrogen High + 120 Neon High). Only one session (`Session #5`) ever touched Medium or Low.

According to Antigravity's official model documentation, Low/Medium/High/Extra control reasoning depth, and thinking tokens count as output. External benchmarks (Artificial Analysis) also report that Neon at default High costs 32% less per task than Carbon, while heavier reasoning tiers consume significantly more budget. Running routine file checks and small edits on High is burning flagship reasoning budget on trivial steps.

### 2. Marathon Sessions and Context Bloat

Five of the six main sessions in our baseline exceeded 160 steps (170, 264, 277, 287, and 328 steps), with `Session #1` reaching 19.1 MiB and 123 generations, and `Session #5` accumulating 34 user messages.

Because agent sessions resend growing conversation history on every turn, late-stage steps carry far heavier prompt payloads. External community reports (GitHub issue #2306) also note that very long contexts (300K–400K tokens) can suffer intermittent prompt cache misses that drain a 5-hour quota window in just a few uncached turns. Note that we could not measure exact context tokens or cache miss rates locally (**Not measured**).

### 3. Intra-Session Model Switching and Plan/Execute Handoffs

Three of the eight baseline sessions (`Session #3`, `#4`, and `#6`) had `plan_execute:true` and alternated between Neon (High) and Hydrogen (High) inside the same long conversation. `Session #5` mixed **five** different model-and-tier combinations in a single thread.

Public Google forum responses confirm that switching model families or handing off between Plan and Execute mid-conversation without compacting can invalidate prompt caches, forcing full uncached prefills. After optimization, we had **0 `plan_execute` sessions** and **0 intra-session model/tier switches** across all 25 post-rule sessions.

### 4. Chained Shell Commands (52.0% to 28.4%) and Background Safety Pre-Checks

In the baseline, **77 of 148 unique shell commands (52.0%)** used chaining or redirection (`&&`, `||`, pipes, `;`, `2>/dev/null`, `2>&1`, or `&>`), such as:

```bash
ls -la "~/workspace/project_a" && uname -a && sw_vers && sysctl -n machdep.cpu.brand_string
```

Why does this matter? External public reports on `google-antigravity/antigravity-cli#1886` document a three-tier safety pipeline (`agy_tool_safety` -> `sir_flash_lite` -> `severe_internal_risks_agy`) where chained shell commands and concurrent sessions can trigger cloud pre-check 429s and escalate into large-model fallback reviews that silently bill the user's 5-hour/weekly quota (~2.6x burn rate in that reporter's trace).

**Important boundary:** On both of our macOS Desktop machines, `language_server.log` and `main.log` returned **0 matches** for `severe_internal_risks_agy`, `sir_flash_lite`, and `agy_tool_safety`, and `agy` CLI was not installed. Our local data therefore **does not measure** background safety pre-check counts—it only confirms that our baseline habits matched the high-risk trigger profile, and that our `GEMINI.md` rule cut chained shell commands from 52.0% to 28.4% (19.4% per-session).

### 5. Batch Image Reads (50 Calls to 3 Calls)

In the baseline, `read_file` loaded image files (`.jpg`, `.png`, etc.) **50 times across 46 unique images**—including 33 calls (29 unique frames) in `Session #1` right before the Dec 6 HTTP 429 lockout. Images enter the context as vision tokens and persist across subsequent turns. While temporal proximity does not prove sole causation, cutting image reads to **3 calls / 2 unique images** in the post-rule period removed a major visual-context multiplier.

## The Exact Global GEMINI.md Ruleset We Deployed

We did not modify `config.json`, `mcp_config.json` (0 bytes on both machines), plugins, or model state files. The **only** file change was creating `~/.gemini/config/GEMINI.md` (1,754–1,755 bytes). Below is an exact English translation of the Chinese ruleset we deployed—ready to paste into `~/.gemini/config/GEMINI.md` (takes effect on new conversations):

```markdown
# Global Quota & Token Efficiency Rules

Goal: Maintain output quality while minimizing unnecessary tool calls, context bloat, and background safety pre-check triggers.

## Tools & Shell Commands
- When running shell commands, prefer a single, simple, read-only command. Do not chain multiple commands with `&&`, `;`, pipes, `2>/dev/null`, or `2>&1`; split multi-step checks into separate simple `run_command` calls.
- Do not re-read the same file or screenshot. For large files, locate the target section first and read only the required line range.
- Images and screenshots are expensive: only read them when visual inspection is strictly necessary, and read only a minimal batch—never ingest an entire directory of screenshots into context.
- When a tool produces long output, reference only the key lines and conclusions later; do not repeat large output blocks back into the conversation.
- Use targeted search queries; do not repeatedly search the same question.

## Subagents & Concurrency
- Unless the user explicitly asks, do not invoke `/swarm`, `invoke_subagent`, or `run_workflow`, and do not launch multiple subagents in parallel.
- Do not run multiple long tasks simultaneously; finish one before starting the next.

## Models & Context
- Unless the user explicitly asks, do not switch model families (Neon / Hydrogen / Carbon) within the same conversation.
- Before switching models or modes in a long conversation, remind the user to run `/compact` or start a new conversation.
- When a conversation grows long or a milestone finishes, proactively suggest starting a fresh conversation instead of stacking more turns onto an oversized thread.
- On HTTP 429, 503, or timeout errors, retry automatically at most once; if it still fails, report the error to the user instead of burning quota on repeated retries.

## Response Style
- Give results directly; do not restate the user's prompt, plan, or raw tool output.
- Do not split one-step tasks into multiple turns, and do not make extra tool calls just to "double-check."
```

## How to Audit Your Own Antigravity Sessions (Read-Only SQLite Commands)

Never query live SQLite databases while Antigravity is actively writing to them. Always copy them to a temporary directory first so you leave zero `-wal`/`-shm` side effects:

```bash
mkdir -p /tmp/agy_audit
cp ~/.gemini/antigravity/conversations/*.db /tmp/agy_audit/
```

Once copied, you can inspect step counts, step types (`14` = user message, `17` = error step, `132` = tool step), and total model generations per database:

```bash
sqlite3 /tmp/agy_audit/<session>.db "SELECT step_type, COUNT(*) FROM steps GROUP BY step_type;"
sqlite3 /tmp/agy_audit/<session>.db "SELECT COUNT(*) FROM gen_metadata;"
```

You can also check your desktop version and verify whether desktop logs record any background safety pre-check strings (on our Desktop v2.38.0 and v2.40.0 installs, this returned `0`):

```bash
defaults read /Applications/Antigravity.app/Contents/Info.plist CFBundleShortVersionString
grep -c -E "severe_internal_risks_agy|sir_flash_lite|agy_tool_safety" ~/Library/Logs/Antigravity/language_server.log
```

**Watch out for a subtle audit trap:** `gen_metadata` rows can embed full prompt context snapshots. If you run a naive keyword search for `429`, `503`, or `deadline` across raw `gen_metadata` blobs, you will match your own `GEMINI.md` rules and any document prose mentioning a "deadline." In our post-rule snapshot, literal keyword matching flagged 21 `deadline` rows and 1 `HTTP 429` row—all false positives from text inside the prompt context. Always parse the structured protobuf error fields (top-level field 5 and nested field 1 -> field 17) rather than grepping raw blobs.

## Limitations & What Was Not Measured

To keep this audit honest and reproducible, here is everything our local data **cannot** prove:

- **Not a controlled experiment:** Baseline data came from Machine A (video analysis, 3D frontend, desktop app dev, Dec 4–10) while post-rule data came from Machine B (mostly academic manuscript review/editing + submission browser tasks, Dec 15–19).
- **Different client versions:** Machine A ran v2.38.0 to v2.40.1; Machine B stayed on v2.38.0 because auto-updates (including v2.41.3 on Dec 18) failed macOS code-signature validation.
- **Pre-existing tier habits on Machine B:** Machine B's 12 pre-rule sessions were already 67.9% Medium, so the 97.0% to 35.2% High-tier drop cannot be credited solely to `GEMINI.md`.
- **Unmeasured metrics (strictly "Not measured"):** 5-hour and weekly quota remaining percentage curves, exact input/output/thinking token counts, prompt cache hit/miss rates, context window token lengths, background safety pre-check counts on Desktop, per-task dollar cost, wall-clock duration, and retry overhead cost.

## References & External Community Reports

- [Antigravity Official Documentation: Choose a Model](https://antigravity.google/docs/models/)
- [Antigravity Official Changelog](https://antigravity.google/docs/changelog/)
- [Artificial Analysis: Gemini 4 Neon Intelligence Gain & Cost Benchmark](https://artificialanalysis.ai/articles/gemini-4-neon-intelligence-gain)
- [GitHub Issue #1886: Background safety pre-check 429 escalation & silent quota drain](https://github.com/google-antigravity/antigravity-cli/issues/1886)
- [GitHub Issue #2306: Long-context prompt cache misses draining 5h quota](https://github.com/google-antigravity/antigravity-cli/issues/2306)
- [Google AI Developers Forum: Abnormal weekly Gemini quota drain reports](https://discuss.ai.google.dev/t/bug-abnormal-weekly-gemini-quota-drain-after-dec-1-reset-64-burned-in-20h-on-google-ai-pro/208320)
