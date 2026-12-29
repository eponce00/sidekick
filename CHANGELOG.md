# Changelog

## 0.27.25 — 2026-12-28

- Wait for approval before restoring a minimized Windows app. If the app changes while you
  decide, SideKick asks you to try again.
- Use dedicated Windows helpers for app discovery, desktop control, text recognition and
  command cleanup. These tasks no longer start PowerShell.
- Record which tool started a Windows process in the local log. These entries omit prompts,
  commands, file paths and connector names.

## 0.27.24 — 2026-12-21

- Stop ending long runs because the model repeats a call or a call keeps failing. Long tasks go
  on until the model finishes or you stop them, with the usual check-in at **Steps before checking
  in**.
- End a finished reply at once instead of showing it as being written for a few more seconds.
- Open the browser sign-in as soon as you save a new sign-in connector, such as Atlassian.

## 0.27.23 — 2026-12-16

- Connect MCP servers that need your own OAuth app, such as Slack's. Run `sidekick mcp add` with
  `--oauth-client-id`, `--oauth-client-secret-env` and, if the app registered an exact callback,
  `--oauth-redirect-url`. The secret is stored encrypted and never printed.
- Show the icons connectors publish, in **Settings → Integrations** and on their tool steps in
  chat. SideKick accepts only images inline or from the connector's own site.

## 0.27.22 — 2026-12-16

- Fix the “already started” error after browser sign-in for Atlassian and other OAuth connectors.
  Chat, Settings and the CLI now share the same connection.
- Switch legacy Atlassian `mcp-remote` entries to the built-in Jira and Confluence connector.
  Choose **Repair** in **Settings → Integrations** to approve the endpoint and sign in again.
- Show when to retry an interrupted sign-in or reconnect an expired session. Run
  `sidekick mcp status --json` to check tool counts or `sidekick mcp auth <id>` to start sign-in.

## 0.27.21 — 2026-12-15

- Recover standalone `<tool>` calls that OpenAI-compatible and Ollama models write in chat.
  SideKick checks that the tool is available and applies the usual permissions. If a model uses
  an MCP connector's display name too early, SideKick asks it once to search for the tool.
- Keep quoted tool examples in the reply and prevent duplicate tool steps in Ollama chats.

## 0.27.20 — 2026-12-03

- Keep the nudge that tells a model to take a step it announced out of the chat: the reply no longer
  shows a row saying the model stopped, on the desktop or the phone.

## 0.27.19 — 2026-12-03

- Keep long tasks going when the model says what it will do next and ends its turn without doing
  it, as a local model did with "Writing the generator now.": SideKick asks the model whether that
  reply finished the task, and if it announced a step, tells it to take it.

## 0.27.18 — 2026-12-02

- Keep long tasks going when the model's reply comes back empty partway through, as a local model's
  can when it leaves a tool call in its thinking: SideKick asks it to continue or to give its
  result, instead of telling it to wrap up, and only two empty replies in a row end a run. A
  progress note sent with a to-do update no longer counts as the final answer while steps are open.
- Update the libraries SideKick ships with, among them better-sqlite3, mathjs, recharts and axios,
  whose update takes follow-redirects' security fix.

## 0.27.17 — 2026-12-02

- Accept what a connector's tool allows: when part of its input names no type, as a list of Jira
  field names can, SideKick no longer refuses the call with "fields[0] must be object" before it
  reaches the connector, and a Python connector's optional arguments are offered as their own type.
- Name connector tools on their steps and approval cards, such as
  atlassian · searchJiraIssuesUsingJql, instead of SideKick's encoded name, and the connector tool
  search as "Find connector tools for" its query.
- Update ws, which web search's page reader brings in through jsdom, for its fix to unbounded
  automatic pong replies.

## 0.27.16 — 2026-12-01

- Redraw every icon in SideKick's own set, each drawn as what it does: forking a chat is a table
  fork, a branch a leafy twig, a schedule an alarm clock and a muted chat a sleeping bell.
- Show the agent's task list under its latest reply in every chat, not only in chats that manage
  others. Done steps are checked, the current step turns while the reply runs, and steps not yet
  started are dashed.
- Fit narrow windows: the message box hides the model and effort names instead of running them
  into the mic, starter prompts stack, and in the narrowest windows the sidebar folds to its rail
  and opens over the chat.
- Update cross-spawn, which starts MCP servers and the computer-use driver, for its security fix to
  running batch files on Windows.

## 0.27.15 — 2026-11-30

- Find text in the open chat with Ctrl+F (Command+F on a Mac), rename a chat from the title bar,
  mute one chat's notifications from its menu, with a mark on its row, and export a chat as a
  Markdown file.
- Type `/compact` to summarize a long chat when you choose, and pick a skill as `/name` in the
  message box. `@` now searches the whole project and can pick folders.
- See every keyboard shortcut on one sheet, and give every chat your own standing instructions in
  the Custom instructions box in Settings.
- Use menus, the sidebar, the model list, the panel tabs and the built-in browser's tabs from the
  keyboard, and hear new replies and who wrote each message with a screen reader.
- Show what a file change will do on its approval card: a diff for an edit, a write or a patch,
  and the file and its size for a delete. **Ask for sensitive actions** now asks before
  `apply_patch` edits too, as it did for other file edits, and each permission mode is described
  where you choose it.
- Mark a reply you stopped as stopped, keep the text it had written in view, and send no
  completion notification for it.
- Pause a goal whose replies stop doing any work, and show why a goal is blocked or paused. A plan's
  review card lists its risks, each step's files and each check's command.
- Keep long runs honest: an empty final reply is asked for once instead of ending silently, a reply
  cut off by the output limit says so, and repeated failing, refused or identical tool calls stop
  the run. Stop stays final, and a read-only worker gets only reading tools.
- When a long chat is summarized, bring back only the current run's todo list, never one a stopped
  or failed run left behind.
- List the models a llama.cpp server serves, with their reasoning levels. Use the context length LM
  Studio loaded a model with, ask Ollama for at most 32K by default, and summarize instead of
  failing when llama.cpp or LM Studio report a full context.
- Say what to fix when a provider will not connect, show readable errors throughout, and offer one
  click to add a provider when none is set up. A draft is kept when no model is chosen yet, and
  models without tool support are flagged.
- In the built-in browser, ask before Enter or Space presses a button, and tell the agent when a
  click opens a tab or a page tries to download a file.
- Make Undo restore renamed files, files with Windows line endings, and folders next to nested
  repositories. Keep the Files panel and terminals in step with what is on disk and in the shell.
- Ask before deleting a chat discards its worktree's uncommitted files. A worktree kept that way
  stays until you remove it.
- Delete a chat's run history and command output with it, clear what earlier deletions left
  behind, and open chats faster. Opening a chat mid-run shows the live reply.
- Show a removed phone its removed screen, reconnect a phone when it wakes, and move phone access
  to the computer's new address when the old one is gone.
- Make scheduled runs follow the schedule's current settings, and keep their history.
- On macOS and Linux, find your tools and SSH agent from your login shell, keep the Linux file
  watcher out of `node_modules`, show Mac shortcuts with Command, and allow dictation on macOS.
- Keep each saved credential to the websites it belongs to, and say so when a save changes that.
- Show a program file in its folder instead of opening it, and stop background failures, a
  broken message or a closing window from showing an error box or blanking SideKick.
- Run on Electron 43.8.12 and current versions of the libraries that ship inside SideKick.

## 0.27.14 — 2026-11-30

- Use skills you add and skills a project carries. SideKick finds Agent Skills folders, each with a
  `SKILL.md`, in `~/.agents/skills` and `~/.claude/skills`, and in a project's `.agents/skills` and
  `.claude/skills`, so skills written for Claude Code, Codex or OpenCode work unchanged. The agent
  loads one only when a task matches it. **Settings → Integrations → Skills** lists them, with a
  switch for each.
- Keep the agent's todo list and the skills it loaded word for word when a long chat is
  summarized to fit the context window, and ask the summary for your requirements, decisions and
  any request not yet answered.

## 0.27.13 — 2026-11-30

- Attach a paste that is too long to send whole as a file, `Pasted text.txt`, instead of refusing
  it. It shows as a file chip you can remove, and the agent reads it in parts.
- Drag a project to rearrange the sidebar, as chats already could be. Projects list by latest
  activity until you place one; after that they keep your order.
- Send a message queued during a new chat's first reply, which was left unsent.

## 0.27.12 — 2026-11-30

- Show connectors as a short list in Settings: an icon, the name, what it runs or contacts, its
  status, and a switch, with the details behind each row. Adding one takes a single box for a web
  address or a command.
- Keep a connector tool the agent found usable for the rest of the chat, instead of failing on the
  next message until it searched again.
- Run a tool call that a local model writes into its reply as `<tool_call>` text, instead of
  showing the text and stopping.
- Read a message you steer in while a long command runs: the command moves to the background and
  the agent reads the message at its next step. A waiting agent's row shows the commands it is
  waiting on, each with Stop.
- Move a chat to the top of its project, or of the chats outside projects, when it starts working.
- Make the agent's recommended answer to a question stand out.

## 0.27.11 — 2026-11-23

- Let the agent find and use the tools of your MCP connectors. Its tool search now lists each
  connector with its tools, ranks matches instead of requiring every word, and says why a connector
  can't be used. Connectors also start at the same time, so their tools are ready sooner.
- Refuse to start a packaged SideKick whose app code was changed after it was built, and encrypt
  the cookies that hold your browser sign-ins.
- Keep Brave search results from sites whose names merely end in brave.com.

## 0.27.10 — 2026-11-11

- Run on Electron 43.8.7, which brings the Node.js 24.22.1 security release, and on current
  versions of the libraries that ship inside SideKick. None of them had a known vulnerability
  left open.
- Stop a chat panel that closes with the window from updating it a moment after it is gone.

## 0.27.9 — 2026-11-08

- Use an OpenCode Go subscription through an existing OpenAI-compatible connection. Go model
  discovery now fills in context windows, maximum output, tools, vision, and reasoning settings.
  Requests identify SideKick and keep a stable session across replies, summaries, and titles,
  using Go endpoints throughout.
- Keep a first greeting unchanged when fixed instructions trigger compaction before there is
  any prior work to summarize. It no longer fails because summarizing a short request would
  make it larger. Go's reported limits also replace the conservative unknown-context fallback.

## 0.27.8 — 2026-11-07

