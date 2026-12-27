/**
 * `lattice ask` — an agent puts a decision to the user as a card in its own
 * thread (and in the cross-project Inbox). The agent ends its turn as usual;
 * the user's tap arrives later as one line attributed to them.
 */

import fs from 'node:fs';
import path from 'node:path';
import { serverAuthHeaders } from './server-auth.js';
import { readServerAddress } from './session-commands.js';
import { ASK_IN_CHAT, DECISION_MAX_OPTIONS, DECISION_MIN_OPTIONS, renderDecisionListing, type DecisionListing, type DecisionOptionData } from '../types/decisions.js';
import {
  INBOX_REQUEST_KINDS,
  type InboxArtifact,
  type InboxMetric,
  type InboxRequestKind,
} from '../types/inbox-feed.js';

export const ASK_USAGE = `  lattice ask "<question>" --session <conv-id> [--thread <id>]
        --kind <go-ahead|decision|review|access|info>
        --context "<cold-read orientation fact>" [--context ...]
        [--priority-reason "<what is blocked>"]
        [--metric "<label>=<value>[:better|:worse]" ...]
        [--draft "<text>" | --draft-file <path>] [--draft-label "<label>"] [--draft-meta "<recipient>"] [--editable]
        [--image "<abs-path-or-url>[::<caption>]" ...]
        [--if-unanswered "<what happens and when>"]
        [--title "<short name for the choice>"] [--optional]
        [--recommendation "<who recommends what, and why>"]
        [--evidence "<what the options were checked against, and when>"] [--evidence ...]
        [--relies-on <decision id>,<decision id>]
        [--revises <card id> --change "<what is different>" [--blocking] | --separate]
        --option "<label>" --because "<what choosing it sets in motion>" [--recommended]
        --option … (${DECISION_MIN_OPTIONS} to ${DECISION_MAX_OPTIONS} options)
      Put a decision that is the user's to make in front of them as a card
      they answer with a tap, or in their own words. Use it rarely: only when
      you cannot go on without their call (do reversible prep like drafting a
      message or low-stakes internal plumbing first without asking).
      This is the only way a question reaches the user's Inbox: a coordinator
      posts it with --thread before handing that thread to them
      (lattice session note --thread <id> --owner user --waiting-on decision:...).
      ${ASK_IN_CHAT}
      All cards, including access requests, need ${DECISION_MIN_OPTIONS} to ${DECISION_MAX_OPTIONS} real choices.
      Cards are read cold in Inbox without opening chat, so Lattice enforces:
      - --kind and 1-3 plain-English --context bullets (no raw hashes, conv IDs,
        file paths, or "see chat" pointers);
      - --draft/--draft-file inline whenever asking to send/approve a message;
      - --image inline whenever the user has to see the options to choose (one
        captioned --image per option when comparing looks, markers, layouts or
        mockups; describing them in words is not enough). Repeat it for as many
        as the comparison needs: the card shows every one, in the order given;
      - one decision per card (split unrelated calls into separate asks).
      Quote text containing a $ amount with single quotes ('~$16 more') or
      write \\$16: in double quotes your shell replaces $16 with a parameter
      (empty in zsh, "6" in bash). It can also turn "$0.25" into
      "/bin/zsh.25". Write 'Spend $0.25?' to preserve the amount.
      The card replaces the closing question in your message; do not ask it in
      prose as well. Post it, write that message, then end your turn: the card
      shows below the message once the turn ends, not before. The answer
      arrives as a message from the user.
      Cards also stand in the user's Decisions list, per project and across
      them, until they are answered or taken down, so say what the list needs:
      - --title names the choice in a few words;
      - --recommendation says who recommends what and why, by name; --recommended
        alone shows as your own recommendation;
      - --optional is for a choice they may like to make that holds nothing up.
        It is listed for consideration and never counted as waiting on them;
      - --relies-on names the project decisions (their ids in session state) the
        options depend on. When one is replaced or retired the card is held
        back from the user and you are told to check it.
      Several cards can be up at once, one for each separate choice, so a new
      card replaces nothing by itself. To change a card, ask again whole with
      --revises <its id> --change "<what is different, for the user>": the new
      version takes its place and stays about the same thread. Asking about a thread you already ask about
      needs --separate, which says it is another choice. A card the user
      dismissed or set aside stays there through revisions until they bring it
      back.
      A message from the user is not a pick from the options. You judge what it
      does to the question. If it makes the options out of date (they want new
      styles first, say), hold it back with --recheck while you revise, and put
      it up again with --revises when the new options are ready. If it asks
      for a clarification or is about something else, leave the card up. In a
      project the card stays open through chat messages until you withdraw it,
      so when one plainly answers the question, act on it and withdraw the card
      with that as the reason. In any other session a chat message closes the
      card by itself: if the question still stands, post it again whole, with
      its images or draft. With several cards open in such a session, none is
      closed by a message, and you are told which they are.
      --because and --recommended belong to the --option before them. Workers ask
      their coordinator instead. A coordinator names the project thread the
      question is about with --thread, so the project lists that thread as
      waiting on the user, and the card closes if they dismiss it there.

  lattice ask --list --session <conv-id>
      Your questions still unresolved, with their ids and where the user has
      put each: waiting on them, for consideration, set aside, dismissed, or
      waiting for your changes.

  lattice ask --recheck [<card id>] --session <conv-id> --reason "<what changed>"
      Hold a card back from the user because what it says may no longer be
      true: the work moved on, the evidence is old, or they changed a
      requirement. It shows as in review, and its thread is yours again. Check
      it, then put it up again with --revises, or take it down.

  lattice ask --withdraw [<card id>] --session <conv-id> [--thread <id>] [--reason "<how it was settled>"]
      Take down an open question card, named by its id when you have several. When a question you asked is
      settled some other way (the user answered in chat or elsewhere, or the
      work made it moot), withdraw the card in the same turn. The card closes
      as withdrawn, with the reason under it; you are told nothing more, and
      the project thread it was about stays open and is yours again. Closing
      that thread withdraws its cards too.
`;

