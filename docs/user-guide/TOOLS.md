# Agent tools

SideKick builds a tool catalog for each run in the trusted main process. The selected surface,
project state, model, plan phase, permission policy, and installed local services determine which
tools the model can see. A tool missing from that catalog cannot be invoked through the renderer.

## Core catalog

| Capability      | Tools                                                                                                   | Availability                                                           |
| --------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Work tracking   | `manage_todo_list`                                                                                      | Conversation and Plan runs                                             |
| Commands        | `shell`, `list_background_tasks`, `cancel_background_task`, `read_command_output`, `send_command_input` | Project-bound conversation and child-agent runs                        |
| Coordination    | `wait`                                                                                                  | All agent profiles                                                     |
| Delegation      | `spawn_subagent`                                                                                        | Project-bound conversation runs                                        |
| Other chats     | `start_session`, `stop_session`, `send_message`, `list_sessions`, `import_attachment`                   | Conversation runs, not planning; workers only message, list and import |
| Skills          | `use_skill`                                                                                             | Conversation runs, including read-only planning                        |
| SideKick itself | `settings_read`, `settings_reference`, `settings_propose_change`, `provider_request_key`                | Conversation runs, not planning; every change asks first               |
| Credentials     | `credentials_list`, `credentials_request`                                                               | Conversation runs, not planning; never return a value                  |
| API calls       | `http_request`                                                                                          | Conversation runs, not planning; can add a stored credential by alias  |
| Human input     | `ask_user`                                                                                              | All interactive agent profiles                                         |
| Retained output | `tool_output`                                                                                           | All agent profiles                                                     |
| Web             | `web_search`, `web_image_search`, `web_fetch`                                                           | Conversation, child-agent, and research runs when enabled              |
| Visual browser  | `browser_open`, `browser_observe`, `browser_screenshot`, actions, diagnostics, and verification         | Project-bound runs when browser work is enabled                        |

Project-bound runs can also receive the bounded `read` tool and the file editor the model was
trained on: `apply_patch` for OpenAI models, `Edit`/`Write` for Claude, search-and-replace for Grok,
and `edit`/`write`/`delete_file` for other models such as Qwen. A file must be read earlier in the
same chat before it is changed, though not before it is deleted, and every edit uses the same
transactional workspace mutation service.

`read` also opens PDFs, without Python or any other program installed. It returns each page's
text, up to 20 pages at a time. A model that can see images also gets a picture of the pages whose
text misses something: scanned pages first, then pages with charts, diagrams or photos, as many as
its provider takes in one request (four for cloud providers, two for local ones). Reading one or
two pages by number shows them as pictures. The chat shows the pages the model was given as
thumbnails under its work; click one to enlarge it and move between them. Newer pictures take the
place of older ones, and the model is told when one has left. A scanned page's words come from the computer's own text
recognition, so they stay in the conversation: the recognizer built into Windows or macOS, or
Tesseract on Linux when it is installed. It runs on your computer, and the pages never leave it for
that.

`view_image` shows a PNG, JPEG, WebP or GIF file of up to 100 MB to a model that can see images, in
the project or elsewhere on this computer. An image outside the project folders asks first, for
that one file, in every permission mode except Full access.

## Computer use

On Windows, the agent can operate other apps on this computer, with its `computer` tool, when you
turn this on in **Settings → General → Computer use**. It is off by default, and there is nothing else to install.

- **You approve each app.** The agent asks, and SideKick shows you the app and its path. Allow it
  for this chat, or always. An app you always allow asks again if its program changes, and you can
  remove it in Settings. Software that may control real equipment asks every time. A denial is final
  for that request. SideKick can list running apps and look up Start Menu entries before approval.
  It waits for your approval before restoring a minimized window or starting the app.
- **Some apps are never available:** password managers, Windows security and sign-in prompts, and
  SideKick itself.
- **Some apps come with a warning,** because allowing one hands over much more than one app:
  browsers hold your signed-in accounts, terminals and code editors run commands without SideKick's
  approvals or Docker isolation, and system tools and File Explorer can change your computer's setup
  and reach any file.