- Let the browser agent try a detected site's checkbox or press-and-hold check once before
  asking for help. Further automated input stays blocked if the check remains; the agent tries
  another source or waits for you in the Browser panel. Image puzzles and text-only checks
  still require you.

## 0.27.7 — 2026-11-05

- Publish a fresh maintenance build containing all completed fixes through 0.27.6: the console
  shield on SideKick's cape, continuous browser-panel resizing, proportional game canvases,
  sidebar spacing, visible pins, and native typography. There are no additional product changes
  since 0.27.6.

## 0.27.6 — 2026-11-05

- Replace the round badge under SideKick's face with a larger, centred shield printed on its
  cape, carrying a terminal prompt (`>_`). The shield follows the fabric's movement, perspective,
  and creases; the static drawing and app icons use the same emblem.
- Resize the browser and workspace panel continuously, keeping intermediate widths and space for
  the chat. Dragging no longer unexpectedly expands the panel across the window. Use **Expand
  panel** and **Restore panel beside chat** to switch deliberately, keeping your chosen width.

## 0.27.5 — 2026-11-05

- Stop squeezing games and other canvas drawings into a 300px-high chart box. Responsive game
  canvases keep their proportions, while Chart.js charts retain their height limit. Artifact
  review now warns when a canvas is stretched or squashed.
- Let generated games and illustrated scenes use their own colors and scenery, instead of
  applying SideKick's neutral surfaces and accent to the artwork. Surrounding controls still
  follow the app theme. Existing games may need an edit or regeneration to change their colors.

## 0.27.4 — 2026-11-05

- Show a persistent pin beside pinned chats and projects, including when their names are shortened.
  Unpinning removes the mark, and chat activity indicators remain visible alongside it.
- Use each platform's system font, including Segoe UI on Windows, for a more familiar look. Give
  sidebar labels a little more room with 13px text and 34px rows, lighten project names to regular
  weight, and keep the selected chat easy to find. Chat, settings, the phone companion, and default
  document previews share the native font styling.

## 0.27.3 — 2026-11-05

- Align the Phone button and version number at the bottom of the sidebar, with even vertical
  padding and room between the version and the window edge. The phone icon now lines up with
  New chat and the project icons above it.

## 0.27.2 — 2026-11-02

- Work in one tab group in your Chrome window, behind the tab you're on, rather than opening a window for each
  chat. Each of those windows also left a saved 🤖 SideKick group behind in Chrome. A tab you share joins the
  group, and you can drag it out. Groups already saved stay until you delete them in Chrome.
- Leave Esc to your other apps while the agent works in Chrome. It used to stop the agent and close the corner
  picture instead of reaching the app you were in. The picture now has a Stop button. Computer use and Chrome
  setup still use Esc.
- Offer to install Git when undo needs it, in place of a line of unstyled text at the bottom of the chat. On
  Windows, after a yes, it installs Git for your account with the Windows Package Manager, and undo then works
  without a restart. macOS opens Apple's installer, and Linux and Windows without that manager open Git's
  download page.

## 0.27.1 — 2026-11-02

- Fix Chrome setup stopping at the folder picker. When the picker showed a Type column, setup took a row for
  a listed folder instead of the folder box, so the extension's folder never went in. It now finds the
  picker's controls and Chrome's own by ids that don't change with language, so Chrome no longer has to be in
  English, and it checks the box holds the folder before pressing Select Folder.

## 0.27.0 — 2026-11-02

- Archive a chat from its menu, and put it back from a new Archived list in the sidebar. Chats started by
  another chat also get Archive and Resume buttons.
- Show a sub-agent's task as its first message, with a quiet line saying who wrote it, rather than in a
  cramped card. A long one folds. Chats started by another chat read the same way.
- Keep the agent's picture out of your way. It opens at the top right, only once it has something to
  show, keeps up while the model thinks, and stays through a slow turn. It starts from the new corner once,
  then remembers where you put it.
- Show "SideKick is using Chrome" at most once every 30 minutes, and not while SideKick is in front. It
  used to show for every chat.
- Stop a computer use step hanging for five minutes, which a pointer movement cut short could cause. When
  a step needs your real mouse and keyboard, a notice now says it is waiting for you to leave them alone.
- Tell the agent when a click changed nothing, with a picture. When a page won't respond, it can look at its
  whole Chrome window, which shows Chrome's own dialogs and can show your bookmarks bar or the account of a
  saved login. That's only allowed once a page has given a reason, and never for a tab you shared.
- Rest a site for 10 minutes in a chat after it shows a human check or block page, as going back tends to
  keep it there, and recognize more block pages. In Chrome, a check that needs you now sends a notification
  to click rather than taking your screen.
- Stop chats compacting while far from full. Once a model server said its window was smaller, SideKick
  remembered that for the model until it restarted, even after a bigger model took over at the same address,
  so chats compacted at about 47K of 262K and lost working context. It now asks again in each run, and
  doesn't summarize at all when only the reply's room was over. The meter also goes by what the server said,
  and shows the size that set off a compaction while it runs.
- Fix the chat menu, which rows showed through and took the clicks of. Scrolling in a dialog now finds the
  part that scrolls, and short lists of options can be pressed by name.

## 0.26.1 — 2026-11-02

- Make the agent much more dependable on real sites in your own Chrome. It works in a window of its own,
  which draws pages and takes drags properly, opens pages that send themselves elsewhere while loading,
  and can search a page's text and read, search and scroll PDFs.
- Stop a page's Print button freezing all of SideKick, every chat included, in the built-in browser.
  Print now does nothing in the agent's own tabs, in Chrome too.
- Keep Chrome's own dialogs out of the way. A site asking for a saved password opened a sign-in dialog
  nothing could see or answer, and every click on the page then did nothing. In the agent's tabs the
  site is now told there isn't one, and its own sign-in form still works. If a dialog of Chrome's is ever
  in the way, the agent is told.
- Stop wrongly refusing ordinary pages. A Wikipedia article with a "Human" heading counted as a human
  check, and a hidden field on Booking counted as a filled-in secret, which stopped every script there.
  Real human checks still stop the agent.
- Stop filling a form from pressing a button stuck over the field, as Redfin's price box did with its
  "See homes" bar. A field that can't be brought clear of another control is now refused.
- Say when a page has stopped answering, after about 35 seconds, rather than holding a step for up to
  150, and let the agent close it and go on.
- In the built-in browser, reach frames from other sites when clicking by position, keep the first click
  on a new page, report pages that fail to load, and stop leaving a page's alerts on your screen after
  the agent has dismissed them.
- Ask less often: "Add to compare" and "submit search" no longer ask for confirmation.

## 0.26.0 — 2026-11-01

- Let the agent operate other apps on Windows. Turn it on in **Settings › Computer use**, which is off
  by default, and approve each app when it asks. It reads an app's controls and a picture of its window,
  and works in the background where the app allows it, without moving your mouse or taking focus. Where
  an app needs real input, it waits until you have stepped away. A soft glow marks the app, and Esc
  stops it from anywhere. Password managers, Windows security prompts and SideKick itself are never
  available, and a control named something like Send, Delete or Pay is refused unless you asked for it.
- Let the agent work in your own Chrome, with your sign-ins. Turn it on in **Settings › Chrome**, also
  off by default, and one yes sets it up. It has all the same browser tools as SideKick's own browser,
  and works in a tab group of its own without taking you off your tab. Sites for email, money and
  accounts ask first, it can't type passwords or card details, and web vaults of saved passwords are
  refused.
- Let the agent upload through Upload buttons and drop zones, in SideKick's browser and in Chrome, where
  a button used to open a file picker it couldn't use. Fields in same-site frames now work too.
- Let you drag, resize or close the picture of what the agent sees. It remembers where you left it.
- Keep following a reply until you scroll away, and pick it up again when you come back. Following
  used to stop for good after any reply longer than a screen.

## 0.25.5 — 2026-10-31

- Open local-network devices that use their own HTTPS certificate, such as a TwinCAT HMI server at
  `https://10.50.161.1:3001`. The Browser panel used to show a raw `ERR_CERT_AUTHORITY_INVALID`
  error with no way forward. It now says why the certificate isn't trusted and, for a private IP
  address, offers **Continue…** with the certificate's details. Your answer is remembered for that
  address and that certificate, and a changed certificate asks again. Only you can allow it, never
  the agent or a page. Public addresses and device names stay refused.

## 0.25.4 — 2026-10-31

- Read PDFs properly. The agent used to get only a PDF's text, so a scanned page came back empty
  and a chart as just its caption. It now reads each page itself, without Python, up to 20 at a
  time. A model that can see images also gets a picture of scanned pages and of pages with charts,
  diagrams or photos. Scanned pages are read with your computer's own text recognition, built into
  Windows and macOS, or Tesseract on Linux when it is installed, so a text-only model can read
  them too.
- See what the model looked at. The PDF pages and images it opened show as thumbnails under its
  folded work; click one to enlarge it and move between them.
- Keep the window responsive while a command prints a lot. A chatty command, such as a PowerShell
  download drawing its progress bar, could freeze the window until it finished.
- Keep browser tabs the same width. A page flashing "You received a new message" in its title
  made its tab grow and shrink every few seconds.

## 0.25.3 — 2026-10-30

- Attach files from anywhere on your computer. **+** → Files used to accept only files inside the
  project; a file from elsewhere is now copied into the project's `.sidekick/uploads` folder, which
  git ignores, and a chat without a project keeps the copy in its own folder.
- Drop or paste PDFs, images and other files on the message box. It shows a dashed outline while
  you drag over it, and a pasted file is attached rather than only a pasted image.

## 0.25.2 — 2026-10-29

- Send a message without it failing with "Cannot read properties of null (reading 'phase')". In
  0.25.1 a reply could fail with that error the moment it started, until you pressed Retry.
- Read the answer last when SideKick checks its work. A reply used to end on the check's closing
  line ("fixed it", "all fine"), with the real answer above it; the agent now finishes with its
  full answer, and its first draft and the check fold into **Checks passed**.
- Open a saved chat at its end. It showed its top for a moment and then scrolled down, and the
  folder and worktree choice for a new chat flashed while its messages loaded. That choice now
  matches the message box's width.

## 0.25.1 — 2026-10-29

- Read long replies in full on the phone. The computer cut every reply it sent the phone to 4,000
  characters, so a long answer ended in "… (shortened)". Opening a reply that was still running
  showed only its first part, and a long saved reply could lose its final answer.
