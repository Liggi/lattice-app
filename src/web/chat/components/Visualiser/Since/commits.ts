/**
 * A line's words without its commit ids. Reports are titled with the ids their
 * agent gave ("Fix committed locally as 0ab12cd, not yet active"), which the
 * whole report behind the line still has. What is taken out is the id and the
 * words that only led up to it, so the outcome reads as it was written.
 *
 * Builds, datasets and runs have ids of the same shape, and those say which one
 * is meant. They stay, as does anything not known to be a commit.
 */

const HEX = /(?<![\w#:/.@-])(?:[0-9a-f]{40}|[0-9a-f]{7,12})(?![\w/:@-]|\.\w)/g;
/** Stands for a commit once it is known to be one, so nothing else is taken out with it. One, or several said together. */
const COMMIT = '\u0001';
const IDS = `${COMMIT}(?:(?:, and |, | and | & )${COMMIT})*`;

/** What a line about commits speaks of. */
const GIT = /\b(?:commit\w*|push\w*|(?:squash-)?merge[ds]?|PRs?|CI|CircleCI|Codex|main|branch|head|deploy\w*|release[ds]?|live|restart\w*|promotion|production|checks?|passe[sd]|fix\w*|tests?|reviews?|install\w*|rollout|preview|activat\w*|unchanged)\b/i;
/** The names of things with ids of their own. */
const OTHER = /\b(?:builds?|(?:re)?run|versions?|scores?|datasets?|adapters?|labels?|labelling|jobs?|training|cards?|drafts?|batch(?:es)?|pilots?|models?|holder|leaders?|envoys?|sessions?|tasks?|threads?|traces?|evaluations?|checkpoints?|deployments?|images?|requests?|keys?|seeds?|ids?|hash|colou?rs?)\s*\(?$/i;
/** Lattice and the games are built from commits, whose ids are cut to 7 or 9 and more; a trained build's is always cut to 8. */
const BUILT = /\bbuild $/i;
/** Only digits is a commit where the words before it can mean nothing else. */
const COMMITTED = /\bcommits?\s*\(?$|\b(?:committed|pushed|merged|released)\b[^,;.]* (?:as|at) $|\b(?:onto|main|deploy of) $/i;

const LED = '(?:(?:local |merge |fix |squash )?commits? |squash |head (?:commit )?)?';
/** These need what comes after them: "now on …", "waiting on …". */
const NEEDS = '(?<!\\b(?:still|now|already|is|are|was|stays|remains|back|[Ww]aiting|[Pp]ending|[Bb]locked|[Bb]ased|depends|[Rr]unning)) ';
const DROPPED = new RegExp([
  ` \\(${LED}${IDS}\\)`,
  ` as ${LED}${IDS}`,
  `(?<=\\b(?:merged|pushed)) to ${IDS}`,
  `${NEEDS}(?:at|on|in) ${LED}${IDS}`,
  `, still (?:at|on) ${IDS}`,
  // "main 0ab12cd", "the latest commit, 0ab12cd"
  `(?<=\\bmain) ${IDS}`,
  `(?<=\\bcommit), ${IDS}(?:(?=[;.]|$)|,)`,
].join('|'), 'g');
const KIND = '(?:latest|last|final|merged?|fix|local|new|rebased|restamped|unreleased|squash)';
const NAMED = new RegExp(`(?:\\b(the|a|an|this|that|its|their|[\\w#-]+['’]s) )?((?:${KIND} )*)(?:(commits?|release|fix|build|PR|head(?: commit)?) )?(${IDS})`, 'gi');
/** What can come before "the commit". After anything else, that is already what the line calls it: "the deploy of map-core 0ab12cd". */
const LEADS = /(?:^|[^\w\s”’"')]\s*|\b(?:of|for|on|onto|to|from|in|at|with|by|into|against|before|after|until|than|as|and|or|that|is|install(?:ing)?|appl(?:y|ying)|push(?:ed|ing)?|merg(?:ed|ing)|runs?|takes|includes|match(?:es)?|pick up|activat(?:e|ing)|deploy(?:ed|ing)?) )$/i;

export function withoutCommits(text: string): string {
  if (!GIT.test(text)) return text;
  const marked = text.replace(HEX, (id, at: number) => {
    const before = text.slice(0, at);
    const other = OTHER.test(before) && !(BUILT.test(before) && id.length !== 8);
    return COMMITTED.test(before) || (/[a-f]/.test(id) && /\d/.test(id) && !other) ? COMMIT : id;
  });
  if (marked === text) return text;
  const said = marked.replace(DROPPED, '').replace(NAMED, (all, whose: string | undefined, kind: string, noun: string | undefined, ids: string, at: number, whole: string) => {
    const before = whole.slice(0, at), after = whole.slice(at + all.length);
    const leads = whose !== undefined || LEADS.test(before);
    // "Merged 0ab12cd", rather than "CI for merged 0ab12cd"
    if (!whose && !noun && /^merged $/i.test(kind) && (!before || !leads)) return `${kind}the commit${ids === COMMIT ? '' : 's'}`;
    // "#12 head 0ab12cd" and "map-core 0ab12cd": what comes before says enough.
    if (!leads && ((!kind && !noun) || /\d $/.test(before))) return '';
    // "the 0ab12cd preview"
    if (whose && !kind && !noun && /^ (?!(?:is|was|has|on|for|and|to|in|at|from|before|after|with)\b)\w/.test(after)) return whose;
    const head = /^head/i.test(noun ?? '');
    const what = !noun || head ? (ids === COMMIT ? 'commit' : 'commits') : noun === 'PR' ? noun : noun.toLowerCase();
    return `${whose ? `${whose} ` : leads ? 'the ' : ''}${head && !/latest|last|final/i.test(kind) ? 'latest ' : kind.toLowerCase()}${what}`;
  }).replace(/ {2,}/g, ' ').replace(/ (?=[,;.]|$)/g, '');
  return said[0] === text[0] ? said : said[0].toUpperCase() + said.slice(1);
}
