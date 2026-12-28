/**
 * How a session is named outside its own page (Jobs, Inbox), as the sidebar
 * names it: the user's name, the project's, the mission, the purpose, and
 * only then the first line of the prompt. A bare link is never a name: a
 * session started by pasting a Lattice or PR link would otherwise be titled
 * by the URL.
 */

/** What the sidebar calls a session nothing has named yet. */
export const UNNAMED_SESSION = 'New session';

/** True for text that is only a link (`https://…/c/conv-…`, `www.…`), with nothing a reader could go by. */
export function isBareLink(text: string): boolean {
  return /^<?(?:[a-z][a-z0-9+.-]*:\/\/|www\.)\S+>?$/i.test(text.trim());
}

export interface SessionNameParts {
  customName?: string | null;
  projectName?: string | null;
  mission?: string | null;
  purpose?: string | null;
  initialPrompt?: string | null;
  /** The local topic from the user's requests (services/sessions/session-topic.ts), when the caller has it. */
  topic?: string | null;
}

/**
 * The session's readable name, or null when it has none yet: a name the user
 * gave, the project's name, a generated mission or purpose, then the local
 * topic of the request (or, with no topic yet, what kind of link it was).
 */
export function sessionTitle(parts: SessionNameParts): string | null {
  const topic = parts.topic ?? requestTopic(parts.initialPrompt) ?? linkLabel(parts.initialPrompt);
  for (const candidate of [parts.customName, parts.projectName, parts.mission, parts.purpose, topic]) {
    const text = candidate?.trim();
    if (text && !isBareLink(text)) return text;
  }
  return null;
}

// ---------------------------------------------------------------------------
// A topic made on this machine from what the user asked, for sessions nothing
// has named. No model call: it trims the request to its subject, so it costs
// nothing and is the same every time it is read.
//
// It works by word class rather than by phrase. Each sentence's leading run of
// framing words (greetings, pronouns, "can you", "I was wondering if", "is
// there a way to", vague verbs like "check" or "look at") is skipped, and the
// topic starts at the first word that names something. A sentence made only of
// framing words ("Hey, can you help me with something?") gives no topic, so
// the next sentence or request is read instead.

/**
 * Words that frame a request without naming its subject: function words,
 * pronouns, auxiliaries and modals, greetings and acknowledgements, words that
 * ask ("wondering", "possible", "way"), and verbs that ask for work without
 * saying on what ("check", "fix", "look", "pick up").
 */
const FRAMING = new Set(`
a an the and or but nor so if whether than as while not of to in on for with at by from about into onto over up out off
regarding re around between under
i im ive me my mine we us our you your yours he she they them their it its this that these those there here
something anything everything thing things stuff one ones bit lot little some any all
is are was were be been being am do does did done doing have has had having get gets got getting
can could would will shall should may might must
what which who whom whose why how where when
hey hi hello hiya yo hmm hm um uh oh ah sorry apologies dumb silly stupid morning afternoon evening ok okay right well yes yeah yep no nope sure thanks thank cheers please pls
great perfect cool nice good fine sounds lgtm also too just really actually basically quickly quick small another more
again still yet now then anyway maybe perhaps possibly possible probably kind sort
wonder wondering wondered think thinking thought hope hoping hoped idea mind
want wanted wants need needed needs like love try trying tried able let lets know tell ask asking asked
question questions favour favor hand sec minute moment way ways chance
help helping helped look looking looked see seeing check checking checked fix fixing review handle sort sorted pick take taking
go going continue carry finish work working dig deal figure tackle investigate explore
attached below above following
`.split(/\s+/).filter(Boolean));

/** Framing verbs that, said straight before the subject, belong to the topic ("Fix login", "Review onboarding"). */
const WORK_VERBS = new Set(['fix', 'check', 'review', 'investigate', 'explore', 'tackle', 'handle', 'finish', 'continue']);

/** Words that may lead a topic into its subject ("our pricing page", "the sidebar"). */
const LEAD_IN = new Set(['the', 'a', 'an', 'our', 'my', 'your', 'their', 'its', 'this', 'these', 'those']);

/** Words a topic may start or end on only when nothing better is left. */
const ARTICLE = new Set(['the', 'a', 'an']);

const PHRASE_BREAK = new Set(['for', 'in', 'into', 'on', 'with', 'to', 'at', 'by', 'from', 'so', 'before', 'after', 'when', 'where', 'while', 'because', 'and', 'but', 'which', 'that']);

const TOPIC_WORDS = 10;
const TOPIC_CHARS = 60;