- Keep the status line under a working reply in view on the phone. It slid behind the message box
  when a run started. The box now stays one line during a run, and Stop sits evenly in its end.
- See the whole hover row under the last message on the desktop. It hung into the fade above the
  composer, which cut it off.
- Resize a reply's table without it shrinking inside its card. The last column takes the room the
  others leave, and a table wider than its card fades more clearly at the edge that scrolls.
- Choose what to import from in **Import browser data** as one list: each browser profile is a row,
  named as you named it in the browser.
- Line up the sidebar: a project's chats start on the project name's edge, like the other chats,
  New chat and Phone. The sidebar's foot shows the installed version beside Phone, under a divider.
  In Settings, Back to app sits over the search field.
- Project hooks and the Recent approvals list are gone from Agent settings. The Office Python
  setting now says what it is for: checking that a Word, Excel or PowerPoint file the agent made
  isn't broken.

## 0.25.0 — 2026-10-29

- Work across several folders in one project. **Edit project…** adds folders beside the primary
  one, makes another primary, or removes one. The agent reads, searches and edits in every folder
  (`<name>/path` names one), Files shows each folder, @-mentions cover them all, an extra folder's
  own instructions load the first time the agent works there, and History undoes changes in every
  folder together. Chats, Git, the pull request line and worktrees stay on the primary folder.
- Rewinding to before a message no longer fails when an earlier reply in between was undone.
- See the context meter move while a reply runs. It used to read 0 from the moment a message was
  sent until the reply ended; it now shows the prompt being sent and the reply as it streams. The
  ring loses its number and gets a thicker, round-ended arc.
- Keep the page in view behind the Browser's menus. Opening the menu or the page tools sometimes
  left the panel blank until the menu closed.
- Get Microsoft Store updates. The Store had kept 0.14.0, because each release replaced the
  previous submission while it was still in certification; releases now wait their turn. The
  taskbar icon no longer sits on a square of your accent colour.

## 0.24.0 — 2026-10-28

- A new look, reworked over fourteen rounds of review against the Claude Code and Codex desktop
  apps. The chat comes first: the side panel opens at about a quarter of the window instead of
  640px, the sidebar folds before the chat gets narrow, and replies are 14px on one aligned column.
  Your messages are right-aligned bubbles, work steps share one row with their status beside the
  label, a folded work block shows when a step failed, and change cards, command boxes and the
  Terminal header share one shape. Colour now means one thing each: accent for what is selected,
  live or primary, orange for what needs you, green and red for added and deleted lines. The light
  theme gets a white chat area between darker rails and a raised composer, and the dark theme wider
  steps between surfaces.
- Find the context meter beside the model it measures in the composer, "Full access" beside the +
  button, a New chat row at the top of the sidebar, and the project in the title bar.
- Load SideKick's typeface from the app itself. Inter used to be fetched from Google Fonts at every
  launch; it now ships with SideKick, which no longer contacts Google's font servers.
- Start the next message at once in a long chat. Two minutes after a reply, a chat close to its
  context limit is summarized in the background, so the next message no longer waits for the
  summary first. It uses the model only while no other reply needs it.
- Delete a file without reading it first. The agent had to read every file in full before deleting
  it; a file that changed after the agent read it is still refused.
- List matching files when a read uses a pattern inside a folder: `*.ts` in `src` used to find
  nothing.

## 0.23.0 — 2026-10-27

- Keep files intact when the agent edits them. A binary file is no longer filled with replacement
  characters, an edit that fails puts the file back exactly as it was, and a UTF-8 byte-order mark,
  old Mac line endings and UTF-16 text survive edits. A file spelled with different letter case or
  through `..` counts as the same file, and renaming a file by case alone works.
- Get long command output in seconds. A command printing a hundred thousand lines took minutes or
  never returned; it now finishes in seconds, keeps to its time limit, and says when the start of its
  output was cut and where the full log is. On Windows, `2>&1` no longer turns success into failure,
  `Write-Error` no longer prints SideKick's own wrapper, and accented text and emoji come through.
- Let a follow-up edit files the agent already read or wrote in the same chat, without reading them
  again; a file that changed since is still refused, and rewinding the chat forgets what it read.
- Keep connectors working. A local MCP server that logs a lot no longer hangs, stopping a reply stops
  the server's work too, the call time limit applies, long tool lists are read in full, a server
  that quit is started again, and a tool that reports an error counts as failed.
- Read web pages in any character set, see the start of large JSON responses, and stop fetches that
  are too slow or too large instead of hanging.
- Keep a reply going through more provider trouble. Tool calls streamed in unusual shapes are
  rebuilt correctly instead of stopping the reply, an Anthropic overload is waited out, partial text
  is not shown twice after a retry, an exhausted quota fails at once with a clear message, and an
  empty final reply is asked again once.
- Rewind, retry and edit stop and say why when your files could not be restored, instead of deleting
  messages anyway. Files you attach and project start-hook results stay in the next reply's history.
- Schedules: a run that could not start is recorded with the reason, and an hourly schedule no
  longer skips a run when daylight saving time ends.
- Harden security boundaries: a saved API key is only sent to the address it was saved with, a
  project folder must be one you picked, and more encodings of a stored secret are redacted.

## 0.22.3 — 2026-10-27

- Keep a reply going when the model server is busy or limiting requests. A single "too many
  requests" from a free tier or a LiteLLM limit, or a local server still loading a model, ended the
  reply at once. SideKick now waits and asks again for about a minute and a quarter, and the reply
  says it is waiting. A gateway with no model behind it still fails at once, so you know to start
  the server.
- Keep a reply going when one step reads more than a small context window holds. Reading several
  files at once on a small local model ended the reply with "Compaction did not reduce context".
  Results too large for the room left now keep their opening and end, and the agent is told what
  was cut so it can read that part again.

## 0.22.2 — 2026-10-27

- See PowerShell results that come back as objects. Commands such as `Select-Object`,
  `ConvertFrom-Json` or a table of results printed nothing on Windows, so the agent saw an empty
  result and guessed; they now print as in a terminal, and exit codes are kept.
- Run the real curl on Windows. `curl` and `wget` in Windows PowerShell were Invoke-WebRequest,
  which rejected curl's arguments or stopped at a security prompt; the agent's commands now get
  curl.exe, and Invoke-WebRequest no longer asks.
- Stop waiting on things that already happened. A command already at a prompt, or a server that
  had already printed it was ready, left the agent waiting up to ten minutes; a wait sent right
  after starting a command could not find it. A server started in the background is no longer
  stopped by a short timeout meant for its startup.
- Tell the agent how to recover after a failed step. The hint SideKick attaches to a failed tool
  call, such as the corrected form of a malformed edit, never reached the model; it does now, and
  a refused web search says plainly that the search engines refused, not the model provider.
- Point the agent to the shell or the browser when it asks for a server on this computer, instead
  of a message that named the wrong tool and told it to stop.

## 0.22.1 — 2026-10-27

- Keep a background command running while a program it started is still working. A command that
  launched a program with `Start-Process` or `nohup` was reported finished at once with exit code
  0, so the agent took a long job that was still running for one that had failed, and Stop could
  not reach it. The command now runs until the program ends, Stop and the time limit end both,
  and the agent is told the program's later output is not shown.
- Stop searching when the search engines refuse. A search that DuckDuckGo, Brave and Bing all
  refused looked like a search with no results, and an agent took their limit for its own model
  server's and searched dozens of times in a row. It is now a failed search that names the engines,
  and an engine that says "too many requests" is left alone for a few minutes.

## 0.22.0 — 2026-10-26

- Choose how much the agent asks from the shield beside the model: **Full access**, the default,
  **Ask first**, or **Always ask**. It is one setting for every chat and every kind of action,
  credentials included, and Settings shows the same one.
- Keep credentials as in a password manager: a name, a website, a username, a password or key, and
  a description. The agent picks the one a task needs and uses it without ever seeing the value.
  Using one follows your permission mode, so Full access no longer asks before every command. A
  credential with a website is only sent or filled in there, and shows that site's icon. The list
  puts recently used ones first and copies a username or opens the site from each row. Saved
  credentials keep working; their old per-credential settings are gone.
- Let the agent fill a website's own dropdowns, typeaheads and date pickers, such as a flight or
  hotel search, and wait for a page to finish loading before it acts.
- Browse real sites more reliably: the agent's scripts run on pages with strict security, such as
  GitHub and Google, a page stuck on a dialog no longer stalls a reply, and clicks land on a page
  that is still scrolling.
- Stay on your question in a long reply. When a reply ran long enough to summarize its own context,
  the agent could lose the request it was answering and answer an earlier question instead, as if
  you had just asked it. The current request now always stays word for word, and the agent knows
  SideKick's own notes and summaries are not you speaking.

## 0.21.0 — 2026-10-25

- Watch artifacts build while the model writes them. The layout shows first and each part fills
  in as its code arrives, then a builder checks how it rendered and fixes it in place, with no
  failed attempts or "Building" cards in the reply. Ask for a change, such as "switch it to the
  evening sky", and the agent edits the artifact in place instead of writing it again; follow-ups
  are much faster. Charts no longer flash while they stream, artifacts are styled without a
  network, and none gets a sideways scrollbar over its last line.
- Use the Browser panel like a browser: tabs, back and forward, find in page, print, zoom, device
  sizes and screenshots from its menu, and bookmarks and history imported from your other browsers.
  Mark up a page for the agent: click to leave a comment, typed or spoken, change its styles live
  from a style editor, then send every mark at once. A site's human check is cleared in the panel.
- Arrange the side panel your way. Its apps open in tabs, a new tab offers them all, tabs split
  into sections, and a tab dragged out of the window gets a window of its own. The panel keeps a
  narrow column until the browser shows a page.
- Open terminals of your own in the Terminal panel, laid out like VS Code's, with your shells and
  the agent's commands listed beside them.
- Rewind a chat with its files from the message itself: rewinding asks whether to take back the
  chat only or the files too, and Undo and **Rewind chat and files** show as soon as a reply ends.
  This replaces the Recovery tab.
- Work without a project. A chat with no project, or detached from one, now has a folder of its
  own, so the agent can make files, run commands and download there, and your terminal opens in
  it; the Files panel shows it as **Chat files**. Attach files from anywhere on your computer to
  such a chat: it keeps a copy, and deleting the chat deletes its folder.
- Let the agent manage your schedules: list, create, change, pause and delete them from a chat,
  with your approval for every change.
