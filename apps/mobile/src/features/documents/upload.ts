/**
 * Uploads a picked file straight to document storage: the server records it
 * and signs a link, the phone PUTs the bytes to the Worker, then the server
 * confirms what landed. Bytes never pass through the API server.
 */
import { DOCUMENT_MIME, kindForFilename, MAX_DOCUMENT_BYTES } from '@progress-graph/core';
import type { DocumentRecord, DocumentUpload } from '@progress-graph/core';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';

import { api, ApiError } from '../../lib/api';
import { uploadFailureMessage } from '../../lib/documentFiles';

/** A failure worth showing as it is. */
export class UploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UploadError';
  }
}

export interface PickedDocument {
  uri: string;
  name: string;
  sizeBytes: number;
  mime: string;
}

const LEGACY = new Set(['doc', 'xls', 'ppt']);

/** Opens the system picker for supported document types. Null when cancelled. */
export async function pickDocument(): Promise<PickedDocument | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: Object.values(DOCUMENT_MIME),
    copyToCacheDirectory: true,
    multiple: false,
  });
  const asset = result.canceled ? null : result.assets?.[0];
  if (!asset) return null;

  return prepareDocument(asset);
}

export async function prepareDocument(asset: { name: string; uri: string; size?: number }): Promise<PickedDocument> {
  const kind = kindForFilename(asset.name);
  if (!kind) {
    const extension = asset.name.split('.').pop()?.toLowerCase() ?? '';
    throw new UploadError(
      LEGACY.has(extension)
        ? `Old .${extension} files aren’t supported. Save it as .${extension}x first.`
        : 'Only PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx) and EPUB (.epub) files can be uploaded.',
    );
  }
  let sizeBytes = asset.size ?? 0;
  if (!sizeBytes) {
    const info = await FileSystem.getInfoAsync(asset.uri);
    sizeBytes = info.exists ? info.size : 0;
  }
  if (sizeBytes <= 0) throw new UploadError('This file is empty.');
  if (sizeBytes > MAX_DOCUMENT_BYTES) throw new UploadError(uploadFailureMessage(413));
  // Pickers report vague types; the server and storage check the real one.
  return { uri: asset.uri, name: asset.name, sizeBytes, mime: DOCUMENT_MIME[kind] };
}

export interface UploadHandle {
  done: Promise<DocumentRecord>;
  cancel: () => void;
}

/** Starts the upload and reports progress from 0 to 1. */
export function uploadDocument(
  file: PickedDocument,
  folderId: string | null,
  onProgress: (fraction: number) => void,
): UploadHandle {
  let task: FileSystem.UploadTask | null = null;
  let cancelled = false;

  const done = (async () => {
    let started: DocumentUpload;
    try {
      started = await api.docs.startUpload({
        name: file.name,
        mime: file.mime,
        sizeBytes: file.sizeBytes,
        folderId,
      });
    } catch (error) {
      if (error instanceof ApiError) throw new UploadError(uploadFailureMessage(error.status, error.message));
      throw error;
    }
    const abandon = () => api.docs.remove(started.id).catch(() => {});
    if (cancelled) {
      void abandon();
      throw new UploadError('Upload cancelled.');
    }

    task = FileSystem.createUploadTask(
      started.uploadUrl,
      file.uri,
      {
        httpMethod: 'PUT',
        uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
        // Storage checks both against the signed upload link.
        headers: { 'Content-Type': started.document.mime, 'Content-Length': String(file.sizeBytes) },
      },
      ({ totalBytesSent, totalBytesExpectedToSend }) => {
        const total = totalBytesExpectedToSend > 0 ? totalBytesExpectedToSend : file.sizeBytes;
        onProgress(Math.min(1, totalBytesSent / total));
      },
    );
    const result = await task.uploadAsync().catch(() => undefined);
    if (cancelled || !result || result.status < 200 || result.status >= 300) {
      // Frees the quota now; the daily cleanup would catch it otherwise.
      void abandon();
      if (cancelled) throw new UploadError('Upload cancelled.');
      throw new UploadError(uploadFailureMessage(result?.status ?? 0));
    }

    try {
      const { document } = await api.docs.completeUpload(started.id);
      onProgress(1);
      return document;
    } catch (error) {
      if (error instanceof ApiError) throw new UploadError(uploadFailureMessage(error.status, error.message));
      throw error;
    }
  })();

  return {
    done,
    cancel: () => {
      cancelled = true;
      void task?.cancelAsync();
    },
  };
}
