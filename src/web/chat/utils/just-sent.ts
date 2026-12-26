/** What has been sent from this page while its conversation has been open. A long one stays unfolded there, so that its end can be checked. */
const sent = new Set<string>();

export const noteSent = (text: string): void => { sent.add(text.trim()); };
export const wasJustSent = (text: string): boolean => sent.has(text.trim());
export const forgetSent = (): void => { sent.clear(); };
