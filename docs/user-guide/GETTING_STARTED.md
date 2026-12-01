# Getting started

This page takes a new install to a first reply. Each step names the guide that holds the details.

## 1. Start SideKick

Install a build from [GitHub Releases](https://github.com/eponce00/sidekick/releases), or run
from source; the [README](../../README.md#install) has both. A fresh install has no model
provider, so the message box cannot send yet.

## 2. Add a model provider

1. Open **Settings → Providers** and choose **Add provider**.
2. Pick the kind that matches your service:
   - A model on your computer: **Ollama**, **LM Studio** or **llama.cpp**. No key is needed.
   - **Anthropic**, **OpenRouter** or **Ollama Cloud**: enter the account's API key.
   - Any other hosted service with an OpenAI-style API, such as OpenAI, Google Gemini or Groq:
     choose **OpenAI-compatible**, enter the service's base URL and your API key. See
     [Other hosted services](PROVIDERS.md#other-hosted-services) for the addresses.
3. Choose **Connect**. SideKick checks the connection and lists the models the service offers.
4. Tick the models you want in chat. Newly listed models start hidden.
5. Choose **Save changes** at the foot of Settings. Until then, nothing you changed in Settings
   is kept, and chat does not see the new models.

A key is stored encrypted and never returned to the window; see
[Providers](PROVIDERS.md#trusted-runtime-boundary). If the model you ticked is marked **No tools**,
it can only answer in text: it cannot read files, run commands or browse.

## 3. Open a project

In the sidebar, choose **Open a folder as a project** and pick the folder you want to work on. Its
chats can read and change files there; a chat outside a project works in a folder of its own. See
[Projects](PROJECTS.md).

## 4. Send a first message

Open a chat in the project, check the model beside the message box, and ask for something small,
such as "Summarize what this project does". Sending with no model chosen opens Settings or the
model list instead of sending. See [Chatting with SideKick](CHAT.md).

## 5. Answer the first approval

The shield beside the model sets how much the agent asks first. **Full access** is the default
and runs in-scope work without asking, but changes to SideKick's own settings and schedules always
ask. When the agent needs your answer, a card appears in the reply: **Allow once**, **Allow for
this chat**, **Deny** or **Deny and stop**. The other two modes ask for more; see
[Permissions](PERMISSIONS.md#modes).

## Next

- [Tools](TOOLS.md): what the agent can do, and what a model without tools cannot.
- [Plan mode](PLAN_MODE.md): approve a plan before any change.
- [Workspace History](WORKSPACE_HISTORY.md): undo what the agent changed.
