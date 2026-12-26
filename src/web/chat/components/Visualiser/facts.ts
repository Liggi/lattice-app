import { withoutThreadRefs } from '@/types/project-state';

/** Words written for a note, without the markdown and thread numbers that mean nothing here. */
export const plain = (text: string | null | undefined): string => withoutThreadRefs(text ?? '').replace(/!?\[([^\]]*)\]\([^)\s]*\)/g, '$1').replace(/[`*]+/g, '').trim();
