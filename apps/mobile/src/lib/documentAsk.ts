import type { HighlightColor } from '@progress-graph/core';

/** What the document viewer hands the app when you tap Ask AI: the text being read and where it sits. */
export interface DocumentAskSource {
  passage?: string;
  context: string;
  pageLabel?: string;
  documentName?: string;
}

/** Where the viewer's zoom stands. Documents that can't zoom never send one. */
export interface ViewerZoom {
  percent: number;
  canZoomIn: boolean;
  canZoomOut: boolean;
}

/**
 * What the viewer tells the app. `selection` arrives each time the selected text
 * changes, with `null` once nothing is selected; `zoom` arrives once the document
 * can zoom and each time the zoom changes. Viewers from before highlighting in the
 * app never say `canHighlight`, so it reads as `false`.
 */
export type ViewerMessage =
  | { type: 'shown' }
  | { type: 'askAi'; source: DocumentAskSource }
  | { type: 'selection'; source: DocumentAskSource | null; canHighlight: boolean }
  | { type: 'zoom'; zoom: ViewerZoom };

export type ZoomStep = 'in' | 'out' | 'reset';

/** What the app asks of the viewer. A highlight names its passage, so the viewer marks only that selection. */
export type ViewerCommand =
  | { type: 'highlight'; color: HighlightColor; passage: string }
  | { type: 'zoom'; step: ZoomStep };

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
      return { type: 'selection', source: source.passage ? source : null, canHighlight: fields.canHighlight === true };
    }
    case 'zoom': {
      const { percent, canZoomIn, canZoomOut } = fields;
      if (typeof percent !== 'number' || !Number.isFinite(percent)) return null;
      return { type: 'zoom', zoom: { percent: Math.round(percent), canZoomIn: canZoomIn === true, canZoomOut: canZoomOut === true } };
    }
    default:
      return null;
  }
}

/** The same text at the same place: reopening keeps that chat. */
export const sameAskSource = (a: DocumentAskSource, b: DocumentAskSource) =>
  a.passage === b.passage && a.context === b.context && a.pageLabel === b.pageLabel;

/** The script that hands a command to the viewer. Viewers without the bridge ignore it. */
export const viewerCommandScript = (command: ViewerCommand) =>
  `window.__pgViewer && window.__pgViewer(${JSON.stringify(command)}); true;`;
