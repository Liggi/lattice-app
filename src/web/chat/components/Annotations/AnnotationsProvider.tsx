/**
 * Annotate mode for the whole app: `start()` from any button, or Alt+A
 * anywhere. Saves the note with its screenshots, then
 * either leaves it queued in Inbox → Annotations or starts a fix session.
 */

import { type JSX, type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { AnnotationTarget } from '@/types/annotations';
import { useConversations } from '../../contexts/ConversationsContext';
import { useFeatureOn, usePreferencesContext } from '../../contexts/PreferencesContext';
import { useToast } from '../Toast/Toast';
import { AnnotateOverlay, type AnnotateSubmit } from './AnnotateOverlay';
import { createAnnotation, launchFix, sendToSession, useAnnotations, useRefreshAnnotations } from './annotations-client';
import { conversationIdFromPath } from './page-context';
import { captureSpot } from './capture';
import { useFixModel } from './fix-model';
import { launchChoiceRequest } from '../Composer/launch-choice';

interface AnnotationsContextValue {
  start: () => void;
  active: boolean;
  /** Whether screen annotations are turned on (`features.screenAnnotations`); controls that start one show only then. */
  enabled: boolean;
}

const AnnotationsContext = createContext<AnnotationsContextValue>({ start: () => {}, active: false, enabled: false });

export function useAnnotate(): AnnotationsContextValue {
  return useContext(AnnotationsContext);
}

/** Where a fix can go from this screen: Lattice's source first, then the project the screen shows. */
function useTargets(): AnnotationTarget[] {
  const { data } = useAnnotations();
  const { conversations } = useConversations();
  const { pathname } = useLocation();
  return useMemo(() => {
    const targets: AnnotationTarget[] = [];
    if (data?.defaultTarget) targets.push(data.defaultTarget);
    const conversationId = conversationIdFromPath(pathname);
    const shown = conversationId ? conversations.find((c) => c.conversationId === conversationId) : undefined;
    // A worker's page counts as its project's: the fix belongs in the project's folder.
    const project = shown?.pickedUpFrom ? conversations.find((c) => c.conversationId === shown.pickedUpFrom) ?? shown : shown;
    if (project && !targets.some((t) => t.workingDirectory === project.workingDirectory)) {
      targets.push({ kind: 'project', workingDirectory: project.workingDirectory, label: project.workingDirectory.split('/').filter(Boolean).pop() ?? project.workingDirectory });
    }
    return targets;
  }, [data?.defaultTarget, conversations, pathname]);
}

/**
 * Screen annotations are opt-in. While they are off nothing here mounts: no
 * Alt+A shortcut, no queue reads, no overlay, and `useAnnotate().enabled` is
 * false so the Annotate controls stay out of the page.
 */
export function AnnotationsProvider({ children }: { children: ReactNode }): JSX.Element {
  const enabled = useFeatureOn('screenAnnotations');
  if (!enabled) return <>{children}</>;
  return <EnabledAnnotationsProvider>{children}</EnabledAnnotationsProvider>;
}

function EnabledAnnotationsProvider({ children }: { children: ReactNode }): JSX.Element {
  const [active, setActive] = useState(false);
  const targets = useTargets();
  const navigate = useNavigate();
  const refresh = useRefreshAnnotations();
  const { showToast, dismissToast } = useToast();
  // The last "Note queued" toast: dropped when annotating again, so toasts never stack or end up in the next screenshot.
  const queuedToast = useRef<string | null>(null);
  const { serverConfig } = usePreferencesContext();
  const { invalidateConversations } = useConversations();
  const fixModel = useFixModel();

  const start = useCallback(() => {
    if (queuedToast.current) dismissToast(queuedToast.current);
    queuedToast.current = null;
    setActive(true);
  }, [dismissToast]);
  const close = useCallback(() => setActive(false), []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Works in text fields too: the chat composer holds focus almost always, so
      // skipping fields would leave the shortcut dead in chat. It costs typing "å" with Option+A.
      if (event.defaultPrevented || !event.altKey || event.metaKey || event.ctrlKey || event.shiftKey || event.code !== 'KeyA') return;
      event.preventDefault();
      if (active) setActive(false); else start();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, start]);


  const submit = useCallback(async (input: AnnotateSubmit) => {
    const saved = await createAnnotation({
      note: input.note,
      target: input.target,
      context: input.context,
      ...(input.capture ? { cropPng: input.capture.cropPng, fullPng: input.capture.fullPng } : {}),
    });
    void refresh();
    if (!input.fixNow) {
      setActive(false);
      queuedToast.current = showToast({
        title: 'Note queued',
        type: 'success',
        duration: 4000,
        action: { label: 'Annotate another', onClick: start },
      });
      return;
    }
    const launched = input.sendTo
      ? await sendToSession([saved.id], input.sendTo)
      : await launchFix([saved.id], launchChoiceRequest(fixModel.choice, fixModel.options.defaults), serverConfig?.defaultPermissionMode);
    void refresh();
    void invalidateConversations();
    setActive(false);
    void navigate(launched.url);
  }, [refresh, showToast, start, fixModel.choice, fixModel.options.defaults, serverConfig?.defaultPermissionMode, invalidateConversations, navigate]);

  const value = useMemo(() => ({ start, active, enabled: true }), [start, active]);
  return (
    <AnnotationsContext.Provider value={value}>
      {children}
      {active && <AnnotateOverlay targets={targets} capture={captureSpot} onSubmit={submit} onClose={close} onShowAll={() => { close(); void navigate('/inbox?tab=annotations'); }} />}
    </AnnotationsContext.Provider>
  );
}