- A new chat or tab you leave without using goes away instead of waiting in the sidebar.
- Size reply tables to their content, and resize their columns by dragging.
- See one quiet design across the app: menus, dialogs, Settings, the chat and the side panel
  follow the same type, spacing and colors, with color kept for what needs attention.
- Pair a phone every time: the certificate SideKick makes for the phone page now always works.

## 0.20.0 — 2026-10-24

- Dictate on your phone as on the computer: words appear in the message box as you speak. The
  phone page now opens over HTTPS with a certificate SideKick makes for your computer, so the
  phone asks once whether to trust it; phones paired before pair again. The microphone now only
  dictates, on the phone and the computer: tap or click to start, again to stop, and sending
  stops it. Replies are read aloud only when you tap **Read aloud**, and the **Talk back and
  forth** setting is gone. On the computer the microphone now sits beside Send.
- Do more from your phone. Tap a sent message for Copy, Read aloud, Edit and Retry; copied replies
  keep their headings, lists and tables. Start a chat in a project, or in a new worktree of it,
  and pin, rename, move, find in, archive or delete a chat from its menu. The page is laid out
  like the ChatGPT app, with floating top buttons and a one-line message box whose **+** holds the
  camera, photos, files, Research, Plan and the model.
- Edit a queued message in the message box, as you edit a sent one, on the computer and the
  phone. The bar's cancel button is now a small red cross.
- Pick the model and how hard it thinks from one chip. It opens a card with the level and a slider
  holding only the levels that model takes, which SideKick reads from the model's server when it
  loads the models: LM Studio, Ollama, Anthropic, OpenRouter, LiteLLM and llama.cpp each say which
  levels a model has. A model with no choice to make, or whose server says nothing, has no control
  and uses its own default; mark it as reasoning in its settings to choose a level. **Let the
  model decide** is gone.
- Size everything with one setting. **Settings → Appearance → Text size** and Ctrl + / Ctrl − /
  Ctrl 0 now step through the same sizes, 80% to 150%, and scale the whole window, so text and
  interface keep their proportions; your earlier zoom and text size become the nearest step.
- See each browser screenshot the agent takes as a thumbnail in its step, on the computer and the
  phone.
- Read replies in the app's own style: tables, quotes, checklists, code and headings now use its
  rounded cards and quiet colors instead of plain document styling.
- Update Electron to 43.8.3, with Node.js 24.22.0, for its fix for compromised eMudhra
  certificates, and update undici, Zod, body-parser, fast-uri and ip-address for their security
  fixes.

## 0.19.0 — 2026-10-23

- Use SideKick from your phone over your Wi-Fi. Click the phone icon at the bottom of the sidebar,
  turn on **Phone access** and scan the QR code. Once you allow the phone on the computer, it shows
  your chats as the computer does, laid out for a phone: replies as they stream, tools and their
  output, changes, images, cards and the agent's other chats. From the phone you can send messages
  in any mode and on any model, queue and steer them in the same queue the computer shows, attach
  photos (or take one), text files and dictate, have replies read aloud in the computer's voice,
  stop the agent and answer its cards. The phone connects to the computer directly, with no
  service and no app to install; each code works once, every phone needs your approval, and the
  connection is encrypted, so others on the network cannot join or read it. See
  [Use SideKick from your phone](docs/user-guide/PHONE.md).

## 0.18.2 — 2026-10-22

- Show the agent what a long tool result holds instead of leaving it to read the rest in pieces.
  A website tool's long JSON result arrives as an outline that keeps every field, such as an
  editor's token, with as many of each list's first items as fit. Other long results keep the
  start and end of a line too long to show whole, such as JSON on one line, which before showed
  nothing of it.
- Let the agent find text in a long result it was shown part of, in one step: `tool_output` now
  takes `find`, and returns each match with where it is and the text around it.

## 0.18.1 — 2026-10-22

- Give each new chat worktree its own branch, named after its folder, such as
  `sidekick/fix-cards-3f9a1c`, instead of a copy marked "detached from main". The agent is told it
  works in a worktree and on which branch, and may rename, create and switch branches there.
  Removing a worktree deletes its branch too when the base already has everything on it.
- Ask before more kinds of commands in **Ask for sensitive actions**: a command runs without asking
  only when nothing in it can write a file, change a branch or run another program. Search patterns
  in quotes no longer make a read-only command ask.

## 0.18.0 — 2026-10-22

- Let the agent use the tools a website offers through WebMCP, instead of clicking through the
  page. When a page offers tools, the browser panel's toolbar shows how many and lists them with
  the site's own descriptions. A call acts on the site as you, so it asks like a click would in
  your permission mode; a tool the site marks as consequential always asks. A call meant for
  another site, or for a page that changed since the agent looked, is refused.
- Attach images of any size up to 100 MB, including AVIF and BMP, instead of being told to keep
  them under 8 MB. The chat keeps the original, and each model gets a copy it accepts; the image's
  tooltip says when the model gets a smaller one. Photos are turned upright and their location
  data is left out of the copy sent. Claude and OpenRouter models now receive up to four images
  per message.
- Keep each chat's model: choosing one in a chat no longer changes the others. A new chat starts
  on the model chosen last, and a chat whose model was removed asks you to choose another instead
  of switching on its own.
- Dictate with Parakeet Ultra by Moondream, which makes fewer mistakes in English and Spanish and
  writes numbers as digits more often. It downloads in the background, and dictation keeps using
  the previous model until it is ready.
- Keep the terminal's newest line off the bottom edge of the window, and use the panel's full
  width instead of wrapping output in a narrow band.
- Show **Approved** or **Denied** on a tool's row once you answer its permission card, instead of
  **Approval needed**.
- Hide stored credentials in more escaped forms of tool output.

## 0.17.1 — 2026-10-21

- Keep each chat's summary again, so a long chat no longer compacts at the start of every run.
  Since 0.16.3 an installed copy could not save a summary, so each run summarized the whole chat
  again; a schedule could not save whether it continues its last chat either.

## 0.17.0 — 2026-10-21

- Store API keys and sign-ins in **Settings → Credentials** and let the agent use them by name
  without ever seeing them. A value is typed once, sealed with the system's protected storage, and
  can only be replaced, never read back, by you, the agent or the model provider. Wherever a stored
  value turns up in output, including encoded and split forms, the agent sees `[secret: name]`
  instead.
- Let the agent call an API with a stored key on the hosts you list, over HTTPS. SideKick adds the
  key where you said it goes, and tokens the API returns are hidden the same way.
- Let a command receive a stored key in an environment variable, only for the programs you allow
  and with your approval each time by default. Shells and interpreters can never receive one.
- Let the agent sign in on a website with a stored sign-in, only on the exact sites you list; the
  password is typed into the password field and never shown.
- Choose for each credential when SideKick asks, in which projects it may be used, and whether
  scheduled runs and chats started by other chats may use it. A use outside its scope is refused,
  and every use is recorded without the value.
- Say "the page changed" when a page navigates in the middle of a browser step, instead of passing
  on the browser's own error.
- Submit each release to the Microsoft Store in a form it accepts.

## 0.16.3 — 2026-10-20

- Scroll up to read while a reply streams; the chat no longer pulls you back down. Scrolling back to
  the end, or **Jump to latest**, follows the reply again.
- Stop compacting a long chat at the start of every run. After a run summarized its own work, the
  next run sent the turns the summary had replaced as well. Compaction now also fires at the share
  of the window Settings names, because SideKick's own token count is checked against the model
  server's from one run to the next.
- Keep a finished summary when you stop the run right after it, say why a summary fell back to the
  basic one, and try once more when the model server drops the connection before any tool ran.
- Let the agent read command output as plain text, with a note when SideKick shortened it and where
  the rest starts. A reply that repeats the same tool call is stopped as it streams, not after
  minutes of identical calls.
- Tell the agent why a tool was refused, such as a path outside the project, and what to use
  instead. Common argument names and tool names from other agents are understood, and Unix commands
  in PowerShell get the PowerShell equivalent.
- Say why a reply failed instead of "internal", and retry what can be retried.
- Let a manager read all its workers' reports at once, even when they finish moments apart.
- Create a worker chat's worktree beside its repository, as `<repo>.worktrees/<short name>`, so
  paths stay short. Existing worktrees stay where they are.
- Keep a provider you just added: the window could save an older copy of Settings over it while
  starting. A chat whose provider is gone stops with a clear message instead of trying a local
  server.
- Update a networking dependency for two security fixes.
- Update the Microsoft Store version with each release.

## 0.16.2 — 2026-10-20

- Finish an update on Windows without stalling near the end. The installer sat at 80–90% while
  it told every open window that PATH had changed, although an update leaves PATH as it was; it now
  does that only when PATH really changes. Installers downloaded for earlier updates, kept until
  now, are deleted when SideKick starts.
- Give a manager its worker's whole reply up to 50,000 characters, instead of the first 2,000. A
  longer reply keeps its start and end, and the manager can read the rest with `tool_output`.
- Keep typing in the browser's address bar, the terminal or any other field when a reply finishes
  or a new chat opens; the message box no longer takes the keyboard from a field you are using.

## 0.16.1 — 2026-10-19

- Summarize a long chat when it reaches the share of the model's context that Settings says, not
  much earlier. A model with a large maximum output was summarized at under half its window, and
  raising the setting barely moved that point. Each reply's limit now shrinks to the room left
  instead, so the chat keeps its window.
- Keep more of the recent work word for word after summarizing, and give the summary room to
  finish, so the agent no longer re-reads what it had just seen.
- See where summarizing really happens on the context card: its marker and label match, and it
  says when room is kept free for the reply.

## 0.16.0 — 2026-10-19

- Browse each provider's models in Settings → Providers. **Connect** loads what the provider offers,
  with each model's context window, maximum output and price, and icons for tools, vision,
  reasoning, PDF and audio input. Models in chat come first; search and the Tools, Vision and
  Reasoning filters narrow a long catalog, and a refresh keeps your choices, marking models the
  provider stopped listing and ones that are new. Anthropic, OpenRouter, Ollama, LM Studio and
  Groq-style servers now report their real limits instead of "Context unknown".
- See **Compacting context** while a long chat is condensed, instead of a reply that looks stuck
  for a minute. Sending a message in a very long chat no longer freezes the window for most of a
  second.
- Copy code and command blocks, diffs, tool output, pasted text and terminal output again; their
  copy buttons did nothing.
