---
title: "Google Antigravity Mobile (iOS) Hands-On Audit: Setup Friction, Turbo Defaults, and Quota Impact"
description: "A first-hand field test of Google Antigravity Mobile v1.1 on iOS 26 paired with macOS Desktop. Covers the hidden Remote Turbo permission default, shared 5-hour quota pool behavior, 13-second cloud sandbox latency, and a mobile vs. desktop workflow boundary."
date: "2026-12-22"
updated: "2026-12-22"
category: "AI Agent Audits"
tldr: "We tested Google Antigravity Mobile v1.1 (1110.4) on iOS 26 alongside macOS Desktop right after launch. The app shines as a live dual-pool quota monitor and quick cloud runner—a full create-and-run Node.js task finished in 13 seconds and used under 1% of our 5-hour pool after switching Effort from High to Low. However, three defaults caught us off guard: iOS 26.0+ is strictly required, onboarding enables telemetry by default, and Remote permissions defaulted to unrestricted Turbo even when our Mac was locked to Request Review."
faq:
  - q: "What iOS version does Google Antigravity Mobile require?"
    a: "On launch (v1.1 build 1110.4), the App Store listing requires iOS 26.0 or later. Older iOS releases cannot install the app."
  - q: "Why is Remote Control missing from Antigravity Desktop Settings?"
    a: "Older macOS Antigravity Desktop builds released before the December 21, 2026 mobile launch do not include the Remote Control panel. If the built-in Check for Updates button stalls behind a proxy or slow connection, downloading the latest installer directly from antigravity.google and overwriting the app preserves your login and local threads while adding Settings > SYSTEM > Environments > Remote Control."
  - q: "Does Antigravity Mobile inherit my desktop Request Review permission setting?"
    a: "No. In our test, even with This computer set to Request Review on macOS Desktop, the separate Remote permission defaulted to Turbo (Run all commands without restrictions). Desktop exposes three Remote presets (Request Review, Default, Turbo), whereas the iOS Permissions screen currently exposes only Request Review and Turbo."
  - q: "Does Antigravity Mobile share the same quota pool as Antigravity Desktop?"
    a: "Yes. The mobile Usage dashboard and inline model picker pull from the exact same 5-hour rolling and weekly limits as desktop, split into Gemini Models and Claude and GPT models. Because mobile defaults to Gemini Neon with Effort set to High, casual mobile prompts can drain your desktop pool unless you step Effort down to Low or Medium."
  - q: "Why did a quick Remote Control terminal command not trigger an iOS push notification?"
    a: "Fast, read-only commands like node -v finish inside the sandbox within one to two seconds and do not require approval under default sandboxing, so they often complete before iOS treats the app as backgrounded."
---

Google launched **Antigravity for Android and iOS** on December 21, 2026 as a mobile mission control for coding agents. On paper, it promises two big things: **Remote Control** over encrypted WebRTC to drive your local desktop machine, and cloud-hosted **Remote Agents** that run even when your laptop is closed.

Because our first audit focused on [cutting Antigravity Desktop quota waste](/posts/antigravity-quota-audit-before-after/), we installed **Antigravity Mobile v1.1 (1110.4)** on iOS within 24 hours of launch to test four practical questions: how smooth setup and desktop pairing actually are, whether mobile defaults create silent security or quota leaks, how fast cloud runs finish, and which tasks actually belong on a phone.

## Test Environment and Summary Findings

All observations below were captured live on **December 22, 2026** using a single `Google AI Pro` account across iPhone (`iOS 26.0+`) and macOS Antigravity Desktop.

| Check Area | What We Observed | Practical Takeaway |
| --- | --- | --- |
| Minimum OS requirement | Requires **iOS 26.0+** on the App Store | Older iPhones cannot install the app yet |
| Sign-in and network stability | Existing Google sign-in worked, but initial login was slow; unstable or proxied routes threw `Connection unavailable` immediately | Requires a clean, low-latency network route |
| Onboarding telemetry | `Help improve Antigravity` (`Enable telemetry`) is **ON by default** | Review Settings before running private repos |
| Desktop Remote Control pairing | Missing on older Mac builds; built-in updater stalled on click; manual overwrite install fixed it and QR sync finished in under 1 minute | Update desktop first under `Settings > SYSTEM > Environments` |
| Remote command permissions | `Remote` defaulted to **Turbo** even though desktop `This computer` was set to `Request Review` | Switch `Remote` to `Request Review` or `Default` immediately |
| Model and effort default | Pre-selected **`Gemini Neon` + `Effort: High`** on the shared 5-hour pool (`69%`) | Drop `Effort` to `Low` for quick mobile checks |
| Cloud Remote Agent test | Created and ran `calc.mjs` in `/home/antigravity/` in **13 seconds**; 5-hour quota stayed at **`69%` to `69%`** (under 1% drop) | Fast and cheap for self-contained scripts when set to `Low` |
| Short command push alerts | Running `node -v` did not trigger a background push banner | Fast read-only commands finish before triggering notifications |

