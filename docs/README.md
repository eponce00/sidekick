# SideKick documentation

This directory is the canonical guide to the current SideKick product and repository. Start with
the user guide when configuring or operating the app, the architecture guide when changing trusted
behavior, and the development guide when testing or publishing it.

## User guide

- [Getting started](user-guide/GETTING_STARTED.md) — from a first launch to a first reply: add a provider, open a project, answer the first approval.
- [Providers](user-guide/PROVIDERS.md) — configure local and hosted model connections.
- [Projects](user-guide/PROJECTS.md) — understand folder-backed chats and project instructions.
- [Tools](user-guide/TOOLS.md) — see which capabilities agents can receive and how they are bounded.
- [Permissions](user-guide/PERMISSIONS.md) — choose a policy and review authorization events.
- [Credentials](user-guide/CREDENTIALS.md) — store API keys and sign-ins the agent never sees.
- [Plan mode](user-guide/PLAN_MODE.md) — approve a revisioned plan before implementation.
- [Research](user-guide/RESEARCH.md) — run evidence-backed web research through the normal agent runtime.
- [Chats that work together](user-guide/CHATS_THAT_WORK_TOGETHER.md) — let a chat start other chats, message them, and collect their reports.
- [Search](user-guide/SEARCH.md) — understand web search, image search, and page retrieval.
- [Visual browser](user-guide/BROWSER.md) — inspect, interact with, and verify pages in the native browser, and use the tools websites offer.
- [Workspace History](user-guide/WORKSPACE_HISTORY.md) — restore SideKick-authored file changes.
- [Voice](user-guide/VOICE.md) — dictate messages and hear replies, on this device.
- [Chatting with SideKick](user-guide/CHAT.md) — steer replies, drafts, comments on changes, the command palette, and shortcuts.
- [Working in the background](user-guide/BACKGROUND.md) — keep agents working from the tray or Dock, and quit.
- [Schedules](user-guide/SCHEDULES.md) — run a saved prompt hourly, daily, on weekdays, or weekly.
- [Command line](user-guide/COMMAND_LINE.md) — inspect and configure SideKick from a terminal or another agent without handling keys.
- [Phone](user-guide/PHONE.md) — see and drive your chats from a phone on the same Wi-Fi.

## Architecture

- [System overview](architecture/OVERVIEW.md) — process boundaries, runtime ownership, and data flow.
- [File-editing evaluation](architecture/EDIT_TOOL_EVALUATION_20260930.md) — editing contracts, tolerant matching, and live results.
- [Prompt and context](architecture/PROMPT_AND_CONTEXT.md) — trusted instructions and compaction.
- [Workspace verification](architecture/VERIFICATION.md) — revision-bound evidence and completion guards.
- [Persistent goals](architecture/PERSISTENT_GOALS.md) — durable multi-run objectives.
- [Scheduled runs](architecture/SCHEDULES.md) — the scheduler, missed runs, overlap, and approvals.
- [Desktop integration](architecture/DESKTOP_INTEGRATION.md) — operating-system behavior and release targets.
- [Configuration control](architecture/CONFIGURATION_CONTROL.md) — the control endpoint, content-bound approvals, and the agent's settings tools.
- [Credentials](architecture/CREDENTIALS.md) — the sealed vault, its renderer and agent boundaries, and redaction of every output source.
- [WebMCP](architecture/WEBMCP.md) — how the agent lists and calls the tools websites offer, through Chromium's own implementation.
- [Browser data import](architecture/BROWSER_IMPORT.md) — reading other browsers' bookmarks and history in the main process, and why sign-ins are never read.
- [Phone companion](architecture/PHONE_COMPANION.md) — the local server, QR pairing, and the encryption inside each phone connection.

## Development and operations

- [Testing](development/TESTING.md) — deterministic suites, provider smoke tests, and live evaluations.
- [UI guidelines](development/UI.md) — visual and interaction conventions.
- [README media](development/MEDIA.md) — how the README's animations are recorded from the real app and rendered.
- [Releases](development/RELEASES.md) — permanent zero-cost distribution, packaging, provenance, and release checks.
- [Dependencies](development/DEPENDENCIES.md) — how packages, actions and Electron are kept current and safe to install, and the weekly and monthly routine.
- [Code signing policy](development/CODE_SIGNING.md) — what is signed through SignPath Foundation, by whom, and how.
- [Reference repositories](development/REFERENCES.md) — upstream research and attribution policy.
- [Voice models](development/VOICE_MODELS.md) — where the speech models come from, how the dictation model is built, and how to replace one.
- [Contributing](../CONTRIBUTING.md) — development setup, change requirements, and pull requests.
- [Privacy](../PRIVACY.md) — local data, external service boundaries, retention, and deletion.
- [Security policy](../SECURITY.md) — private vulnerability reporting and supported versions.
- [License](../LICENSE) — GPL-3.0-or-later terms for use, modification, and redistribution.
- [Changelog](../CHANGELOG.md) — user-visible changes by version.

## Roadmap

- [Roadmap](roadmap/ROADMAP.md) — incomplete work and release readiness.
- [Worktrees for parallel agents](roadmap/WORKTREES.md) — how other harnesses isolate agents, and
  the worktree work still open.
- [Android](roadmap/ANDROID.md) — deferred mobile direction and prerequisites.
- [iPhone and iPad](roadmap/IOS.md) — installable-web-app direction under the zero-cost constraint.
- [Configuration CLI](roadmap/CONFIGURATION_CLI.md) — remaining packaging and qualification work for the command line.
- [Credentials](roadmap/CREDENTIALS.md) — how other tools handle agent credentials, and the tools
  that will use a stored credential by alias.
- [WebMCP](roadmap/WEBMCP.md) — the standard, what Electron's Chromium ships, why SideKick uses it,
  and what is left.
- [Phone companion](roadmap/PHONE_COMPANION.md) — a stable name, notifications, images, and the
  rest of the phone work.

Roadmap documents describe intent, not current behavior. A planned feature belongs there until its
implementation, tests, and user documentation land together.

## Documentation policy

- Each fact has one canonical home. Link to it instead of maintaining parallel specifications.
- Describe current behavior in present tense. Keep unfinished work out of current product guides.
- Keep credentials, private prompts, personal data, account details, machine-specific paths, and
  private endpoints out of the repository.
- Link to authoritative upstream documentation instead of copying vendor references into the repo.
- Use repository-relative links and meaningful image alternative text.
- Update this index when adding, moving, or removing a guide.
- Run `npm run docs:check` for documentation-only changes and `npm run check` before merging code.

The implementation and tests are authoritative when a guide is wrong. Treat that disagreement as a
documentation defect and update the nearest canonical guide in the same change.
