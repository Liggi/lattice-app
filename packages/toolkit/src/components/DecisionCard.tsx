import React, { useEffect, useRef, useState } from 'react';
import { Check, CheckCircle2, Pencil, Undo2, X } from 'lucide-react';
import type { QuestionDefinition, QuestionOption } from '../types.js';
import { tk } from '../tokens.js';
import { tick } from '../tactile/haptics.js';
import { useDrag } from '../tactile/pointer.js';

export interface DecisionCardProps {
  questions: QuestionDefinition[];
  /**
   * Set once answered: the card keeps only a tick and the question. Pass
   * `answers` to show them too, where no message of the user's carries them.
   */
  answered?: { answers?: Record<string, string> };
  /** Why an unanswered card can no longer be answered (replaced, dismissed, expired). */
  closed?: string;
  /** Offered on a closed card the user can bring back. */
  onRestore?: () => void | Promise<void>;
  /** Keeps a half-made answer under this name when the card goes from the page, until a reload. */
  draftKey?: string;
  /** Answers keyed by question text: an option's label, or the user's own words. */
  onAnswer?: (answers: Record<string, string>) => void | Promise<void>;
  /** Offered on an answered card while the answer can still be taken back. */
  canChange?: boolean;
  onDismiss?: () => void | Promise<void>;
  /**
   * An answer (or, with `answer` null, a dismissal) chosen elsewhere that has
   * not gone to the agent yet: the card shows it with Undo until it goes.
   */
  held?: { answer: string | null; label?: string; onUndo: () => void | Promise<void> };
  /** Drawn in place of the first question's detail, on the open and the answered card. */
  body?: React.ReactNode;
  /** What to look at before choosing, such as pictures of the options: between the question and its options, and gone once it is answered. */
  material?: React.ReactNode;
  /** Options that cannot be chosen now, by label, with why: shown on the option. */
  blocked?: Record<string, string>;
  /**
   * Drawn straight on the page it is on, with no frame of its own and Dismiss
   * beside the other way to answer. The page gives its parts their look by
   * their `ask-` class names (in Lattice, paper-question.css).
   */
  bare?: boolean;
  /** On a bare card, at the end of the line the question is on. */
  beside?: React.ReactNode;
  /** On a bare card, what belongs to one option, such as its picture, by label. Pressing it does not choose the option. */
  optionMedia?: Record<string, React.ReactNode>;
}

const RECOMMENDED_SUFFIX = /\s*\(Recommended\)\s*$/i;

/** Models put the marker at the end of either the label or the description. */
function isRecommended(option: QuestionOption): boolean {
  return option.recommended === true || RECOMMENDED_SUFFIX.test(option.label) || RECOMMENDED_SUFFIX.test(option.description ?? '');
}

function displayLabel(label: string): string {
  return label.replace(RECOMMENDED_SUFFIX, '');
}

/**
 * The answers in a Claude AskUserQuestion result, which reads
 * `Your questions have been answered: "Q"="A", "Q2"="A2". …`.
 */
export function parseAnsweredResult(result: string): Record<string, string> {
  const answers: Record<string, string> = {};
  for (const match of result.matchAll(/"((?:[^"\\]|\\.)*)"="((?:[^"\\]|\\.)*)"/g)) answers[match[1]] = match[2];
  return answers;
}

const QUIET_BTN = `px-2.5 py-1.5 rounded-md text-[13px] ${tk.text.muted} hover:text-parchment-900 dark:hover:text-stone-200 ${tk.hover} transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed`;
const PRIMARY_BTN = 'px-3 py-1.5 rounded-md bg-cyan-500/10 dark:bg-cyan-400/10 text-cyan-700 dark:text-cyan-400 text-[13px] font-medium hover:bg-cyan-500/20 dark:hover:bg-cyan-400/20 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';

interface Draft { chosen: Record<number, string[]>; writing: Record<number, boolean>; words: Record<number, string> }
const drafts = new Map<string, Draft>();

/**
 * A question the agent needs the user to decide, answered with a tap. Each
 * option is a whole row so its consequence reads in full on a phone. One
 * single-choice question sends on tap; several questions, or a multi-choice
 * one, are chosen first and sent together. A question with no options is
 * open-ended: its answer box shows at once.
 */
