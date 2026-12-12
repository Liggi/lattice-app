import type { MutableRefObject } from 'react';
import type { ConversationDetailsResponse, NextStepProposal } from '@/web/chat/types';

export function maybeApplyProposedNextStepsFromConversationDetails(params: {
  conversationDetails: ConversationDetailsResponse;
  currentProposedNextSteps: NextStepProposal[] | null;
  isSessionIdle: boolean;
  isDismissedThisSession: boolean;
  setProposedNextSteps: (nextSteps: NextStepProposal[]) => void;
}): void {
  const proposed = params.conversationDetails.proposedNextSteps;
  if (!proposed || proposed.length === 0) {
    return;
  }
  if (params.currentProposedNextSteps || !params.isSessionIdle || params.isDismissedThisSession) {
    return;
  }

  params.setProposedNextSteps(proposed);
}

export function maybeFocusComposerOnInitialConversationLoad(params: {
  hasInitiallyFocusedRef: MutableRefObject<boolean>;
  composerRef: MutableRefObject<{ focusInput: () => void } | null>;
}): void {
  if (params.hasInitiallyFocusedRef.current) {
    return;
  }

  params.hasInitiallyFocusedRef.current = true;
  setTimeout(() => {
    if (focusIsTakenElsewhere(document.activeElement)) return;
    params.composerRef.current?.focusInput();
  }, 100);
}

/**
 * Whether the reader is already typing or working somewhere else: an open
 * dialog such as ⌘K, or another text field. The conversation's details can
 * arrive well after the page shows, so the initial composer focus must not
 * take focus from something the reader opened meanwhile; their keys would go
 * into chat.
 */
export function focusIsTakenElsewhere(active: Element | null): boolean {
  if (!active || active === document.body) return false;
  if (active.closest('[role="dialog"], [aria-modal="true"]')) return true;
  return active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement || (active instanceof HTMLElement && active.isContentEditable);
}
