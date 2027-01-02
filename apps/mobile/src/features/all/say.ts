/** Words for the line above the bar on All, from the page or the bar itself. */
export const listeners = new Set<(text: string) => void>();
export const say = (text: string) => listeners.forEach((listen) => listen(text));
