# @liggi/lattice-plugin-kit

What a Lattice plugin is built against: the contract's types, the shims that
give a plugin the page's own React, Lattice's colour and font names for
Tailwind, and a build helper.

A plugin runs inside Lattice with all of its access to your sessions, files
and keys. There is no sandbox.

## A plugin's package

```json
{
  "name": "my-lattice-plugin",
  "version": "1.0.0",
  "type": "module",
  "lattice": { "id": "my-plugin", "api": 1, "server": "dist/server.js", "web": "dist/web.js", "css": "dist/web.css" }
}
```

`id` names its routes (`/api/plugins/<id>`), pages (`/p/<id>`) and data
folder (`~/.lattice-app/plugin-data/<id>`). Each entry is optional.

## Server

```ts
import type { LatticePluginHost } from '@liggi/lattice-plugin-kit';

export default function activate(host: LatticePluginHost) {
  host.router.get('/status', (_req, res) => res.json({ ok: true }));
  const timer = setInterval(poll, 5_000);
  host.onStop(() => clearInterval(timer));

  // An agent runs: lattice plugin my-plugin draft --session <conv> --to x <<'EOF' … EOF
  host.command('draft', ({ session, args, text }) => {
    host.confirm.ask(session, {
      question: `Send this to ${args.to}?`,
      detail: text,
      options: [{ label: 'Send', consequence: 'It is sent.' }, { label: "Don't send", consequence: 'Nothing is sent.' }],
      runs: 'Send',
    }, { name: 'send', payload: { to: args.to, text } });
    return 'The draft is on a card. End your turn.';
  });
  host.confirm.handle('send', async (payload) => { /* send it */ return 'Sent.'; });
}
```

A card's action runs once, when the user chooses `runs` on the Lattice page,
and survives a restart. A card can name a `view` that the web entry draws in
place of `detail` (`web.cardView(name, Component)`); the view can hand the
action text the user edited (`setEdit`, read as `context.edit`) and stop the
action with a reason (`blockRuns`). `host.keys.get('slack')` reads the Slack
token the user saved with `lattice keys import`. `host.sessions.create({ message, title })` starts a
session named `title`, for work the plugin kicks off itself. When the user
clicks something to start a session about an item, call
`web.startSession(origin)` instead (see below). Write a command into an agent's instructions as
`${host.cli} plugin my-plugin draft`: agents' shells do not have `lattice` on
PATH.

Agents in other sessions learn about a command from a skill:
`host.skill({ name, description, body })` in `activate` gives every Claude
and Codex session Lattice starts a skill (`lattice:<name>` in Claude), written
when the server starts. Keep anything that changes while Lattice runs out of
the body, and have the agent ask a command for it.

## Web

```tsx
import type { LatticeWebHost } from '@liggi/lattice-plugin-kit';

export default function activate(web: LatticeWebHost) {
  web.page('/', MyPage, { title: 'My plugin' });
  web.sidebarLink({ label: 'My plugin', path: '/', icon: MyIcon, useBadge: () => '3 new' });
}
```

The web entry is imported by the page at runtime, so it must be one bundled
module that imports `react` without bundling it; the build helper does that.
Its stylesheet starts with:

```css
@import "@liggi/lattice-plugin-kit/plugin.css";
@source "./";
```

Its classes apply only on the plugin's own pages, where `bg-surface-2`,
`text-fg-3` and the rest mean what they mean in Lattice.


### Starting a session from an item

When the user clicks "Dig in", "Discuss" or the like on an item, call
`web.startSession({ source, label, context, href?, title? })`. It opens the
New screen with the item shown above an empty composer; the user picks
Project or Session and the model as for any new session, and types their own
first message or sends none. `context` goes in the session's preamble, not in
their message.

You do not know what the user wants to do with the item: ask about it, change
it, act on it. So `context` says only what they clicked and gives the exact
command that prints the item and its evidence, e.g. "You clicked Dig in on the
Feed story "…". `${cli} plugin feed show --id s-1` prints it with every
source event." No instructions, no summary in place of the item, no assumed
task. Keep the item readable after your own data moves on (Feed snapshots a
story when Dig in is clicked).

## Build

```sh
lattice-plugin-build --server src/server.ts --web src/web.tsx --css src/web.css
```

`test/fixtures/plugins/hello-plugin` in the Lattice repo is a small complete
example.
