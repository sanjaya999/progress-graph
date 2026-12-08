import { z } from 'zod';

// ---------------------------------------------------------------------------
// Documents: PDF, Word, Excel and PowerPoint files in folders, stored in Cloudflare R2.
// ---------------------------------------------------------------------------

export const DOCUMENT_KINDS = ['pdf', 'docx', 'xlsx', 'pptx', 'epub'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

/** The one MIME type each kind is uploaded, stored and served with. Legacy .doc, .xls and .ppt are not accepted. */
export const DOCUMENT_MIME: Record<DocumentKind, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  epub: 'application/epub+zip',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

/** For file inputs' `accept` and pickers' type filters. */
export const DOCUMENT_ACCEPT = [...DOCUMENT_KINDS.map((kind) => `.${kind}`), ...Object.values(DOCUMENT_MIME)].join(',');
export const DOCUMENT_TYPES_HINT = 'PDF, Word, Excel, PowerPoint and EPUB up to 50 MB';

export const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024;
export const DOCUMENT_QUOTA_BYTES = 400 * 1024 * 1024;
export const MAX_DOCUMENTS_PER_USER = 500;
/** Uploads started per user in any rolling 24 hours. */
export const MAX_DAILY_DOCUMENT_UPLOADS = 50;
export const MAX_DOCUMENT_NAME = 200;
export const MAX_FOLDER_NAME = 120;

export type DocumentStatus = 'pending' | 'ready';
export type DocumentDisposition = 'inline' | 'attachment';

export interface DocFolder {
  id: string;
  /** Null for a folder at the top level. */
  parentId: string | null;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentRecord {
  id: string;
  /** Null at the top level. */
  folderId: string | null;
  name: string;
  kind: DocumentKind;
  mime: string;
  sizeBytes: number;
  status: DocumentStatus;
  pageCount: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentUsage {
  usedBytes: number;
  quotaBytes: number;
}

/** One call per folder: the whole (small) folder tree plus the documents in one folder or a search. */
export interface DocumentListing {
  folders: DocFolder[];
  documents: DocumentRecord[];
  usage: DocumentUsage;
}

export interface DocumentUpload {
  id: string;
  /** PUT the file here with `Content-Type: document.mime`. */
  uploadUrl: string;
  expiresAt: string;
  document: DocumentRecord;
}

export interface DocumentViewTicket {
  ticket: string;
  expiresAt: string;
  /** Path on the web app, such as `/docs/view/<id>?ticket=…`. */
  viewerPath: string;
}

/** What the viewer needs: signed read URLs plus a short grant to renew them. */
export interface DocumentViewSession {
  document: DocumentRecord;
  url: string;
  downloadUrl: string;
  expiresAt: string;
  /** Renews the URLs for this document only, without a session. */
  grant: string;
}

/** Lower-cased extension without the dot, or '' when there is none. */
export function fileExtension(filename: string): string {
  const dot = filename.lastIndexOf('.');
  return dot > 0 && dot < filename.length - 1 ? filename.slice(dot + 1).toLowerCase() : '';
}

/** The kind a file name says it is, or null for any other extension. */
export function kindForFilename(filename: string): DocumentKind | null {
  const extension = fileExtension(filename);
  return DOCUMENT_KINDS.find((kind) => kind === extension) ?? null;
}

/**
 * The kind a file is, or null unless it is a PDF, Word, Excel or PowerPoint
 * file whose extension and exact MIME type agree. Clients whose picker reports
 * a vague type send `DOCUMENT_MIME[kindForFilename(name)]`; storage then checks
 * the file's first bytes.
 */
export function documentKind(filename: string, mime: string): DocumentKind | null {
  const kind = kindForFilename(filename);
  return kind && mime.split(';', 1)[0].trim().toLowerCase() === DOCUMENT_MIME[kind] ? kind : null;
}

/** The folder and its ancestors, top level first. Empty for the top level or an unknown id. */
export function folderPath(folders: readonly DocFolder[], folderId: string | null): DocFolder[] {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const path: DocFolder[] = [];
  const seen = new Set<string>();
  for (let current = folderId ? byId.get(folderId) : undefined; current && !seen.has(current.id);) {
    seen.add(current.id);
    path.unshift(current);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return path;
}

/** Whether `folderId` is `ancestorId` or sits anywhere inside it. */
export function isWithinFolder(folders: readonly DocFolder[], folderId: string | null, ancestorId: string): boolean {
  return folderPath(folders, folderId).some((folder) => folder.id === ancestorId);
}

/** Direct subfolders of a folder (null for the top level), sorted by name. */
export function childFolders(folders: readonly DocFolder[], parentId: string | null): DocFolder[] {
  return folders
    .filter((folder) => folder.parentId === parentId)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
}

/** "1.2 MB", for sizes and quotas. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value >= 10 ? Math.round(value) : Math.round(value * 10) / 10} ${units[unit]}`;
}

// ---------------------------------------------------------------------------
// Request schemas
// ---------------------------------------------------------------------------

const docIdSchema = z.uuid();
/** Names keep their case but lose path separators and control characters. */
const cleanName = (max: number) => z.string().trim().min(1).max(max)
  .refine((name) => ![...name].some((char) => char === '/' || char === '\\' || char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127),
    'Name cannot contain slashes or control characters')
  .refine((name) => name !== '.' && name !== '..', 'Name cannot be . or ..');

export const folderNameSchema = cleanName(MAX_FOLDER_NAME);
export const documentNameSchema = cleanName(MAX_DOCUMENT_NAME);

export const createDocFolderSchema = z.strictObject({
  name: folderNameSchema,
  parentId: docIdSchema.nullable().optional(),
});

/** Rename, move (`parentId: null` moves to the top level), or both. */
export const updateDocFolderSchema = z.strictObject({
  name: folderNameSchema.optional(),
  parentId: docIdSchema.nullable().optional(),
}).refine((input) => input.name !== undefined || input.parentId !== undefined, {
  message: 'Provide a name or a parent folder',
});

export const deleteDocFolderQuerySchema = z.strictObject({
  recursive: z.enum(['0', '1']).default('0').transform((value) => value === '1'),
});

/** No `folderId` lists the top level; `q` searches every folder by name instead. */
export const documentListQuerySchema = z.strictObject({
  folderId: docIdSchema.optional(),
  q: z.string().trim().max(MAX_DOCUMENT_NAME).optional(),
});

export const createDocumentUploadSchema = z.strictObject({
  name: documentNameSchema,
  mime: z.string().trim().max(200),
  sizeBytes: z.int().min(1).max(MAX_DOCUMENT_BYTES),
  folderId: docIdSchema.nullable().optional(),
}).refine((input) => documentKind(input.name, input.mime) !== null, {
  message: 'Only PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx) and EPUB files are supported',
  path: ['name'],
});

export const updateDocumentSchema = z.strictObject({
  name: documentNameSchema.optional(),
  folderId: docIdSchema.nullable().optional(),
}).refine((input) => input.name !== undefined || input.folderId !== undefined, {
  message: 'Provide a name or a folder',
});

export const documentUrlQuerySchema = z.strictObject({
  disp: z.enum(['inline', 'attachment']).default('inline'),
});

/** The viewer opens a document with a one-time ticket from the app, a grant it already holds, or a session. */
export const documentViewSchema = z.strictObject({
  ticket: z.string().min(16).max(200).optional(),
  grant: z.string().min(16).max(2_000).optional(),
});

export const EPUB_MAGIC_LENGTH = 58;

/** EPUB's first local ZIP entry must be the uncompressed, unencrypted mimetype. */
export function hasEpubMagicBytes(head: Uint8Array): boolean {
  if (head.length < EPUB_MAGIC_LENGTH) return false;
  const header = new DataView(head.buffer, head.byteOffset, EPUB_MAGIC_LENGTH);
  const flags = header.getUint16(6, true);
  return header.getUint32(0, true) === 0x04034b50
    && (flags & 1) === 0
    && header.getUint16(8, true) === 0
    && ((flags & 8) !== 0 || (header.getUint32(18, true) === 20 && header.getUint32(22, true) === 20))
    && header.getUint16(26, true) === 8
    && header.getUint16(28, true) === 0
    && 'mimetypeapplication/epub+zip'.split('').every((char, index) => head[30 + index] === char.charCodeAt(0));
}

export const HIGHLIGHT_COLORS = ['yellow', 'green', 'blue', 'pink'] as const;
export const MAX_DOC_HIGHLIGHTS = 2000;
const color = z.enum(HIGHLIGHT_COLORS);
const quote = z.string().min(1).max(2000);
const note = z.string().max(2000).nullable();
const nearby = { prefix: z.string().max(128), suffix: z.string().max(128) };
const fraction = z.number().min(0).max(1);
const rect = z.strictObject({ x: fraction, y: fraction, w: fraction.positive(), h: fraction.positive() })
  .refine(({ x, y, w, h }) => x + w <= 1.000001 && y + h <= 1.000001);
export const highlightAnchorSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('pdf'), page: z.int().positive(), rects: z.array(rect).min(1).max(250), quote, ...nearby }),
  z.strictObject({ kind: z.literal('epub'), cfi: z.string().max(2000).regex(/^epubcfi\(.+\)$/), quote }),
  z.strictObject({ kind: z.literal('docx'), quote, ...nearby, index: z.int().nonnegative() }),
]);
export const createDocHighlightSchema = z.strictObject({
  color, anchor: highlightAnchorSchema, note: note.optional(),
});
export const updateDocHighlightSchema = z.strictObject({ color: color.optional(), note: note.optional() })
  .refine((value) => value.color !== undefined || value.note !== undefined);
