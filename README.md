<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/lattice-wordmark-dark.svg">
    <img src="docs/images/lattice-wordmark-light.svg" alt="Lattice" width="360">
  </picture>
</p>

<p align="center">
  A self-hosted workspace for running Claude Code, Codex and Antigravity agents on your projects.
  <br>
  <a href="#install">Install</a>
  ·
  <a href="#your-first-project">First project</a>
  ·
  <a href="#use-it-from-your-phone-with-tailscale">Phone access</a>
  ·
  <a href="#configuration">Configuration</a>
  ·
  <a href="#development">Development</a>
</p>

<p align="center">
  <img src="docs/images/harbour.png" alt="A project shown as a pixel-art harbour at dusk, with a giant fox asleep beside a waterfall. Six agents are at work around the quay, reading, drawing, testing and looking into a problem, and the side panel lists what each is doing" width="100%">
</p>

<p align="center">
  The same kind of project in the Classic view:
</p>

<p align="center">
  <img src="docs/images/desktop.png" alt="Lattice in a desktop browser: a project's coordinator conversation with a decision card and the project side panel" width="100%">
</p>

## About

Each project in Lattice has a coordinator: one conversation you talk to about the outcome you want. It agrees the goal with you, starts worker sessions to do the work, keeps a record of what has been decided and what is still open, and reports back in the same thread. You can leave for a day and come back to a project that still knows where it was.

Lattice runs on your own machine and drives the agent CLIs you already have, signed in with your own accounts: Claude Code, Codex and Google's Antigravity. Sessions can also run on a local model or any server that speaks the Anthropic or OpenAI API. A coordinator can move from one provider to another and keep the project's context. The interface works in a desktop or phone browser, and Tailscale is the simplest way to reach it from your phone.

There is no hosted service. Lattice is pre-release software.

## What's in the workspace