/** A word as FRAMING lists it: lower case, straight apostrophes, no surrounding punctuation, no "'s"/"'d"/"n't" endings. */
function bare(word: string): string {
  return word.toLowerCase().replace(/[’‘]/g, "'").replace(/^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu, '').replace(/'(?:s|d|ll|re|ve|m|t)$|n't$/, '');
}

function framing(word: string): boolean {
  const w = bare(word);
  return w === '' || FRAMING.has(w);
}

const KEY_PREFIX = /^(?:sk|pk|rk|gh[pousr]|github_pat|glpat|xox[a-z]|xapp|npm|hf|AKIA|ASIA|AIza|ya29|eyJ)[-_.]?[\w-]{8,}/;
/** Whether a word has the shape of a key, token or password rather than of a name. */
function looksSecret(word: string): boolean {
  const w = word.replace(/^[^\p{L}\p{N}]+/u, '');
  if (KEY_PREFIX.test(w) || /^[^\s:]+:(?!\d+\W*$)\S*\d/.test(w)) return true;
  if (/[a-z]/.test(w) && /[A-Z]/.test(w) && /\d/.test(w) && w.length >= 8 && (w.match(/\d+/g)?.length ?? 0) > 1) return true;
  return w.split(/[-_./+=:]+/).some((part) => (part.length >= 10 && /\d/.test(part) && /[a-z]/i.test(part))
    || /^[a-z\d]{24,}$/i.test(part) || (part.length >= 14 && (part.match(/[a-z][A-Z]/g)?.length ?? 0) > 3));
}

const SECRET_NAME = String.raw`(?:\w*(?:password|passwd|pwd|passcode|passphrase|secret|token|credentials?|api[ _-]?key|(?:access|private)[ _-]?key)\w*|pin)`;
/** "My password is …", "API_KEY=…", with what follows to the end of the sentence. */
const TOLD_SECRET = new RegExp(String.raw`\b${SECRET_NAME}(?:\s+(?:is|are|was)\b|\s*[:=])[^\n]*?(?=[.!?](?:\s|$)|\n|$)`, 'gi');
/** "Set the password to …", "change the router's token for guests to …", with what follows to the end of the sentence. */
const SET_SECRET = new RegExp(String.raw`\b((?:re)?(?:set|chang|updat|switch)\w*\s+(?:\S+\s+){0,4}?${SECRET_NAME}(?:\s+(?:for|on|of|in)(?:\s+\S+){1,4}?)?)\s+(?:back\s+)?to\b[^\n]*?(?=[.!?](?:\s|$)|\n|$)`, 'gi');
/** "password hunter2": the next word, when it is not a plain one. */
const NEXT_SECRET = new RegExp(String.raw`\b(${SECRET_NAME})\s+(?=\S*[\d!@$%^&*])\S+`, 'gi');

/** A name is shown in more places than the message it is read from (Jobs, Inbox, the browser's tab), so nothing that could be a secret goes into it. */
function withoutSecrets(text: string): string {
  return text
    .replace(/-----BEGIN [\s\S]*?(?:-----END [^\n]*|$)/g, ' ')
    .replace(TOLD_SECRET, ' ')
    .replace(SET_SECRET, '$1')
    .replace(NEXT_SECRET, '$1')
    .replace(/\S+/g, (word) => (looksSecret(word) ? ' ' : word));
}