- **Software that may control real equipment,** such as TwinCAT, gets an extra warning. A wrong click
  or value could move a machine.
- **Press Esc to stop it.** Everything the chat was allowed ends, and it has to ask you again. While
  the border shows, for up to a minute after each action, other apps don't receive Esc.
- **One chat at a time,** until its reply ends, and never in a scheduled chat.
- **What the app shows goes to your selected model,** including any personal details on screen. A
  model that can't see images works from the app's list of controls alone.

The agent normally works in the background without moving your mouse or taking focus. While it works,
a soft glow and a label mark the app, SideKick's own pointer shows where it is acting, and the chat
shows its latest look at the app. Clicks pass through all of this, and it ends when the reply does.
An app you have minimized comes back behind your other windows while the agent works in it, and goes
back to minimized afterwards. Store apps such as Calculator work too, and open menus and dropdowns
show in what the agent sees.

Some apps ignore background input for some steps. WhatsApp scrolls in the background, for example,
but needs a real click to type. Some web-based apps, such as Docker Desktop, ignore background clicks:
the agent can still press a named control, which brings the app forward for about half a second so it
can draw before what you had in front goes back, but anything else takes real input. A covered web-based
app can stop drawing, so the picture in the chat may lag behind until it is uncovered. The agent then chooses: it can tell you what it needs, or wait until
you have stepped away for 10 seconds, bring the app to the front, and use your real mouse and keyboard.
A notice in the corner of your screen says when it is waiting for that.
SideKick's pointer stays the one to watch. Your real one goes to the spot only for as long as a step
needs it and then goes back where you left it, and if you touch the mouse or keyboard the agent waits again.
The app stays in front until the reply ends, and then what you had open comes back, unless you have
already moved on. This is never done for software that may control real
equipment. If the app is covered or minimized, the glow gives way to a small label in the corner with a picture
of what the agent last saw.

A real click is refused if another app's window is on top at that point, since the click would land
there. Shortcuts that belong to Windows, such as Alt+Tab, Alt+F4, Ctrl+Shift+Esc and the Windows key,
aren't available.

Three more things it can ask for, each with its own limits:

- **Your clipboard.** It can put text there to paste it, and what you had copied comes back when the
  reply ends, unless you have copied something else by then. Neither reaches your clipboard history.
  It keeps text there only if you asked for that. It can read what it copied from an app you gave it;
  for anything you copied elsewhere it asks you first, once per chat. Anything from a password manager,
  or that the app copying it marked as private, stays out of its reach.
- **Your whole screen.** It asks you first, once per chat, and can then look at a display but not act
  on it: to click or type in an app, it still has to ask for that app. Windows of password managers,
  Windows security prompts and SideKick are blanked out before the picture leaves your computer, and
  the chat shows you the picture it got. Passwords shown inside another app, such as a browser, are not.
- **Showing you how.** Ask it to walk you through something in an app. It brings the app forward, points
  at the step, and waits beside it with **Next** and **Exit**. If Next will do something in the app,
  the step says so first.

For gestures that a drag can't make, it can keep a real mouse button down and move with it, and hold a
key for up to 10 seconds. A held button lets go by itself when you move the mouse, press Esc, the reply
ends or 30 seconds pass. A held key lets go as soon as the app stops being in front.

## Your own Chrome

On Windows, the agent can also work in your own Chrome, with your sign-ins and saved details, while you
keep using your computer. Turn this on in **Settings → General → Chrome**, which is off by default. It uses the same
browser tools as SideKick's built-in browser, so it can do the same things there, and a chat stays in the
browser it picked until it picks the other. It needs a model that can see images, as the built-in browser
does. A PDF opens in Chrome's own viewer, where the agent can scroll it, see its pages, and read or search
its text.

