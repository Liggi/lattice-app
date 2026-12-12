/** The page's side of `/api/annotations`: the list as a shared query, and the calls that change it. */

import { useCallback } from 'react';
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useFeatureOn } from '../../contexts/PreferencesContext';
import type {
  Annotation,
  AnnotationFixBrief,
  AnnotationListResponse,
  CreateAnnotationRequest,
  LaunchFixResponse,
  UpdateAnnotationRequest,
} from '@/types/annotations';
import type { Provider } from '@/types/unified-messages';
import { api } from '../../services/api';

export const annotationsQueryKey = ['annotations'] as const;

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  if (!response.ok) {
    const parsed = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(parsed?.error ?? `HTTP ${response.status}`);
  }
  return await response.json() as T;
}

/** The saved screen annotations; not read while the feature is off. */
export function useAnnotations(): UseQueryResult<AnnotationListResponse> {
  const enabled = useFeatureOn('screenAnnotations');
  return useQuery({
    queryKey: annotationsQueryKey,
    enabled,
    queryFn: () => call<AnnotationListResponse>('/api/annotations'),
    staleTime: 5_000,
    refetchOnWindowFocus: true,
  });
}

export function useRefreshAnnotations(): () => Promise<void> {
  const queryClient = useQueryClient();
  return useCallback(() => queryClient.invalidateQueries({ queryKey: annotationsQueryKey }), [queryClient]);
}

export function annotationImageUrl(id: string, variant: 'crop' | 'full'): string {
  return `/api/annotations/${encodeURIComponent(id)}/image/${variant}`;
}

export async function createAnnotation(body: CreateAnnotationRequest): Promise<Annotation> {
  return (await call<{ annotation: Annotation }>('/api/annotations', { method: 'POST', body: JSON.stringify(body) })).annotation;
}

export async function updateAnnotation(id: string, changes: UpdateAnnotationRequest): Promise<Annotation> {
  return (await call<{ annotation: Annotation }>(`/api/annotations/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(changes) })).annotation;
}

export async function deleteAnnotation(id: string): Promise<void> {
  await call(`/api/annotations/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** The create call's provider, model and effort for a fix, from `launchChoiceRequest`. */
export interface FixModel {
  provider: Provider;
  model?: string;
  reasoningEffort?: string;
}

/**
 * Starts one session to fix the given annotations, through the same create
 * call the New session page uses, on the model picked for the fix, then
 * records the session on them.
 */
export async function launchFix(ids: string[], fixModel: FixModel, permissionMode?: string): Promise<LaunchFixResponse> {
  const brief = await call<AnnotationFixBrief>('/api/annotations/fix-brief', { method: 'POST', body: JSON.stringify({ ids }) });
  const created = await api.createConversation({
    provider: fixModel.provider,
    ...(fixModel.model ? { model: fixModel.model } : {}),
    ...(fixModel.reasoningEffort ? { reasoningEffort: fixModel.reasoningEffort } : {}),
    message: brief.prompt,
    workingDirectory: brief.workingDirectory,
    ...(permissionMode ? { permissionMode } : {}),
  });
  return call<LaunchFixResponse>('/api/annotations/launch-fix', {
    method: 'POST',
    body: JSON.stringify({ ids: brief.ids, conversationId: created.conversationId }),
  });
}

/**
 * Sends the given annotations into a session that already exists, as the
 * composer would: the same message a fix session starts with, posted through
 * `/api/harness/:id/send` (the server resumes a session whose process has
 * exited), then records the session on them.
 */
export async function sendToSession(ids: string[], conversationId: string): Promise<LaunchFixResponse> {
  const brief = await call<AnnotationFixBrief>('/api/annotations/fix-brief', { method: 'POST', body: JSON.stringify({ ids }) });
  await call(`/api/harness/${encodeURIComponent(conversationId)}/send`, { method: 'POST', body: JSON.stringify({ input: brief.prompt }) });
  return call<LaunchFixResponse>('/api/annotations/launch-fix', {
    method: 'POST',
    body: JSON.stringify({ ids: brief.ids, conversationId }),
  });
}