- Watch a scheduled run's work live in its chat, and let a schedule continue the last run's chat
  so each run builds on what the one before it said and did.
- Keep the browser agent's screenshots of a page it just put aside current, and the text it types
  into fields whole.

## 0.15.0 — 2026-10-18

- Meet the new SideKick: a robot sidekick with a red cape, a domino mask and a badge with a prompt
  chevron. On an empty chat it leans out from behind the side panel, follows your pointer, and
  winks when clicked. Its cape moves like cloth: it hangs under gravity, streams back when a gust
  blows past, with streaks showing the wind, and gives way where your pointer brushes through it.
- See a calmer look: neutral grey surfaces with soft accents. Blue is the default, and Settings
  offers Lime, Sage, Mono, Teal, Violet, Rose, Amber and Emerald. Status colours never look like the
  accent, even as small dots.
- Choose how much each model reasons, from the levels its provider actually supports: on and off
  for Ollama, effort levels for Anthropic, OpenRouter, LiteLLM, LM Studio and other OpenAI-compatible
  servers, and Model default to leave it to the server. Each model remembers its own level.
- See LM Studio, llama.cpp, LiteLLM and the other providers with their own logos, drawn as one set.
- Let the agent's edits land when it retypes indentation differently, and show it exactly what
  differs when an edit does not match.
- Answer approval questions in SideKick's own dialog, in your theme and accent. When SideKick is in
  the background, a notice in SideKick's look and a flashing taskbar entry say what is asked, and
  the agent waits for your answer instead of timing out.
- Keep web fetch off devices on your network and off this computer unless you allowed them, as the
  browser does, including through redirects and names that point there.
- Size the side panel by dragging its edge, with snaps and a preview of where it will land, and
  fold it from a button. The panel can grow until the chat is a phone's width.
- See live progress at the foot of a working reply, a reply's timer from your message to its end,
  and a worker chat's brief once under a one-line header.
- Say which model server dropped or could not be reached, and recover when a reply hits the output
  limit instead of ending empty. A model's configured maximum output is honoured.
- Edit a message in the message box, with the rest of the chat stepping back, and see smoother
  motion when sending, rewinding, opening sections and changing theme.
- Read replies aloud with Kokoro, a smoother voice that skips sources and symbols.
- Start a worktree as a copy of its base, with a branch only when one is needed; worktree chats stay
  in their project, and older worktrees are set aside instead of managed.
- Let the agent work 500 rounds before it pauses to check in, and ask it to look at pages it
  changed before it finishes.
- Draw dropdowns, menus and confirmations in SideKick's style, and fit an SVG file to the browser
  like an image viewer.

## 0.14.0 — 2026-10-16

- Let a chat start other chats that work for it. Each worker chat gets its own worktree of the
  project, works on its own, can message the chat that started it, and reports back when it is
  done. Workers are listed under their chat in the sidebar with their state, and the chat that
  started them shows them in its task list and a Chats tab. A chat asks before starting others
  unless it has full access, and never gets more access than you gave it. Group chats are now
  such a family: an existing group opens as a chat with its project agents as workers. See
  [Chats that work together](docs/user-guide/CHATS_THAT_WORK_TOGETHER.md).
- Run a saved prompt on a schedule: hourly, daily, on weekdays, or weekly, in a project you choose,
  with the access you allow it. A schedule's runs are grouped in the sidebar.
- Keep SideKick running from the tray when its window closes, so agents and schedules go on
  working. The tray menu opens SideKick or a new chat, lists chats waiting on you, and quits.
- Choose whether a new project chat works in the project folder or in a worktree of its own, and
  manage worktrees: see their branch and changes, sync them with their base, and remove them
  safely. SideKick refuses to start a second writing agent in a folder another is working in, and
  offers a worktree instead. Chats beyond four at once wait in a queue.
- See the branch's GitHub pull request under the message box: draft, ready, in a merge queue or
  merged, with its checks. Click it to open the pull request.
- List chats by folder or by recent activity, and filter them to the ones that need you, are
  working, or have an unread reply. The filter button counts chats waiting on you.
- Configure SideKick from a terminal or another agent with the `sidekick` command: read and change
  settings, add MCP servers, store a provider key from standard input, and check setup with
  `sidekick doctor`. SideKick's own agent can help configure it too, asking before every change and
  never seeing your keys. See [Command line](docs/user-guide/COMMAND_LINE.md).
- Answer the agent's questions from a compact card that folds to one line once answered.
- Turn model thinking on and off with one brain button that keeps its place.
- Find every setting in consistent sections, with icons and aligned controls, and see when
  changes are unsaved.
- Read the Terminal tab more easily: one row per command, and one header with the command and its
  actions.
- See new and changed files in the Files panel without refreshing, and find **Show in File
  Explorer** right after **Open in VS Code**.

## 0.13.0 — 2026-10-15

- Run the agent's Windows commands without `powershell -EncodedCommand`, a pattern antivirus
  software associates with malware. Commands with quotes, pipelines, and non-English text run as
  before.
- Tell the agent why a command failed when it wrapped PowerShell in another `powershell -Command`,
  which breaks its quotes and `$_`, instead of letting it retry until the loop guard stops the reply.
- Turn off web search in **Settings → General → Web search**, and automatic update checks in
  **Settings → General → Updates**. **Check now** still works.
- Show a short privacy summary when SideKick is first installed on Windows.
- Publish a [code signing policy](docs/development/CODE_SIGNING.md) and prepare Windows releases
  for free signing through SignPath Foundation, and a Microsoft Store package that installs without
  SmartScreen warnings. Both start once their accounts are set up; this release is still unsigned.

## 0.12.0 — 2026-10-09

- Open devices and gateways on your local network in the browser. A plain HTTP address such as
  `http://10.0.0.5:8080` opens after you allow it once in a dialog. Public sites over plain HTTP
  stay blocked, and a page cannot reach any other local address on its own. Allowed addresses are
  listed in **Settings › Agent › Local network**, where you can remove them.
- Paste as much text as the model can read. A message's pasted text may fill about half the
  selected model's context window, instead of a fixed 100,000 characters, and the message says
  how much fits when a paste is too long.
- Copy or read aloud a message you sent while the agent worked.

## 0.11.0 — 2026-10-07

- Watch the agent's commands run. Commands run in a real terminal: a running command shows its
  last lines in the chat with **Stop**, **Background** and **Open in Terminal**, and a box to
  answer when it asks a question. The side panel's **Terminal** tab lists every command of the
  conversation in a terminal you can type into.
- Wait for what matters, not a guessed number of seconds. The agent's wait ends as soon as a
  command ends, stops at a prompt, or prints a matching line, or when you send a message. The
  agent hears when a background command ends, and a command still running at its time limit goes
  on in the background instead of being killed.
- Continue a reply that failed mid-run, as you would an interrupted one. **Retry** now asks first,
  since it discards the reply's work and file changes, and errors show outside the folded work.
- Read whole web pages. A page reads as Markdown with its details, structure, and the facts around
  the main article, and a long page keeps the parts that match what the agent was looking for.
- See the image the agent viewed under its step, and questions the agent is waiting on without
  expanding its work.
- Read Markdown files in the file viewer as clean documents, and files as their own text.
- Add as many models to a provider as you like. The **Add model** field disappeared after the
  first one.
- Land on the latest message with the jump-to-bottom button in a long chat, instead of a chunk
  above it.
- Follow thinking as it streams, size emoji in thinking like letters, style code blocks in
  thinking, and keep the chat as wide as the message box.
- Set up project hooks in one card. A new hook is added switched off.
- Name a queued write by its file and say it is not written yet. The agent can read a binary
  file's details, so it can delete or replace it with its editing tools.
- Keep following a running reply when a double-clicked Retry is refused, and leave an image that
  does not decode out of a conversation's replay.
- Update the MCP SDK, KaTeX, proxy-addr, and source-map-js for their published advisories.

## 0.10.0 — 2026-10-02

- Name files with **@**. Typing `@` in the message box lists the project's files; choosing one
  attaches it. Attached files, up to four per message, are read before the agent starts, so its
  first step already has them.