function fail(message: string): never {
  process.stderr.write(`lattice ask: ${message}\n`);
  process.exit(1);
}

function parseMetricFlag(raw: string): InboxMetric {
  const eq = raw.indexOf('=');
  if (eq <= 0) fail('--metric takes "<label>=<value>" (optionally ending in :better, :worse, or :neutral).');
  const label = raw.slice(0, eq).trim();
  let value = raw.slice(eq + 1).trim();
  let tone: InboxMetric['tone'];
  for (const suffix of ['better', 'worse', 'neutral'] as const) {
    if (value.endsWith(`:${suffix}`)) {
      tone = suffix;
      value = value.slice(0, -(suffix.length + 1)).trim();
      break;
    }
  }
  if (!label || !value) fail('--metric needs both a label and a value.');
  return { label, value, ...(tone ? { tone } : {}) };
}

function parseImageFlag(raw: string): { src: string; caption?: string } {
  const sep = raw.indexOf('::');
  const target = (sep >= 0 ? raw.slice(0, sep) : raw).trim();
  const caption = sep >= 0 ? raw.slice(sep + 2).trim() : undefined;
  if (!target) fail('--image needs a file path or URL.');
  const src = /^https?:\/\//i.test(target) || target.startsWith('/api/')
    ? target
    : `/api/images?path=${encodeURIComponent(path.resolve(target))}`;
  return { src, ...(caption ? { caption } : {}) };
}