## Setup Friction and the Missing Desktop Pairing Menu

Getting from the App Store to a paired Mac took more friction than the launch announcement implies, and three details are worth knowing before you start:

1. **Hard iOS 26.0+ floor:** The App Store blocks installation on older iOS versions.
2. **Sensitive initial handshake:** Sign-in works via your existing Google account, but the first login paused noticeably longer than a normal Google OAuth flow. On an unstable or high-latency network route, the login screen fails outright with `Connection unavailable — Check your connection and try again` (alongside `Copy debug info` and `Report issue` buttons).
3. **Old Desktop builds hide Remote Control completely:** Before updating macOS Antigravity Desktop, searching Settings for `Remote` returned zero matches, and `Environments` only listed Network Secrets and Environment Variables. Even clicking the desktop app's built-in **Check for Updates** button caused the prompt to disappear silently when the background updater stalled on a proxied connection.

> **Fastest fix if Remote Control is missing on Mac:** Skip the built-in auto-updater, download the current macOS installer directly from `antigravity.google`, and overwrite the app in Applications. Your local conversation history, workspace configs, and login state remain intact, and the refreshed sidebar exposes `Settings > SYSTEM > Environments > Remote Control`.

Once Desktop was updated and `Enable Remote Control` was toggled on, scanning the pairing QR code from iOS (`Settings > Connected Machines`) transitioned from `Connecting to Computer...` to a full unified `All devices` inbox in **under 60 seconds**. Local desktop threads (marked with a laptop icon and workspace label) appeared alongside cloud `Remote` runs in one chronological feed. Note that before pairing, the mobile inbox starts completely empty (`No Conversations`)—local desktop sessions do not cloud-sync automatically without Remote Control.

## Security Audit: The Silent Remote Turbo Default

This was our biggest surprise of the entire test.

On macOS Desktop, our local machine policy (`This computer`) was explicitly set to **`Request Review`**. Yet right after upgrading Desktop and opening iOS, the separate **`Remote`** permission tier was pre-selected to **`Turbo` ("Run all commands without restrictions")**.

![Antigravity Desktop Permissions screen showing This computer set to Request Review while Remote defaults to Turbo](/assets/images/antigravity-mobile/permissions-desktop-vs-remote.png)

Look closely at the mismatch between the two surfaces:

- **macOS Desktop `Permissions` exposes three Remote presets:** `Request Review` (every command requires approval), `Default` (ask before sensitive operations), and `Turbo` (run all commands without restrictions).
- **iOS `Permissions` exposes only two presets:** `Request Review` and `Turbo`, with the footnote *"New Remote conversations start with this preset."*
- **Telemetry is also opt-out, not opt-in:** Onboarding leaves `Help improve Antigravity` (`Enable telemetry`) toggled on by default.

If you pair your primary workstation to control local repositories from your phone, **audit both `Permissions` and `Enable telemetry` before sending your first remote prompt**.

## Quota Visibility and the Mobile Effort Trap

In our [earlier Antigravity Desktop quota audit](/posts/antigravity-quota-audit-before-after/), one major pain point was flying blind without a live quota meter. Antigravity Mobile actually solves that visibility gap nicely.

Opening `Settings > Usage` displays two separate pools—**Gemini Models** and **Claude and GPT models**—each broken into **Weekly Limit Remaining** and **Five Hour Limit Remaining** with exact countdown timers and a manual refresh button.

![Antigravity Mobile Usage screen showing separate Gemini and Claude/GPT quota pools with 5-hour and weekly refresh timers](/assets/images/antigravity-mobile/usage-quota.png)

