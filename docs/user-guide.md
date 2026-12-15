# Glim User Guide

[简体中文](user-guide.zh-CN.md) · [README](../README.md) · [Deployment](deployment.md) · [MCP guide](mcp-guide.md) · [Security model](security-model.md)

Glim helps design, motion, and engineering teams build a shared visual memory instead of burying references in chat threads and folders. This guide walks through the everyday workflow in five minutes.

## 1. First five minutes: Capture → Triage → Publish

1. **Sign in via invite link.** Glim uses 0-SMTP invitations: an admin creates a one-time link (valid 72 hours by default) and shares it privately. Open it, set your name and password (at least 10 characters), and land on **Discover** (`/discover`).
2. **Capture a reference (`⌘V` or `+ Capture`).** Open **Capture** (`/capture`) to add:
   - **Image or video**: drag-and-drop, browse, or paste from the clipboard; trim videos with `I` / `O` on the filmstrip. Glim checks SHA-256 and perceptual hash (`pHash`) to catch duplicates within your visible scope and lets you merge notes into an existing asset.
   - **External URL**: paste a public web page or reference URL to save an immediate bookmark with source attribution (`EXTERNAL_INSPIRATION` by default).
   - **UI Motion (3-start studio)**: paste self-contained React/Canvas/CSS motion code (executed in the isolated cross-site sandbox), upload a screen recording with curve/timing parameters, or jot down a structured 3-part motion idea (*trigger → change → end state*).
3. **Triage in Inbox (`/inbox`).** Every new upload defaults safely to **Personal Draft** so nothing incomplete leaks to the team gallery. In **Inbox**, review the live preview, completeness indicator, metadata, and any dashed **AI** annotation suggestions:
   - Click **Confirm** to convert a dashed AI suggestion into a solid **Confirmed** annotation, or add whole-asset, region, or timeline (`I`/`O`) annotations manually.
   - Switch **Space** from `Personal Draft` to `Team Public` and save (`⌘↵`) to publish to the team library and jump to the next draft (`J`/`K`).

![Glim Inbox workbench with live preview and AI annotation confirmation](assets/inbox-zh-dark.png)

## 2. Find references without memorizing jargon

- **Zero-terminology search (`⌘K`).** Press `⌘K` anywhere to search in English or Chinese by everyday phrasing (such as *"spring back"*, *"soft light"*, or *"慢推"*), exact technique names, or reference codes like `#A-1001`.
- **Smart Tag Bar & Confusable Comparison.** Open **All Inspiration** (`/library`) and click one of the 7 visual domains (*Camera Movement, Lighting, Composition, Color, Motion, Editing, Typography*) to reveal its curated techniques. Select any technique to inspect its definition, aliases, live demos, and side-by-side **Compare** panel for commonly confused techniques.
- **Pure Gallery (`V`).** Press `V` in the library to toggle distraction-free gallery mode; live UI motion previews play automatically for visible cards while staying 0Hz idle off-screen.

![Glim Smart Tag Bar with bilingual technique definition and live motion matches](assets/taxonomy-en-dark.png)

## 3. Reuse references with attribution intact

- **Quick Copy (`C`) & Detail Drawer.** Hover any card and press `C` to copy an attributed prompt, `S` to save to favorites, or `B` to add it to the **Reference Basket**. Click any card to open the **Detail Drawer**:
  - Pick what to **Borrow** (by visual domain) and what to **Avoid** (*Branding, Subject, Color palette, Composition, Copy & type*).
  - Choose an output **Target** (*Code agent, Video gen, Image gen, General chat, Colleague*). Glim compiles a structured prompt with real asset codes (`#A-xxxx`), plain-text `.md` spec links, and automatic `EXTERNAL_INSPIRATION` reuse guardrails.
- **Reference Basket (`B`) & Collections.** Combine multiple references into one compiled brief (with rhythm/style conflict warnings) and share a permission-filtered `?pick=` link. Organize recurring moodboards under **My Favorites** and **Shared Collections** (`/collections`).
- **My Contributions (`/me`).** Track every asset you published, total citations across Web copy, Basket, and Remote MCP agents, 7-day citation momentum, stale drafts (>7 days in Inbox), and a recent citation feed.
- **Archived tombstones.** Archiving an asset removes it from search and normal reads, while deep links (`/assets/<id>`) and citations keep a minimal 5-field tombstone (`410 ASSET_ARCHIVED`) so historical briefs never silently break.

![Glim Detail Drawer with 5-target Prompt Compiler](assets/detail-en-dark.png)

## 4. Connect AI coding agents via Remote MCP

Open **Agent Grants** (`/agents`) to copy the server endpoint (`<APP_ORIGIN>/mcp`) and client setup snippets for Codex CLI, Claude Code, Cursor, or Gemini CLI. Authorizing a client opens Glim's explicit `/oauth/consent` screen where you choose scopes (`glim:read`, `glim:cite`, `glim:inbox:write`). Revoking a grant takes effect immediately on the very next request. See the [MCP guide](mcp-guide.md) for client registration and installing the official `@glim/skill`.

## 5. Roles, spaces, and licenses at a glance

| Role | What you can do |
| --- | --- |
| `MEMBER` | Capture, triage personal drafts, publish to `Team Public`, annotate, compile prompts, manage own collections, propose new techniques, manage own MCP grants, view **My Contributions**. |
| `CURATOR` | Everything `MEMBER` can do, plus edit shared team assets, mark featured picks, archive assets, and review/approve/reject **Taxonomy Proposals** in `/admin`. |
| `ADMIN` | Everything `CURATOR` can do, plus invite/disable members, issue password reset links, inspect audit logs, and configure the optional AI engine in `/admin`. Admins **cannot** view other members' `Personal Draft` assets. |

| License tier | Behavior in Glim |
| --- | --- |
| `INTERNAL_ORIGINAL` | Team-created original work; full prompt export and MCP read allowed when in `Team Public`. |
| `COMMERCIAL` | Licensed commercial reference; license metadata is preserved in compiled prompts and `.md` specs. |
| `EXTERNAL_INSPIRATION` | External reference; prompts automatically include "borrow technique only, do not copy branding/subject" guardrails. |
| `CONFIDENTIAL` | Strictly blocked from prompt/Markdown export, Remote MCP reads, and AI tagging. Never cached by browser or Nginx (`private, no-store`). |

## 6. Keyboard shortcuts

| Shortcut | Where | Action |
| --- | --- | --- |
| `⌘K` / `Ctrl+K` | Global | Open command & search palette |
| `⌘V` / `Ctrl+V` | Capture / Global | Paste clipboard image or jump to Capture |
| `V` | Library / Discover | Toggle Pure Gallery mode |
| `C` / `S` / `B` | Hovered card or Detail Drawer | Quick Copy prompt / Favorite / Add to Basket |
| `J` / `K` | Inbox | Next / previous draft |
| `I` / `O` | Video trim / Inbox timeline | Set segment in-point / out-point |
| `⌘↵` / `Ctrl+↵` | Inbox | Save changes and advance to next draft |
| `Esc` | Modals & Drawers | Close active drawer, dialog, or palette |
