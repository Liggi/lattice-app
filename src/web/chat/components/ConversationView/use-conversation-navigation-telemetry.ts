import { useCallback, useEffect, useRef, type MutableRefObject } from 'react';

type NavigationStateRef = MutableRefObject<{ conversationId?: string; time?: number; traceId?: string }>;

export function useConversationNavigationTelemetry(params: {
  conversationId?: string;
  conversationDetails?: { sessionId?: string; messages?: unknown[]; totalMessages?: number };
  insights?: { context?: { mission?: string } | null } | null;
  navStartRef: NavigationStateRef;
  navigationDebugEnabled: boolean;
}): {
  onPerfRender: (id: string, phase: string, actualDuration: number, baseDuration: number) => void;
} {
  const { conversationId, conversationDetails, insights, navStartRef, navigationDebugEnabled } = params;
  const detailsLoggedRef = useRef<string | null>(null);
  const insightsLoggedRef = useRef<string | null>(null);
  const perfLoggingEnabled = typeof window !== 'undefined' && window.localStorage.getItem('perf-debug') === '1';

  const onPerfRender = useCallback((
    _id: string,
    _phase: string,
    actualDuration: number,
    _baseDuration: number
  ) => {
    if (!perfLoggingEnabled) return;
    if (actualDuration < 32) return;
  }, [perfLoggingEnabled]);

  useEffect(() => {
    if (!conversationId) return;
    const traceId = `nav-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    navStartRef.current = { conversationId, time: performance.now(), traceId };
    detailsLoggedRef.current = null;
    insightsLoggedRef.current = null;
  }, [conversationId, navigationDebugEnabled, navStartRef]);

  useEffect(() => {
    if (!conversationId || !conversationDetails) return;
    if (detailsLoggedRef.current === conversationId) return;
    detailsLoggedRef.current = conversationId;
    const navState = navStartRef.current;
    const start = navState.conversationId === conversationId ? navState.time : undefined;
    const _deltaMs = start ? Math.round(performance.now() - start) : null;
    const _traceId = navState.conversationId === conversationId ? navState.traceId : undefined;
  }, [conversationDetails, conversationId, navStartRef]);

  useEffect(() => {
    if (!conversationId || !insights) return;
    if (insightsLoggedRef.current === conversationId) return;
    insightsLoggedRef.current = conversationId;
    const start = navStartRef.current.conversationId === conversationId ? navStartRef.current.time : undefined;
    const _deltaMs = start ? Math.round(performance.now() - start) : null;
  }, [conversationId, insights, navStartRef]);

  return {
    onPerfRender,
  };
}