const askTurn = z.strictObject({ role: z.enum(['user', 'assistant']), text: z.string().max(8000) });
export const DOCUMENT_ASK_HISTORY_MAX = 24;
export const documentAskSchema = z.strictObject({
  question: z.string().trim().min(1).max(2000),
  selection: z.string().max(2000).optional(),
  context: z.string().max(12000).optional(),
  /** Earlier turns of the chat, oldest first. Absent on a first question and from clients before follow-ups. */
  history: z.array(askTurn).max(DOCUMENT_ASK_HISTORY_MAX)
    .refine((turns) => turns[0]?.role !== 'assistant', 'The history starts with a question.').optional(),
});
export type DocumentAskInput = z.infer<typeof documentAskSchema>;
export type DocumentAskTurn = z.infer<typeof askTurn>;

/** The earlier turns sent with a follow-up: the latest that fit the schema, starting with a question. */
export function documentAskHistory(turns: readonly DocumentAskTurn[]): DocumentAskTurn[] {
  const recent = turns.slice(-DOCUMENT_ASK_HISTORY_MAX).map((turn) => ({ role: turn.role, text: turn.text.slice(0, 8000) }));
  const first = recent.findIndex((turn) => turn.role === 'user');
  return first === -1 ? [] : recent.slice(first);
}

export type HighlightAnchor = z.infer<typeof highlightAnchorSchema>;
export type HighlightColor = z.infer<typeof color>;
export interface DocHighlight {
  id: string;
  color: HighlightColor;
  anchor: HighlightAnchor;
  quote: string;
  note: string | null;
  position: string;
  createdAt: string;
  updatedAt: string;
}

export function highlightPosition(anchor: HighlightAnchor): string {
  const sortable = (value: number) => String(value).padStart(16, '0');
  switch (anchor.kind) {
    case 'pdf': {
      const first = anchor.rects[0];
      return [anchor.page, Math.round(first.y * 100000), Math.round(first.x * 100000)].map(sortable).join('.');
    }
    case 'docx': return sortable(anchor.index);
    case 'epub': {
      const [base, start] = anchor.cfi.split(',');
      return ((base + (start ?? '')).replace(/\[[^\]]*\]/g, '').match(/\d+/g) ?? [])
        .map((value) => sortable(Number(value))).join('.');
    }
  }
}
