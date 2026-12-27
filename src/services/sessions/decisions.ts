/**
 * `lattice ask`: an agent's question to the user, as a card in its own thread,
 * and the user's answer, delivered back to it.
 *
 * The card is a `decision:asked` event in the thread's log; the agent ends its
 * turn as usual. The answer is a `decision:answered` event, which the thread
 * shows as the user's message, and an inbox row (`source: 'decision'`) handed
 * over at once, as a reaction is (`message-reactions.ts`). See
 * `types/decisions.ts` for the events and the fold.
 */

import { randomUUID } from 'node:crypto';
import { getHarnessSessionManager } from '../../harness/setup.js';
import { appendCustomHarnessEvent } from '../../harness/harness-custom-events.js';
import { getEvents } from '../../session-history/repository.js';
import {
  INBOX_REQUEST_KINDS,
  type InboxArtifact,
  type InboxMetric,
  type InboxRequestKind,
} from '../../types/inbox-feed.js';
import {
  DECISION_ACTION_RAN_EVENT,
  DECISION_ANSWERED_EVENT,
  DECISION_ASKED_EVENT,
  DECISION_MAX_OPTIONS,
  DECISION_MIN_OPTIONS,
  DECISION_DISMISSED_EVENT,
  DECISION_CHANGES_EVENT,
  DECISION_LATER_EVENT,
  DECISION_RESTORED_EVENT,
  DECISION_SETTLED_EVENT,
  DECISION_WITHDRAWN_EVENT,
  DECISION_WITHHELD_EVENT,
  DECISION_JUDGED_EVENT,
  ASK_IN_CHAT,
  isAwaitingDecision, whyClosed,
  isUnresolvedDecision,
  needsAnswer,
  topicOf,
  type DecisionActionData,
  type DecisionAnsweredData,
  type DecisionAskedData,
  type DecisionAsideData,
  type DecisionChangesData,
  type DecisionJudgedData,
  type DecisionOptionData,
  type DecisionState,
  type DecisionWithdrawnData,
  type DecisionWithheldData,
} from '../../types/decisions.js';
import { ConversationService } from './conversation-service.js';
import { repliedAt } from '../../types/held-replies.js';
import { readWorkerStates } from './worker-events.js';
import { enqueueInboxItem, withdrawInboxItem } from './session-inbox.js';
import { handOverNow } from './immediate-delivery.js';
import { UserName } from '../user-profile.js';
import { SERVER_NOTE_END, SERVER_NOTE_PREFIX } from '../../types/worker-events.js';
import { noteUserSent } from './project-needs-you.js';
import { noteInboxChanged, noteStatusChanged } from './session-status-changes.js';
import { decisionsIn, openDecisions, shownDecisions } from './open-decision.js';
import { appendProjectNote, readProjectState } from './project-state.js';
import { isNeedsYou } from '../../types/state-of-play.js';
import { withoutThreadRefs, type ProjectNotedData, type ProjectOpenThread } from '../../types/project-state.js';
import { pluginConfirmHandler } from '../plugins/plugin-registry.js';
import type { SessionManager } from '@liggi/agent-ui-harness/server';
import { anthropicClientFactory } from '../infrastructure/anthropic-client-factory.js';
import { isGenerationEnabled } from '../infrastructure/generation-gates.js';
import { createLogger } from '../infrastructure/logger.js';
import { bounceMessage, judgeCard, type JudgeCard, type JudgeVerdict } from './ask-judge.js';

export class DecisionError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export function isWorker(conversationId: string): boolean {
  const coordinator = ConversationService.getInstance().getConversation(conversationId)?.pickedUpFrom;
  return Boolean(coordinator && readWorkerStates(coordinator).some((worker) => worker.worker === conversationId));
}

export const WORKER_ASK_REFUSAL = 'Workers do not ask the user directly: nobody reads a worker\'s thread for questions. End your turn with "Question for front:" and your coordinator will decide or ask the user.';

/** Refuses what the card cannot show well: the reason is written for the agent that asked. */
export function checkQuestion(question: string, options: DecisionOptionData[], requestKind?: string): void {
  if (!question.trim()) throw new DecisionError('The question is empty.', 400);
  if (options.length === 1) {
    throw new DecisionError(`One option is not a choice. Give ${DECISION_MIN_OPTIONS} to ${DECISION_MAX_OPTIONS} options, or ask directly in chat.`, 400);
  }
  if (options.length === 0) {
    throw new DecisionError(`A ${requestKind ? `--kind ${requestKind} card` : 'decision'} has ${DECISION_MIN_OPTIONS} to ${DECISION_MAX_OPTIONS} options; this has none. ${ASK_IN_CHAT}`, 400);
  }
  if (options.length > DECISION_MAX_OPTIONS) {
    throw new DecisionError(`A decision has ${DECISION_MIN_OPTIONS} to ${DECISION_MAX_OPTIONS} options; this has ${options.length}. The user can always answer in their own words, so there is no need for an "other" option.`, 400);
  }
  const labels = new Set<string>();
  for (const option of options) {
    if (!option.label.trim()) throw new DecisionError('An option has no label.', 400);
    if (!option.consequence.trim()) throw new DecisionError(`Option "${option.label}" has no consequence. Say in one line what choosing it sets in motion (--because).`, 400);
    if (labels.has(option.label)) throw new DecisionError(`Two options are both "${option.label}".`, 400);
    labels.add(option.label);
  }
  if (options.filter((option) => option.recommended).length > 1) throw new DecisionError('Recommend one option at most.', 400);
}

export interface DecisionAskMeta {
  requestKind?: InboxRequestKind;
  priorityReason?: string;
  context?: string[];
  metrics?: InboxMetric[];
  artifact?: InboxArtifact;
  ifUnanswered?: string;
  title?: string;
  /** For consideration, holding nothing up; false makes a revision hold work up again. */
  optional?: boolean;
  recommendation?: string;
  evidence?: string[];
  /** Project decision seqs. */
  reliesOn?: number[];
}

/** Whether a card is a new choice or the next version of one the thread already asks. */
export interface DecisionPlacement {
  /** The id of the version it replaces. */
  revises?: string;
  /** What the revision changed, for the user. */
  change?: string;
  /** A new choice, though another is unanswered about the same thing. */
  separate?: boolean;
}

const VALID_REQUEST_KINDS = new Set<string>(INBOX_REQUEST_KINDS);

