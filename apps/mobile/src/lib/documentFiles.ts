/**
 * Plain helpers for Documents that the upload flow and the browser share.
 * Kept free of React Native so node's test runner can load them.
 */
import type { DocumentKind } from '@progress-graph/core';

/** What each upload failure means to the person uploading, by HTTP status from the server or storage. */
export function uploadFailureMessage(status: number, serverMessage?: string): string {
  switch (status) {
    case 0:
      return 'Can’t reach the server. Check your connection and try again.';
    case 403:
      return serverMessage || 'Documents are turned off. Turn them on in Profile, under Miscellaneous.';
    case 413:
      // The server names the quota; storage only knows the file was too big.
      return serverMessage && /space|used/i.test(serverMessage)
        ? serverMessage
        : 'This file is over 50 MB, the largest a document can be.';
    case 415:
      return 'This isn’t a real PDF, Word, Excel, PowerPoint or EPUB file.';
    case 429:
      return 'You can upload 50 files a day. Try again tomorrow.';
    case 507:
      return 'Document storage is full right now. Try again later.';
    default:
      return serverMessage || `The upload failed (${status}). Try again.`;
  }
}

/** Keeps a renamed document's extension, so "Report" for a PDF becomes "Report.pdf". */
export function withExtension(name: string, kind: DocumentKind): string {
  const trimmed = name.trim();
  return trimmed.toLowerCase().endsWith(`.${kind}`) ? trimmed : `${trimmed}.${kind}`;
}

/** A name safe to use as a file in the cache: no path separators or control characters. */
export function cacheFileName(name: string): string {
  const cleaned = [...name]
    .map((char) => (char === '/' || char === '\\' || char === ':' || char.charCodeAt(0) < 32 ? '_' : char))
    .join('')
    .trim();
  return cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned : 'document';
}
