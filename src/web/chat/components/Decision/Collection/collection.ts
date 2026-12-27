import type { InboxFeedResponse } from '@/types/inbox-feed';
import type { DecisionAskedData, DecisionOptionData } from '@/types/decisions';
import type { DecisionGroup, DecisionRecord } from '@/types/decision-collection';

export const GROUP_TITLES: Record<DecisionGroup, string> = {
  waiting: 'Awaiting your decision', ideas: 'For consideration', later: 'Later', review: 'In review', history: 'History',
};

/** What the Inbox counts: Work's priority items, and the questions waiting on the user, which Decisions lists instead. */
export function inboxCounts(feed: InboxFeedResponse | undefined): { work: number; decisions: number } {
  if (!feed) return { work: 0, decisions: 0 };
  return {
    work: feed.items.filter((item) => item.priority && item.kind !== 'decision').length,
    // A page that loads while the app is updating can still get the old server's feed, which has no list.
    decisions: ((feed as Partial<InboxFeedResponse>).decisions ?? []).filter((record) => record.group === 'waiting' && !record.held).length,
  };
}

/** The address of a project's questions, or of one of them. */
export function decisionsUrl({ project, topic }: { project?: string; topic?: string }): string {
  return '/inbox?' + new URLSearchParams({ tab: 'decisions', ...(project && { project }), ...(topic && { topic }) }).toString();
}

type Images = NonNullable<NonNullable<DecisionAskedData['artifact']>['images']>;

/**
 * Which pictures belong to which option: agents caption each with the
 * option's label, alone or with more after it. The rest are for the whole question.
 */
export function picturesOf(options: readonly DecisionOptionData[], images: Images): { byOption: Map<string, Images>; rest: Images } {
  const longestFirst = options.map((option) => option.label).sort((a, b) => b.length - a.length);
  const byOption = new Map<string, Images>();
  const rest: Images = [];
  for (const image of images) {
    const caption = image.caption?.trim().toLowerCase() ?? '';
    const label = longestFirst.find((name) => caption.startsWith(name.toLowerCase()) && !/^\w/.test(caption.slice(name.length)));
    if (label === undefined) { rest.push(image); continue; }
    const more = image.caption!.trim().slice(label.length).replace(/^[\s:,–—-]+/, '').trim();
    byOption.set(label, [...(byOption.get(label) ?? []), { src: image.src, caption: more }]);
  }
  return { byOption, rest };
}

/** The line under a question's name in the list. */
export function lineOf(record: DecisionRecord): string {
  const question = record.title === record.asked.question ? '' : record.asked.question;
  return record.note || record.holding || question || record.asked.context?.[0] || '';
}

/** Who recommends what, in the agent's words, or that the agent itself does when all it did was mark an option. */
export function recommendationOf({ asked, project }: DecisionRecord): string | null {
  if (asked.recommendation) return asked.recommendation;
  const pick = asked.options.find((option) => option.recommended);
  return pick ? `${project.kind === 'project' ? `The ${project.name} coordinator` : 'The agent'} recommends ${pick.label}` : null;
}
