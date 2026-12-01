<p align="center">
  <img src="./build/icon.svg" width="112" alt="SideKick robot mascot" />
</p>

<h1 align="center">SideKick</h1>

<p align="center">
  <strong>A local-first desktop agent for real work on your computer.</strong><br />
  Bring your own models, keep projects organized, approve sensitive actions, and let agents work
  across files, commands, research, and multi-project missions from one focused desktop app.
</p>

<p align="center">
  <a href="https://github.com/eponce00/sidekick/releases"><strong>Releases</strong></a> ·
  <a href="./docs/README.md"><strong>Documentation</strong></a> ·
  <a href="./docs/architecture/OVERVIEW.md"><strong>Architecture</strong></a> ·
  <a href="./CONTRIBUTING.md"><strong>Contributing</strong></a> ·
  <a href="./PRIVACY.md"><strong>Privacy</strong></a> ·
  <a href="./docs/development/CODE_SIGNING.md"><strong>Code signing policy</strong></a> ·
  <a href="./CHANGELOG.md"><strong>Changelog</strong></a> ·
  <a href="https://github.com/eponce00/sidekick/issues"><strong>Issues</strong></a>
</p>

<p align="center">
  <a href="https://github.com/eponce00/sidekick/actions/workflows/ci.yml">
    <img src="https://github.com/eponce00/sidekick/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status" />
  </a>
  <img src="https://img.shields.io/badge/source-v0.27.14-86aee8" alt="Source version 0.27.14" />
  <img src="https://img.shields.io/badge/macOS-Apple%20Silicon-111827?logo=apple" alt="macOS Apple Silicon" />
  <img src="https://img.shields.io/badge/Windows-x64-0078D4?logo=windows11" alt="Windows x64" />
  <img src="https://img.shields.io/badge/Linux-x64-FCC624?logo=linux&logoColor=111827" alt="Linux x64" />
</p>

<p align="center">
  <img src="./docs/assets/media/hero.webp" width="960" alt="SideKick in action: the agent fixes a bug and runs the tests, a live forecast artifact builds as it streams, a chat splits work into two worker chats, and the theme switches from dark to light" />
</p>

