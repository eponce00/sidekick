# Private workspace History

SideKick History is an application-level undo timeline for project files. It uses Git internally as
a reliable content store, but it is not the project's Git repository and the interface does not
require users to understand commits, branches, indexes, or stashes.

Without Git on the computer, undo is off, and a notice above the chat box offers **Install Git**:

- **Windows:** after you say yes, SideKick installs Git for your account with the Windows Package Manager,
  and undo works from then on, with no restart. Where that isn't available or doesn't work, it points you to
  Git's download page.
- **macOS:** Apple's own window opens to install its command line tools, which include Git.
- **Linux:** Git's download page opens, as how to install it depends on your distribution.

## Coexistence with a real Git repository

For each canonical project folder, SideKick stores a private bare repository under Electron's
`userData/history/<workspace-hash>/checkpoints.git`. No History data is created inside the project.
Every internal Git process receives an explicit private `GIT_DIR` and project `GIT_WORK_TREE`.

SideKick never changes the project's `.git`, current branch, HEAD, commits, index, stash, tags, or
reflog. If the project is a real Git worktree, restoring SideKick History naturally appears to Git as
ordinary working-tree changes. The user remains free to review, commit, discard, or otherwise manage
those changes with their normal Git tool.

## What one History point owns

History captures a baseline immediately before the first SideKick tool in a response that could
change project files. Commands, file writes/edits/deletes, sub-agents, and MCP calls trigger this lazy
capture. A second tree is captured when the response completes.

In a project of several folders, each folder has its own private History, and a reply keeps one
History point in each folder where its tools could change files: the folder of every file it
edits, and the folder a command starts in. A reply that changed files in two folders therefore has
two points, kept together.

Only the baseline-to-completion delta belongs to that History point. Files already modified by the
user before the run remain context, not SideKick-owned changes. If the baseline cannot be captured,
the response continues but SideKick deliberately skips the History point rather than claiming an
unsafe delta.

History excludes the real `.git`, common dependency/build directories, virtual environments,
`.env` variants, common private-key formats, anything the project's own `.gitignore` ignores, and any
folder that holds its own Git repository (a submodule or a cloned dependency). These files stay on
disk but are not copied into SideKick History. Files are stored exactly as they are on disk, whatever
line-ending or filter rules the project's `.gitattributes` sets.
The store is local application data; it is not synchronized or pushed anywhere.

## Restore rules

A restore computes the SideKick-owned paths for every History point being traversed. Before writing
anything, the trusted main process checks the complete operation:

- unrelated files are never touched;
- a file staged in the project's real Git index is protected;
- an affected file whose content or executable mode changed after SideKick left it is protected;
- directories, devices, and other unsupported replacements are protected;
- if any protected path conflicts, nothing is restored and the UI lists the paths and reasons.

Restores happen from the chat, where the changes were made. **Undo** on a reply returns its files
to how they were before it, in every folder it changed. **Rewind chat and files** on a message
returns each of the project's folders to how it was before that message: SideKick takes back the
earliest change from that message on that is still in History, and everything after it, and drops
that newer timeline along with the messages it leaves. A change already undone is passed over.
Retry and Edit, in the window and from the phone, do the same. A new agent change after an undo starts a new timeline from there, matching normal undo/redo
behavior.

The folders go back together. Every folder's paths are checked before any file changes, so a
conflict in one folder restores nothing anywhere; and if writing files or moving a folder's
History fails partway, the folders already restored are put back as they were.

## Manual and concurrent edits

Manual changes made before a SideKick run are excluded by its baseline. Manual changes to unrelated
files after a run survive restores. Later changes to a SideKick-affected file cause a safe conflict
instead of an overwrite.

There is one unavoidable boundary: if another program modifies the same file while a SideKick tool
itself is running, filesystem ownership cannot always be inferred reliably. The current design
favors safety on later restores and never force-overwrites a detected mismatch.

## Lifecycle

History is keyed by canonical folder path, so chats attached to the same project share one file
timeline in each of its folders. A folder removed from a project keeps its History, which the
project's chats no longer restore. Detaching a chat makes that project's History visible but read-only. Reattaching to its
original project restores access. Chats cannot move History between different projects.

A while after the first reply of a session ends, never at launch, SideKick packs every folder's History
to save space. It removes the History of a folder only when no chat lists a point in it and nothing has
been written there for 90 days. Conversation messages are separate
SQLite records; removing private file History does not delete chat transcripts.
