import { createContext, useContext } from 'react';
import type { StudyHint } from '@/types/study-hint';

/** The conversation's hints, by the id of the reply each is on. */
export const HintsContext = createContext<ReadonlyMap<string, StudyHint>>(new Map());

/** How a letter has its lamps: on its paper, with the last reply's at the letter's foot, beside Reply. */
export interface OnLetter { moon: boolean; atFoot: string | null }
export const OnLetterContext = createContext<OnLetter | null>(null);

/** The hint to show under a message. None for the one a letter has at its foot. */
export function useHintUnder(messageId: string): StudyHint | undefined {
  const hint = useContext(HintsContext).get(messageId), letter = useContext(OnLetterContext);
  return letter?.atFoot === messageId ? undefined : hint;
}