export function DecisionCard({ questions, answered, closed, onRestore, onAnswer, canChange, onDismiss, held, body, material, blocked, draftKey, bare, beside, optionMedia }: DecisionCardProps): React.JSX.Element {
  const draft = draftKey ? drafts.get(draftKey) : undefined;
  const [reopened, setReopened] = useState(false);
  const [chosen, setChosen] = useState<Record<number, string[]>>(draft?.chosen ?? {});
  const [writing, setWriting] = useState<Record<number, boolean>>(draft?.writing ?? {});
  const [words, setWords] = useState<Record<number, string>>(draft?.words ?? {});
  useEffect(() => { if (draftKey) drafts.set(draftKey, { chosen, writing, words }); }, [draftKey, chosen, writing, words]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const settledFrame = bare ? 'ask-settled' : `w-full max-w-[68ch] rounded-lg border ${tk.card.border} ${tk.card.bg} px-3.5 py-2.5`;

  if (held) {
    return (
      <div data-testid="decision-card-held" className={settledFrame}>
        <div className="flex items-start gap-2 text-sm leading-[1.55]">
          {held.answer === null
            ? <X size={14} className={`mt-[3px] shrink-0 ${tk.text.muted}`} />
            : <CheckCircle2 size={14} className="mt-[3px] shrink-0 text-emerald-600 dark:text-emerald-400" />}
          <div className="min-w-0 flex-1">
            <div className={tk.text.muted}>{questions[0]?.question}</div>
            <div className="whitespace-pre-wrap break-words">
              <span className={held.answer === null ? tk.text.muted : tk.text.heading}>{held.answer === null ? held.label ?? 'Dismissed' : displayLabel(held.answer)}</span>
              <span className={`ml-2 text-[12px] ${tk.text.muted}`}>sending</span>
            </div>
          </div>
          <button type="button" onClick={() => void held.onUndo()} className="-my-1.5 -mr-2 flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[13px] font-medium text-cyan-700 dark:text-cyan-400 hover:bg-cyan-500/10 transition-colors cursor-pointer" data-testid="decision-card-undo">
            <Undo2 size={13} /> Undo
          </button>
        </div>
      </div>
    );
  }

  if ((answered && !reopened) || closed) {
    const shown = answered?.answers ?? {};
    return (
      <div data-testid={closed ? 'decision-card-closed' : 'decision-card-answered'} className={settledFrame}>
        {questions.map((q, i) => (
          <div key={i} className={`flex items-start gap-2 text-sm leading-[1.55] ${i > 0 ? 'mt-1.5' : ''}`}>
            {closed
              ? <X size={14} className={`mt-[3px] shrink-0 ${tk.text.muted}`} />
              : <CheckCircle2 size={14} className="mt-[3px] shrink-0 text-emerald-600 dark:text-emerald-400" />}
            <div className="min-w-0 flex-1">
              <div className={tk.text.muted}>{q.question}</div>
              {i === 0 && body ? <div className="mt-2">{body}</div> : q.detail && <QuestionDetail text={q.detail} />}
              {shown[q.question] && <div className={`${tk.text.heading} whitespace-pre-wrap break-words`}>{displayLabel(shown[q.question])}</div>}
              {i === questions.length - 1 && closed && <div className={`mt-0.5 text-[12px] ${tk.text.muted}`}>{closed}</div>}
            </div>
            {i === 0 && !closed && canChange && onAnswer && (
              <button type="button" onClick={() => setReopened(true)} className={`${QUIET_BTN} -my-1.5 -mr-2`} data-testid="decision-card-change">
                Change
              </button>
            )}
            {i === 0 && closed && onRestore && (
              <button type="button" onClick={() => void onRestore()} className={`${QUIET_BTN} -my-1.5 -mr-2`} data-testid="decision-card-restore">
                Restore
              </button>
            )}
          </div>
        ))}
      </div>
    );
  }

  const interactive = Boolean(onAnswer) && !sending;
  const oneTap = questions.length === 1 && !questions[0].multiSelect;

  const send = async (answers: Record<string, string>) => {
    if (!onAnswer) return;
    setSending(true);
    setError(null);
    try {
      await onAnswer(answers);
      setReopened(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  };

  const isWriting = (i: number): boolean => Boolean(writing[i]) || questions[i].options.length === 0;
  const answerFor = (i: number): string | undefined => {
    if (isWriting(i)) return words[i]?.trim() || undefined;
    const picks = chosen[i];
    return picks && picks.length > 0 ? picks.join(', ') : undefined;
  };
  const allAnswered = questions.every((_, i) => answerFor(i) !== undefined);
  const sendChosen = () => {
    const answers: Record<string, string> = {};
    questions.forEach((q, i) => { const a = answerFor(i); if (a) answers[q.question] = a; });
    void send(answers);
  };

  const pick = (i: number, q: QuestionDefinition, label: string) => {
    if (oneTap) {
      void send({ [q.question]: label });
      return;
    }
    setWriting((w) => ({ ...w, [i]: false }));
    setChosen((c) => {
      const current = c[i] ?? [];
      if (!q.multiSelect) return { ...c, [i]: [label] };
      return { ...c, [i]: current.includes(label) ? current.filter((l) => l !== label) : [...current, label] };
    });
  };

  const openEnded = questions[0]?.options.length === 0;
  const needsSend = !oneTap || isWriting(0);
  const writeOwn = (i: number) => { setWriting((w) => ({ ...w, [i]: true })); setChosen((c) => ({ ...c, [i]: [] })); };
  const stopWriting = oneTap && writing[0] && !openEnded;
  const backOut = () => { if (stopWriting) setWriting({}); else setReopened(false); };

  if (bare) {
    return (
      <div data-testid="decision-card" className="ask">
        {questions.map((q, i) => {
          const [ask, ...rest] = q.question.split(PARAGRAPHS);
          return (
            <div key={i} className="ask-question">
              <div className="ask-head">
                <h2>{ask}</h2>
                {i === 0 && beside}
              </div>
              {rest.length > 0 && <p className="ask-rest">{withoutLinks(rest)}</p>}
              {i === 0 && body ? body : q.detail && <p className="ask-detail" data-testid="decision-card-detail">{q.detail}</p>}
              {i === 0 && material}
              {/* There is little room on what it is drawn on: words of their own take the options' place. */}
              {q.options.length > 0 && !stopWriting && (
                <OptionList
                  question={q}
                  isSelected={(label) => !writing[i] && (chosen[i] ?? []).includes(label)}
                  blocked={blocked}
                  interactive={interactive}
                  onPick={(label) => pick(i, q, label)}
                  bare
                  media={i === 0 ? optionMedia : undefined}
                />
              )}
              {isWriting(i) && (
                <textarea
                  value={words[i] ?? ''}
                  onChange={(e) => setWords((w) => ({ ...w, [i]: e.target.value }))}
                  rows={3}
                  autoFocus={q.options.length > 0 && !words[i]}
                  disabled={sending}
                  aria-label="Your answer"
                  placeholder="Your answer"
                />
              )}
              {error && i === questions.length - 1 && <p role="alert" className="ask-error">Not sent: {error}</p>}
              <div className="ask-foot">
                {!isWriting(i) && <button type="button" disabled={!interactive} onClick={() => writeOwn(i)} data-testid="decision-card-own-words"><Pencil size={14} aria-hidden />Write an answer</button>}
                {i === questions.length - 1 && (reopened || stopWriting) && <button type="button" onClick={backOut} disabled={sending}>{stopWriting ? 'Cancel' : 'Keep my answer'}</button>}
                {i === questions.length - 1 && (needsSend
                  ? <button type="button" onClick={sendChosen} disabled={!interactive || !allAnswered} className="ask-send" data-testid="decision-card-send">{sending ? 'Sending' : 'Send answer'}</button>
                  : onDismiss && <button type="button" onClick={() => void onDismiss()} aria-label="Dismiss the question">Dismiss</button>)}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div data-testid="decision-card" className={`w-full max-w-[68ch] rounded-lg border ${tk.card.border} ${tk.card.bg} px-3.5 pt-3 pb-2`}>
      {questions.map((q, i) => (
        <div key={i} className={i > 0 ? 'mt-4' : ''}>
          <div className="flex items-start gap-2">
            <QuestionText text={q.question} />
            {i === 0 && onDismiss && (
              <button type="button" onClick={() => void onDismiss()} title="Dismiss" aria-label="Dismiss the question" className={`p-1 -mr-1 rounded ${tk.text.muted} ${tk.hover} transition-colors cursor-pointer`}>
                <X size={14} />
              </button>
            )}
          </div>
          {i === 0 && body ? <div className="mt-2">{body}</div> : q.detail && <QuestionDetail text={q.detail} />}
          {i === 0 && material && <div className="mt-2">{material}</div>}
          {q.options.length > 0 && (
            <OptionList
              question={q}
              isSelected={(label) => !writing[i] && (chosen[i] ?? []).includes(label)}
              blocked={blocked}
              interactive={interactive}
              onPick={(label) => pick(i, q, label)}
            />
          )}
          {isWriting(i) ? (
            <textarea
              value={words[i] ?? ''}
              onChange={(e) => setWords((w) => ({ ...w, [i]: e.target.value }))}
              rows={3}
              autoFocus={q.options.length > 0 && !words[i]}
              disabled={sending}
              aria-label="Your answer"
              placeholder="Your answer"
              className={`mt-2 w-full field-sizing-content min-h-[5.25rem] max-h-[50vh] px-3 py-2 rounded-md border text-sm leading-[1.55] resize-y focus:outline-none focus:border-cyan-500/60 border-parchment-300 dark:border-white/[0.14] ${tk.surface} ${tk.text.primary}`}
            />
          ) : (
            <button
              type="button"
              disabled={!interactive}
              onClick={() => writeOwn(i)}
              className={`${QUIET_BTN} mt-1 -ml-2 flex items-center gap-1.5`}
              data-testid="decision-card-own-words"
            >
              <Pencil size={12} />
              <span>Answer in your own words</span>
            </button>
          )}
        </div>
      ))}

      {error && <p className="mt-2 text-[13px] text-rose-600 dark:text-rose-300">Not sent: {error}</p>}

      {(needsSend || reopened) && (
        <div className="mt-2 flex items-center justify-end gap-1">
          {(reopened || stopWriting) && (
            <button type="button" onClick={backOut} disabled={sending} className={QUIET_BTN}>
              {stopWriting ? 'Cancel' : 'Keep my answer'}
            </button>
          )}
          {needsSend && (
            <button type="button" onClick={sendChosen} disabled={!interactive || !allAnswered} className={PRIMARY_BTN} data-testid="decision-card-send">
              {sending ? 'Sending' : 'Send'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** How far outside the options the pointer may stray before the pick is withdrawn. */
const OPTION_STRAY = 20;
/**
 * How long a finger rests on an option before the list owns the gesture. Short
 * enough to feel immediate, long enough that a scroll, which moves within the
 * first frames, is never taken.
 */
const OPTION_HOLD_MS = 135;

/**
 * A question's options as one surface: press an option, slide to another,
 * release to choose; slide off the options to back out. One highlight travels
 * between the rows. A plain tap or click chooses the option under it, and the
 * keyboard chooses the focused one.
 */
function OptionList({ question, isSelected, blocked, interactive, onPick, bare, media }: {
  question: QuestionDefinition;
  isSelected: (label: string) => boolean;
  blocked?: Record<string, string>;
  interactive: boolean;
  onPick: (label: string) => void;
  bare?: boolean;
  media?: Record<string, React.ReactNode>;
}): React.JSX.Element {
  const list = useRef<HTMLDivElement | null>(null);
  const highlight = useRef<HTMLDivElement | null>(null);
  const active = useRef(-1);

  const rows = (): HTMLButtonElement[] => Array.from(list.current?.querySelectorAll<HTMLButtonElement>('[data-option]') ?? []);

  /** The enabled option under a point; -1 over a blocked one, or once the pointer has strayed off the options. */
  const optionAt = (x: number, y: number): number => {
    const bounds = list.current?.getBoundingClientRect();
    if (!bounds || x < bounds.left - OPTION_STRAY || x > bounds.right + OPTION_STRAY || y < bounds.top - OPTION_STRAY || y > bounds.bottom + OPTION_STRAY) return -1;
    let best = -1;
    let bestGap = Infinity;
    rows().forEach((node, index) => {
      const rect = node.getBoundingClientRect();
      // Options can stand side by side.
      const gap = Math.hypot(Math.max(rect.left - x, 0, x - rect.right), Math.max(rect.top - y, 0, y - rect.bottom));
      if (gap < bestGap) { bestGap = gap; best = index; }
    });
    return best >= 0 && rows()[best]?.disabled ? -1 : best;
  };

  const setActive = (index: number) => {
    const bar = highlight.current;
    if (index === active.current || !bar) return;
    const from = active.current;
    active.current = index;
    const target = rows()[index];
    if (!target) { delete bar.dataset.on; return; }
    // Arriving from nowhere, the highlight appears in place; between options it travels.
    if (from < 0) bar.style.transition = 'opacity 80ms linear';
    bar.style.setProperty('--tac-hi-x', `${target.offsetLeft}px`);
    bar.style.setProperty('--tac-hi-y', `${target.offsetTop}px`);
    bar.style.setProperty('--tac-hi-w', `${target.offsetWidth}px`);
    bar.style.setProperty('--tac-hi-h', `${target.offsetHeight}px`);
    if (from < 0) { void bar.offsetHeight; bar.style.transition = ''; }
    bar.dataset.on = '';
    tick();
  };

  useDrag(list, {
    axis: 'y',
    holdMs: OPTION_HOLD_MS,
    onStart: (_, event) => interactive && !(event.target as Element).closest('[data-option-media]'),
    onArm: ({ x, y }) => setActive(optionAt(x, y)),
    onMove: ({ x, y }) => setActive(optionAt(x, y)),
    onEnd: ({ x, y, cancelled, tap }) => {
      const picked = cancelled ? -1 : tap ? optionAt(x, y) : active.current;
      setActive(-1);
      const label = picked >= 0 ? question.options[picked]?.label : undefined;
      if (label !== undefined) { tick(); onPick(label); }
    },
  });

  return (
    <div ref={list} className={`tac-options ${bare ? 'ask-options' : 'mt-2.5 flex flex-col gap-1.5'}`}>
      <div ref={highlight} className="tac-options-hi" aria-hidden="true" />
      {question.options.map((option) => {
        const selected = isSelected(option.label);
        const blockedWhy = blocked?.[option.label];
        const enabled = interactive && !blockedWhy;
        const press = {
          type: 'button' as const,
          disabled: !enabled,
          title: blockedWhy,
          'data-option': '',
          // Pointer picks are settled on release above; a click with no pointer behind it is the keyboard.
          onClick: (event: React.MouseEvent) => { if (event.detail === 0) onPick(option.label); },
          'data-testid': 'decision-card-option',
        };
        const why = blockedWhy ?? displayLabel(option.description ?? '');
        if (bare) {
          return (
            <div key={option.label} className="ask-choice">
              {media?.[option.label] && <div data-option-media="" className="ask-media">{media[option.label]}</div>}
              <button {...press} aria-pressed={question.multiSelect ? selected : undefined} data-selected={selected || undefined}>
                <span className="ask-label">{displayLabel(option.label)}{isRecommended(option) && <><span className="ask-gap"> </span><span className="ask-pick">Recommended</span></>}</span>
                {why && <span className="ask-why">{why}</span>}
              </button>
            </div>
          );
        }
        return (
          <button
            key={option.label}
            {...press}
            className={`w-full rounded-md border px-3 py-2 text-left transition-colors ${
              selected
                ? 'border-cyan-500/50 bg-cyan-500/10 dark:border-cyan-400/50 dark:bg-cyan-400/10'
                : 'border-parchment-200 bg-parchment-50 dark:border-white/[0.08] dark:bg-stone-900/50'
            } ${enabled ? 'cursor-pointer [@media(hover:hover)]:hover:border-cyan-500/50 [@media(hover:hover)]:hover:bg-cyan-500/10 dark:[@media(hover:hover)]:hover:border-cyan-400/50 dark:[@media(hover:hover)]:hover:bg-cyan-400/10' : 'opacity-60 cursor-not-allowed'}`}
          >
            <span className="flex items-baseline gap-3">
              {question.multiSelect && (
                <span className={`relative top-[2px] inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border ${selected ? 'border-cyan-500 dark:border-cyan-400' : 'border-parchment-300 dark:border-white/[0.24]'}`}>
                  {selected && <Check size={10} className="text-cyan-700 dark:text-cyan-400" />}
                </span>
              )}
              <span className={`min-w-0 flex-1 text-sm font-medium leading-[1.5] ${tk.text.heading}`}>{displayLabel(option.label)}</span>
              {isRecommended(option) && <span className={`shrink-0 text-[11px] ${tk.text.muted}`}>Recommended</span>}
            </span>
            {why && <span className={`mt-0.5 block text-[13px] leading-[1.5] ${tk.text.secondary}`}>{why}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Text the answer is about, verbatim: never trimmed, rewritten or cut short. */
function QuestionDetail({ text }: { text: string }): React.JSX.Element {
  return (
    <div data-testid="decision-card-detail" className={`mt-2 rounded-md border ${tk.card.border} px-3 py-2 text-[14px] leading-[1.55] whitespace-pre-wrap break-words ${tk.text.heading}`}>
      {text}
    </div>
  );
}

const PARAGRAPHS = /\n\s*\n/;
const withoutLinks = (paragraphs: string[]): string => paragraphs.join('\n\n').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');

/** The question's first paragraph is the ask; any after it (Claude Code's own prompts carry one) explain it. */
function QuestionText({ text }: { text: string }): React.JSX.Element {
  const [ask, ...rest] = text.split(PARAGRAPHS);
  return (
    <div className="min-w-0 flex-1">
      <p className={`text-[15px] leading-[1.5] font-medium whitespace-pre-wrap break-words text-balance ${tk.text.heading}`}>{ask}</p>
      {rest.length > 0 && <p className={`mt-1 text-[13px] leading-[1.5] whitespace-pre-wrap break-words ${tk.text.muted}`}>{withoutLinks(rest)}</p>}
    </div>
  );
}