- **One yes sets it up.** The first time, SideKick asks, then opens a Chrome window, turns on Developer
  mode and loads its extension from your computer. There's no store and nothing to maintain, and it updates by itself along with SideKick. It takes about 10 seconds, with the same glow and pointer as when the agent works in an app, and Esc stops it. Work profiles aren't offered. If it can't
  finish, SideKick shows you the steps. **Disconnect** in **Settings → General → Chrome** removes the extension from Chrome,
  or the next time Chrome is open if it's closed. Developer mode stays on, in case you use it yourself.
- **It goes where your Chrome goes,** plain HTTP sites included, though not to addresses on your own network without asking.
- **It works in one tab group named 🤖 SideKick, in your Chrome window,** behind the tab you're on, so you stay on what you're doing. If Chrome has no window open, it opens one. Say
  "continue in the tab I have open" and SideKick shows you which tab that is and asks you to share it. The
  agent then picks up from what you've done there, and your tab joins the group. Drag it out whenever you like.
- **It asks where it matters.** Turning this on covers ordinary sites. Sites for your email, money or account
  ask you once per chat, and you can choose to be asked about every site. Names can't catch everything,
  so a page could still try to steer the agent to another site you're signed in to. Sharing a tab of yours
  always asks. It can't see your other tabs, or Chrome's own pages, where saved passwords live.
- **It can't type passwords or card details.** Chrome can still fill in what it has saved, and you can
  fill in the rest. In the agent's own tabs, a site that asks Chrome for a saved login is told there isn't
  one, as Chrome's sign-in dialog would block the page with nothing there to answer it. The site's own
  sign-in form still works, and so does Chrome filling it in. A page's Print button does nothing in the
  agent's own tabs, in Chrome or in the built-in browser.
- **It can look at its own Chrome window when a page stops responding,** since Chrome's own dialogs don't
  show in a picture of the page. That picture can show what Chrome shows there, such as your bookmarks
  bar or the account a saved login is for. It's only allowed after a click had no effect or the page stopped
  answering, and never for a tab you shared.
- **It asks you before pressing things like Buy, Send or Delete,** in SideKick's own dialog. Names can't
  catch everything, and a page can label a button anything. Pressing Enter in a form counts as pressing its
  button.
- **It asks you each time before it downloads or uploads.** It can use file boxes, Upload buttons and drop
  zones, without the Windows file picker opening on your screen. A site that only uses the newer
  `showOpenFilePicker` can't be given a file yet, and neither can a file outside the chat's folder or project.
- **Its scripts can only look.** Chrome itself stops a script at any change or network call, and it never asks
  you to judge code. A script that goes for cookies, saved site data, or a page with a password or card filled
  in is simply refused. A determined page could still get a look at some of what a site's own scripts hold.
- **It doesn't use the sign-ins stored in SideKick.** Chrome fills in your saved passwords itself.
- **You can see it driving, and stop it.** Its tab has a soft glow and SideKick's pointer, and a small window
  in the corner of your screen shows what it last saw, with a **Stop** button. You can move it, resize it, or
  close it with its ×, and the agent keeps working. It comes back with the next reply, and stays out of the way
  while you're in SideKick. Stop, the chat's own stop, and Cancel on Chrome's banner all end the work. The first
  and the banner also end what the chat was allowed. Esc isn't used for this: while the agent works in Chrome,
  it stays with whatever app you're in.
- **What it reads goes to your selected model.** Chrome shows a banner while the agent is working, until
  its reply ends.

Before a click, SideKick checks what is being pressed where it can tell. A control named something
like Send, Delete or Pay is refused until the agent confirms that you asked for it. Names can't catch
everything: web-based apps may not name their controls, and a covered app can't be checked.

After each step the agent sees the app again and is told if nothing changed. After a few such steps
it is told to stop and explain, and SideKick stops sending more. The app's list of controls says which
boxes are checked and what is open or closed. In an app with a very long list, the agent first gets
the outline and reads the rest as it needs it.

