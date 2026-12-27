/**
 * Skills Lattice ships to every Claude and Codex session it starts, and the
 * ones its plugins add (`host.skill`).
 *
 * The server writes them into its config dir on every start, with the agent
 * CLI's path filled in, and each session loads them from there: Claude through
 * `--plugin-dir` (so they appear as `lattice:<name>`), Codex through the
 * app-server's `skills/extraRoots/set` (so they appear as `lattice-<name>`).
 * Nothing is written to ~/.claude or ~/.codex, and a user's own skill of the
 * same name is left as it is and still offered.
 */

import fs from 'fs';
import path from 'path';
import { CONFIG_DIR } from '../../utils/constants.js';
import { STORY_MAX_WORDS } from '../../types/project-state.js';
import { frameGuidance } from '../sessions/frame-guidance.js';
import { galleryGuidance } from '../sessions/gallery-guidance.js';
import { userName, UserName } from '../user-profile.js';

export const AGENT_SKILLS_DIR = path.join(CONFIG_DIR, 'agent-skills');

/** The Claude plugin root, passed to `claude --plugin-dir`. */
export function claudePluginDir(root: string = AGENT_SKILLS_DIR): string {
  return path.join(root, 'claude');
}

/** The Codex skills root, passed to `skills/extraRoots/set`. */
export function codexSkillsRoot(root: string = AGENT_SKILLS_DIR): string {
  return path.join(root, 'codex');
}

interface ShippedSkill {
  name: string;
  description: string;
  body: (cli: string) => string;
}

const RESUME: ShippedSkill = {
  name: 'resume',
  description:
    'Use whenever the user asks to pick up, continue, or find where things stand on work done in an earlier session: '
    + '"pick up conv-X", "a while ago we worked on X, where is it?", "continue where we left off on Y", '
    + '"I had a branch for Z last week". Finds the session that did it and what it concluded, before you read the code. '
    + 'Not for questions about the current session, or fresh work with no earlier session behind it.',
  body: (cli) => `# Resume: pick up earlier session work

The goal is to work out where the work stands now, brief the user from zero, and carry on. Not to retell what the old session did.

Every command below is the Lattice CLI at \`${cli}\`. Sessions are named by ids like \`conv-…\`.

## If the user gave a session id

Go straight to **Orient**.

## If the user described the work

Find the session first:

1. \`${cli} session search <word>\` searches every session, archived ones included: the first message it was given, and its summary where one has been written. It matches one case-insensitive substring, so search for one distinctive word (a feature, a repo, a file name) rather than a phrase, and try a few.
2. Work often runs across several sessions: one that planned it and others it handed parts to. \`${cli} session list --all --since <YYYY-MM-DD>\` shows everything active in a date range (without \`--all\`, archived sessions are hidden, and most sessions end up archived).
3. Check each candidate with \`${cli} session grep <conv> <query>\` (full-text search inside one session) and \`${cli} session inputs <conv>\` (only the user's messages, which shows what was asked for and in what order).
4. If nothing turns up, widen once (other words, the repo name, a date range). Then tell the user what you searched and ask, rather than searching on.

If there are several plausible candidates, name them in a line each with the evidence, and ask which one before going further.

## Orient

1. \`${cli} session show <conv>\`: its summary, status and size.
2. \`${cli} session inputs <conv>\`: what the user asked for, in order.
3. \`${cli} session transcript <conv> --last 20\` (or \`--from <seq>\`): how it ended — what was finished, what was still in progress, what was promised.
4. A summary says what happened, not what is true now. Before repeating a decision or a "we fixed X", find it in the transcript.

## Check it against the present

How the session ended is a claim about the past. Check it before briefing:

- Branches and pull requests it created: do they still exist, and are they merged? (\`git branch -a\`, \`git log\`, \`gh pr list\` where GitHub is used.)
- Uncommitted work it left: is it still in the working tree?
- Anything it deployed, started or configured: is it still running or in place?
- A newer session on the same work, or the user's own notes: newer wins. Treat the old session as history, not as the current plan.

## Brief, then continue

One short paragraph from zero: what the work is, where it actually stands now after the checks, and what is still open. Say what was concluded rather than pointing at a session id. Then name the next step and take it. Stop to ask only if the direction genuinely splits; asking "should I continue?" after the user asked you to pick it up wastes their turn.
`,
};