- Save prompts as **/** commands. Markdown files in `.sidekick/prompts`, in a project or your home
  folder, appear in the `/` menu; Claude Code's `.claude/commands` folders are read too.
- **Rewind to here** goes back to before one of your messages without asking again, and puts that
  message back in the box to change or send, with or without undoing the file changes since.
- Edit files reliably with local models. Each model gets the editing tool its own harnesses use,
  edits tolerate line-ending, whitespace, and punctuation differences only when the match is
  unique, and long files are read in whole lines the model can continue from.
- See the work as it happens on one line. A running reply shows the step it is on, replaced by the
  next as it goes; the full list is one click away.
- Review a reply's file changes in a card with **Undo** and **View changes**. A long list shows four
  files until you ask for the rest.
- Keep the end of a reply for its answer. Whether changes were checked is one status in the
  reply's footer, with the details on demand, and pages and documents with no test or build no
  longer ask for one. An answer written while checking stays the answer.
- Show file contents as code, with line numbers, highlighting, and no wrapping.
- Keep the message box's buttons inside it in a narrow window: the model's name shortens, then
  hides behind its icon.
- Keep the chat readable in a smaller window: with the side panel open, the sidebar folds to its
  icons and the panel narrows before the chat does.
- Browse at 100% in a side panel that widens much further, and choose a phone, tablet, laptop, or
  desktop size from the browser's device button, as in Chrome's device toolbar; the agent can
  choose them too. A size wider than the panel is scaled to fit its width and fills its height, the agent's screenshots show all
  of it, and a size the agent set returns to responsive when its reply ends.
- Mark waiting conversations with a small, sharp dot on the Windows taskbar icon.
- Quit SideKick when its window is closed on Windows and Linux. A browser page kept out of sight
  for the agent could keep it running with no window, and clicking its icon then opened nothing.
  Clicking the icon of a running SideKick now always brings its window back.
- Show prices as prices, a finished sub-agent as done, and a sub-agent's report when its budget
  runs out. `ask_user` offers up to four choices.
- Update undici, hono, and brace-expansion for their published advisories.

## 0.9.0 — 2026-09-30

- Follow a sub-agent live. A delegated task shows as one row in the reply, never folded away: what
  the sub-agent is doing now, how many tools it has used, for how long, and a warning when it has
  gone quiet. Once done, the row leads with the start of its report. Open the row to see the task it
  was given and everything it did, drawn like any reply; **Back** or **Esc** returns to the chat.
- Stop a sub-agent from its row, and stop them all by stopping the reply. A sub-agent's questions and
  approvals now appear under its row instead of waiting where no one could see them, which could
  leave a chat stuck for hours.
- Keep sub-agents short. A sub-agent gets 25 rounds of tool calls, is told to stop once it has what
  the task asks for, and reports what it found when its budget runs out. The agent is asked to
  delegate a task as the user asked it, without adding requirements. The agent now receives the
  sub-agent's report, not every progress note written on the way.
- Run tasks delegated together side by side. Each is approved in turn, then they start together, up
  to **Sub-agents at once** in the provider's settings (one by default); the rest show as queued.
- Refine artifacts out of sight. In a chat, a builder reviews how an artifact rendered and fixes what
  is wrong with it, up to three times, behind one **Building** row. The chat then shows only the
  finished artifact, and the conversation keeps only its final code.
- Keep a working reply from looking finished. A reply that ends in text shows a live "Working for…"
  line while the model writes its next step, and the token and time footer waits for the end.
- Keep each chat's context figure when switching between chats, and show a sub-agent's own context
  while its view is open.
- Reorganize the sidebar. Groups, Projects, and Chats fold away with an arrow, showing a count while
  closed, and each heading offers its own create action. The header's **⋯** menu holds a new chat,
  the command palette, collapsing every project, and clearing all chats.
- Give the Files panel's project folder the same **⋯** menu as the folders inside it.
- Draw a search field's focus ring around the rounded field, not as a square inside it.
- Show a reply's duration once when a sub-agent or artifact splits its work into several groups.
- Update Electron to 43.7.7, with Node.js 24.21.0, for four Electron security fixes to sandboxing,
  protocol handlers, and preload caching, and update undici, fast-uri, and ip-address for their
  published advisories.

## 0.8.0 — 2026-09-27

- Talk with SideKick. **Ctrl+Space** (**⌥Space** on macOS) or the new microphone turns voice on:
  what you say appears in the message box as you speak, **Enter** sends, the reply's answer is
  read aloud, and SideKick listens again. You decide when a message is done, so nothing cuts you
  off mid-thought. **Esc** skips a reading; the shortcut turns voice off.
- Read any message aloud, yours or SideKick's, from the speaker beside **Copy**. Replies are read
  from their answer only, never the work before it or reasoning written inline.
- Voice runs entirely on this device. Dictation uses NVIDIA Parakeet TDT 0.6B v3 and detects
  English, Spanish, and 23 other European languages; read-aloud uses Supertone Supertonic 3, with
  ten voices and 31 languages. The models (about 820 MB) download quietly in the background after
  startup, pinned to exact hashes, and resume if interrupted.
- Choose the microphone, speaker, voice, and read-aloud language in **Settings → General → Voice**,
  with a microphone level test and a spoken sample. Defaults follow the system and detect the
  language. SideKick warns when the chosen microphone sends only silence.
- Keep a reply's answer last when SideKick checks its work after answering. The checks and their
  one-line result fold into the verification line under the answer, instead of pushing the answer
  out of sight behind an "all good". SideKick is also asked to verify before it answers.
- Show a long answer from its start when it finishes, or when opened from its notification.
- Land browser clicks on their target. With the browser panel shown inside the app, every click was
  about 10% off, so small buttons were missed.
- Show the agent's cursor over the live browser page again.
- Attach long pastes (2,000 characters or 30 lines) to the message as a card instead of filling
  the composer. **Ctrl+Shift+V** pastes inline.
- Show the installed version at the foot of Settings.
- Steer a reply while it is being written. A steered message now joins the running reply before its
  next step instead of stopping it and starting over, so tool calls in progress are not cut off.
- Answer an approval with **Allow once**, **Allow for this chat**, **Deny**, or **Deny and stop**. A
  chat-wide grant covers only the exact command, files, or arguments it named, for this
  conversation, until SideKick restarts.
- **Continue** a reply that was interrupted when SideKick closed. It picks up from the work already
  done and checks any step whose outcome is unknown before repeating it.
- See which conversations are waiting on you. An approval or question marks the conversation in the
  sidebar, counts on the taskbar or dock icon, and sends a notification when SideKick is not in
  front. A failed reply is announced the same way.
- Ask before quitting while conversations are still working.
- Keep an unsent message, and its attachments, with its conversation when switching chats or
  restarting.
- Bring back earlier messages with **↑** in the message box, and return to the draft with **↓**.
- Comment on changed lines in a reply's file changes. Each comment is attached to the next message
  with its file, lines, and the quoted change, for the agent to act on.
- Open the command palette with **Ctrl+K** (**⌘K**) to jump to conversations, projects, and
  actions. **Ctrl+1…9** and **Ctrl+Shift+[ / ]** move between conversations. The message box's
  commands now open by typing **/**.
- Commit `AGENTS.md` as the shared instructions for contributors, human or AI.

## 0.7.8 — 2026-09-24

- Keep typing fast in long conversations. Each keystroke used to re-render every message, rebuild
  the syntax highlighter, and ask the main process to re-read the conversation's latest run, up to
  10,000 events per key. A key now reaches the screen as quickly as in a new chat, and links in
  earlier replies no longer flicker while typing.
- Mount a long run's latest 30 steps and load earlier ones on request, and refresh a very long live
  run less often, so the app stays responsive the longer the agent works.
- Let the model iterate on an artifact from its real code. Replayed history restores the current
  version of each artifact whole and marks it as current, instead of a cut preview that broke the
  next edit, and superseded versions point to it.
- Offer `create_artifact` in every run that allows artifacts, so a follow-up turn can change an
  artifact without reloading its skill and the tool list stays stable for the provider's cache.
- Show one version of each artifact per reply, and a failed artifact as a single line with its error
  instead of its full code.
- Keep a goal when its first message is retried, and drop an unfinished goal when the conversation is
  rewound past it.
- Announce a goal's completion once, so a retry or rewind no longer brings back an old
  "Goal complete" under an unrelated reply.
- Capture whole artifacts during inspection and report when one is taller than the chat's frame.

## 0.7.7 — 2026-09-23

- Let the model see the artifact it made. `create_artifact` now renders the artifact the way the
  chat shows it, in an offscreen window that is never shown, and reports whether it rendered, any
  runtime errors, and, for models that accept images, a screenshot taken after its data loads. A
  broken or unfinished render is a failed call, and the model's own code is no longer echoed back.
- Start a goal from the composer instead of a dialog. **Ongoing goal** arms the next message, which
  becomes the objective; a dismissible row says so. A running goal shows pause or resume and drop.
- Report a finished goal in the conversation as one quiet line with its verification folded
  beneath, and clear it from the composer, since the next message is not part of it.
- Close a goal cleanly. Changed project files are verified before completion is accepted rather than
  after it, tool calls after completion are refused without running, and a repeated completion is
  answered as already done instead of as an internal error.
- Require goal verification to describe only what was observed in the run, and say plainly what
  could not be checked.
- Read JSON, plain-text, CSV, and Markdown responses with `web_fetch` as the data itself, and report
  a page that cannot be read as a failed call rather than a success.
- Keep the prompt-sharpen button beside the text instead of over a mode banner, and show its result
  in the toolbar so the prompt keeps its full width.

## 0.7.6 — 2026-09-22

- Match the embedded browser to the application's own zoom instead of Chromium's per-origin scale,
  and re-apply it on every navigation so a followed link cannot reset it.
- Allow forking any earlier message while a run is active; only the message the run is currently
  writing stays locked.
- Recover from provider limits instead of failing the turn: learn a provider's image budget when it
  refuses even one image and retry without them, and adopt a provider's reported context window over
  a stale local setting that was triggering compaction a single token early.
- Show dot-prefixed files and folders in the file tree and to the agent, skipping only genuinely
  uninteresting paths, so projects no longer appear empty.
- Open the conversation that raised a completion notification when that notification is clicked.
- Put the renderer on its design tokens: type scale, spacing, focus rings, visible full-height
  scrollbars, and accent palettes that meet the contrast bar in both themes.
- Size markdown headings in messages from the application's scale rather than inheriting browser
  defaults, and reserve font weight for hierarchy instead of every sidebar row.
- Open a file the agent references in the workspace panel, with markdown rendered, code highlighted
  with line numbers, and images shown.
- Show a link with its own site's icon and domain. Icons are fetched only from the linked site
  itself, never a third-party favicon service, and never for local or private hosts.
- Answer an agent's question by choosing rather than by toggling and confirming. Several questions
  ride in one card and advance as each is answered, a written answer is sent from the field it is
  typed in, and the resolved card lists what was answered.
- Update vitest to 4.1.11, which closes two moderate advisories in vitest and @vitest/mocker.

## 0.7.5 — 2026-09-17

- Keep long visual and research runs responsive by batching renderer projections, compacting legacy
  browser receipts, omitting historical inline image payloads, and enforcing one global two-image
  provider budget across uploads, search results, and browser captures.
- Pass the top web-image result to vision-capable models without embedding base64 data in tool text,
  and prevent LiteLLM requests from exceeding common per-prompt image limits.
- Replace premature mutation-churn stops with progressive repeated-call and state-revisit guidance,
  while preserving hard limits for genuine repeated failures and failed turns.
- Select model-compatible edit, write, delete, search/replace, or patch contracts and improve stale
  read, no-op mutation, malformed tool-call, transport, and provider error recovery.
- Add multi-turn comprehensive and SVG agent evals covering scoped file reads, localized edits, new
  files, deletion, commands, web/image search, browser inspection, visual feedback, and cleanup.
- Simplify provider settings to one responsive **Test connection** action, remove synthetic
  capability probes from the UI, and fix the narrow-panel CSS collision that compressed controls.
- Refresh the public application screenshots and expand architecture, search, tools, testing, and
  prompt/context documentation for the current runtime behavior.

## 0.7.1 — 2026-09-07

- Download stable updates in the background from the canonical GitHub release and verify their
  SHA-256 checksums before offering installation. Show progress, retry, and manual release fallback.
- Add **Restart and update** on Windows and Apple Silicon macOS, with confirmation and graceful
  session shutdown. Only the app restarts, never the computer. System security prompts remain.
- Keep the previous Mac app bundle for filesystem recovery; validate the new bundle identity,
  version and signature structure before replacement. Unwritable/translocated installs use the
  manual fallback. Linux downloads a verified AppImage for manual replacement.