- **Projects.** Each project's side panel shows its track (the steps agreed with you, and which one it is on), the workers and jobs running now, and the pull requests and releases it has shipped. Its Outputs shelf keeps the screenshots, diagrams and mockups the project's agents have shown you in one place, so you can find them again without scrolling back through chats.
- **Views.** Look at a project in whichever view suits you, and switch from its **⋯** menu. **Classic** is the conversation with the work in a panel beside it. **Harbour**, **Moon** and **Rome** are pixel-art places where the agents are people at work: tap one to see what it is doing, read replies as letters and answer in the reply box below. **Board** puts decisions, recent changes and work in progress on one page. **Transcript** in the header goes to the conversation from any of them. Choose the view projects open in with **Default view** in Settings → General.
- **Home.** Home is a pixel-art landscape, on Earth or the Moon, whose places lead to your projects, sessions, Inbox and jobs. To turn all the pixel art off in a browser, use **Pixel art** in Settings → General. The sky follows your clock; if you choose a town for it, your browser asks [Open-Meteo](https://open-meteo.com) for that town's weather.
- **Characters.** Each worker and coordinator has a name, a history of its work and up to three traits drawn from how it has worked. A new session on similar work can go to someone who kept something from work like it, and brings that along. It can also go to someone who did similar work in the same project on the same model, who then comes without their earlier notes. You can read, correct, share or forget anything they keep, and it stays on your machine apart from what goes to the agent's own model provider.
- **Notifications.** The bell opens a tray of what has finished or needs an answer in any project, without leaving the page you are on. The button beside it lists the jobs running now.
- **Quick replies.** Under an agent's last message, one press sends “Sounds good”, “What’s next?”, “Show me” or “Where are we?”. The agent is told that none of them gives permission. **Go ahead** does, for what that message proposes, and asks you to confirm first. In the pixel-art views, **Quick replies** on the letter opens them.
- **Session names.** A session is named after what you asked for as soon as you ask, on your machine and without a model call. Pasted links and most text that looks like a password or key are left out of the name. A name you give it yourself stays.
- **Inbox.** Decisions, go-aheads and alerts from every project, in one list. A coordinator asks with a card you can answer in one tap. Each card is checked on this machine for the basics before it reaches you. Turn on **Check agent questions** in Settings → Background and an Anthropic API call also reads each card cold, sending back a question you could not answer without opening the project.
- **Jobs.** Long-running work an agent starts with `lattice run` shows in Jobs and in its project's panel, with live progress, recent output, why it is running and a Stop button. A job waiting on CI shows the pull request's checks, read with the GitHub CLI (`gh`) if you have it.
- **Search.** `⌘K` (Ctrl+K on Linux) jumps to any chat, project or page. Turn on **Search past messages** in Settings → General and it also finds past messages, reports and project notes, from an index kept on this machine.
- **Model & Effort.** The composer picks the model and how hard it thinks; Claude chats can change effort mid-conversation, and Antigravity chats take a thinking level.
- **Usage.** The header shows your Claude and Gemini plan limits, and estimated Gemini and OpenAI API spend. If Codex is signed in with a ChatGPT plan and no OpenAI API key is saved, it shows that plan's limits too. Spend is compared with a budget only when you set one (see [Configuration](#configuration)). On a phone, open **More → Usage**.
- **Rich replies.** Agents can show images, which open in a viewer you can zoom, step through a series of annotated screenshots, and write maths, which renders as LaTeX.
- **Margin notes.** Highlight a passage in a reply, or open an image and drag a box over part of it, and leave a note as you read. Your notes collect above the reply box and go back to the agent together in your next message, each tied to the words or the spot it is about.
- **Screen notes (optional).** Turn on **Annotate the screen** in Settings → General to pin a note with a screenshot anywhere in Lattice (⌥A), queue it in Inbox and hand it to an agent to fix.
- **Side chats.** In Claude chats, select a passage and ask a quick question about it in a side thread. The side chat stays out of the main conversation unless you choose to add it.

<p align="center">
  <img src="docs/images/annotations.png" alt="Notes on two passages of a reply and on part of a screenshot, listed together above the reply box, ready to send" width="100%">
</p>

<p align="center">
  <img src="docs/images/inbox.png" alt="The Inbox, with decisions and go-aheads from three projects and one decision card open" width="100%">
</p>

## Requirements

- macOS or Linux
- Node.js 22 or newer (tested on 24 and 26)
- At least one of these agent CLIs, installed on the same machine:
  - [Claude Code](https://code.claude.com/docs/en/setup) (`claude`) 2.1.71 or newer
  - [Codex](https://learn.chatgpt.com/docs/codex/cli) (`codex`)
  - Google's Antigravity CLI (`agy`)

You sign each CLI in with your own account. Lattice never sees a password; it runs the CLIs you already have.

You can also run sessions on models you host or rent: add a custom endpoint in **Settings → Models** for llama.cpp, Ollama, LM Studio, OpenRouter or any server that speaks the Anthropic or OpenAI API. If the Inkling local agent (`inkling`) is installed, it shows under **Local** there too.

## Install

```bash
npx lattice-app@latest
```

This starts Lattice at http://localhost:3001 and, the first time, opens it in your browser. To keep it installed, so it can update itself, use `npm install -g lattice-app` and start it with `lattice-app`.

npm prints some warnings while it installs, such as `npm warn deprecated node-domexception`; they are expected and the install still works.

If the install fails with `EACCES`, npm can't write to its global folder, which happens when Node came from the nodejs.org installer. Run `sudo npm install -g lattice-app` instead, typed into a normal Terminal window: sudo asks for your Mac password there, and shows nothing as you type it. It does not work from inside Claude Code (with `!` or by asking Claude), because there sudo has nowhere to ask for the password.

The server keeps running in that terminal; stop it with Ctrl+C. Run it inside `tmux` or `screen`, or under your own service manager, if it should outlive the terminal. `lattice-app --port 3100` picks another port. The terminal shows only the address; the log is in `~/.lattice-app/logs/server.jsonl`, and `LOG_LEVEL=info lattice-app` prints it.

Settings and data live in `~/.lattice-app/`. Set `LATTICE_CONFIG_DIR` to keep them somewhere else, for example to run a second instance on another port. If you already run the older `lattice-orchestrator` package, see [Running next to an existing Lattice](docs/running-next-to-lattice-orchestrator.md).

Once a day Lattice asks the npm registry for the latest `lattice-app` version; the request sends nothing about you or your machine. When a newer one is out, the bottom of the sidebar says so and opens the notes from that version's GitHub release. **Update and restart** installs it with `npm install -g` and restarts the server in the same process, so a terminal, `tmux` or a service manager keeps running it; a session that is mid-turn is cut off and carries on after the restart. If Lattice wasn't installed with `npm install -g`, or can't write to its install folder, it shows the command to run instead.

To work on Lattice itself, build it from a clone instead; see [Development](#development).

## Your first project

1. **Sign in to an agent.** If Claude Code, Codex or Antigravity is already signed in on this computer, there is nothing to do. If none is, the first screen asks which you use and signs you in there. You can change this later in **Settings → Models**, which lists Claude, OpenAI (Codex), Google (Antigravity) and Local. For Claude, Lattice runs Claude Code's own sign-in: open Claude's page, sign in, then paste back the code it gives you. The CLI does the exchange and keeps the login; Lattice only carries what you type, like a web terminal. Signing in from a terminal with `claude` or `codex login` works too, and **Sign in again** in a provider's menu renews an expired login the same way. Antigravity signs in from a terminal: run `agy`, then press **I've signed in** on the first screen or **Check again** in Settings. You need one provider; Lattice works with any one of them on its own.

   Claude conversations run on that sign-in, that is, your Claude subscription. If you would rather be billed per token by Anthropic, set **Billing** on the Claude row to **API key** and save a key; it is stored on this machine and never shown again. The same key can power summaries and other background features, and saving it for those does not switch conversations to it unless you choose that. **Settings → Background** chooses where those background calls run.

   **Astra 6.3** and **Astra 6.2** run on your Codex sign-in, such as a ChatGPT plan. If you save an OpenAI API key under **Settings → Models → OpenAI**, new conversations on these two models bill the key instead; a conversation stays on whichever it started with. If you set a budget (`openai.spendBudgetUsd`), it is a guide, not a cap or a monthly reset. Lattice estimates cumulative token costs from local Codex logs for its API sessions, including cache reads, standard cache writes and Fast mode. It excludes separate CLI runs, tool fees and other apps using the key. Missing logs can leave the estimate incomplete.
2. **Set the folder.** Every session starts in one launch folder, your home folder until you change it in the first message box or under **Settings → General → Launch folder**. The default model for new sessions is set there too. Point it at the folder your projects live in; a coordinator finds the repositories under it. Agents read and change files there.
3. **Start a project.** Describe the outcome you want on the first screen and send it. For later ones, click **+** next to **Projects** in the sidebar.

The coordinator is the conversation you talk to. It agrees the goal with you, starts worker sessions to do the work, and reports back in the same thread. When it needs a decision from you, it puts a card in your **Inbox**. It starts workers with a `lattice` command that the server writes to `~/.lattice-app/bin/lattice` each time it starts, so you don't need to install anything on your PATH.

Lattice also starts a coordinator's turn by itself, without a new message from you: when a worker reports or stops without reporting, when a job it was waiting for ends or stalls, when a wait it set runs out, and when agreed work is left with nobody on it. Each of these turns uses the Claude, ChatGPT or Google plan, or the API key, that coordinator runs on. Pressing Stop, or telling it to pause, holds them until you write again.

To run a single agent without a coordinator, click **+** next to **Sessions** and pick a model.

### Setting up keys from a file

If someone sends you API keys to use, they can send them as a small JSON file. Any key can be left out:

```json
{
  "anthropic": "sk-ant-...",
  "typesafe": "...",
  "slack": "xoxp-..."
}
```

`anthropic` is the Anthropic API key under Claude in **Settings → Models**, `typesafe` the TypeSafe key in **Settings → System**, and `slack` your own Slack user token, which a plugin that drafts Slack messages posts with when you tap Send.

Save it anywhere (your Downloads folder is fine) and ask your project to set up your keys from it. Its agent runs `lattice keys import <file>`, which saves the keys exactly as **Save** in Settings does, prints only which keys it saved, and deletes the file. If the file is malformed or the save fails, it says why and leaves the file where it was. Send the file privately, for example as a 1Password share, not in a chat.

> [!WARNING]
> Claude workers run in Claude's `auto` mode by default: a classifier reviews each action and blocks risky ones. Coordinators and sessions you start yourself run with permission prompts off (Claude's `bypassPermissions` mode), and Codex runs with full access. They can run any command your user account can, in any folder. Point them only at work you're happy for an agent to do unattended.

## Use it from your phone with Tailscale

<img src="docs/images/phone.png" alt="A coordinator's report on a phone, with a decision card to answer above the reply box" width="260" align="right">

The server only listens on this machine (`127.0.0.1`). To reach it from your phone or another computer, use [Tailscale](https://tailscale.com):

1. Install Tailscale on the machine running Lattice and on your phone, and sign both into the same tailnet.
2. On the Lattice machine, run:

   ```bash
   tailscale serve --bg 3001
   ```

   With the Mac App Store version of Tailscale, `tailscale` is not on your PATH; use `/Applications/Tailscale.app/Contents/MacOS/Tailscale` in its place. **Settings → System → Access** shows the command with the right path for your machine; if something else is already served on your Tailscale address, it gives an `--https=<port>` form that leaves it alone.

   It prints an address like `https://your-machine.your-tailnet.ts.net`. Tailscale forwards it to Lattice, over HTTPS, and only devices on your tailnet can reach it.
3. Open that address on your phone. In Safari or Chrome you can add it to your home screen.

Anyone on your tailnet who can open that address can run agents as you, so check your tailnet's sharing and access rules. `tailscale serve reset` turns it off. Lattice has no login of its own yet: don't bind it to `0.0.0.0` or put it on the public internet.

**Settings → System → Access** shows the addresses Lattice can see and the command for your port.

## Configuration

`~/.lattice-app/config.json` is created on first run. Useful settings:

| Setting | What it does |
|---------|--------------|
| `server.port` | Port to listen on (default `3001`; `--port` overrides it) |
| `server.defaultWorkingDirectory` | Folder new sessions start in until you pick one |
| `server.defaultModel` | Claude model for new Claude sessions |
| `server.defaultPermissionMode` | Claude permission mode: `default` (ask), `acceptEdits`, `bypassPermissions`, `plan`, `auto` |
| `server.workerPermissionMode` | Permission mode for Claude workers a coordinator starts (default `auto`) |
| `coordinator.provider` | `claude` or `codex`: which one the Coordinator choice starts on |
| `features.screenAnnotations` | Annotate the screen: notes with screenshots on any page, and fixes from them (default off; Settings → General) |
| `features.historySearch` | Index past messages on this machine so `⌘K` finds them (default off; Settings → General) |
| `generation.questionCheck` | An Anthropic API call checks each agent question before it reaches Inbox (default off; Settings → Background) |
| `generation.journal` | Writes a journal for each character from the work it finishes, shown on its sheet (default off; see [Character journals](#character-journals)) |
| `generation.journalHabits` | With journals on, also looks for choices a character keeps making across separate pieces of work, with extra Anthropic API calls that count towards the same daily limit (default off) |
| `openai.spendBudgetUsd` | Your budget in US dollars for Lattice's estimated OpenAI API spend; unset shows the spend alone |
| `gemini.spendBudgetUsd` | Your budget in US dollars for estimated Gemini API spend over 30 days; unset shows the spend alone |
| `feedback.enabled` | Whether you can send feedback about Lattice (default on; the switch in Settings → System) |
| `feedback.collectorUrl` | Where feedback goes; a fork running its own feedback collector points this at it |

Asking for permission (`default` mode) needs Lattice to register hooks in `~/.claude/settings.json`. It only does that for the instance you allow; see [docs/host-integration-marker.md](docs/host-integration-marker.md).

### Character journals

Each character can keep a journal: what was worth remembering of the work it finished, written by Claude from its reports. It is off by default. To turn it on, add this to `config.json`:

```json
{ "generation": { "journal": true } }
```

It needs an Anthropic API key and is billed to it. The first time, it also reads the reports of all the work your characters have already finished, one at a time, and sends them to Anthropic. It stops for the day before its estimated cost would pass $20, and the header shows what it has spent.

Once a project has entries, **Journals** in the pixel-art views lists everyone who has one, including those whose work is finished.

If **Settings → Background** sends your background work somewhere other than the Anthropic API, or to a model you picked, also add `"jobs": { "journal": { "provider": "anthropic-api" } }` inside `backgroundInference`. Lattice versions before 0.15 don't accept that part, so take it out before going back to one.

## Feedback

Feedback is on by default and nothing is sent until you press Send. The first send runs one check that you are a person; after that each message sends with one click. Switch it off in Settings → System. The Feedback button on a session, the phone menu and Settings → System open a form that shows exactly what will be sent. Agents can propose feedback with `lattice feedback "…" --session <conv-id>`; that only saves a draft, which appears as a card in your chat (a worker's in its project's chat) for you to send, edit or reject.

Whoever runs the collector reads what arrives in their own Lattice: put `{"collectorUrl": "https://…", "readToken": "…"}` in `~/.lattice-app/feedback-inbox.json` with mode 600, and a Feedback tab appears in the Inbox. Without that file there is no Feedback tab.

## Plugins

A plugin adds a feature to your own Lattice without it being part of Lattice for everyone: a page with a sidebar link, server routes and background work, sessions it starts, and confirm cards whose answer runs its code. Install one into `~/.lattice-app/plugins` (`npm install --prefix ~/.lattice-app/plugins <package>`), name it in `config.json` as `"plugins": ["<package>"]`, and restart Lattice. Settings → System lists the plugins Lattice found, and why any did not load.

A plugin runs with all of Lattice's access to your sessions, files and keys, so install only ones you trust. Lattice loads only the plugins `config.json` names, and only from `~/.lattice-app/plugins`. To write one, see [packages/plugin-kit](packages/plugin-kit/README.md).

## Personal settings

Agents refer to you as "the user" unless you set a name. Standing guidance you want every coordinator or worker to follow goes here too:

```json
{
  "user": {
    "name": "Sam",
    "coordinatorGuidance": "Ask before changing a public API.",
    "workerGuidance": "Run the project's tests before reporting.",
    "projects": ["my-app", "my-library"]
  }
}
```

`projects` gives session summaries a list of project names to match against.

## Repository layout

| Path | What it is |
|------|------------|
| `src/` | The Lattice server, CLI and web app |
| `packages/harness` | `@liggi/agent-ui-harness`: runs an agent CLI process and streams its events to a browser |
| `packages/toolkit` | `@liggi/agent-ui-toolkit`: React components for rendering agent tool calls |
| `packages/plugin-kit` | `@liggi/lattice-plugin-kit`: the plugin contract, React shims, theme names and build helper |

## Development

Building from a clone needs pnpm 10 as well as Node. Install pnpm with `npm install -g pnpm@10` or `brew install pnpm`. On Node 22–24 `corepack enable` also works; Node 25 and later no longer include corepack.

```bash
git clone https://github.com/Liggi/lattice-app.git lattice
cd lattice
pnpm install     # also builds the bundled harness and toolkit packages
pnpm build
pnpm start       # same as: node dist/cli.js serve
```

A clone uses the same `~/.lattice-app/` data folder as the npm package, so stop one before starting the other, or give the clone its own folder with `LATTICE_CONFIG_DIR`. Don't `npm link` the clone next to an installed `lattice-app`: both provide the `lattice-app` command. `pnpm pack:release` builds the npm tarball from a built clone. Each published version also gets a GitHub release tagged `v<version>` with short notes; that is what the Update dialog shows.

```bash
pnpm typecheck
pnpm lint
pnpm test:unit        # app unit tests
pnpm test:packages    # harness and toolkit tests
pnpm test             # Playwright behavioural tests (needs `npx playwright install`)
pnpm dev              # server with reload on change, from source
```

`pnpm dev` runs from `src/` under `tsx` and reloads on changes. A clone never checks for new versions; start it with `LATTICE_UPDATE_PREVIEW=0.12.0` to see the update notice, with sample notes and an Update button that installs nothing. On Linux, `pnpm service:setup` installs optional systemd user services; the other `service:*` scripts manage them.

## Licence

Apache License 2.0; see [LICENSE](LICENSE). The harness and toolkit packages are MIT-licensed; see their own LICENSE files. Lattice began as a fork of [CUI](https://github.com/wbopan/cui) by Wenbo Pan; see [NOTICE](NOTICE).
