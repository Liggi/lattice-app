/**
 * What a long note comes to, in one plain sentence and with whatever limits
 * it, for the row it has in a character's sheet.
 *
 * Agents keep a note as evidence: what was run, where, on which day and every
 * number. That is right for the session that weighs it later, and on a phone
 * the finding is lost in it. The note itself is never touched. The user reads
 * all of it a tap away, and it is what an agent is given to go by.
 *
 * Written once per note, when it is kept or at the next start, and only while
 * `generation.noteGists` is on, which it isn't unless somebody turns it on.
 * Without one the row shows the whole note. One that reads badly can be written
 * again by itself, and stays until there is a better one.
 *
 * It goes wherever the note may be read, so it is written from the note's own
 * words and nothing else. Why somebody has it (`because`), what the user said
 * and which work it is from stay in its project.
 */
import type Database from 'better-sqlite3';
import type Anthropic from '@anthropic-ai/sdk';
import type { NoteGist } from '../../types/character.js';
import { backgroundProvenance, backgroundRoute, backgroundTextClient, type BackgroundTextClient } from '../infrastructure/background-text-client.js';
import { getCostTracker } from '../infrastructure/cost-tracker.js';
import { DatabaseProvider } from '../infrastructure/database-provider.js';
import { allowGeneration } from '../infrastructure/generation-gates.js';
import { createLogger } from '../infrastructure/logger.js';
import { unsupportedDetails } from '../insights/human-input.js';
import { summaryModel } from './worker-report-summary.js';

const logger = createLogger('NoteGists');
const db = (): Database.Database => DatabaseProvider.getInstance().getDb();

/** A note up to this long is about three lines on a 390px phone, which is no longer than a gist and its limit would be. */
const READ_AS_IT_IS = 140;
/** Four lines at the size the row gives it on a 390px phone, and two under it. A lower limit turned good sentences away or had them clipped. */
const MOST = { text: 140, limit: 90 };

/** The whole prompt, exported so tests can see what the writer is told. */
export function buildGistPrompt(note: string): { system: string; user: string } {
  return {
    system: [
      'An agent kept a note of something its work taught it. You write the entry for it in a list that a person reads on a phone, to see what their agents have learned. They don’t know the work or its vocabulary. The whole note is a tap away, so the entry has to be true and clear, and needn’t cover everything.',
      '',
      'Answer with these four lines, each beginning with its label:',
      '',
      'Meaning: the note retold for that person in two to four sentences: what was compared, changed or counted, and against what; what came of it; and what that says. Keep each thing what it is in the note: who or what was mixed, given or swapped, and to whom, since a near word for it can mean something else. Work out here what shorthand and made-up labels stand for. Nobody sees this line; it is for getting the others right.',
      'Finding: one ordinary sentence of up to about 16 words with what turned out to be so. Name the thing it is about, as somebody would who has read nothing else. When there are several, take the one that matters most, and give what it comes to, not one example or count from it. Say it in the words of your retelling, not the note’s shorthand. Every part of it has to be something the note says: the same one doing it, the same thing it was done to, the same amount, and a cause only where the note gives one. A detail that can’t be said both exactly and briefly is better left out than said loosely.',
      'Quoted: the words in the note, copied exactly, that say how far the finding can be trusted: who judged it, that it was never tried in real use, that something else changed at the same time, that a cause was not looked into. Put / between two. Only what the note itself says about that; where, when and by what script it was found are not it, nor is another result. Most notes have none, and then the line is the word none.',
      'Limit: what the quoted words say, as a plain phrase of up to 12 words that makes sense on its own, or none.',
      '',
      'Be as sure as the note is, and no surer: what it saw in one run is what happened there, and one thing following another is not a cause. Give the names of people, products and models the capitals they have in the note. Dates, paths, script names and version numbers stay in the note, and so do other numbers unless one is the finding. No full stop at the end of the finding or the limit, and no markdown.',
    ].join('\n'),
    user: note,
  };
}

/** For finding words again, however their quotation marks and spaces are written. */
const same = (text: string): string => text.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();