- Restrict install requests to the app main frame and recover the current app if installer launch
  fails after shutdown. Never change Gatekeeper, quarantine or system-wide security settings.
- Existing 0.7.0 installations need one manual upgrade to obtain the updater. Real installed
  upgrade and macOS permission-prompt qualification remain separate from automated package tests.

## 0.7.0 — 2026-09-06

- Replace the screenshot-only browser panel with the actual embedded Chromium page shared by user
  and agent, preserving tab identity, cookies, form state, and PDF support.
- Add an address bar, back/forward/reload, tab creation/switching/closing, direct native input,
  and text-edit context menus. Users can open pages without first running an agent.
- Let the agent resume ordinary browsing automatically after manual interaction, without a
  persistent takeover button; invalidate old semantic targets after manual changes.
- Keep human takeover inside the visible Browser panel, hide the rendering host while embedded,
  and detach native pages when the panel is hidden or an application dialog is shown.
- Add cross-platform Electron checks for embedded page ownership, one visible application window,
  shared manual edits, handoff, and continued screenshot/PDF behavior.
- Preserve browser resource ownership across cancellation and late tab creation, and recheck
  context-menu authorization before actions execute.
- Verify PDF saved field values and appearances before publication, preserve source forms,
  and strengthen safe file publication and interrupted-run recovery.
- Add opt-in configured Office helper tools, bundled helper validation and safer process cleanup.
- Improve tool error feedback, queued argument stability, provider diagnostics and release tests.
- Explicitly request ad-hoc signing for community macOS builds; notarization remains unavailable.
- Keep new browser tabs open when compositor screenshots are temporarily unavailable.
- Respect Full access for external image reads, and improve exact patch format recovery.
- Use a compact two-row browser toolbar and clip embedded views safely during resize and zoom.

## 0.6.3 — 2026-09-04

- Route direct HTTPS PDF URLs through SideKick's accessible PDF viewer instead of Chromium's
  opaque, blank embedded plugin surface.
- Fetch remote PDFs through the browser tab's isolated network session, retain the original URL in
  agent-visible history, validate PDF signatures, bound downloads to 64 MiB, and remove temporary
  source files when the browser tab closes.
- Save filled copies of remote forms to the user's Downloads folder with safe collision-resistant
  names; local PDFs continue to save beside their source without overwriting it.
- Add an exact real-Electron USCIS G-28 regression that verifies four rendered pages, 101 semantic
  form controls, browser-native field entry, and a valid saved PDF copy.

## 0.6.2 — 2026-09-04

- Added bounded press-and-hold support for ordinary browser controls with guaranteed mouse release.
- Added durable same-session human takeover for CAPTCHA and anti-bot checkpoints, including exact
  session reservation, trusted-origin window chrome, popup containment, cancellation cleanup, and
  fresh post-takeover verification.
- Prevented automated click, hold, typing, selection, form filling, keyboard, hover, and evaluation
  paths from acting on a detected anti-bot challenge while recognizing completed provider widgets.
- Replaced Chromium's opaque local-PDF plugin surface with a token-scoped PDF.js viewer whose
  rendered pages, document text, and AcroForm controls are visible to the browser agent.
- Added verified browser-native PDF form filling and safe sibling-copy saving without overwriting
  the source document.
- Fixed packaged skill-helper discovery, injected a stable `SIDEKICK_SKILLS` command environment,
  and corrected the PDF, DOCX, PPTX, and XLSX helper examples to use the shipped executable files.

## 0.6.1 — 2026-09-03

SideKick 0.6.1 hardens and accelerates the native browser workflow introduced in 0.6.0.

- Added verified batched form filling for standard controls with redacted values, safe continuation
  across independent field failures, explicit partial-completion recovery, and page-change stops.
- Reduced repeated model input with compact routine browser observations, prioritized actionable
  controls, collapsed select-option inventories, bounded accessibility lines, and compact legacy
  browser history reconstruction.
- Strengthened semantic target uniqueness, role-aware targeting, select retention checks, text-focus
  ownership, screenshot-coordinate scaling, and stale-image rejection.
- Made recovery accounting progress-aware, kept internal tool-guard hints out of the chat timeline,
  reduced repetitive browser narration, and recorded canonical tool execution timing.
- Refreshed vulnerable transitive dependencies and restored a zero-finding production dependency
  audit.

## 0.6.0 — 2026-08-30

SideKick 0.6.0 is a broad agent-runtime and desktop-experience release focused on reliable long
runs, visual UI work, and a calmer interface.

- Rebuilt tool execution around a typed handler registry and canonical pipeline with safe parallel
  reads, ordered mutations, retained output handles, bounded loop recovery, and no execution from
  provider responses whose tool-call batch was truncated.
- Added durable prompt admission and steering, reconnectable run snapshots, ordered live-event
  merging, and history-positioned context-compaction records so text, thinking, and tools render in
  the same order in which the model produced them.
- Added a native isolated Chromium browser with accessible observation, screenshots, clicking,
  typing, selection, scrolling, hover, tabs, responsive viewport control, console/network review,
  verification, and a docked live Browser panel with a visible cursor.
- Redesigned tool, approval, command, diff, file-change, thinking, and verification presentation.
  Collapsed cards stay compact; expanded cards expose detail; approval cards settle immediately;
  and additions/deletions use readable semantic color.
- Added clipboard image paste, image lightboxes, file and folder context attachments, open-with
  actions, clickable file references, and a compact composer menu organized by attachment, project
  context, and agent behavior.
- Added per-message conversation forking, managed worktree lifecycle, pinned projects and chats,
  clearer recovery titles, automatic conversation titles, formatted token counts, and queued-message
  send/steer behavior.
- Replaced the settings dialog with a searchable full-window settings workspace, added reliable app
  zoom controls, and made Full access the default permission mode while preserving audited safety
  classification and stricter opt-in modes.
- Removed the redundant trajectory/tasks navigation surface, simplified user-facing browser status,
  and improved narrow viewport, image containment, scrolling, and responsive panel behavior.
- Expanded deterministic coverage for the agent protocol, browser tools, permission classification,
  event projection, streaming UI, attachments, worktrees, title generation, packaged runtime, and
  release contracts.

## 0.5.1 — 2026-07-24

- Keep the Linux package filename aligned with the exact public `linux-x64` artifact contract.

## 0.5.0 — 2026-07-24

- Keep generated artifacts visible as durable chat output instead of hiding them inside the
  collapsed work disclosure.
- Bound React and HTML artifact previews to a scrollable viewport and remove the iframe sizing
  feedback loop that could make a conversation grow indefinitely.
- Add a Linux x64 AppImage with a static runtime, canonical desktop/icon identity, packaged-content
  audit, extracted-image validation, real AppImage launch smoke, checksums, and provenance.
- Run the real-Electron journey and unpacked package smoke on Linux CI alongside macOS and Windows,
  and enable the stable GitHub release checker for packaged Linux builds.
- Restore or recreate the main window when an already-running macOS app is activated after its last
  window was closed.

## 0.4.2 — 2026-07-24

- Normalized text assets to LF across operating systems and made the vector-master hash insensitive
  to checkout line endings while keeping every binary icon derivative byte-exact.
- Promoted release-contract tests into ordinary macOS and Windows CI so a tag cannot be the first
  place cross-platform release invariants run.

## 0.4.1 — 2026-07-24

- Replaced every inherited Electron application icon with the canonical SideKick robot artwork
  across macOS, Windows, notifications, windows, the Dock, and repository branding.
- Consolidated branding on one vector icon master with deterministic checked-in ICNS, ICO, and
  runtime PNG derivatives, avoiding release-time icon-tool downloads while tests reject retired
  Electron artwork and asset drift.
- Made macOS release filenames explicitly platform-qualified and added a platform/architecture
  download table to every generated GitHub Release.
- Documented Linux as the next zero-cost desktop target while keeping it outside the release
  contract until it has dedicated packaging, CI, smoke tests, and installation guidance.

## 0.4.0 — 2026-07-24

SideKick 0.4.0 establishes the permanent free/open-source distribution model, updates the entire
desktop runtime to Node.js 24 and Electron 43, and ships the latest agent, verification, Plan mode,
collaboration, UI, privacy, and release-hardening work as one community release.

### Development toolchain

- Standardized local development, CI, evaluation, and release builds on Node.js 24 LTS and npm 11,
  with one checked-in runtime version and fail-closed package-manager enforcement.
- Updated the Node.js type definitions to the supported runtime generation and removed the former
  Node.js 22 workflow pins.
- Upgraded the application runtime from end-of-life Electron 39 to supported Electron 43.2.0, so
  packaged builds embed the same Node.js 24.18.0 runtime used by development and CI.
- Materialized Electron 43's on-demand binary during the project postinstall step, keeping clean
  development and CI installs deterministic after Electron removed its dependency postinstall.
- Updated the packaging and native-addon rebuild toolchain for Electron 43's supported ABI.
- Upgraded the SQLite native driver to its Node-API-based release for current Electron and V8
  compatibility.
- Added a release invariant that fails when the checked-in, executing, and Electron-embedded Node.js
  versions diverge.
- Added a version-pinned allowlist for reviewed native and packaging dependency install scripts.

### Documentation and repository hardening

- Licensed SideKick under GPL-3.0-or-later and documented the upstream project's permanent
  no-subscription, no-advertising, and no-revenue commitment.
- Reorganized public documentation into canonical user, architecture, development, and roadmap
  sections; removed stale planning logs, duplicated test guides, and copied vendor references.
- Added private vulnerability reporting, a public security policy, documentation governance, and an
  automated quality gate for links, anchors, image labels, version drift, and machine-specific
  paths.
- Added a public privacy disclosure covering local retention, direct provider/search/connector data
  flows, deletion, and a metadata-only support export boundary.
- Added contribution guidance, structured bug and feature forms, a pull-request trust checklist, and
  repository enforcement for checked squash-only changes to `main`.

### Release hardening

- Locked the production application identity to `io.github.eponce00.sidekick` and made packaging,
  development, OAuth metadata, and runtime clients consume one canonical product identity.
- Replaced the paid-certificate release architecture with a permanent zero-cost community contract:
  ad-hoc signed macOS packages, an unsigned Windows installer, exact SHA-256 checksums, and public
  GitHub/Sigstore provenance attestations.