export async function runAskCommand(args: string[]): Promise<void> {
  // In double quotes $0 expands to the shell name before we see argv.
  // Reject the damaged argument before sending the card for review.
  for (const arg of args) {
    const expanded = arg.match(/(?:^|[\s(~≈=])(-?(?:\/(?:[\w.-]+\/)*)?(?:zsh|bash|dash|sh|ksh)\.\d{2,})(?!\w|\.\d)/);
    if (expanded) {
      fail(`"${expanded[1]}" looks like a shell-expanded $0 amount. Retry with single quotes around the text, e.g. 'Spend $0.25?'.`);
    }
  }

  let session: string | undefined;
  let thread: number | undefined;
  let takeDown: 'withdraw' | 'recheck' | undefined;
  let list = false;
  const extra: Record<string, unknown> = {};
  const evidence: string[] = [];
  let reason: string | undefined;
  let requestKind: InboxRequestKind | undefined;
  let priorityReason: string | undefined;
  let ifUnanswered: string | undefined;
  const context: string[] = [];
  const metrics: InboxMetric[] = [];
  let draftBody: string | undefined;
  let draftLabel: string | undefined;
  let draftMeta: string | undefined;
  let draftEditable = false;
  const images: Array<{ src: string; caption?: string }> = [];
  const words: string[] = [];
  const options: DecisionOptionData[] = [];
  const last = (flag: string): DecisionOptionData => options.at(-1) ?? fail(`${flag} comes after the --option it belongs to.`);

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '-h' || arg === '--help') {
      process.stdout.write(`Usage:\n${ASK_USAGE}`);
      return;
    }
    if (arg === '--recommended') {
      last(arg).recommended = true;
      continue;
    }
    if (arg === '--editable') {
      draftEditable = true;
      continue;
    }
    if (arg === '--withdraw' || arg === '--recheck') {
      takeDown = arg === '--withdraw' ? 'withdraw' : 'recheck';
      continue;
    }
    if (arg === '--list') {
      list = true;
      continue;
    }
    if (arg === '--optional' || arg === '--blocking') {
      extra.optional = arg === '--optional';
      continue;
    }
    if (arg === '--separate') {
      extra.separate = true;
      continue;
    }
    if (arg === '--revises' || arg === '--change' || arg === '--title' || arg === '--recommendation') {
      const value = args[++i];
      if (value === undefined) fail(`${arg} needs a value.`);
      extra[arg.slice(2)] = value;
      continue;
    }
    if (arg === '--evidence') {
      const value = args[++i];
      if (value === undefined) fail('--evidence needs a value.');
      evidence.push(value);
      continue;
    }
    if (arg === '--relies-on') {
      const seqs = String(args[++i] ?? '').split(',').map((part) => Number(part.trim().replace(/^\[|\]$/g, '')));
      if (seqs.some((seq) => !Number.isInteger(seq) || seq <= 0)) fail('--relies-on takes the decision ids `session state` prints in brackets, separated by commas.');
      extra.reliesOn = seqs;
      continue;
    }
    if (arg === '--reason') {
      reason = args[++i];
      if (reason === undefined) fail('--reason needs a value.');
      continue;
    }
    if (arg === '--thread') {
      const value = Number(String(args[++i] ?? '').replace(/^\[|\]$/g, ''));
      if (!Number.isInteger(value)) fail('--thread takes the thread id `session state` prints in brackets.');
      thread = value;
      continue;
    }
    if (arg === '--kind') {
      const value = args[++i];
      if (!value || !(INBOX_REQUEST_KINDS as readonly string[]).includes(value)) {
        fail(`--kind must be one of ${INBOX_REQUEST_KINDS.join(', ')}.`);
      }
      requestKind = value as InboxRequestKind;
      continue;
    }
    if (arg === '--priority-reason') {
      priorityReason = args[++i];
      if (priorityReason === undefined) fail('--priority-reason needs a value.');
      continue;
    }
    if (arg === '--if-unanswered') {
      ifUnanswered = args[++i];
      if (ifUnanswered === undefined) fail('--if-unanswered needs a value.');
      continue;
    }
    if (arg === '--context') {
      const value = args[++i];
      if (value === undefined) fail('--context needs a value.');
      context.push(value);
      continue;
    }
    if (arg === '--metric') {
      const value = args[++i];
      if (value === undefined) fail('--metric needs a value.');
      metrics.push(parseMetricFlag(value));
      continue;
    }
    if (arg === '--draft') {
      const value = args[++i];
      if (value === undefined) fail('--draft needs a value.');
      draftBody = value;
      continue;
    }
    if (arg === '--draft-file') {
      const filePath = args[++i];
      if (!filePath) fail('--draft-file needs a path.');
      try {
        draftBody = fs.readFileSync(filePath, 'utf8');
      } catch (err) {
        fail(`could not read --draft-file "${filePath}": ${err instanceof Error ? err.message : String(err)}`);
      }
      continue;
    }
    if (arg === '--draft-label') {
      draftLabel = args[++i];
      if (draftLabel === undefined) fail('--draft-label needs a value.');
      continue;
    }
    if (arg === '--draft-meta') {
      draftMeta = args[++i];
      if (draftMeta === undefined) fail('--draft-meta needs a value.');
      continue;
    }
    if (arg === '--image') {
      const value = args[++i];
      if (value === undefined) fail('--image needs a file path or URL.');
      images.push(parseImageFlag(value));
      continue;
    }
    if (arg === '--session' || arg === '--option' || arg === '--because') {
      const value = args[++i];
      if (value === undefined) fail(`${arg} needs a value.`);
      if (arg === '--session') session = value;
      else if (arg === '--option') options.push({ label: value, consequence: '' });
      else last(arg).consequence = value;
      continue;
    }
    if (arg.startsWith('--')) fail(`unknown flag ${arg}.\n\nUsage:\n${ASK_USAGE}`);
    words.push(arg);
  }
  if (list) {
    if (!session) fail('--session is required: the cards are in that conversation\'s thread.');
    const { decisions } = await request(`${encodeURIComponent(session)}/decisions`) as { decisions: DecisionListing[] };
    process.stdout.write(decisions.length === 0 ? 'You have no unresolved questions.\n' : renderDecisionListing(decisions));
    return;
  }
  if (takeDown) {
    if (options.length > 0 || words.length > 1 || /\s/.test(words[0] ?? '')) fail(`--${takeDown} takes a card's id, or nothing when you have one card up; it takes no question or options.`);
    if (!session) fail('--session is required: the card is in that conversation\'s thread.');
    if (takeDown === 'recheck' && !reason?.trim()) fail('--recheck needs --reason "<what changed>".');
    const body = await request(`${encodeURIComponent(session)}/decisions/${takeDown}`, {
      ...(words[0] ? { id: words[0] } : {}), ...(thread !== undefined ? { thread } : {}), ...(reason ? { reason } : {}),
    }) as { id?: string; question?: string };
    process.stdout.write(takeDown === 'withdraw'
      ? `Withdrew your question "${body.question}". Its card is closed and nothing more comes of it.\n`
      : `Held back your question "${body.question}". The user is not being asked it. Check it, then put it up again with --revises ${body.id} --change "<what is different>", or take it down with --withdraw ${body.id}.\n`);
    return;
  }
  if (reason !== undefined) fail('--reason goes with --withdraw or --recheck.');
  if (draftBody !== undefined && images.length > 0) fail('pass either --draft/--draft-file or --image, not both.');
  const question = words.join(' ');
  if (!question.trim()) fail(`no question.\n\nUsage:\n${ASK_USAGE}`);
  if (!session) fail('--session is required: the card goes in that conversation\'s thread.');

  if (options.length === 0) fail(ASK_IN_CHAT);

  let artifact: InboxArtifact | undefined;
  if (draftBody !== undefined) {
    artifact = {
      kind: 'message',
      label: draftLabel?.trim() || 'Draft',
      ...(draftMeta?.trim() ? { meta: draftMeta.trim() } : {}),
      body: draftBody,
      ...(draftEditable ? { editable: true } : {}),
    };
  } else if (images.length > 0) {
    artifact = {
      kind: 'image',
      label: draftLabel?.trim() || (images.length > 1 ? 'Screenshots' : 'Screenshot'),
      ...(draftMeta?.trim() ? { meta: draftMeta.trim() } : {}),
      images,
    };
  }

  const body = await request(`${encodeURIComponent(session)}/decisions`, {
    question,
    options,
    ...(thread !== undefined ? { thread } : {}),
    ...(requestKind ? { requestKind } : {}),
    ...(priorityReason ? { priorityReason } : {}),
    ...(context.length > 0 ? { context } : {}),
    ...(metrics.length > 0 ? { metrics } : {}),
    ...(artifact ? { artifact } : {}),
    ...(ifUnanswered ? { ifUnanswered } : {}),
    ...(evidence.length > 0 ? { evidence } : {}),
    ...extra,
  }) as { id?: string; replaced?: string | null; notes?: string[] };
  process.stdout.write(
    `The question is on a card in your thread${body.id ? ` (${body.id})` : ''}. Now write your message and end your turn: the card shows below the message once your turn ends.`
    + ' The message does not ask the question again or mention the card. The answer arrives as a message from the user.'
    + (body.replaced ? ' It takes the place of the version before it.' : '')
    + (body.notes ?? []).map((note) => `\n${note}`).join('')
    + '\n',
  );
}

/** Posts `payload`, or reads when there is none. */
async function request(pathSuffix: string, payload?: unknown): Promise<unknown> {
  const { host, port } = readServerAddress();
  let response: Response;
  try {
    response = await fetch(`http://${host}:${port}/api/harness/${pathSuffix}`, {
      method: payload === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', ...serverAuthHeaders() },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    });
  } catch (error) {
    fail(`could not reach the Lattice server at ${host}:${port}: ${error instanceof Error ? error.message : String(error)}`);
  }
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) fail(body.error ?? `the server answered ${response.status}.`);
  return body;
}