However, the mobile composer also introduces a subtle quota trap if you fire off casual one-line prompts on the go. By default, opening `Select model` showed **`Gemini Neon`** paired with **`Effort: High`** (`Thinks longer on hard problems`)—drawing directly from the exact same `69%` five-hour pool shown next to every Gemini option.

![Antigravity Mobile model picker showing Gemini Neon selected with Effort defaulted to High on the shared 69% pool](/assets/images/antigravity-mobile/model-effort-default.png)

To test the real quota footprint of a lightweight mobile run, we manually lowered `Effort` from `High` to **`Low`** (`Quickest replies, light thinking`) and sent a self-contained cloud Remote Agent prompt:

```text
Create a tiny Node.js script called calc.mjs that calculates API cost for 50k input tokens and 10k output tokens at $1.25/$10 per 1M tokens, run it in the terminal, and return a 3-row markdown summary table of the result.
```

The cloud container (`/home/antigravity/`) created `calc.mjs`, executed `node calc.mjs`, verified the `$0.1625` total, and returned the formatted result in **13 seconds**. Refreshing `Settings > Usage` immediately afterward showed our five-hour pool **unchanged at `69%`** (less than 1% consumed) and weekly limit unchanged at `96%`.

If you want to estimate raw API token costs before deciding which model tier to use, you can plug the same numbers into our browser-based [LLM Token & API Cost Calculator](/tools/token-cost-calculator/).

## Mobile UX: Cloud Execution, Cards Tables, and Code Diffs

For a v1.1 release, two mobile reading details stood out as genuinely thoughtful:

- **Adaptive Markdown tables (`Cards` vs. `Grid`):** Instead of forcing cramped horizontal scrolling on a phone screen, Antigravity Mobile renders Markdown tables as vertical key-value **Cards** by default, with a one-tap toggle to **Grid** view and fullscreen expand.
- **Clean diff cards:** Tool calls collapse into a single `Used Edit file, Run command >` line, while file edits sit in a dedicated `1 file changed` drawer. Opening `Review Changes` displays a clean syntax-highlighted diff with automatic line wrapping—easy to read one-handed, with only minor wrap quirks inside template strings (`$` splitting from `{...}`).

![Antigravity Mobile Review Changes screen displaying the unified diff for calc.mjs in the cloud sandbox](/assets/images/antigravity-mobile/cloud-diff-review.png)

On the flip side, do not expect push notifications for every trivial command. When we triggered a quick `node -v` run after pairing, it finished inside the sandbox in under two seconds without surfacing an approval prompt or background push banner. Push alerts are clearly tuned for longer background runs or blocked approvals rather than instant read-only checks.

## Mobile vs. Desktop: A Practical Workflow Boundary

Based on this test, Antigravity Mobile is **not** a replacement for writing or refactoring complex code on a laptop. It works best as a **quota radar, status triage console, and lightweight cloud scratchpad**.

| Task Type | Use Mobile (`iOS / Android`) | Keep on Desktop (`macOS / IDE`) | Why |
| --- | --- | --- | --- |
| Checking 5-hour and weekly quota pools | **Best fit** | Optional | Dedicated `Usage` screen with live countdowns |
| Monitoring long-running local builds and diffs | **Good fit** (Remote Control) | Primary | Unified `All devices` feed + clean wrapped diffs |
| Quick self-contained scripts or markdown summaries | **Good fit** (Cloud + `Effort: Low`) | Good fit | Finished in 13s with under 1% five-hour quota used |
| Multi-file debugging, log audits, or heavy refactors | Avoid | **Best fit** | Small screen + High default effort risks wasted turns |
| Sensitive shell operations on local repos | Only after setting `Request Review` | **Best fit** | Avoid running on the default `Remote: Turbo` preset |

## Pre-Flight Checklist Before Your First Mobile Run

If you are installing Antigravity Mobile today, spend 60 seconds on these four steps first:

1. **Update Antigravity Desktop before pairing** (overwrite manually from `antigravity.google` if `Environments` does not show `Remote Control`).
2. **Switch `Permissions > Remote` off `Turbo`** and set it to `Request Review` or `Default` on Desktop.
3. **Check `Settings > Data & privacy > Enable telemetry`** and turn it off if you work on private codebases.
4. **Lower `Effort` from `High` to `Low` or `Medium`** inside the mobile model selector before firing off quick questions so casual mobile prompts do not silently chew through your shared 5-hour quota pool.