function normalizeMeta(meta?: DecisionAskMeta): Partial<DecisionAskedData> {
  if (!meta) return {};
  const out: Partial<DecisionAskedData> = {};
  if (meta.requestKind !== undefined) {
    if (!VALID_REQUEST_KINDS.has(meta.requestKind)) {
      throw new DecisionError(`--kind must be one of ${INBOX_REQUEST_KINDS.join(', ')}.`, 400);
    }
    out.requestKind = meta.requestKind;
  }
  const priorityReason = meta.priorityReason?.trim();
  if (priorityReason) out.priorityReason = priorityReason;
  const ifUnanswered = meta.ifUnanswered?.trim();
  if (ifUnanswered) out.ifUnanswered = ifUnanswered;
  if (meta.context && meta.context.length > 0) {
    const bullets = meta.context.map((line) => line.trim()).filter(Boolean).slice(0, 6);
    if (bullets.length > 0) out.context = bullets;
  }
  if (meta.title?.trim()) out.title = meta.title.trim();
  if (meta.recommendation?.trim()) out.recommendation = meta.recommendation.trim();
  if (meta.optional !== undefined) out.optional = meta.optional;
  const evidence = meta.evidence?.map((line) => line.trim()).filter(Boolean) ?? [];
  if (evidence.length > 0) out.evidence = evidence;
  if (meta.reliesOn?.length) out.reliesOn = [...new Set(meta.reliesOn)];
  if (meta.metrics && meta.metrics.length > 0) {
    const rows = meta.metrics
      .map((row) => ({
        label: row.label.trim(),
        value: row.value.trim(),
        ...(row.tone === 'worse' || row.tone === 'better' || row.tone === 'neutral' ? { tone: row.tone } : {}),
      }))
      .filter((row) => row.label && row.value)
      .slice(0, 8);
    if (rows.length > 0) out.metrics = rows;
  }
  if (meta.artifact) {
    const label = meta.artifact.label?.trim();
    if (!label) throw new DecisionError('An artifact needs a label.', 400);
    const kind = meta.artifact.kind;
    if (kind !== 'message' && kind !== 'text' && kind !== 'image' && kind !== 'table') {
      throw new DecisionError('Artifact kind must be message, text, image, or table.', 400);
    }
    const images = meta.artifact.images
      ?.map((img) => ({ src: img.src.trim(), ...(img.caption?.trim() ? { caption: img.caption.trim() } : {}) }))
      .filter((img) => img.src);
    out.artifact = {
      kind,
      label,
      ...(meta.artifact.meta?.trim() ? { meta: meta.artifact.meta.trim() } : {}),
      ...(meta.artifact.body !== undefined ? { body: meta.artifact.body } : {}),
      ...(meta.artifact.editable ? { editable: true } : {}),
      ...(images && images.length > 0 ? { images } : {}),
      ...(meta.artifact.table ? { table: meta.artifact.table } : {}),
    };
  }
  return out;
}