/** The text a reader would read: no code, links, secrets, markdown or quoted blocks. */
function readableText(text: string): string {
  return withoutSecrets(text
    .replace(/```[\s\S]*?(?:```|$)/g, ' ')
    .replace(/^>.*$/gm, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<?(?:[a-z][a-z0-9+.-]*:\/\/|www\.)\S+>?/gi, ' ')
    // Links written without their "https://".
    .replace(/\S*[?&][\w.-]+=\S*|\b[\w-]+(?:\.[\w-]+)+(?::\d+)?[/?#]\S*/g, ' '))
    .replace(/`([^`]*)`/g, '$1')
    .replace(/[*_#]+/g, '')
    // Lines stay apart: a line break ends a thought as a full stop does.
    .replace(/[ \t]+/g, ' ')
    .trim();
}

/** Where a clause ends: a dash, semicolon or colon, ", and/but/so…", "because", "so that", or " and " starting a new instruction. */
const CLAUSE_END = /\s+[—–-]\s+|;\s*|:\s+|,\s+(?:and |but |so |because |which |then )|\s+(?:and|but)\s+(?=I(?:['’]\w+)?\s)|\s+(?:so that|because|so I can|so we can|and then)\s+|,?\s+and (?=(?:make|fix|get|keep|also|see|tell|let|send|ship|write|add|update|check|please)\b)/i;

/** Someone saying who they are, which the first screen invites: "I'm a teacher", "My name's Sam", "I live in York". What they want may follow. */
const INTRODUCTION = /^(?:(?:[Hh]i|[Hh]ey|[Hh]ello)\b[\s,!]*)?(?:[Mm]y name(?:['’]s| is) |I(?:['’]m| am) (?:an? (?!(?:bit|little|few)\b)|[A-Z][a-z]+(?=$|[.,!]| and\b))|I (?:live|study|teach|work (?!on\b|out\b)))/;
const CLAUSE = /^.*?(?:[,;]\s*|\s+(?:and|but|so)\s+|$)/;

function afterIntroduction(sentence: string): string {
  let rest = sentence;
  while (INTRODUCTION.test(rest)) rest = rest.replace(CLAUSE, '');
  return rest;
}

/** "That thread is about X", "This one's regarding X": a short lead that points at the subject. */
const POINTER = /^(?:\S+\s+){0,3}?(?:is|was|'s|’s)\s+(?:all\s+)?(?:about|regarding|re:?)\s+/i;

/** The number of words in a clause that name something. */
function weight(clause: string): number {
  return clause.split(/\s+/).filter((w) => !framing(w)).length;
}

/**
 * The topic of one sentence, or null when it is only framing. A sentence of
 * several clauses ("I'm not sure what's best, but the export drops the
 * timezone") is titled by the clause that names the most.
 */
function sentenceTopic(sentence: string): string | null {
  const clauses = sentence.split(/,\s+(?=(?:but|and|so|although|though|however|basically|anyway)\b)/i);
  const best = clauses.reduce((top, clause) => (weight(clause) > weight(top) ? clause : top), clauses[0]);
  return clauseTopic(best.replace(/^(?:but|and|so|although|though|however|basically|anyway)\b[\s,]*/i, ''));
}

function clauseTopic(clause: string): string | null {
  const words = clause.replace(POINTER, '').split(/\s+/).filter(Boolean);
  const first = words.findIndex((w) => !framing(w));
  if (first < 0) return null;
  // Lead in from the subject's own determiner, and from a work verb said straight before it.
  let start = first;
  while (start > 0 && LEAD_IN.has(bare(words[start - 1]))) start -= 1;
  if (start > 0 && WORK_VERBS.has(bare(words[start - 1]))) start -= 1;
  while (start < first && ARTICLE.has(bare(words[start]))) start += 1;
  let topic = words.slice(start).join(' ');
  // The first clause, without trailing punctuation.
  topic = (topic.split(CLAUSE_END)[0] ?? topic).replace(/[\s.!?,:;"'()-]+$/, '').replace(/^[\s,:;"'(-]+/, '');
  let kept = topic.split(/\s+/).filter(Boolean);
  if (kept.length === 0) return null;
  // Up to TOPIC_WORDS words and TOPIC_CHARS characters; a topic cut short
  // ends at its last phrase break rather than mid-phrase ("… page for the marketing").
  const all = kept;
  const whole = all.length;
  while ((kept.length > TOPIC_WORDS || kept.join(' ').length > TOPIC_CHARS) && kept.length > 1) kept = kept.slice(0, -1);
  // Already whole when the next word begins a phrase ("… sorts holiday photos" before "into folders"), unless that is "to" ("… doesn't seem" before "to work").
  const next = bare(all[kept.length] ?? '');
  if (kept.length < whole && (next === 'to' || !PHRASE_BREAK.has(next))) {
    const at = kept.reduce((last, w, i) => (i >= 3 && PHRASE_BREAK.has(bare(w)) ? i : last), -1);
    if (at > 0) kept = kept.slice(0, at);
  }
  // Never end on a dangling framing word ("Fix the login bug in the").
  while (kept.length > 1 && framing(kept[kept.length - 1]) && !WORK_VERBS.has(bare(kept[kept.length - 1]))) kept.pop();
  const short = kept.join(' ').replace(/[\s,:;-]+$/, '');
  if (!short) return null;
  return short.charAt(0).toUpperCase() + short.slice(1);
}

/**
 * A short topic for a request, or null when it says nothing yet (a greeting,
 * "can you help me with something?", a bare link): the first sentence that
 * names something, from its subject to the end of its first clause.
 */
export function requestTopic(text: string | null | undefined): string | null {
  if (!text) return null;
  const sentences = readableText(text).split(/(?<=[.!?])\s+|\s*\n+\s*/).map((s) => s.trim()).filter(Boolean);
  // A one-word sentence ("Hmm.", "Deploy.") titles the request only when no later sentence says more.
  let single: string | null = null;
  for (const sentence of sentences) {
    const topic = sentenceTopic(afterIntroduction(sentence));
    if (topic && topic.includes(' ')) return topic;
    single ??= topic;
  }
  return single;
}

/** Readable words from a link's path segment ("q3-pricing-plan-1a2b3c…" → "Q3 pricing plan"), or null when it is only an identifier. */
function slugWords(segment: string | undefined): string | null {
  if (!segment) return null;
  let decoded = segment;
  try { decoded = decodeURIComponent(segment); } catch { /* keep as is */ }
  const words = decoded.replace(/\.[a-z0-9]{1,5}$/i, '').split(/[-_+\s.]+/).filter(Boolean)
    // Identifiers: long hex or digit runs, or a mix of letters and digits longer than a word.
    .filter((w) => !looksSecret(w) && !/^[0-9a-f]{8,}$/i.test(w) && !/^\d{5,}$/.test(w) && !(/\d/.test(w) && /[a-z]/i.test(w) && w.length > 6));
  if (!words.some((w) => /^[a-z]{3,}$/i.test(w))) return null;
  const text = words.slice(0, 8).join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
}

function startedLabel(at: number): string {
  return new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).replace(',', '');
}

/**
 * A neutral name for a session whose only request so far is a link: what
 * kind of page it points at, with its title where Linear or Notion puts it in
 * the link, never the URL or an identifier. Any other site's path may hold a
 * private token, in words or not, so only the site is named. A Slack link is told apart by its message's time;
 * a link that says nothing readable (a Google doc) by when the session
 * started, when the caller knows. Null when there is no link.
 */
export function linkLabel(text: string | null | undefined, startedAt?: number | null): string | null {
  const match = text?.match(/(?:https?:\/\/|www\.)([^\s/>?#]+)(\/[^\s>?#]*)?/i);
  if (!match) return null;
  const host = match[1].replace(/^.*@/, '').toLowerCase().replace(/^www\./, '').replace(/:\d+$/, '');
  const path = match[2] ?? '';
  const segments = path.split('/').filter(Boolean);
  const pr = /^\/[^/]+\/([^/]+)\/pull\/(\d+)/i.exec(path);
  if (host === 'github.com' && pr) return `Pull request ${pr[1]} #${pr[2]}`;
  const elsewhere = /\/(?:pull|merge_requests)\/(\d+)(?:\/|$)/i.exec(path);
  if (elsewhere) return `Pull request #${elsewhere[1]}`;
  const issue = /^\/[^/]+\/([^/]+)\/issues\/(\d+)/i.exec(path);
  if (host === 'github.com' && issue) return `Issue ${issue[1]} #${issue[2]}`;
  let kind: string;
  let words: string | null = null;
  if (/(^|\.)slack\.com$/.test(host)) {
    // A Slack message link carries the message's own time (p + seconds + microseconds), which tells two threads apart.
    const sent = /\/p(\d{10})\d*$/.exec(path);
    if (sent) return `Slack thread from ${startedLabel(Number(sent[1]) * 1000)}`;
    kind = 'Slack thread';
  }
  else if (/(^|\.)linear\.app$/.test(host)) {
    const key = /\/issue\/([A-Z][A-Z0-9]*-\d+)(?:\/([^/]+))?/i.exec(path);
    if (key) return slugWords(key[2]) ? `${slugWords(key[2])} (${key[1].toUpperCase()})` : `Linear issue ${key[1].toUpperCase()}`;
    kind = 'Linear issue';
  } else if (/(^|\.)notion\.(so|site)$/.test(host)) {
    kind = 'Notion page';
    words = slugWords(segments[segments.length - 1]);
  } else if (host === 'docs.google.com') {
    kind = /\/spreadsheets\//.test(path) ? 'Google sheet' : /\/presentation\//.test(path) ? 'Google slides' : 'Google doc';
  } else if (/^\/c\/conv-/.test(path)) kind = 'Linked session';
  else kind = host.split('.').some(looksSecret) ? 'Link' : `Link to ${host}`;
  if (words) return `${kind}: ${words}`;
  return startedAt ? `${kind}, ${startedLabel(startedAt)}` : kind;
}