const FIGURES: ShippedSkill = {
  name: 'figures',
  description:
    'Use whenever drawing a diagram/picture in a Lattice reply (figkit or `lattice frame` SVG) or showing annotated screenshots / pixel-locked steppers (`lattice-gallery` fence).',
  body: (cli) => [
    '# Figures & annotated screenshots in Lattice',
    '',
    ...frameGuidance(cli, true),
    '',
    ...galleryGuidance(true),
    '',
    '## If your model cannot read images',
    '',
    'Never open PNGs with Read or any other tool (an image in the transcript breaks later turns). Use the SVG route (`' + cli + ' frame <file.svg>`) and verify text widths, box bounds, and arrow endpoints from the SVG source; for `lattice-gallery`, use only measured element coordinates (or omit `box` for whole-image notes).',
    '',
  ].join('\n'),
};

const PROJECT_STATE: ShippedSkill = {
  name: 'project-state',
  description:
    'Use in a Lattice coordinator session for the full `session note`, thread lifecycle, `lattice ask` Inbox card, thread/worker move, and `lattice run` long-job reference.',
  body: (cli) => `# Coordinator project state, Inbox cards & long jobs

Every command below uses the Lattice CLI at \`${cli}\`. Replace \`<conv>\` with your own conversation id.

## Recording state (\`session note\`)

- **Outcome & name** (once agreed): \`${cli} session note <conv> --outcome "<what we are trying to get to>" --name "<short noun phrase>"\`. The name is the thing owned in the sidebar, never the user's name or possessive ("Lattice workspace improvements", not "Simplify the sidebar" or "${UserName()}'s Lattice"). A name ${userName()} typed always wins.
- **Story** (\`--story "<text>"\`): at most ${STORY_MAX_WORDS} words as four short lines (\`Aim:\`, \`Learned:\`, \`Now:\`, \`Next:\`) in ${userName()}'s words — no ids, file paths, or internal jargon. Replaces the previous story whole; update when a thread closes or the plan turns, and answer "where are we?" from it.
- **Priority & current work**: \`--priority "<work we are on>" [--thread <id>]\` survives turns, compaction, and resume (closing its bound thread clears it); \`--now "<one short sentence>"\` names the current turn's action. When you work a thread yourself rather than through a worker, add \`--thread <id>\` to \`--now\` so the user's Track shows it in progress for this turn.
- **Decisions**: \`--decide "<one line>" [--by-user]\`. One value per flag (two decisions = two calls). Findings are not decisions (they stay in reports). Decisions bind until changed by seq: \`--decide "<new rule>" --replaces <seq>\` or \`--retire <seq> --with "<why>"\`. \`${cli} session state <conv> --history\` shows retired decisions and closed threads.

## Threads (remaining work)

- **Open**: \`${cli} session note <conv> --open "<improvement this thread is for>" --owner <you|user|conv-…|"<name>"> --next "<what happens next>" --label "<next step in a few words>" --name "<what the work is>" [--waiting-on <worker|decision|dependency|resource>:"<lower-case phrase, no period>" | --ready]\`.
- **Update / summarise**: \`--thread <id>\` updates owner, \`--next\`, \`--waiting-on\`, \`--label\`, \`--summary "<one line, <=160 chars>"\`, and \`--evidence "<branch, commit, or report seq>"\`. Keep \`--label\` current as the step moves (no time estimates); \`--name\` stays constant while the work does.
- **Account for reports & questions**: a worker report or question stays waiting until you record its disposition with \`--thread <id> --addresses <seq|conv>\` (on update or close), or answer a question with \`${cli} session send <worker> --from <conv> --answers <seq> --summary "<decision>" --message "…"\`.
- **Close / park / rank**: \`--close <id> --with "<evidence it is done, plus anything still unverified>"\`; \`--park <id> --with "<why, and what brings it back>"\` (and \`--unpark <id>\`); \`--rank <id,id,…>\` sets panel priority order.
- **Panel copy rules**: thread text, \`--next\`, and \`--waiting-on\` are product copy ${userName()} reads in the panel — plain words, no commit/conv ids or activation jargon, no trailing period. \`--waiting-on\` completes "Waiting on …" ("the app update to finish").
- **Needs you discipline**: only threads ${userName()} must act on right now belong to \`--owner user\`. Park deferred/held items or errands they handle outside Lattice; combine related ship/commit asks into one go-ahead thread with others \`--waiting-on dependency:<id>\`; act directly on already-authorised or low-stakes reversible work.

## Inbox cards (\`lattice ask\`)

- Ask open-ended questions in chat and keep ownership of the thread. Only send real choices to ${userName()} via \`${cli} ask\`.
- **Order matters**: post \`${cli} ask --thread <id> …\` **before** handing the thread to \`--owner user --waiting-on decision:"…"\` (Lattice refuses handing over a thread without an open card, and refuses it on \`--open\`).
- **Cold-read quality**: pass \`--kind <go-ahead|decision|review|access|info>\`, 1–3 plain-English \`--context\` bullets (no raw hashes, conv ids, file paths, or "in chat" pointers), 2–4 \`--option "<label>" --because "<consequence>"\` flags, \`--draft\` (+ \`--draft-meta\`, \`--editable\`) for any message to approve, and captioned \`--image "<path>::<caption>"\` per option whenever ${userName()} has to see the options to choose (a look, a marker, a layout); words describing them are not enough. Run \`${cli} ask --help\` for all flags.
- **Feedback on an open card**: a message from ${userName()} leaves the card open and is not by itself a pick from the options; you judge what it does to the question. When it plainly answers it, act on that, withdraw the card with the answer as the \`--reason\`, and update the thread. When it makes the options out of date ("show me some other styles first"), hold it back with \`${cli} ask --recheck <card> --session <conv> --reason "<what changed>"\`, which gives you its thread back, and put the new version up with \`--revises <card> --change "<what is different>"\` when it is ready. When it asks for a clarification or is about something else, leave the card up.
- **Decisions list**: every card also stands in ${userName()}'s Decisions list, for this project and across all of them, so it has to stay true for as long as it is up. Each separate choice is its own card and several can be up at once. Give each a short \`--title\` and a \`--recommendation\` that says who recommends what and why; \`--evidence\` for what the options were checked against and when; \`--optional\` for a choice that holds nothing up (listed for consideration, never counted as waiting).
- **Keep cards current**: \`${cli} ask --list --session <conv>\` shows your open cards and where ${userName()} has put each; look at it when requirements, evidence or a decision changes. Change a card by asking again whole with \`--revises <card> --change "<what is different, for them>"\`: the new version takes its place, stays dismissed or set aside if they put it there, and an answer to the old version is refused. Name the project decisions a card depends on with \`--relies-on <seq,…>\`: replacing or retiring one holds the card back and tells you to check it. When you doubt a card and have no new version yet, use \`--recheck\`. Do not post cards for choices you only find in old conversation.
- **Lifecycle**: a card stays up until it is answered, dismissed, revised or withdrawn. Withdraw moot cards with \`${cli} ask --withdraw <card> --session <conv> --reason "<why>"\`; closing a thread withdraws its cards. When ${userName()} asks for changes to a card you get their words and the thread back: revise it, or withdraw it. Unanswered asks move Priority (24h) → All (72h) → auto-parked in backlog. If ${userName()} dismisses a thread from the panel, respect the stop and do not reopen it.

## Moving work across projects

- \`${cli} session move-thread <seq> --from <this conv> --to <other conv>\` moves an open thread, its evidence, and its workers.
- \`${cli} session move-worker <worker> --from <this conv> --to <other conv> [--thread <seq>]\` moves one worker. Restate any binding decisions in the target project with \`note --decide\`.

## Long jobs (\`lattice run\` / \`lattice jobs\`)

- Wrap any local batch, scan, backfill, or wait taking more than a couple of minutes: \`${cli} run --session <conv> "<plain label>" [--total <n> --from-lines <file> | --from-files '<glob>'] [--each <time>] [--waiting "<what for>"] -- <command ...>\` (or append JSON lines \`{"done":N,"total":M,"skipped":S,"stage":"..."}\` to \`$LATTICE_JOB_EVENTS\`).
- Add \`--background\` to carry on or end your turn while it runs: it returns at once, and your session gets a message with the result when it ends.
- Pass \`--total\` only when a counter advances it; omit \`--total\` for uncounted waits. Inspect or stop running local/plugin jobs with \`${cli} jobs [list|show|logs|stop]\` (fallback for already-running/remote jobs: \`${cli} job start\`). Run \`${cli} run --help\` for details.
- A server or preview kept up for people to use (a static site, a dev server) is a service, not a job: start it with \`${cli} run --session <conv> "<plain label>" --service -- <command ...>\` and no \`--total\`, \`--waiting\` or \`--each\`. Jobs lists it under Services, stoppable there, and never counts it as running work or calls it stuck. Run the build that feeds it as its own job first. One already running under \`lattice run\` moves to Services, still running, with \`${cli} job service --session <conv> "<label>"\`.
`,
};