/** The gist in an answer, or what is wrong with it. It has to name nothing the note doesn't, and rest its limit on the note's own words. */
export function readGist(answer: string, note: string): { gist: NoteGist } | { wrong: string } {
  const line = (label: string): string => (new RegExp(`^\\W*${label}\\W*:\\W*(.*)$`, 'im').exec(answer)?.[1] ?? '').replace(/[\s.*]+$/, '');
  const given = (label: string): string => (/^none$/i.test(line(label)) ? '' : line(label));
  const capital = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);
  const text = given('Finding'), limit = given('Limit'), quoted = given('Quoted').split(/\s*\/\s*/).map((part) => part.replace(/^["'“‘]+|["'”’.]+$/g, '')).filter(Boolean);
  if (!text || !line('Limit')) return { wrong: 'It needs the Finding and Limit lines, each with its label.' };
  const over = Math.max(text.length - MOST.text, limit.length - MOST.limit);
  if (over > 0) return { wrong: `The ${text.length > MOST.text ? 'finding' : 'limit'} is ${over} characters too long. Say less, in whole words and ordinary sentences.` };
  const unknown = [...new Set([...unsupportedDetails(text, note), ...unsupportedDetails(limit, note)])];
  if (unknown.length) return { wrong: `The note doesn’t have ${unknown.join(', ')}. Name only what it names.` };
  if (limit && (!quoted.length || !quoted.every((part) => same(note).includes(same(part))))) return { wrong: 'The limit has to rest on words copied exactly from the note. If it has none, both lines are the word none.' };
  return { gist: { text: capital(text), limit: limit ? capital(limit) : null } };
}

interface Note { id: string; text: string; session: string }
/** Notes that may have one. A session made only to check something isn't in anybody's list. */
const MAY_HAVE = `SELECT item_id AS id, text, learned_in AS session FROM character_items
  WHERE LENGTH(text) > ${READ_AS_IT_IS} AND hidden = 0 AND forgotten_at IS NULL AND retired_at IS NULL`;
const WANTING = `${MAY_HAVE} AND gist IS NULL`;

/** Whether it may still be sent. It can be forgotten, put right or turned off while others are ahead of it, or between two tries. */
const stillWanted = ({ id, text }: Note): boolean => allowGeneration('noteGists') && db().prepare(`${MAY_HAVE} AND item_id = ? AND text = ?`).get(id, text) !== undefined;

/**
 * Notes are private, and leave only for Claude Sonnet on the Anthropic API,
 * which is what turning this on agrees to. Any other route or model a setting
 * gives gets none. The route is read again when the request goes, so ask for
 * this in the same breath as sending.
 */
function sonnet(): { client: BackgroundTextClient; model: string } | null {
  const route = backgroundRoute('noteGists'), model = route.model || summaryModel();
  const client = route.provider === 'anthropic-api' && /^claude-sonnet-/.test(model) ? backgroundTextClient.getClient('noteGists') : null;
  if (!client) logger.info('Notes stay whole: they are summed up only by Claude Sonnet on the Anthropic API', { provider: route.provider, model });
  return client && { client, model };
}

/** Whether it got one. */
async function write(note: Note): Promise<boolean> {
  const { id, text, session } = note, { system, user } = buildGistPrompt(text);
  const messages: Anthropic.MessageParam[] = [{ role: 'user', content: user }];
  // A second try when the first was too long or named something that isn't in the note.
  for (let tries = 0; tries < 2; tries++) {
    const by = stillWanted(note) ? sonnet() : null;
    if (!by) return false;
    const { client, model } = by;
    const started = Date.now();
    // Thinking is off for the reason given in worker-report-summary.ts: it would spend the few tokens there are.
    const response = await client.messages.create({ model, max_tokens: 600, thinking: { type: 'disabled' }, system, messages });
    getCostTracker().log({
      sessionId: session, operation: 'NOTE_GIST', ...backgroundProvenance(response, model), durationMs: Date.now() - started,
      inputTokens: response.usage?.input_tokens ?? 0, outputTokens: response.usage?.output_tokens ?? 0,
      cacheCreationInputTokens: response.usage?.cache_creation_input_tokens ?? 0, cacheReadInputTokens: response.usage?.cache_read_input_tokens ?? 0,
    });
    const answer = response.content.map((block) => (block.type === 'text' ? block.text : '')).join('\n').trim();
    const read = readGist(answer, text);
    if ('gist' in read) {
      // Only for the words it was written from: they may have been put right meanwhile.
      return db().prepare('UPDATE character_items SET gist = ? WHERE item_id = ? AND text = ? AND forgotten_at IS NULL').run(JSON.stringify(read.gist), id, text).changes > 0;
    }
    messages.push({ role: 'assistant', content: answer || '(nothing)' }, { role: 'user', content: `${read.wrong} Give all four lines again.` });
  }
  logger.info('No usable gist for a note, so its row stays as it was', { id });
  return false;
}

let running: Promise<unknown> = Promise.resolve();
/** One note at a time. One that can't be written holds up none of the others. How many got one. */
function writeEach(find: () => Note[]): Promise<number> {
  const written = running.then(async () => {
    let count = 0;
    for (const note of find()) {
      if (await write(note).catch((err: unknown) => { logger.warn('Could not write what a note comes to', { id: note.id, error: err instanceof Error ? err.message : String(err) }); return false; })) count++;
    }
    return count;
  }).catch((err: unknown) => { logger.warn('Could not look for notes to sum up', { error: err instanceof Error ? err.message : String(err) }); return 0; });
  running = written;
  return written;
}

/** Writes the gist of one note, or of every note, that has none. Never rejects. */
export async function writeGists(itemId?: string): Promise<void> {
  if (!allowGeneration('noteGists')) return;
  await writeEach(() => db().prepare(itemId === undefined ? WANTING : `${WANTING} AND item_id = ?`).all(...(itemId === undefined ? [] : [itemId])) as Note[]);
}

/** Writes one note's gist again, or for the first time, and says whether it did. The one it has stays until then. Never rejects. */
export async function rewriteGist(itemId: string): Promise<boolean> {
  return allowGeneration('noteGists') && await writeEach(() => db().prepare(`${MAY_HAVE} AND item_id = ?`).all(itemId) as Note[]) > 0;
}
