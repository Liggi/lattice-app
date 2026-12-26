import { createContext } from 'react';

/** Whether the words are on a light or a dark page, where that isn't the app's own dark one: a letter in a scene is always paper. */
export const PageMode = createContext<'light' | 'dark' | null>(null);