const SHIPPED: readonly ShippedSkill[] = [RESUME, FIGURES, PROJECT_STATE];

/** Names a plugin's skill may not take. */
export const SHIPPED_SKILL_NAMES: ReadonlySet<string> = new Set(SHIPPED.map((skill) => skill.name));

/** A skill a plugin gives sessions (`host.skill`), its body already naming the CLI. */
export interface PluginSkill {
  name: string;
  description: string;
  body: string;
}

function skillFile(name: string, description: string, body: string): string {
  return `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\n---\n\n${body}`;
}

/** Rewrite the shipped skills, and the plugins' after them, under `root`, naming `cli` as the Lattice command. */
export function writeAgentSkills(cli: string, root: string = AGENT_SKILLS_DIR, pluginSkills: readonly PluginSkill[] = []): void {
  const temp = `${root}.${process.pid}.tmp`;
  fs.rmSync(temp, { recursive: true, force: true });
  const claude = claudePluginDir(temp);
  const codex = codexSkillsRoot(temp);
  fs.mkdirSync(path.join(claude, '.claude-plugin'), { recursive: true });
  fs.writeFileSync(
    path.join(claude, '.claude-plugin', 'plugin.json'),
    JSON.stringify({ name: 'lattice', description: 'Skills Lattice ships to its sessions.' }, null, 2) + '\n',
  );
  const skills = [...SHIPPED.map((skill) => ({ ...skill, body: skill.body(cli) })), ...pluginSkills];
  for (const { name, description, body } of skills) {
    fs.mkdirSync(path.join(claude, 'skills', name), { recursive: true });
    fs.writeFileSync(path.join(claude, 'skills', name, 'SKILL.md'), skillFile(name, description, body));
    const codexName = `lattice-${name}`;
    fs.mkdirSync(path.join(codex, codexName), { recursive: true });
    fs.writeFileSync(path.join(codex, codexName, 'SKILL.md'), skillFile(codexName, description, body));
  }
  fs.rmSync(root, { recursive: true, force: true });
  fs.renameSync(temp, root);
}