> [!IMPORTANT]
> SideKick is under active development and is permanently free. It will not use subscriptions,
> advertising, paid signing certificates, or paid developer/store programs. Community packages
> therefore have honest operating-system warnings: macOS builds are ad-hoc signed and not notarized,
> and the GitHub Windows installer is unsigned until free signing through SignPath Foundation is
> active. See [Install](#install) before downloading.

## Why SideKick

SideKick is designed for people who want an AI assistant that can do useful work—not just answer in
a chat box. It combines a calm desktop interface with a trusted agent runtime that can inspect a
workspace, make transactional edits, run commands, search the web, create live artifacts, and
coordinate multiple project-bound agents.

SideKick stores its application state on your machine. You decide which local or hosted model
receives each request, which tools are available, and how much autonomy the agent has.

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>Bring your own model</h3>
      Connect local Ollama, LM Studio, or llama.cpp servers; hosted Anthropic, Ollama Cloud, or
      OpenRouter accounts; LiteLLM gateways; and generic OpenAI-compatible endpoints. Switch models
      without starting over.
    </td>
    <td width="50%" valign="top">
      <h3>Projects with durable context</h3>
      Keep conversations attached to real folders. SideKick loads scoped project instructions,
      editable workspace memory, nested <code>AGENTS.md</code> rules, and the relevant recent
      history for each task.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>Tools with a trust boundary</h3>
      File operations, commands, browser work, MCP calls, and checkpoints run through the trusted
      Electron main process. Sensitive work can pause for a durable, operation-bound approval.
    </td>
    <td width="50%" valign="top">
      <h3>Plan, act, and verify</h3>
      Plan mode is enforced read-only until an exact plan revision is approved. After edits,
      SideKick tracks diagnostics and command evidence against the current workspace revision.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>Research and live artifacts</h3>
      Built-in keyless search federates public search surfaces without a SideKick proxy. Agents can
      retrieve pages, work with images, delegate bounded research, and render useful in-chat
      artifacts.
    </td>
    <td width="50%" valign="top">
      <h3>Chats that work together</h3>
      A chat can start other chats, each in its own worktree or project. They work at the same
      time, message each other, and report back when they finish; you can step into any of them.
    </td>
  </tr>
</table>

## See it work

Every clip below is the real app, recorded as it works. Only the model is scripted, so the takes
can be recorded again and look the same; see [README media](./docs/development/MEDIA.md).

### From bug report to passing tests

Describe the problem and the agent reads the code, runs the tests, edits the code and runs them
again. Every change lands as a diff you can open, comment on line by line, undo, or rewind
together with the chat.

<p align="center">
  <img src="./docs/assets/media/agent.webp" width="960" alt="The agent reads a file, runs failing tests, edits the formatter, and runs the tests again until all three pass" />
</p>

### Live UI that builds while the model writes it

Ask for a dashboard, a calculator or a game and it appears in the reply piece by piece as the
code streams: the layout first, then each part as it arrives. A builder checks how it rendered and
fixes it in place, and a follow-up such as "switch it to the evening sky" changes it in place
instead of rewriting it.

<p align="center">
  <img src="./docs/assets/media/artifacts.webp" width="960" alt="A forecast artifact takes shape element by element while it streams, then a follow-up switches it to an evening sky in place" />
</p>

### Chats that work together

Ask a chat to split work and it starts other chats, each with its own model, tools, transcript and
Git worktree. They sit under it in the sidebar, work at the same time, and report back when they
finish; you can open and talk to any of them. See
[Chats that work together](docs/user-guide/CHATS_THAT_WORK_TOGETHER.md).

<p align="center">
  <img src="./docs/assets/media/team.webp" width="960" alt="A chat starts two worker chats that appear nested in the sidebar, work in parallel, and report back" />
</p>

### Your own tools beside the chat

The side panel holds the chat's files, its browser, its chats and your own terminals, in tabs you
can split into sections or drag out into a window of their own. The terminal opens in the chat's
folder and lists the agent's commands beside your shells.

<p align="center">
  <img src="./docs/assets/media/panel.webp" width="960" alt="The side panel opens a terminal in the project, runs the tests, and shows the apps a new tab offers" />
</p>

## A browser the agent can actually use

SideKick includes an isolated Chromium workspace for visual feedback. Vision-capable agents can
open local or remote pages, inspect accessible structure, click, type, scroll, resize the viewport,
capture screenshots, and verify the result. The Browser panel works like a browser of its own, with
tabs, find, zoom, device sizes and bookmarks and history imported from your other browsers, and it
shows the live page with a visible cursor while the agent works. Mark up a page with comments and
style tweaks, by typing or speaking, and send them to the agent in one go. When a website offers its own tools through
[WebMCP](docs/user-guide/BROWSER.md#tools-that-websites-offer), the agent can call them directly,
with the same permissions as a click.

## Local models and cloud models, together

Providers are named connection instances rather than hard-coded global accounts. Add multiple
connections of the same kind, discover their model inventories, choose which models appear in chat,
and optionally select a separate utility model for lightweight background work.

<p align="center">
  <img src="./docs/assets/screenshots/providers.png" width="960" alt="SideKick provider settings with Ollama, LM Studio and a LiteLLM gateway connected, and the Ollama models shown in chat" />
</p>

| Provider          | Transport                 | Credentials | Models                            |
| ----------------- | ------------------------- | ----------- | --------------------------------- |
| Ollama            | Native Ollama API         | None        | Discovered                        |
| Ollama Cloud      | Native Ollama API         | Required    | Discovered                        |
| LM Studio         | OpenAI-compatible         | Optional    | Discovered                        |
| llama.cpp         | OpenAI-compatible         | None        | Manual/server-managed             |
| OpenRouter        | OpenAI-compatible         | Required    | Discovered with metadata          |
| Anthropic         | Native Messages API       | Required    | Discovered                        |
| LiteLLM           | OpenAI-compatible gateway | Optional    | Discovered with gateway metadata  |
| OpenAI-compatible | OpenAI-compatible         | Optional    | Discovered or manually configured |

See [LLM providers](./docs/user-guide/PROVIDERS.md) for protocol behavior, model metadata, thinking,
vision, health checks, and the trusted credential boundary.

## Safety and privacy

SideKick treats the renderer as untrusted. Provider requests, decrypted credentials, command
execution, workspace mutations, MCP calls, checkpoint restoration, and external navigation are
resolved or authorized in the main process.

- Conversations, projects, runs, plans, goals, and chat families are stored in local SQLite.
- Provider credentials are encrypted with Electron `safeStorage` when the operating-system
  credential service is available; decrypted values are not returned to normal renderer state.
- Workspace edits are path-confined, symlink-aware, transactional, post-write verified, and rolled
  back when a multi-file mutation fails.
- SideKick History is stored in private application data and records only SideKick-managed
  workspace changes. It does not replace or modify a project's Git history.
- Built-in web search has no SideKick-hosted relay, account, or API key. Queries still go to the
  public search sites and result pages described in [SideKick Search](./docs/user-guide/SEARCH.md).

Commands and other privileged actions run with the logged-in user's operating-system permissions;
SideKick is not an OS sandbox. Choose the autonomy level that matches the workspace and model you
trust:

| Mode                                   | Behavior                                                                                                        |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| **Full access**                        | Runs in-scope work without asking; changes to SideKick itself still ask. This is the default.                   |
| **Ask for sensitive actions**          | Runs read-only work and ordinary project edits; asks before other commands and external or destructive actions. |
| **Ask before every change or command** | Asks before every change or command; read-only inspection runs unasked.                                         |

Read the full [permission policy](./docs/user-guide/PERMISSIONS.md),
[prompt and context boundary](./docs/architecture/PROMPT_AND_CONTEXT.md), and
[workspace history model](./docs/user-guide/WORKSPACE_HISTORY.md) before enabling broad autonomy.
The [privacy disclosure](./PRIVACY.md) lists every external service boundary and the local retention
and deletion behavior.

## Quick start

Install SideKick, open **Settings → Providers**, add a provider and choose the models to use,
open a folder as a project, and send a first message. The
[getting started guide](./docs/user-guide/GETTING_STARTED.md) walks through each step, including
hosted keys such as OpenAI and Gemini.

## Install

The community distribution targets are deliberately narrow:

| Platform             | Package                             | Trust and first launch                                                                                                                                 |
| -------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| macOS, Apple Silicon | DMG or ZIP from GitHub Releases     | Ad-hoc signed and not notarized. macOS requires explicit per-app approval through Privacy & Security on first launch.                                  |
| Windows, x64         | NSIS installer from GitHub Releases | Unsigned until SignPath Foundation signing is active; Windows SmartScreen may warn. See the [code signing policy](./docs/development/CODE_SIGNING.md). |
| Linux, x64           | AppImage from GitHub Releases       | Self-contained and unsigned. Download it, make it executable with `chmod +x SideKick-*.AppImage`, then run it without root privileges.                 |

Published versions are available from
[GitHub Releases](https://github.com/eponce00/sidekick/releases). Each release includes exact
SHA-256 checksums and GitHub/Sigstore provenance. Builds with the community updater check for a
newer stable release and download its package in the background. **Restart and update** verifies
the checksum again, closes SideKick cleanly and starts the Windows installer or macOS replacement.
Only SideKick restarts, never the computer. System approval prompts may remain. Linux downloads
are verified and revealed for manual AppImage replacement. Version 0.7.0 and earlier need one
manual upgrade to obtain this feature. See the release guide for limitations and qualification.

Intel macOS builds and portable Windows executables are not currently part of the community release
contract. The [release guide](./docs/development/RELEASES.md) explains the permanent zero-cost
policy, verification steps, and future Windows, Android, and iOS routes.

## Run from source

Requirements: [Node.js 24 LTS](https://nodejs.org/) and npm 11 on macOS, Windows, or Linux. The
exact runtime version is recorded in [`.node-version`](./.node-version), and installs fail closed
on unsupported major versions.

```bash
git clone https://github.com/eponce00/sidekick.git
cd sidekick
npm ci
npm run dev
```

Package on the operating system you are targeting:

```bash
npm run build:mac # macOS arm64 DMG + ZIP
npm run build:win # Windows x64 NSIS installer
npm run build:linux # Linux x64 AppImage
```

Local packages are suitable for development and inspection. A tagged community release publishes
only after its smoke tests, exact artifact set, checksums, and public provenance validate. See
[Releases](./docs/development/RELEASES.md) for the complete process.

## Architecture

The React renderer never owns model credentials or privileged execution. A small typed preload
surface connects it to the trusted main process, where one canonical runtime handles ordinary
conversations, chats started by other chats, research, child agents, persistent goals, and Plan
mode.

```mermaid
flowchart LR
  UI["Sandboxed React renderer"] -->|"typed IPC"| Main["Trusted Electron main process"]
  Main --> Runtime["Canonical agent runtime"]
  Runtime --> Providers["Local and hosted model providers"]
  Runtime --> Workspace["Workspace tools, commands, and verification"]
  Runtime --> Web["Search, native browser, and artifacts"]
  Runtime --> MCP["User-configured MCP servers"]
  Main --> Data["Local SQLite, settings, and private History"]
```

Start with [Architecture](./docs/architecture/OVERVIEW.md) for process boundaries and repository
structure.

## Development and quality

```bash
npm run typecheck       # Node and renderer TypeScript
npm run lint            # ESLint
npm run docs:check      # documentation links and privacy guardrails
npm run test:coverage   # deterministic test suite with coverage gates
npm run test:release    # artifact, feed, and package validation tests
npm run test:e2e        # isolated real-Electron release journey
npm run check           # full local quality gate and production renderer build
```

Every push and pull request runs the quality suite, launches the real app against a temporary
profile, builds an unpacked application, smoke-tests the packaged app on macOS arm64 and Windows
x64 and Linux x64, and audits production dependencies for high-severity vulnerabilities. Live
provider and search checks are separate opt-in tests so ordinary CI does not require credentials
or external services.

## Documentation

The [documentation index](./docs/README.md) separates user guides, architecture, development and
release operations, and roadmap items. Current changes are recorded in the
[changelog](./CHANGELOG.md), and security issues should follow the private process in
[Security](./SECURITY.md). See [Privacy](./PRIVACY.md) for data flows, retention, and deletion.
Development and pull-request expectations are in [Contributing](./CONTRIBUTING.md).

## Feedback

Use [GitHub Issues](https://github.com/eponce00/sidekick/issues) for reproducible bugs and
focused feature proposals. Before posting, remove provider keys, private prompts, local paths,
account details, and screenshots containing personal data.

## License

SideKick is free and open-source software licensed under
[GPL-3.0-or-later](./LICENSE). You may use, study, modify, and redistribute it under those terms;
distributed derivatives must preserve the same software freedoms and corresponding-source rights.
The GPL permits commercial use, but the upstream SideKick project will not offer a paid edition,
subscription, advertising, or another revenue model. Copyright © 2026 SideKick contributors.