- Replaced automatic installer download/execution with a pinned GitHub release checker and explicit
  **View release** handoff, keeping unavoidable unsigned packages outside the application's
  execution authority.
- Added a free Microsoft Store MSIX direction for Windows, an F-Droid/direct-APK Android direction,
  and an installable-web-app iPhone/iPad direction without paid developer programs.
- Consolidated macOS packaging onto one zero-cost entitlement/signature path and exercised both the
  final ZIP and DMG applications through strict signature validation and real Electron launch
  smokes.
- Added a metadata-only in-app diagnostic export with adversarial tests proving that prompts,
  credentials, endpoints, paths, model names, tool data, and logs are excluded.
- Added a fail-closed temporary profile contract and a real-Electron release journey covering
  context isolation, chat persistence, settings, connector discovery, support UI, restart, and
  deletion on macOS and Windows CI.

### Verified Plan mode

- Added a kernel-enforced read-only Plan phase with manual composer selection and an agent-requested
  entry flow that always requires user approval.
- Added independently selectable planning and execution models with an atomic provider, prompt,
  tool-catalog, and context-budget handoff inside the same durable run.
- Added revisioned plan contracts with observable acceptance criteria, requirement-linked steps and
  checks, review/revision/keep controls, durable todos, and evidence-gated completion.
- Prevented workspace writes, commands, MCP calls, artifacts, collaboration writes, and child
  agents during planning even in Bypass mode.
- Extended the provider-neutral live model benchmark with a complete Plan → approval → edit →
  diagnostics/test → completion scenario.

### Verification-driven workspace intelligence

- Added lazy, project-aware language intelligence for common language ecosystems without bundling
  or downloading their toolchains.
- Added revision-bound diagnostic, command, build, test, and lint evidence with stale-result
  detection and a bounded completion guard for unverified workspace changes.
- Added a compact durable verification summary to agent messages and full deterministic coverage
  for lazy language servers, external changes, unsupported projects, and renderer recovery.

### Reliable workspace editing

- Replaced the legacy independent write/edit/delete implementations with one transactional,
  fail-closed workspace mutation engine shared by direct chats and project-agent chats.
- Added model-aware editing dialects for Codex-style canonical patches, Claude-style Edit/Write,
  Grok-style replacement, and a generic structured contract, all backed by the same trusted
  executor.
- Added strict path and symlink confinement, exact-context matching, no-op rejection, serialized
  concurrent writes, multi-file rollback, post-write verification, and bounded truthful tool
  results.
- Made file mutation activity visible while arguments are still streaming and report completion
  only after the main process verifies that the workspace actually changed.
- Added regression coverage for malformed patches, ambiguous replacements, stale concurrent edits,
  symlink escapes, no-op writes, dialect routing, and direct/group execution parity.

### Demand-loaded live artifacts

- Removed the full web-artifact builder manual and rendering tool from ordinary conversation
  requests. Models now discover the capability from lightweight skill metadata and load it only
  for the current run.
- Defined live artifacts as in-chat deliverables and routed websites, landing pages, apps,
  components, and HTML/CSS/JavaScript project work to workspace files without creating a duplicate
  artifact unless the user asks for both.

### Project-agent group chats

- Added persistent Slack-like group chats with two agents anchored to separate, non-overlapping
  SideKick projects.
- Added bounded missions with concurrent project-agent runs, shared messages, individual targeting,
  participant inspection, pause/resume/stop controls, restart recovery, and a flat shared timeline.
- Made addressing a wake-up policy rather than a visibility boundary: both agents receive every
  public channel message in canonical order at safe provider boundaries.
- Added a durable private session and transcript for each project agent, including assistant tool
  requests, tool results, recovery state, and checkpoint links across app restarts.
- Kept the public group timeline message-only and added two stacked Work/Files/History inspectors
  with a narrow-window drawer.
- Project each private agent session into its owning project as a normal chat row. Opening it now
  reuses the ordinary message, composer, tool, hover-action, Tasks, Files, and History UI instead
  of exposing a separate full-screen inspector; the Groups section stays focused on the shared room.
- Render peer updates as ordinary left-aligned chat messages with a quiet `From <agent>` label,
  preserving Markdown lists and emphasis instead of inheriting centered system-notice typography.
- Group every provider iteration in a project-agent run into one normal assistant loop, so its text,
  tool calls, continuations, copy action, and timestamp no longer appear as separate chat messages.
- Reuse the ordinary chat message renderer in the public group channel too, including matching
  Markdown, spacing, hover/focus actions, copy feedback, edit-and-resend, retry, timestamps, token
  hints, keyboard access, and touch-screen action visibility.
- Aligned private agent-chat scrolling, focus, edit sizing, activity navigation, and compact tool
  hints with normal chats, and kept human-only or differently targeted messages out of unrelated
  private agent histories.
- Keep automatic checkpoint-save notices out of chat transcripts; the checkpoint and change count
  remain available in the dedicated SideKick History view.
- Added a native, approval-free `wait` tool for direct agents, sub-agents, and project agents. Waits
  are capped at 200 seconds, render as one compact activity row, and cancel immediately with the run.
- Added prompt-based immediate titles, background model refinement, double-click rename, and
  explicit shared-group/remove actions for linked project-agent chats.
- Added a trusted main-process supervisor that loads each project's instructions independently and
  scopes file tools, commands, permission grants, and private SideKick History to that project.
- Made group tools honor the same three permission modes as direct chats: routine project-local work
  can proceed in agent-decides mode, sensitive/destructive work still requests approval, and bypass
  remains audited. Permission dialogs no longer expose internal execution UUIDs.
- Added one-run-per-project contention queues, atomic shared round limits, durable event delivery,
  safe archival, and project-removal guards.
- Added schema, store, supervisor, concurrency, lifecycle, and renderer-preview coverage.

## 0.3.0 — 2026-07-18

SideKick 0.3.0 replaces its remaining branded provider transports with one trusted,
provider-neutral runtime and makes production desktop releases fail closed on signing.

### Provider runtime

- Added a first-class LiteLLM provider with multiple named gateway instances, virtual-key
  authentication, alias/group discovery, optional rich metadata enrichment, and the shared
  OpenAI-compatible streaming transport.
- Added provider-reported context, output, tools, vision, reasoning, audio, and PDF capability
  metadata; unknown values stay explicit and safe manual overrides survive catalog refreshes.
- Made conversation tool availability and output-token ceilings honor explicit model metadata.
- Stopped presenting the internal 32K safety budget as a provider-reported maximum; unknown context
  now stays visibly unknown and percentage-based compaction claims remain disabled.
- Added native Anthropic Messages support with model discovery, SSE streaming, vision, tool use,
  adaptive/manual thinking, retry metadata, usage, and signed/redacted thinking continuity.
- Moved provider endpoint resolution and decrypted credentials entirely into the Electron main
  process; the renderer now receives only credential-presence markers.
- Replaced Ollama, OpenRouter, and LM Studio preload surfaces with one typed `providers:*` contract
  for discovery, context, completion, streaming, cancellation, and generation statistics.
- Normalized fragmented OpenAI SSE, Ollama NDJSON, Anthropic events, reasoning output, tool JSON,
  usage, errors, retries, and local-server empty-stream recovery.
- Made file/artifact activity visible from the start of tool-input streaming and safely recover from
  malformed or truncated tool JSON without executing partial writes.
- Routed message and artifact copying through the trusted Electron clipboard bridge so copying works
  with renderer permissions locked down.
- Added OpenAI-compatible multimodal message conversion and capability-driven vision behavior.
- Preserved native tool-call/thinking state through conversation, research, and sub-agent loops.
- Validated discovery, non-streaming completion, and real streaming against LM Studio at
  `127.0.0.1:1234` with `qwen/qwen3.5-9b`.

### Security and delivery

- Kept encrypted provider secrets out of renderer settings and normal provider requests.
- Isolated concurrent streams by renderer window and request id, including replacement/abort races.
- Enabled Windows Authenticode signing and strict signature verification for tagged builds.
- Enabled hardened-runtime Developer ID signing, app and DMG notarization/stapling, Gatekeeper
  assessment, and strict verification for tagged macOS builds.
- Kept manual release-workflow runs usable for unsigned inspection while preventing a production
  tag from publishing when any signing/notarization secret is absent.

### Tests

- Added deterministic integration fixtures for fragmented OpenAI, Anthropic, and Ollama streams;
  thinking signatures; partial tool JSON; multimodal conversion; usage; retries; embedded stream
  errors; fallback failures; and IPC cancellation ownership.
- Added direct create/edit handler coverage plus incomplete-tool recovery and failed-stream UI
  finalization tests.
- Expanded the opt-in real-provider fixture to exercise the production streaming parser.

## 0.2.0 — 2026-07-18

SideKick 0.2.0 is the first complete local-first desktop release for macOS arm64 and Windows x64.

### Highlights

- Added folder-backed projects, standalone conversations, project instructions, memory, checkpoints, conversation recovery, and a flatter Codex-style navigation model.
- Rebuilt provider settings around multiple named instances with searchable model inventories for Ollama, Ollama Cloud, LM Studio, llama.cpp, OpenRouter, and generic OpenAI-compatible servers.
- Replaced the external SearXNG dependency with embedded, keyless SideKick Search and in-app
  page/image extraction.
- Unified command, workspace, browser, MCP, checkpoint, and sub-agent authorization behind three audited permission modes.
- Redesigned prompt composition, trust boundaries, immutable context projection, durable incremental compaction, and complete request budgeting.
- Decomposed the conversation run loop and research coordinator into typed, dependency-injected services with recovery and composition tests.
- Unified every non-streaming model task behind a provider-neutral utility completion layer with normalized errors, retries, token usage, tool calls, and reasoning output.
- Added Windows portable/installer and macOS DMG/ZIP release pipelines with packaged launch smoke tests.

### Compatibility and reliability

- Normalized OpenAI-compatible `reasoning`, `reasoning_content`, and `<think>` output.
- Disabled reasoning for bounded utility tasks where supported so small title/extraction budgets produce usable content on modern reasoning models.
- Validated the production OpenAI-compatible client against a live LM Studio server at `127.0.0.1:1234`.
- Expanded automated coverage for permissions, providers, prompt/context safety, compaction, run recovery, research phases, embedded search, and packaged delivery.

### Distribution note

The automated artifacts are suitable for testing and personal installation. Public distribution without operating-system warnings still requires production Windows signing and Apple Developer ID signing/notarization credentials.
