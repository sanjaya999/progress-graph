/** What the document viewer hands the app when you tap Ask AI: the text being read and where it sits. */
export interface DocumentAskSource {
  passage?: string;
  context: string;
  pageLabel?: string;
  documentName?: string;
}

const text = (value: unknown, max: number) => (typeof value === 'string' && value.trim() ? value.slice(0, max) : undefined);

/** Reads a viewer message. Anything that isn't an Ask AI request is `null`. Lengths match the ask endpoint's limits. */
export function parseAskMessage(data: string): DocumentAskSource | null {
  let message: unknown;
  try {
    message = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof message !== 'object' || message === null || (message as { type?: unknown }).type !== 'askAi') return null;
  const { passage, context, pageLabel, documentName } = message as Record<string, unknown>;
  return {
    passage: text(passage, 2000),
    context: text(context, 12000) ?? '',
    pageLabel: text(pageLabel, 120),
    documentName: text(documentName, 200),
  };
}

/** The same text at the same place: reopening keeps that chat. */
export const sameAskSource = (a: DocumentAskSource, b: DocumentAskSource) =>
  a.passage === b.passage && a.context === b.context && a.pageLabel === b.pageLabel;