The native browser catalog includes `browser_open`, `browser_observe`, `browser_screenshot`,
`browser_batch`, `browser_click`, `browser_type`, `browser_sign_in`, `browser_select`, `browser_fill_form`, `browser_scroll`, `browser_hover`,
`browser_hold`, `browser_resize`, `browser_wait`, `browser_navigate`, `browser_tabs`, `browser_console`, `browser_network`,
inspection-only `browser_evaluate`, `browser_verify`, `browser_list_webmcp_tools` and
`browser_call_webmcp_tool` for [tools a website offers](BROWSER.md#tools-that-websites-offer), and
`browser_close`. Browser pages run in an
isolated Electron session, not in the app renderer, and screenshots can be supplied directly to a
vision-capable model. See [Visual browser](BROWSER.md).

The `code_intelligence` tool appears only when a matching language server is already installed on
the machine or in the project. SideKick does not download language servers or toolchains.

## Agent commands and the Terminal

Agent commands run in a terminal (a pseudo-terminal), so programs behave as they do for you:
colours, progress bars, and prompts. The model reads the output as a terminal shows it, without
control codes. Where a terminal cannot start, and inside a Docker container, commands run over
plain pipes instead.

- **In the chat.** A running command shows its last lines under its row, with **Stop**,
  **Background**, and **Open in Terminal**. Stop ends that one command; the agent is told you
  stopped it and goes on. Background stops the agent waiting on it while it keeps running. While
  the agent waits, the commands it waits for show the same way under the wait's row.
- **The Terminal tab.** It works like an editor's terminal panel: the selected terminal fills the
  tab, and a list on its right holds your own terminals and, under **Agent**, the chat's commands.
  Each command shows its title, an icon coloured by its state, and its run time, its exit code if
  it failed, or **Needs input** while it waits for an answer; hover a running one to stop it.
  Select one to see its command, status, and folder above all of its output; the buttons beside
  the command copy the output, move it to the background, or stop it, and you can type into it.
  In a narrow panel the list shows only icons; hover one for its name.
- **Prompts.** A command that prints a question and then waits, such as `Ok to proceed? (y)`, is
  marked as waiting for input. You can answer it from the chat or the Terminal tab. If the agent
  was waiting on it, the agent gets it back as a background task, with the question, instead of
  waiting until it times out.
- **Stored credentials.** A command can receive a [stored credential](CREDENTIALS.md#commands) in
  an environment variable; SideKick sets it, and the command text never holds the value.
- **Background commands** belong to the conversation, so a later reply can still read, answer,
  or stop a dev server an earlier reply started. The agent reads a running command with
  `read_command_output`, which by default returns the output since its last look, and answers
  prompts with `send_command_input`. It is told not to type secrets or make choices that are yours.

- **Waiting.** The agent does not guess how long work takes. A foreground command still running when
  its time is up (30 seconds unless the agent asks for more) goes on in the background, and the
  agent gets its output so far. When a background command ends, the agent is told before its next
  step, with the exit code and last lines. A background command whose shell exits while a program
  it started, for example with `Start-Process` or `nohup`, is still running counts as running until
  that program ends, and stopping the command stops the program too. Its terminal closes with the
  shell, so what the program prints after that is lost, and the command's last line says so.
  `wait` ends as soon as what it names happens:
  - a named command ends or stops at a prompt;
  - a command prints a line matching a pattern, such as `ready|error`;
  - for a plain wait, any background command of the conversation ends.

  Its seconds are only a maximum, and a message from you always ends it.

Commands from earlier app sessions are not listed in the Terminal tab; their output stays in the
chat.

### Your own terminals

**+** in the Terminal tab's list (or **New terminal** in an empty tab) opens a terminal of your own:
your default shell (PowerShell 7 when installed, else Windows PowerShell; your login shell on macOS
and Linux) in the chat's project folder, or your home folder for a chat outside a project. Type
into it as into any terminal; with text selected, Ctrl+C copies on Windows and Linux, and Ctrl+V
pastes. It is not an agent command: nothing you type asks for permission, and the agent cannot
see, read, or type into your terminals. They belong to the app, not to one chat, so every chat's
Terminal tab lists the same ones, and they keep running while you switch chats. A terminal whose
shell has exited stays listed with its exit code until you remove it. The trash button ends the
shell and everything it started; quitting SideKick ends them all.

## Conditional tools

- Persistent goals add `update_goal`.
- Plan mode adds `enter_plan_mode`, `present_plan`, and `complete_plan` at the appropriate phase.
- Installed skills may add `create_artifact` and trusted bundled helpers. `create_artifact` renders
  the artifact the way the chat shows it and reports whether it rendered, any runtime errors, layout
  problems found in the rendered page (content wider than the chat, sideways scrolling, cut-off or
  squeezed text, chart labels past the chart's edge, values such as `NaN`), and, for models that
  accept images, a screenshot, so the model can check its own result.
  The tool is offered even before its skill loads, so the tool list stays the same across turns;
  an artifact made without the skill's guidance is rendered and the guidance comes back with it.
- `edit_artifact` changes an existing artifact, this reply's or an earlier one's, by replacing exact
  snippets of its code, then renders and checks it the same way; the chat shows the new version.
- In a chat, the artifact shows while the agent writes it. A builder then reviews how it rendered
  and fixes what is wrong, up to three times, with `edit_artifact`; each fix replaces the artifact
  in place. The builder works without extended reasoning. When there is nothing to review, because
  the artifact could not be rendered, or it rendered cleanly with no layout problems and the model
  cannot see images, it stays as the agent made it.
- An artifact cut off by the reply's output limit is not run; the agent is told to write it again
  more compactly.
- The Schedules skill adds `schedules_list`, `schedules_create`, `schedules_update`, and
  `schedules_delete` to the run that loads it, and only then, so other runs carry none of them. A
  later run that calls one first is told to load the skill. Listing changes nothing; every create,
  change, pause, resume, and delete asks you first, even in Full access. See
  [Asking the agent](SCHEDULES.md#asking-the-agent).
- With at least one MCP connector set up, the agent gets `search_tools`. Its description names
  each connector with its tools, or says why a connector can't be used, such as one waiting for
  you to sign in or approve it. A search with a tool's name, a connector's name, or ordinary words
  turns on the best matches, ranked by how many words match, from the agent's next turn; a search
  that finds nothing lists what there is. Connectors start, and list their tools, at the same time,
  so a slow one doesn't hold up the others. See [Connect Jira and Confluence](COMMAND_LINE.md#connect-jira-and-confluence)
  for browser sign-in and troubleshooting.
- User-configured MCP servers add their advertised tools after schema normalization. A call has
  two minutes to answer, and stopping the run cancels it on the server. A result the server marks
  as an error is a failed call. A local server that exited starts again for the next run. Each
  call's step and approval card name the connector as you named it and the tool, such as
  `atlassian · searchJiraIssuesUsingJql`. A connector that publishes an icon shows it there and
  in **Settings → Integrations**, with its light or dark version to match the theme.

During Plan mode's planning phase, only bounded workspace reads, code intelligence, web tools,
questions, skills, todos, waits, plan tools, and retained output are eligible. Commands, workspace
mutations, MCP, artifacts, schedules, starting or messaging other chats, and child agents remain
unavailable even when the global policy is Full access.

## Skills

A skill is a folder with a `SKILL.md` file: a name and a one-line description at the top, then the
instructions, with any scripts or reference files beside it. This is the
[Agent Skills](https://agentskills.io/specification) layout, so a skill written for Claude Code,
Codex, OpenCode or other tools works unchanged.

SideKick has built-in skills for Word, Excel, PowerPoint, PDF, artifacts, place research,
schedules, and SideKick's own settings. It also finds skills you add:

- **Yours:** in `~/.agents/skills` or `~/.claude/skills`. **Open skills folder** in **Settings →
  Integrations** opens the first, creating it if needed.
- **A project's:** in `.agents/skills` or `.claude/skills` in any of the project's folders, for
  chats in that project. They come with the project's files, like its `AGENTS.md`, so they load
  only from projects you opened, and a skill folder that links out of the project is ignored.

The agent sees each skill's name and description, and loads a skill's instructions with
`use_skill` only when a task matches it. It reads the skill's other files when the instructions
point to them. Skills are read again for every reply, so one you add or edit is there next time. To
ask for one yourself, type `/` and its name in the message box; the agent still loads it with
`use_skill`.

When two skills share a name, a built-in skill wins over an added one and yours wins over a
project's. **Settings → Integrations → Skills** lists the skills found, with a switch for each,
and says which ones another skill hides.

## Execution guarantees

- Tool arguments are normalized only when the meaning is unambiguous, then recursively validated
  before permission prompts or side effects.
- Reads, searches, commands, and mutations resolve paths inside the active project and reject
  traversal and symlink escapes. In a project of
  [several folders](PROJECTS.md#several-folders-in-one-project), a relative path means the primary
  folder and `<name>/path` another folder; each folder is its own boundary, so a path or link that
  leads from one folder into another or outside the project is refused. When a task needs a folder
  outside the project, the agent says
  the folder is not granted to the chat instead of looking for another way in. You can add the
  folder as a project and work on it in a chat there, which a chat can also start for you with
  your approval, or copy the files into this project.
- An existing file can be edited only after the agent read or wrote it earlier in the same chat,
  and only if it has not changed since. A stale, ambiguous or no-op edit fails rather than being
  reported as successful.
- A multi-file patch is validated as one transaction. Any failure prevents the full change set or
  rolls it back. A patch across folders holds each folder's lock, taken in one fixed order, so two
  such patches never wait on each other.
- Foreground and background commands use an explicit project-relative working directory: the
  primary folder by default, or another folder named as `cwd`. `WORKSPACE_FOLDER` is the primary
  folder, and `SIDEKICK_PROJECT_FOLDERS` maps each other folder's name to its path as JSON. In a
  Docker shell, a project of one folder is mounted at `/workspace`; with several, each folder is
  mounted at `/workspace/<name>`, the primary under its own folder name. Background
  commands return an ID that can be read, answered, or cancelled from any reply in the conversation.
- A command can be given stored credentials only when the program it runs is installed, not a file
  in any of the project's folders.
- Tool output is bounded. A long result keeps its start and its end, cut on whole lines, and a
  note where the middle was left out says that SideKick shortened it, gives an opaque handle and
  the byte offset where the part left out starts. A line too long to show whole, such as JSON on
  one line, shows as much of its start and end as fits. The whole result is kept in trusted
  storage, and the agent reads on from that offset with `tool_output`, or finds text in it with
  `tool_output`'s `find`, which returns each match's offset and the text around it. None of it is
  silently inserted into the prompt.
- A command's result reaches the agent as text: its exit code, then stdout and stderr (or, in a
  terminal, the output) as plain lines, each shortened on its own. The note says the command's own
  output was complete, so a shortened download log is not taken for a short file. When SideKick
  itself kept only part of it, the first 256 KB over pipes or the last lines a terminal keeps, the
  note says so and names the log file that holds all of it. The command row in the chat shows the
  same result, with **Copy** copying the output as text.
- On Windows, a program's exit code decides whether a command failed even when its stderr was
  redirected with `2>&1`, which Windows PowerShell otherwise counts as an error; a cmdlet's error
  still fails it. Errors point at the command's own lines.
- When a reply reaches its output limit while it writes tool calls, none of them run, and the
  model is asked for fewer, smaller calls. A reply that writes more than 64 calls, or the same call
  a fourth time, is stopped as it streams; none of its calls run, and the model is told why and
  asked to make one call at a time. If it happens again in the same reply to you, the reply ends.
- Web pages and MCP responses are untrusted content. They cannot promote their text into system
  instructions.
- A run is never stopped because the model repeats a call or a call keeps failing; long tasks
  retry and change approach on their own. A long reply only pauses at **Steps before checking in**;
  see [Long replies](CHAT.md#while-a-reply-is-being-written).

The [permission policy](PERMISSIONS.md) controls which eligible tools execute automatically, which
ask first, and which are denied. The [architecture guide](../architecture/OVERVIEW.md) describes the
mutation, recovery, and verification boundaries behind this catalog.