const RAW_CONVERSATION_ID_RE = /\bconv-[A-Za-z0-9_-]{6,}\b/;
const RAW_HEX_HASH_RE = /(?<![A-Za-z0-9_/#-])(?=[0-9a-f]*[a-f])(?=[0-9a-f]*[0-9])[0-9a-f]{7,40}\b/i;
const RAW_LOCAL_PATH_RE = /(?:^|[\s(`'"])((?:~|\/(?:Users|tmp|var|home|opt))\/[^\s`'")]+)/;
const RAW_SLACK_CHANNEL_RE = /(?<![\w#])#?C(?=[0-9A-Z]*[0-9])[0-9A-Z]{8,10}\b/;
// Pointers to text the user has to go and find. "In chat" alone also describes where future
// work will land ("a doc here in chat"), so it counts only in the question and context.
const PAST_CHAT_POINTER_SOURCE = String.raw`above\s+in\s+(?:the\s+)?chat|see\s+(?:above|chat|below)|(?:screenshots?|draft|text|wording)\s+(?:is|are)\s+(?:already\s+)?in\s+(?:the\s+)?chat|(?:posted|shown|listed|described|quoted)\s+above|in\s+my\s+(?:last\s+|earlier\s+|previous\s+)?(?:message|report|reply)`;
const PAST_CHAT_POINTER_RE = new RegExp(String.raw`\b(?:${PAST_CHAT_POINTER_SOURCE})\b`, 'i');
const CHAT_POINTER_RE = new RegExp(String.raw`\b(?:${PAST_CHAT_POINTER_SOURCE}|in\s+(?:the\s+)?chat|screenshots?\s+in\s+(?:the\s+)?chat|(?:draft|text)\s+in\s+(?:the\s+)?chat)\b`, 'i');
const VISUAL_POINTER_RE = /\b(?:screenshots?|images?|mock(?:-?ups?)?|mockups?|pictures?|visuals?|figures?|diagrams?|layouts?)\b/i;
const DRAFT_PERMISSION_SLIP_RE = /\b(?:draft|drafts|write|writes)\s+(?:a\s+|the\s+)?(?:short\s+|quick\s+)?(?:dm|direct\s+message|message|reply|replies|email|slack|note)\b[^.?!]{0,40}\bfor\s+(?:your\s+)?(?:ok|review|approval)\b|\bshould\s+(?:i|we)\s+draft\s+(?:a\s+|the\s+)?(?:short\s+|quick\s+)?(?:dm|message|reply|email|slack)\b|\bI(?:'ll)?\s+(?:draft|write)\s+(?:a\s+|the\s+)?(?:short\s+|quick\s+)?(?:dm|message|note|reply|email)\b|^draft\s+(?:a\s+|the\s+)?(?:short\s+|quick\s+)?(?:dm|message|note|reply|email)\s+to\b/i;
const SEND_MESSAGE_ASK_RE = /\b(?:send|post|reply\s+with|email)\s+(?:this|the|my|our|[A-Z][a-z]+'s)?\s*(?:short\s+|quick\s+|updated\s+|final\s+|two\s+|three\s+)?(?:dm|direct\s+message|message|reply|replies|draft|email|slack(?:\s+(?:dm|message|post|reply))?|note|announcement)\b|(?<!\b(?:the|a|an|this|that|my|our|your|their|its)\s+(?:[\w'-]+\s+)?)\b(?:send|post)\b[^?]{0,30}\b(?:dm|slack|reply|replies|email)\b|^reply\s+to\b/i;
// "Tell Sam that …": case-sensitive, so the name must be capitalised.
const TELL_SOMEONE_RE = /^Tell\s+[A-Z][\w'-]+(?:\s+and\s+[A-Z][\w'-]+)?\s+(?:that|about|to)\b/;
// A `?` that opens a URL query (`?ashindex`, `?a=1`) is not a question.
const QUESTION_MARK_RE = /\?(?![\w=&])/g;
// A quoted title with a `?` in it ('Ready to train?'), or a capitalised one after an article
// followed by a lowercase noun ("the Did it work? mock").
const QUOTED_QUESTION_RE = /(?<![\w])['"‘“][^'"’”]*\?[^'"’”]*['"’”](?![\w])/g;
const TITLE_QUESTION_RE = /\b(?:the|a|an|this|our|its)\s+[A-Z][^?]*\?(?=\s+[a-z])/g;
const BUNDLED_CLAUSE_RE = /,\s+and\s+(?:how|what|which|when|where|who|shall|should)\b/i;
const VISUAL_CHOICE_RE = /\b(?:(?<!-)layouts?|ui\s+(?:layout|design|option|variant|change|polish|restyle|direction)|looks?\s+better|which\s+(?:mock|screen|card|chart|figure|diagram|theme|palette|style)|which\s+(?:[\w'-]+\s+){0,2}(?:look|icons?|markers?|badges?)|as\s+(?:mocked(?:\s+up)?|shown)|mock\s+(?:agreed|approved|ok(?:ay)?)|from\s+(?:the\s+)?(?:[\w-]+\s+)?screenshots|in\s+the\s+mock(?:-?up|up)?|(?:the\s+)?mock(?:-?up|up)?\s+shows|revised\s+(?:[\w-]+\s+){0,3}mock(?:-?up|up)?|review\s+(?:the\s+)?(?:mock|screenshot|screenshots|visual|ui|figure|diagram|chart))\b/i;
// A "which" question whose context speaks of several pictures ("All three previews bring …") is between options the user has to see.
const PICTURED_OPTIONS_RE = /\b(?:all|both|these|the\s+(?:two|three|four)|two|three|four)\s+(?:[\w-]+\s+){0,2}(?:previews|mock-?ups|mocks|screenshots)\b/i;
const DEFER_OPTION_RE = /^(?:hold|not\s+now|wait|cancel|skip|neither|none|(?:keep|leave)\s+(?:it\s+|things\s+)?as\s+(?:it\s+|they\s+)?(?:is|are)|more\s+comments|tweak|pass|later|dismiss|no\b)/i;

/**
 * An amount whose number a shell removed before the CLI saw it. In double
 * quotes a shell expands `$16` as a parameter: bash reads `$1` and leaves
 * `6`, zsh reads the 16th argument and leaves nothing, so `"Spend ~$16 more"`
 * arrives as "Spend ~ more" (seen on a real card). What survives is an
 * approximation mark with no number after it, or empty brackets where
 * `($16)` was. Returns the text around the first one found.
 */
export function findShellEatenAmount(texts: string[]): string | null {
  for (const text of texts) {
    const match = SHELL_EATEN_AMOUNT_RE.exec(text);
    if (match) {
      const start = Math.max(0, text.lastIndexOf(' ', Math.max(0, match.index - 2)) + 1);
      const end = text.indexOf(' ', match.index + match[0].length + 1);
      return text.slice(start, end < 0 ? undefined : end).trim();
    }
  }
  return null;
}

const SHELL_EATEN_AMOUNT_RE = /(?:^|[\s(])~(?=\s+[^\d\s]|\s*[,.;:)?!]|$)|(?:^|\s)\(\s*\)/;

function findRawIdentifier(texts: string[]): string | null {
  for (const text of texts) {
    const conv = RAW_CONVERSATION_ID_RE.exec(text);
    if (conv) return conv[0];
    const hash = RAW_HEX_HASH_RE.exec(text);
    if (hash) return hash[0];
    const file = RAW_LOCAL_PATH_RE.exec(text);
    if (file) return file[1];
    const channel = RAW_SLACK_CHANNEL_RE.exec(text);
    if (channel) return channel[0];
  }
  return null;
}

/** Whether the card's attachment carries what a chat pointer refers to: an image for a visual, text otherwise. */
function attachmentCovers(pointerLine: string, artifact?: InboxArtifact): boolean {
  if (!artifact) return false;
  if (VISUAL_POINTER_RE.test(pointerLine)) return artifact.kind === 'image' && (artifact.images?.length ?? 0) > 0;
  if (artifact.kind === 'message' || artifact.kind === 'text') return Boolean(artifact.body?.trim());
  return artifact.kind === 'table' && (artifact.table?.rows.length ?? 0) > 0;
}

function countQuestions(question: string): number {
  const titlesRemoved = question.replace(QUOTED_QUESTION_RE, 'title').replace(TITLE_QUESTION_RE, (m) => m.slice(0, -1));
  return (titlesRemoved.match(QUESTION_MARK_RE) ?? []).length;
}

/**
 * Enforces the cold-read Inbox quality bar on agent `lattice ask` cards so the
 * user never has to leave Inbox to understand or decide. Pure; exported for tests.
 */
export function checkColdReadQuality(
  question: string,
  options: DecisionOptionData[],
  meta?: Partial<DecisionAskedData>,
): void {
  if (!meta?.requestKind) {
    throw new DecisionError(
      `Missing --kind. Classify what you are asking for (--kind ${INBOX_REQUEST_KINDS.join('|')}) so the Inbox shows why the user is being asked.`,
      400,
    );
  }

  const contextLines = (meta.context ?? []).map((line) => line.trim()).filter(Boolean);
  if (contextLines.length === 0 || contextLines.join(' ').length < 15) {
    throw new DecisionError(
      'Missing orientation (--context). The user reads this cold in Inbox without opening chat. Pass 1-3 short --context bullets in plain English explaining what this is about and why you need their call.',
      400,
    );
  }

  if (countQuestions(question) > 1 || BUNDLED_CLAUSE_RE.test(question)) {
    throw new DecisionError(
      'Ask one decision per card. Split unrelated questions into separate asks so each card has clear, independent options.',
      400,
    );
  }

  const userFacingTexts = [
    question,
    ...contextLines,
    ...options.flatMap((o) => [o.label, o.consequence]),
    ...(meta.priorityReason ? [meta.priorityReason] : []),
    ...(meta.ifUnanswered ? [meta.ifUnanswered] : []),
    ...(meta.title ? [meta.title] : []),
    ...(meta.change ? [meta.change] : []),
    ...(meta.recommendation ? [meta.recommendation] : []),
    ...(meta.evidence ?? []),
  ];
  const rawId = findRawIdentifier(userFacingTexts);
  if (rawId) {
    throw new DecisionError(
      `Remove raw IDs, hashes, or file paths ("${rawId}") from the card. Use plain names the user recognises cold from Inbox without opening chat.`,
      400,
    );
  }

  const eaten = findShellEatenAmount(userFacingTexts);
  if (eaten) {
    throw new DecisionError(
      `"${eaten}" has an amount with its number missing: your shell expanded a $ amount such as $16 inside double quotes before lattice ask received it. Put text that contains $ in single quotes, or write \\$16.`,
      400,
    );
  }

  const pointerChecks: [string, RegExp][] = [
    ...[question, ...contextLines].map((text): [string, RegExp] => [text, CHAT_POINTER_RE]),
    ...options.map((o): [string, RegExp] => [o.consequence, PAST_CHAT_POINTER_RE]),
  ];
  for (const [text, re] of pointerChecks) {
    const pointer = re.exec(text);
    if (pointer && !attachmentCovers(text, meta.artifact)) {
      throw new DecisionError(
        `Do not point the user back to chat ("${pointer[0]}"). They should never have to leave Inbox to decide: attach text inline with --draft/--draft-file or visuals with --image, or put the key facts directly in --context.`,
        400,
      );
    }
  }

  const hasDraft = Boolean(
    meta.artifact
    && (meta.artifact.kind === 'message' || meta.artifact.kind === 'text')
    && meta.artifact.body?.trim(),
  );
  if (!hasDraft) {
    for (const text of [question, ...options.flatMap((o) => [o.label, o.consequence])]) {
      const slip = DRAFT_PERMISSION_SLIP_RE.exec(text);
      if (slip) {
        throw new DecisionError(
          `Do not ask permission to draft a message ("${slip[0]}"). Draft it first without sending, then ask once with --draft inline so the user can approve or edit in one tap.`,
          400,
        );
      }
    }
  }

  const primaryOption = options.find((o) => o.recommended) ?? options[0];
  const asksToSend = (text: string) => SEND_MESSAGE_ASK_RE.test(text) || TELL_SOMEONE_RE.test(text);
  if (!hasDraft && (asksToSend(question) || (primaryOption && asksToSend(primaryOption.label)))) {
    throw new DecisionError(
      'This asks to send or approve a message, but no draft is attached. Pass the full text inline with --draft (or --draft-file) and --draft-meta "<recipient>" (add --editable if they might tweak it) so they can approve or edit right in Inbox.',
      400,
    );
  }

  const images = meta.artifact?.kind === 'image' ? (meta.artifact.images ?? []) : [];
  if (images.length >= 2 && images.some((img) => !img.caption?.trim())) {
    throw new DecisionError(
      'When attaching multiple images, give each one a caption (--image "<path>::<option label>") so the user can tell which visual matches which option.',
      400,
    );
  }
  if (VISUAL_CHOICE_RE.test(question) || (/\bwhich\b/i.test(question) && contextLines.some((line) => PICTURED_OPTIONS_RE.test(line)))) {
    if (images.length === 0) {
      throw new DecisionError(
        'This asks for a visual or UI judgment, but no image is attached. Attach screenshots inline with --image "<abs-path>::<caption>" so the user can judge without leaving Inbox.',
        400,
      );
    }
    const visualOptions = options.filter((o) => !DEFER_OPTION_RE.test(o.label.trim())).length;
    const needed = Math.min(visualOptions, 4);
    if (needed >= 2 && images.length < needed) {
      throw new DecisionError(
        `This compares ${visualOptions} visual options, but only ${images.length} image(s) are attached. Pass one captioned --image "<abs-path>::<caption>" for each choice (${needed} total) so the user can compare them in Inbox.`,
        400,
      );
    }
  }
}

const logger = createLogger('Decisions');

export interface AskJudgeDeps {
  judge: (card: JudgeCard) => Promise<JudgeVerdict>;
  record: (data: DecisionJudgedData) => void;
  now?: () => number;
}

/** After a bounce, the session's next ask within this long is put up whatever the judge says. */
const RETRY_WINDOW_MS = 60 * 60 * 1000;
const JUDGE_TIMEOUT_MS = 45_000;
const bouncedAt = new Map<string, number>();

/** Judges an agent's card, refusing it once with the judge's reasons; logs every verdict. `judged` is false when no verdict could be had. */
export async function screenAgentAsk(threadId: string, card: JudgeCard, deps: AskJudgeDeps): Promise<{ judged: boolean }> {
  const now = deps.now?.() ?? Date.now();
  const bounced = bouncedAt.get(threadId);
  const secondTry = bounced !== undefined && now - bounced < RETRY_WINDOW_MS;
  bouncedAt.delete(threadId);
  let verdict: JudgeVerdict;
  try {
    verdict = await deps.judge(card);
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    logger.warn('The cold-read judge failed, so the ask goes up unjudged', { threadId, error });
    deps.record({ question: card.question, outcome: 'judge-error', secondTry, error });
    return { judged: false };
  }
  const outcome = verdict.pass ? 'passed' : secondTry ? 'let-through' : 'bounced';
  deps.record({
    question: card.question,
    outcome,
    secondTry,
    pass: verdict.pass,
    knowledgeLevel: verdict.knowledgeNeeded.level,
    failed: Object.entries(verdict.items).filter(([id, answer]) => id !== 'A1' && answer === 'no').map(([id]) => id),
    model: verdict.model,
    effort: verdict.effort,
    costUsd: verdict.costUsd,
    ms: verdict.ms,
    imagesSent: verdict.imagesSent,
  });
  if (outcome !== 'bounced') return { judged: true };
  bouncedAt.set(threadId, now);
  throw new DecisionError(bounceMessage(verdict), 422);
}

function liveAskJudge(threadId: string): AskJudgeDeps {
  return {
    judge: (card) => {
      const client = anthropicClientFactory.getClient();
      if (!client) return Promise.reject(new Error('No Anthropic API key is configured'));
      return judgeCard(client, card, { signal: AbortSignal.timeout(JUDGE_TIMEOUT_MS) });
    },
    record: (data) => {
      const manager = getHarnessSessionManager();
      if (manager) appendCustomHarnessEvent(manager, threadId, DECISION_JUDGED_EVENT, data);
    },
  };
}

/**
 * Puts a plugin's card in the agent's thread. It carries `detail`, shown
 * verbatim, and the `action` its `runs` option sets off. It replaces only the
 * same action's card before it, so two versions of one draft cannot both be sent.
 */
export function askDecision(
  threadId: string,
  question: string,
  options: DecisionOptionData[],
  projectThread?: number,
  plugin?: { detail?: string; view?: string; action: DecisionActionData },
  meta?: DecisionAskMeta,
): { id: string; replaced: string | null } {
  const normalizedMeta = validateAsk(threadId, question, options, projectThread, plugin, meta);
  const before = plugin && [...decisionsIn(threadId).values()].find((decision) => isAwaitingDecision(decision)
    && decision.asked.action?.plugin === plugin.action.plugin && decision.asked.action.name === plugin.action.name);
  return writeAsk(threadId, question, options, projectThread, plugin, normalizedMeta, before ?? null);
}

/**
 * An agent's `lattice ask`: checked like any card, then, when
 * `generation.questionCheck` is on, read by the cold-read judge, which
 * refuses a card the user could not decide from the Inbox alone. The judge
 * bills the Anthropic API key, so it is off unless the user turns it on.
 * A refusal is given once: the session's next ask is put up whatever the judge
 * says, and a judge that cannot be reached lets the ask through. `notes` tell
 * the agent what it should know about a card that went up.
 */
export async function askAgentDecision(
  threadId: string,
  question: string,
  options: DecisionOptionData[],
  projectThread?: number,
  meta?: DecisionAskMeta,
  judge?: AskJudgeDeps,
  placement: DecisionPlacement = {},
): Promise<{ id: string; replaced: string | null; notes: string[] }> {
  const change = placement.change?.trim();
  const place = () => {
    const before = placeAsk(threadId, question, projectThread, placement);
    // A revision stays about the thread and in the group the choice was in, unless it says otherwise.
    const thread = projectThread ?? before?.asked.thread;
    return { before, thread, checked: { ...validateAsk(threadId, question, options, projectThread === before?.asked.thread ? undefined : projectThread, undefined, meta, change), ...(change ? { change } : {}) } };
  };
  const { before: seen, thread, checked } = place();
  const deps = judge ?? (isGenerationEnabled('questionCheck') ? liveAskJudge(threadId) : null);
  const judged = deps ? (await screenAgentAsk(threadId, { question, options, meta: checked }, deps)).judged : true;
  // Looked up again: the user may have answered, or the coordinator revised, while the judge read.
  const { before } = place();
  if (before?.changes && before.changes.inboxId !== seen?.changes?.inboxId) {
    throw new DecisionError(`${UserName()} asked for changes to ${named(before)} while this version was being checked: ${before.changes.text}\nRevise it with those made.`, 409);
  }
  const asked = writeAsk(threadId, question, options, thread, undefined, checked, before);
  const project = Boolean(ConversationService.getInstance().getConversation(threadId)?.coordinator);
  const state = decisionsIn(threadId).get(asked.id);
  const about = thread === undefined ? undefined : readProjectState(threadId).open.find((open) => open.seq === thread);
  const notes = [
    ...(judged ? [] : [`The check that reads each card as the user will could not run, so nobody has checked this one. Make sure it can be decided from the Inbox alone, with an image of each option if they have to see it; if not, revise it with --revises ${asked.id}.`]),
    ...(thread === undefined && project
      ? [`This card names no project thread. If it is about the project's work, revise it with --revises ${asked.id} --thread <id>, opening the thread first if there is none, and hand that thread over so the project lists it as waiting on the user.`] : []),
    ...(state?.dismissed ? [`${UserName()} dismissed this question, so the new version is kept in their History and they are not being asked. Only they can bring it back.`] : []),
    ...(state?.later ? [`${UserName()} set this question aside for later, so the new version waits there and they are not being asked now.`] : []),
    ...(before && state && !state.dismissed && !state.later && !state.asked.optional && about && !isNeedsYou(about)
      ? [`Thread [${about.seq}] is not waiting on the user. Hand it back with session note --thread ${about.seq} --owner user --waiting-on decision:"…".`] : []),
  ];
  return { ...asked, notes };
}

function sameWords(a: string, b: string): boolean {
  const plain = (text: string) => text.toLowerCase().replace(/\s+/g, ' ').trim();
  return plain(a) === plain(b);
}

/** How a refusal names one of the thread's questions, for the agent. */
function named(decision: DecisionState): string {
  const where = decision.dismissed ? ', dismissed by the user' : decision.later && !decision.later.byAgent ? ', set aside by the user for later'
    : decision.changes ? ', which the user wants changed' : decision.withheld ? ', withheld until you check it again' : '';
  return `"${decision.asked.question}" (${decision.asked.id}${where})`;
}

/**
 * The version a card replaces, or null for a new choice. Asking used to
 * replace whatever was unanswered, so an ask that looks like another version
 * of a choice still standing has to say which it is.
 */
function placeAsk(threadId: string, question: string, projectThread: number | undefined, placement: DecisionPlacement): DecisionState | null {
  const decisions = decisionsIn(threadId);
  if (placement.revises) {
    if (!placement.change?.trim()) throw new DecisionError('A revision says what changed: --change "<what is different, for the user>".', 400);
    const before = decisions.get(placement.revises);
    if (!before) throw new DecisionError(`This thread has no question ${placement.revises}. \`lattice ask --list\` shows them.`, 404);
    if (before.replaced) {
      const now = [...decisions.values()].find((decision) => decision.latest && topicOf(decision.asked) === topicOf(before.asked));
      throw new DecisionError(`That version has been replaced.${now ? ` The current one is ${named(now)}; read it before revising it.` : ' Ask it as a new question if it still stands.'}`, 409);
    }
    if (!isUnresolvedDecision(before)) throw new DecisionError(`${named(before)} is closed${before.answer !== null ? `: the answer was "${before.answer}"` : ''}. If something still has to be decided, ask it as a new question.`, 409);
    if (before.held) throw new DecisionError(`${UserName()} has just answered ${named(before)}; their reply is on its way to you.`, 409);
    if (before.asked.holdsTurn || before.asked.action) throw new DecisionError('That card cannot be revised: only one put up with lattice ask can.', 409);
    return before;
  }
  if (placement.change?.trim()) throw new DecisionError('--change goes with --revises <id>, the version it changes.', 400);
  const standing = [...decisions.values()].filter((decision) => isUnresolvedDecision(decision) && !decision.asked.holdsTurn && !decision.asked.action);
  const same = standing.find((decision) => sameWords(decision.asked.question, question));
  const near = same ?? (placement.separate ? undefined : standing.find((decision) => decision.asked.thread === projectThread));
  if (near) {
    throw new DecisionError(`${same ? 'You already ask that' : `You already ask something about ${projectThread === undefined ? 'no particular thread' : `thread [${projectThread}]`}`}: ${named(near)}. `
      + `If this is a new version of it, pass --revises ${near.asked.id} --change "<what is different, for the user>".`
      + `${same ? '' : ' If it is a different choice, pass --separate and both stay up.'}`
      + ' If the earlier one no longer has to be decided, take it down with --withdraw first.', 409);
  }
  return null;
}

function validateAsk(
  threadId: string,
  question: string,
  options: DecisionOptionData[],
  projectThread: number | undefined,
  plugin: { detail?: string; view?: string; action: DecisionActionData } | undefined,
  meta: DecisionAskMeta | undefined,
  change?: string,
): Partial<DecisionAskedData> {
  if (!ConversationService.getInstance().getConversation(threadId)) throw new DecisionError(`No conversation ${threadId}`, 404);
  if (isWorker(threadId)) throw new DecisionError(WORKER_ASK_REFUSAL, 409);
  const normalizedMeta = normalizeMeta(meta);
  checkQuestion(question, options, normalizedMeta.requestKind);
  if (!plugin) checkColdReadQuality(question, options, { ...normalizedMeta, ...(change ? { change } : {}) });
  if (plugin && !options.some((option) => option.label.trim() === plugin.action.runs)) {
    throw new DecisionError(`No option is labelled "${plugin.action.runs}", the one that runs the action.`, 400);
  }
  if (projectThread !== undefined && !readProjectState(threadId).open.some((thread) => thread.seq === projectThread && !thread.parked)) {
    throw new DecisionError(`--thread names one of this project's open threads; ${projectThread} is not one.`, 400);
  }
  if (normalizedMeta.reliesOn) {
    const inForce = new Set(readProjectState(threadId).decisions.map((decision) => decision.seq));
    const gone = normalizedMeta.reliesOn.filter((seq) => !inForce.has(seq));
    if (gone.length > 0) throw new DecisionError(`--relies-on names project decisions in force; ${gone.join(', ')} ${gone.length === 1 ? 'is not one' : 'are not'}. Read the current ones with session state.`, 409);
  }
  return normalizedMeta;
}

function writeAsk(
  threadId: string,
  question: string,
  options: DecisionOptionData[],
  projectThread: number | undefined,
  plugin: { detail?: string; view?: string; action: DecisionActionData } | undefined,
  normalizedMeta: Partial<DecisionAskedData>,
  before: DecisionState | null,
): { id: string; replaced: string | null } {
  const manager = getHarnessSessionManager();
  if (!manager) throw new Error('No harness session manager');
  const id = randomUUID();
  const title = normalizedMeta.title ?? before?.asked.title;
  const optional = normalizedMeta.optional ?? before?.asked.optional;
  const { optional: _optional, ...rest } = normalizedMeta;
  const inForce = before?.asked.reliesOn ? readProjectState(threadId).decisions.map((decision) => decision.seq) : [];
  const reliesOn = normalizedMeta.reliesOn ?? before?.asked.reliesOn?.filter((seq) => inForce.includes(seq));
  const data: DecisionAskedData = {
    id,
    topic: before ? topicOf(before.asked) : id,
    revision: before ? (before.asked.revision ?? 1) + 1 : 1,
    question: question.trim(),
    options: options.map((option) => ({
      label: option.label.trim(),
      consequence: option.consequence.trim(),
      ...(option.recommended ? { recommended: true } : {}),
    })),
    ...(projectThread !== undefined ? { thread: projectThread } : {}),
    ...(plugin && manager.getStatus(threadId) === 'idle' ? { shownAtOnce: true } : {}),
    ...(plugin?.detail ? { detail: plugin.detail } : {}),
    ...(plugin?.view ? { view: plugin.view } : {}),
    ...(plugin ? { action: plugin.action } : {}),
    ...rest,
    ...(title ? { title } : {}),
    ...(optional ? { optional: true } : {}),
    ...(reliesOn?.length ? { reliesOn } : {}),
  };
  if (!appendCustomHarnessEvent(manager, threadId, DECISION_ASKED_EVENT, data)) {
    throw new Error(`The question could not be written to ${threadId}`);
  }
  // Asking again brings back a thread that was put away without the question itself being the user's to bring back.
  if (before && !before.dismissed && (!before.later || before.later.byAgent)) unparkFor(threadId, data, 'Asked again');
  // A card shown at once is waiting on the user now; one that waits for its turn's end is announced there.
  if (data.shownAtOnce || before) noteInboxChanged(threadId);
  return { id: data.id, replaced: before?.asked.id ?? null };
}

function threadOf(threadId: string, seq: number | undefined): ProjectOpenThread | undefined {
  if (seq === undefined || !ConversationService.getInstance().getConversation(threadId)?.coordinator) return undefined;
  return readProjectState(threadId).open.find((thread) => thread.seq === seq);
}

function threadName(thread: ProjectOpenThread): string {
  return withoutThreadRefs(thread.name ?? thread.label ?? thread.text);
}

/** Whether the question's thread waits on the user, and no other question of its does. */
function waitsOnlyOn(threadId: string, asked: DecisionAskedData, thread: ProjectOpenThread | undefined): thread is ProjectOpenThread {
  return Boolean(thread && !asked.optional && isNeedsYou(thread) && ![...decisionsIn(threadId).values()]
    .some((other) => other.asked.id !== asked.id && other.asked.thread === thread.seq && (needsAnswer(other) || other.held)));
}

/** Puts the question's thread away with it, so the project does not go on waiting for an answer nobody will give. */
function parkFor(threadId: string, asked: DecisionAskedData, text: string): boolean {
  const thread = threadOf(threadId, asked.thread);
  if (!waitsOnlyOn(threadId, asked, thread)) return false;
  // Another question on it was answered since it was handed over: the coordinator goes on from that.
  const answered = repliedAt(getEvents(threadId, { types: [DECISION_ASKED_EVENT, DECISION_ANSWERED_EVENT, DECISION_SETTLED_EVENT] })).get(`t:${thread.seq}`);
  if (answered !== undefined && answered >= thread.waitingSince) return false;
  return appendProjectNote(threadId, { kind: 'park', text, by: 'user', ref: thread.seq, label: threadName(thread), withDecision: asked.id }) !== null;
}

function unparkFor(threadId: string, asked: DecisionAskedData, text: string): void {
  const thread = threadOf(threadId, asked.thread);
  if (thread?.parked) appendProjectNote(threadId, { kind: 'unpark', text, by: 'user', ref: thread.seq, label: threadName(thread), withDecision: asked.id });
}

/** Makes the question's thread the coordinator's move again: the question is not with the user any more. */
function takeThreadBack(threadId: string, asked: DecisionAskedData, nextAction: string): void {
  const thread = threadOf(threadId, asked.thread);
  if (!waitsOnlyOn(threadId, asked, thread)) return;
  appendProjectNote(threadId, { kind: 'update', text: '', by: 'coordinator', ref: thread.seq, owner: { kind: 'coordinator' }, waitingOn: null, nextAction, withDecision: asked.id });
}

function appendTo(threadId: string, type: string, data: unknown): void {
  const manager = getHarnessSessionManager();
  if (!manager) throw new Error('No harness session manager');
  if (!appendCustomHarnessEvent(manager, threadId, type, data)) throw new Error(`Could not write ${type} to ${threadId}`);
}

function changed(threadId: string): void {
  noteStatusChanged(threadId);
  noteInboxChanged(threadId);
}

function decisionIn(threadId: string, id: string): DecisionState {
  const decision = decisionsIn(threadId).get(id);
  if (!decision) throw new DecisionError('That question is not in this thread.', 404);
  return decision;
}

function answerable(threadId: string, id: string): DecisionState {
  const decision = decisionIn(threadId, id);
  const why = whyClosed(decision);
  if (why) throw new DecisionError(why, 409);
  return decision;
}

/**
 * A question Codex asked with `request_user_input_async`, which cannot be
 * refused with an error: the tool has already returned and Codex keeps its
 * turn open waiting for the reply. So it is not checked like `lattice ask`,
 * and a worker, which gets no card, is told why in its running turn instead.
 */
export async function recordCodexQuestion(threadId: string, data: DecisionAskedData): Promise<void> {
  const manager = getHarnessSessionManager();
  if (!manager) throw new Error('No harness session manager');
  if (!isWorker(threadId)) {
    appendCustomHarnessEvent(manager, threadId, DECISION_ASKED_EVENT, { ...data, topic: data.topic ?? data.id });
    noteInboxChanged(threadId);
    return;
  }
  const inboxId = enqueueInboxItem({ sessionId: threadId, source: 'decision', text: `Your question "${data.question}" was not shown to anyone. ${WORKER_ASK_REFUSAL}` });
  await handOverNow(threadId, inboxId);
}

/** The line the agent reads. */
function answerLine(question: string, answer: string, ownWords: boolean, correction: boolean): string {
  if (correction) return `${UserName()} changed their answer to your question "${question}". It is now: ${answer}`;
  return ownWords
    ? `${UserName()} answered your question "${question}" in their own words: ${answer}`
    : `${UserName()} answered your question "${question}": ${answer}`;
}

/**
 * Records the user's answer and hands it to the agent. Answering again is a
 * change of mind: an answer the agent has not read yet is taken back and
 * replaced; one it has read is followed by a correction. `edit` is text the
 * user changed in a plugin card's view, handed to its action.
 */
export async function answerDecision(threadId: string, decisionId: string, rawAnswer: string, edit?: string): Promise<{ delivered: 'answer' | 'replacement' | 'correction' }> {
  const manager = getHarnessSessionManager();
  if (!manager) throw new Error('No harness session manager');
  const answer = rawAnswer.trim();
  if (!answer) throw new DecisionError('The answer is empty.', 400);
  const decision = decisionIn(threadId, decisionId);
  if (decision.answer === null) answerable(threadId, decisionId);
  else if (!decision.latest) throw new DecisionError('Another question has been asked since, so this answer can no longer be changed here.', 409);
  const action = decision.asked.action;
  // Choosing the action again after it failed is a retry, not a repeat of the same answer.
  const retry = Boolean(action && answer === action.runs && !decision.actionRan);
  if (decision.answer === answer && !retry) return { delivered: 'answer' };
  if (action && actionsRunning.has(decisionId)) throw new DecisionError(`"${action.runs}" is already under way.`, 409);
  if (action && decision.actionRan) {
    throw new DecisionError(`"${action.runs}" has already been done and cannot be taken back.`, 409);
  }

  let correction = false;
  let replacement = false;
  if (decision.answer !== null) {
    const previous = getEvents(threadId, { types: [DECISION_ANSWERED_EVENT] })
      .map((event) => event.data as DecisionAnsweredData)
      .filter((data) => data.id === decisionId)
      .at(-1);
    replacement = Boolean(previous && withdrawInboxItem(previous.inboxId));
    correction = !replacement;
  }

  const ownWords = !decision.asked.options.some((option) => option.label === answer);
  const outcome = action && answer === action.runs ? await runAction(manager, threadId, decisionId, action, edit) : null;
  if (decision.later) unparkFor(threadId, decision.asked, 'Answered from Later');
  const line = answerLine(decision.asked.question, answer, ownWords, correction);
  const inboxId = enqueueInboxItem({ sessionId: threadId, source: 'decision', text: outcome ? `${line}\n${outcome}` : line });
  appendCustomHarnessEvent(manager, threadId, DECISION_ANSWERED_EVENT, { id: decisionId, answer, inboxId } satisfies DecisionAnsweredData);
  noteInboxChanged(threadId);
  // An answer is the user replying, so it clears Needs you as a typed message does.
  noteUserSent(manager, threadId);
  await handOverNow(threadId, inboxId);
  return { delivered: correction ? 'correction' : replacement ? 'replacement' : 'answer' };
}

/** Cards whose action is running now: a second tap while the first is still sending must not send again. */
const actionsRunning = new Set<string>();

/**
 * Runs a plugin card's action, once: a success is recorded before the agent
 * hears of it, so a second tap or a restart cannot run it again. A failure is
 * not recorded, and the agent is told, so it can offer a new card.
 */
async function runAction(manager: SessionManager, threadId: string, decisionId: string, action: DecisionActionData, edit?: string): Promise<string> {
  const handler = pluginConfirmHandler(action.plugin, action.name);
  if (!handler) return `Nothing was done: the ${action.plugin} plugin is not loaded, or has no "${action.name}" action.`;
  actionsRunning.add(decisionId);
  try {
    const result = await handler(action.payload, { conversationId: threadId, cardId: decisionId, ...(edit !== undefined ? { edit } : {}) });
    appendCustomHarnessEvent(manager, threadId, DECISION_ACTION_RAN_EVENT, { id: decisionId });
    return result;
  } catch (error) {
    return `It failed: ${error instanceof Error ? error.message : String(error)}`;
  } finally {
    actionsRunning.delete(decisionId);
  }
}

/**
 * The user declines to answer a question: the card goes to History as
 * dismissed, later versions of it included, until they restore it. The agent
 * is told in one line. A project thread that was only waiting on it is parked
 * with it; its workers carry on, unlike when the thread itself is dismissed
 * (`thread-dismissal.ts`).
 */
export async function dismissDecision(threadId: string, decisionId: string): Promise<void> {
  // A dismissal held in the panel (`held-replies.ts`) is the one that goes now.
  const { asked } = answerable(threadId, decisionId);
  const withThread = parkFor(threadId, asked, 'Its question was dismissed');
  appendTo(threadId, DECISION_DISMISSED_EVENT, { id: decisionId, withThread } satisfies DecisionAsideData);
  changed(threadId);
  await tellAgent(threadId, `${UserName()} dismissed your question "${asked.question}" without answering. That is not a choice between its options, so do not act on any of them`
    + ` and do not ask it again; only they can bring it back.${withThread ? ` Thread [${asked.thread}] is parked with it.` : ''}`);
}

/**
 * The user sets a question aside. The agent is not woken for it: nothing has
 * been decided, and the open questions it is shown say where this one is.
 */
export function deferDecision(threadId: string, decisionId: string): void {
  const decision = answerable(threadId, decisionId);
  if (decision.held) throw new DecisionError('Your answer to that question is already on its way.', 409);
  if (decision.later) return;
  const withThread = parkFor(threadId, decision.asked, 'Its question is set aside for later');
  appendTo(threadId, DECISION_LATER_EVENT, { id: decisionId, ...(withThread ? { withThread } : {}) } satisfies DecisionAsideData);
  changed(threadId);
}

/** The user wants the options changed first: the question waits on the agent until it is revised. */
export async function requestDecisionChanges(threadId: string, decisionId: string, rawText: string): Promise<void> {
  const text = rawText.trim();
  if (!text) throw new DecisionError('Say what should change.', 400);
  const { asked, later } = answerable(threadId, decisionId);
  if (later) unparkFor(threadId, asked, 'Changes asked for');
  takeThreadBack(threadId, asked, `Revise the choice "${asked.title ?? asked.question}": ${text}`);
  const line = `${UserName()} asked for changes to your question "${asked.question}" before choosing: ${text}\n`
    + `They have not chosen anything, and are not being asked until you revise it: lattice ask --revises ${decisionId} --change "<what changed>" with the whole card again. If it no longer has to be decided, take it down with lattice ask --withdraw ${decisionId} --reason "<why>".`;
  const inboxId = enqueueInboxItem({ sessionId: threadId, source: 'decision', text: line });
  appendTo(threadId, DECISION_CHANGES_EVENT, { id: decisionId, text, inboxId } satisfies DecisionChangesData);
  changed(threadId);
  await handOverNow(threadId, inboxId);
}

/** The user brings back a question they dismissed, set aside or asked to have changed. */
export async function restoreDecision(threadId: string, decisionId: string): Promise<void> {
  const decision = decisionIn(threadId, decisionId);
  if (!isUnresolvedDecision(decision)) throw new DecisionError(whyClosed(decision) ?? 'This question is closed.', 409);
  const { asked, dismissed, later } = decision;
  // Bringing back one that was put away leaves the changes asked for before that standing.
  const changes = dismissed ? null : decision.changes;
  if (!dismissed && !changes && !later) return;
  const unread = changes ? withdrawInboxItem(changes.inboxId) : false;
  appendTo(threadId, DECISION_RESTORED_EVENT, { id: decisionId });
  unparkFor(threadId, asked, 'Its question was brought back');
  if (changes && !decision.withheld) {
    const thread = threadOf(threadId, asked.thread);
    if (thread && !asked.optional) {
      appendProjectNote(threadId, { kind: 'update', text: '', by: 'user', ref: thread.seq, owner: { kind: 'user' }, waitingOn: { kind: 'decision', text: asked.question }, withDecision: decisionId });
    }
  }
  changed(threadId);
  if ((later && !dismissed && !changes) || unread) return;
  await tellAgent(threadId, `${UserName()} brought back your question "${asked.question}"${changes ? ', and no longer wants the changes they asked for' : ''}. `
    + (decision.withheld ? `It rests on something that changed (${decision.withheld.reason}), so check it and revise it with lattice ask --revises ${decisionId} before they see it.` : 'It is open again as it was; they have not answered it.')
    + (dismissed && decision.changes ? ` They still want the changes they asked for: ${decision.changes.text}` : ''));
}

async function tellAgent(threadId: string, text: string): Promise<void> {
  await handOverNow(threadId, enqueueInboxItem({ sessionId: threadId, source: 'decision', text }));
}

/** The question an agent means: the one it names, else the only one it has up. */
function agentsQuestion(threadId: string, options: { id?: string; thread?: number }, verb: string): DecisionState {
  if (!ConversationService.getInstance().getConversation(threadId)) throw new DecisionError(`No conversation ${threadId}`, 404);
  // One the user put away is left to them unless it is named.
  const standing = [...decisionsIn(threadId).values()].filter((decision) => isUnresolvedDecision(decision)
    && (decision.asked.id === options.id || !(decision.dismissed || (decision.later && !decision.later.byAgent))));
  const list = standing.map((decision) => `\n  ${named(decision)}`).join('');
  if (standing.length === 0) throw new DecisionError(`This thread has no open question to ${verb}.`, 404);
  const matching = standing.filter((decision) => (options.id === undefined || decision.asked.id === options.id)
    && (options.thread === undefined || decision.asked.thread === options.thread));
  if (matching.length === 0) throw new DecisionError(`${options.id ? `${options.id} is not one of this thread's open questions` : `No open question is about thread ${options.thread}`}. Open:${list}`, 409);
  if (matching.length > 1) throw new DecisionError(`Several questions are open, so name the one to ${verb} by its id:${list}`, 409);
  const [decision] = matching;
  if (decision.held) throw new DecisionError(`${UserName()} has already answered "${decision.asked.question}" from the panel; their reply is on its way to you.`, 409);
  if (decision.asked.holdsTurn) throw new DecisionError(`This question holds your turn open until it is answered, so you cannot ${verb} it.`, 409);
  return decision;
}

/**
 * The agent that asked takes its own question down, because it was settled
 * some other way (`lattice ask --withdraw`). The card closes as withdrawn,
 * which is not the user dismissing it, so nothing goes back to the agent. A
 * thread that was waiting on the user for it is the coordinator's again. Once
 * the user has answered, or an answer or dismissal is on its way from the
 * panel, the question is theirs.
 */
export function withdrawDecision(threadId: string, options: { id?: string; thread?: number; reason?: string } = {}): { id: string; question: string } {
  const { asked } = agentsQuestion(threadId, options, 'withdraw');
  withdraw(threadId, asked, options.reason?.trim());
  return { id: asked.id, question: asked.question };
}

function withdraw(threadId: string, asked: DecisionAskedData, reason?: string): void {
  takeThreadBack(threadId, asked, reason ? `Carry on now that "${asked.title ?? asked.question}" is settled: ${reason}` : `Carry on without the question "${asked.title ?? asked.question}"`);
  appendTo(threadId, DECISION_WITHDRAWN_EVENT, { id: asked.id, ...(reason ? { reason } : {}) } satisfies DecisionWithdrawnData);
  changed(threadId);
}

/** The agent holds its own question back because what it rests on may have changed (`lattice ask --recheck`). */
export function withholdDecision(threadId: string, options: { id?: string; thread?: number; reason: string }): { id: string; question: string } {
  const reason = options.reason.trim();
  if (!reason) throw new DecisionError('Say what has to be checked again: --reason "<what changed>".', 400);
  const { asked } = agentsQuestion(threadId, options, 'recheck');
  withhold(threadId, asked, reason);
  return { id: asked.id, question: asked.question };
}

function withhold(threadId: string, asked: DecisionAskedData, reason: string): void {
  takeThreadBack(threadId, asked, `Check the choice "${asked.title ?? asked.question}" again: ${reason}`);
  appendTo(threadId, DECISION_WITHHELD_EVENT, { id: asked.id, reason } satisfies DecisionWithheldData);
  changed(threadId);
}

/**
 * Keeps the questions in step with a note the coordinator made. A decision
 * one rests on being replaced or retired holds it back until it is revised;
 * closing its thread takes it down; parking the thread sets it aside, and
 * unparking brings it back. Returns a line for the coordinator about each
 * that is no longer asked.
 */
export function followProjectNote(threadId: string, note: Pick<ProjectNotedData, 'kind' | 'text' | 'ref' | 'supersedes' | 'movedTo'>): string[] {
  const lines: string[] = [];
  if (note.kind === 'park' || note.kind === 'unpark') {
    for (const decision of decisionsIn(threadId).values()) {
      const { asked, later, held } = decision;
      if (asked.thread !== note.ref || held) continue;
      if (note.kind === 'park' && isAwaitingDecision(decision) && !later) {
        appendTo(threadId, DECISION_LATER_EVENT, { id: asked.id, withThread: true, byAgent: true } satisfies DecisionAsideData);
        lines.push(`Your question "${asked.question}" is about that thread, so it is set aside with it.`);
      } else if (note.kind === 'unpark' && isAwaitingDecision(decision) && later?.byAgent) appendTo(threadId, DECISION_RESTORED_EVENT, { id: asked.id });
      else continue;
      changed(threadId);
    }
    return lines;
  }
  for (const { asked, held, withheld } of [...decisionsIn(threadId).values()].filter(isUnresolvedDecision)) {
    if (held || asked.holdsTurn) continue;
    if (note.kind === 'close' && asked.thread === note.ref) {
      withdraw(threadId, asked, note.text.trim() || 'Its thread was closed.');
      lines.push(`Your question "${asked.question}" was about that thread, so it has been taken down.${note.movedTo ? ' If it still has to be decided, ask it again from the project the thread moved to.' : ''}`);
      continue;
    }
    const gone = (note.kind === 'decision' || note.kind === 'retire') && !withheld && asked.reliesOn?.some((seq) => note.supersedes?.includes(seq));
    if (!gone) continue;
    withhold(threadId, asked, note.kind === 'decision' ? `A decision it relied on is now: ${note.text}` : `A decision it relied on no longer holds: ${note.text}`);
    lines.push(`Your question "${asked.question}" relied on that decision, so it is held back from the user. Check it, then revise it with lattice ask --revises ${asked.id} --change "<what changed>", or take it down with lattice ask --withdraw ${asked.id} --reason "<why>".`);
  }
  return lines;
}

/**
 * A reply that was held did not go, so the question is open again. While it was
 * held a note may have replaced a decision it relies on, or closed or parked
 * its thread (`followProjectNote` leaves a question with a held reply alone).
 */
export async function followMissedNotes(threadId: string, decisionId: string): Promise<void> {
  const decision = decisionsIn(threadId).get(decisionId);
  if (!decision || !isAwaitingDecision(decision) || !ConversationService.getInstance().getConversation(threadId)?.coordinator) return;
  const { asked } = decision;
  const state = readProjectState(threadId);
  const closed = state.closed.find((thread) => thread.seq === asked.thread);
  const gone = state.retired.find((old) => asked.reliesOn?.includes(old.seq));
  const parked = state.open.some((thread) => thread.seq === asked.thread && thread.parked);
  const replacement = gone && state.decisions.find((now) => now.seq === gone.retiredBy);
  const lines = closed ? followProjectNote(threadId, { kind: 'close', text: '', ref: closed.seq })
    : gone ? followProjectNote(threadId, { kind: replacement ? 'decision' : 'retire', text: replacement?.text ?? gone.text, supersedes: [gone.seq] })
      : parked && !decision.later ? followProjectNote(threadId, { kind: 'park', text: '', ref: asked.thread }) : [];
  if (lines.length > 0) await tellAgent(threadId, lines.join('\n'));
}

/** The question on this thread the user has put away, when nothing else on it is asked: only they bring it back. */
export function putAwayByUser(threadId: string, thread: number): DecisionAskedData | null {
  const about = [...decisionsIn(threadId).values()].filter((decision) => decision.asked.thread === thread && isUnresolvedDecision(decision));
  if (about.some((decision) => isAwaitingDecision(decision) && (!decision.later || decision.later.byAgent))) return null;
  return about.find((decision) => decision.dismissed || decision.later)?.asked ?? null;
}

/**
 * The user wrote to the thread from its composer. Returns the note that goes
 * in front of their message about the cards it leaves open, and closes the
 * one it answers, before the message is written, so the card sits above it.
 * `discusses` is the card a scene's composer was talking about. A card whose
 * turn is still running has not been seen, so it is left alone.
 */
export function noteUserMessage(manager: SessionManager, threadId: string, discusses?: string): string | null {
  if (discusses !== undefined) {
    const about = decisionsIn(threadId).get(discusses);
    const shown = about && isAwaitingDecision(about) && shownDecisions(threadId, [about]).length > 0;
    return shown ? stillAskingNote(about.asked.question) : null;
  }
  const open = openDecisions(threadId);
  const answered = open.filter(({ asked }) => !staysOpenInChat(threadId, asked, open.length));
  for (const { asked } of answered) appendCustomHarnessEvent(manager, threadId, DECISION_SETTLED_EVENT, { id: asked.id });
  if (answered.length > 0) noteInboxChanged(threadId);
  const left = open.filter((card) => !answered.includes(card)).map(({ asked }) => asked);
  return left.length > 0 ? chatWhileAskingNote(left) : null;
}

/**
 * Whether an ordinary chat message leaves the card up, for the agent to judge
 * what it does to the question. So it is for a project's card with options:
 * most of what the user typed while one was open asked about it or was about
 * something else (25 Dec 2026). So it is too when several are open, as the
 * message does not say which it answers. A question with nothing to choose is
 * answered by typing, and one that holds the turn has to be before anything goes on.
 */
export function staysOpenInChat(threadId: string, asked: DecisionAskedData, open = 1): boolean {
  return asked.options.length > 0 && !asked.holdsTurn && (open > 1 || Boolean(ConversationService.getInstance().getConversation(threadId)?.coordinator));
}

/** What the agent does with a card whose options the user's message has made out of date, or not. */
const FEEDBACK_ON_CARD = 'If it makes the options out of date (new styles wanted, say, or one ruled out), hold the card back with `lattice ask --recheck <id> --reason "<what changed>"`, revise the work, '
  + 'then put it up again with `lattice ask --revises <id> --change "<what is different>"`. If the choice no longer has to be made, take it down with `lattice ask --withdraw <id> --reason "<why>"`. '
  + 'If it asks for a clarification or is about something else, leave the card up as it is.';

/**
 * Goes in front of an ordinary chat message written while cards are open.
 * Unlike talk about a card from a scene, it can be the answer: the user often
 * types one in Chat.
 */
export function chatWhileAskingNote(open: ReadonlyArray<Pick<DecisionAskedData, 'id' | 'question'>>): string {
  const which = open.length === 1
    ? `Your question "${open[0].question}" (${open[0].id}) is still open on its card`
    : `Your questions ${open.map((asked) => `"${asked.question}" (${asked.id})`).join(', ')} are still open on their cards`;
  return `${SERVER_NOTE_PREFIX} ${which}, and ${UserName()} wrote this in the chat instead of answering there. It does not pick an option by itself, so read ${open.length === 1 ? 'which it is' : 'which of them, if any, it is about'}. `
    + 'If it plainly answers one, act on it, take that card down with `lattice ask --withdraw <id> --reason "<their answer>"`, and update its project thread. '
    + `${FEEDBACK_ON_CARD}]\n${SERVER_NOTE_END}\n`;
}

/**
 * Goes in front of a message the user sent about an open card without
 * answering it, so that a "yes" in it isn't taken for the answer. Whether it
 * makes the options out of date is the agent's to judge.
 */
export function stillAskingNote(question: string): string {
  return `${SERVER_NOTE_PREFIX} ${UserName()} is talking about your question "${question}", which is still open. This message is not the answer to it: `
    + `${UserName()} answers on the card. Reply to what it says, and don't act on the choice yet. You judge whether it changes the options. `
    + `${FEEDBACK_ON_CARD}]\n${SERVER_NOTE_END}\n`;
}
