/** What the document viewer hands the app when you tap Ask AI: the text being read and where it sits. */
export interface DocumentAskSource {
  passage?: string;
  context: string;
  pageLabel?: string;
  documentName?: string;
}

/**
 * What the viewer tells the app. `selection` arrives each time the selected text
 * changes, with `null` once nothing is selected.
 */
export type ViewerMessage =
  | { type: 'shown' }
  | { type: 'askAi'; source: DocumentAskSource }
  | { type: 'selection'; source: DocumentAskSource | null };

const text = (value: unknown, max: number) => (typeof value === 'string' && value.trim() ? value.slice(0, max) : undefined);

/** Lengths match the ask endpoint's limits. */
const askSource = ({ passage, context, pageLabel, documentName }: Record<string, unknown>): DocumentAskSource => ({
  passage: text(passage, 2000),
  context: text(context, 12000) ?? '',
  pageLabel: text(pageLabel, 120),
  documentName: text(documentName, 200),
});

/** Reads a viewer message. Anything the app doesn't handle is `null`. */
export function parseViewerMessage(data: string): ViewerMessage | null {
  let message: unknown;
  try {
    message = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof message !== 'object' || message === null) return null;
  const fields = message as Record<string, unknown>;
  switch (fields.type) {
    case 'shown':
      return { type: 'shown' };
    case 'askAi':
      return { type: 'askAi', source: askSource(fields) };
    case 'selection': {
      const source = askSource(fields);
      return { type: 'selection', source: source.passage ? source : null };
    }
    default:
      return null;
  }
}

/** The same text at the same place: reopening keeps that chat. */
export const sameAskSource = (a: DocumentAskSource, b: DocumentAskSource) =>
  a.passage === b.passage && a.context === b.context && a.pageLabel === b.pageLabel;
