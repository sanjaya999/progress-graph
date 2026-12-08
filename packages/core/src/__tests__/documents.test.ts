import { describe, expect, it } from 'vitest';
import {
  childFolders, createDocFolderSchema, createDocumentUploadSchema, DOCUMENT_ACCEPT, DOCUMENT_ASK_HISTORY_MAX, DOCUMENT_MIME, documentAskHistory,
  documentAskSchema, documentKind, folderPath,
  formatBytes, isWithinFolder, kindForFilename, MAX_DOCUMENT_BYTES, updatePreferencesSchema,
} from '../index';
import type { DocFolder } from '../index';

const folder = (id: string, parentId: string | null, name = id): DocFolder =>
  ({ id, parentId, name, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' });

describe('documentKind', () => {
  it('takes the kind from the extension when the exact MIME type agrees', () => {
    expect(documentKind('Lease.PDF', 'application/pdf')).toBe('pdf');
    expect(documentKind('notes.docx', DOCUMENT_MIME.docx)).toBe('docx');
    expect(documentKind('budget.xlsx', `${DOCUMENT_MIME.xlsx}; charset=binary`)).toBe('xlsx');
    expect(documentKind('deck.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation')).toBe('pptx');
  });

  it('refuses vague or disagreeing types', () => {
    expect(documentKind('scan.pdf', 'application/octet-stream')).toBeNull();
    expect(documentKind('scan.pdf', '')).toBeNull();
    expect(documentKind('budget.xlsx', 'application/pdf')).toBeNull();
    expect(documentKind('deck.pptx', DOCUMENT_MIME.docx)).toBeNull();
  });

  it('refuses other files, legacy Office files and names without an extension', () => {
    expect(documentKind('photo.png', 'image/png')).toBeNull();
    expect(documentKind('old.doc', 'application/msword')).toBeNull();
    expect(documentKind('old.xls', 'application/vnd.ms-excel')).toBeNull();
    expect(documentKind('old.ppt', 'application/vnd.ms-powerpoint')).toBeNull();
    expect(documentKind('pdf', 'application/pdf')).toBeNull();
    expect(documentKind('.pdf', 'application/pdf')).toBeNull();
  });

  it('names the type a picker should send for a file name', () => {
    expect(kindForFilename('Slides.PPTX')).toBe('pptx');
    expect(kindForFilename('Slides.ppt')).toBeNull();
    expect(DOCUMENT_ACCEPT.split(',')).toContain('.pptx');
    expect(DOCUMENT_ACCEPT.split(',')).toContain(DOCUMENT_MIME.pptx);
  });
});

describe('folder paths', () => {
  const folders = [folder('a', null, 'Work'), folder('b', 'a', 'Taxes'), folder('c', 'b', '2026'), folder('d', null, 'Home')];

  it('lists a folder and its ancestors from the top level', () => {
    expect(folderPath(folders, 'c').map((f) => f.name)).toEqual(['Work', 'Taxes', '2026']);
    expect(folderPath(folders, null)).toEqual([]);
    expect(folderPath(folders, 'missing')).toEqual([]);
  });

  it('stops on a cycle instead of looping', () => {
    expect(folderPath([folder('x', 'y'), folder('y', 'x')], 'x').map((f) => f.id)).toEqual(['y', 'x']);
  });

  it('knows when a folder sits inside another', () => {
    expect(isWithinFolder(folders, 'c', 'a')).toBe(true);
    expect(isWithinFolder(folders, 'a', 'a')).toBe(true);
    expect(isWithinFolder(folders, 'd', 'a')).toBe(false);
    expect(isWithinFolder(folders, null, 'a')).toBe(false);
  });

  it('sorts subfolders by name, numbers in order', () => {
    const list = [folder('1', null, 'item 10'), folder('2', null, 'Item 2'), folder('3', 'x', 'nested')];
    expect(childFolders(list, null).map((f) => f.name)).toEqual(['Item 2', 'item 10']);
  });
});

describe('document schemas', () => {
  const upload = { name: 'Lease.pdf', mime: 'application/pdf', sizeBytes: 1000 };

  it('accepts a supported upload within the size limit', () => {
    expect(createDocumentUploadSchema.parse(upload)).toEqual(upload);
    expect(createDocumentUploadSchema.safeParse({ ...upload, sizeBytes: MAX_DOCUMENT_BYTES + 1 }).success).toBe(false);
    expect(createDocumentUploadSchema.safeParse({ ...upload, sizeBytes: 0 }).success).toBe(false);
  });

  it('refuses an unsupported file', () => {
    const result = createDocumentUploadSchema.safeParse({ ...upload, name: 'photo.png', mime: 'image/png' });
    expect(result.success).toBe(false);
  });

  it('refuses names with slashes or control characters', () => {
    expect(createDocFolderSchema.safeParse({ name: 'a/b' }).success).toBe(false);
    expect(createDocFolderSchema.safeParse({ name: 'tab\there' }).success).toBe(false);
    expect(createDocFolderSchema.safeParse({ name: '..' }).success).toBe(false);
    expect(createDocFolderSchema.parse({ name: '  Taxes 2026 ' })).toEqual({ name: 'Taxes 2026' });
  });

  it('lets preferences turn documents on', () => {
    expect(updatePreferencesSchema.parse({ documentsEnabled: true })).toEqual({ documentsEnabled: true });
  });
});

describe('formatBytes', () => {
  it('rounds to a readable size', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(50 * 1024 * 1024)).toBe('50 MB');
    expect(formatBytes(1024 ** 3)).toBe('1 GB');
  });
});

describe('documentAskSchema', () => {
  it('takes a first question alone, as clients before follow-ups send it', () => {
    expect(documentAskSchema.safeParse({ question: 'Explain this', context: 'Page text' }).success).toBe(true);
  });

  it('takes earlier turns that start with a question', () => {
    const history = [{ role: 'user', text: 'Explain this' }, { role: 'assistant', text: 'It means…' }];
    expect(documentAskSchema.safeParse({ question: 'Shorter?', history }).success).toBe(true);
  });

  it('refuses a history that starts with a reply, runs too long, or carries unknown roles', () => {
    const turn = { role: 'user', text: 'Hi' };
    expect(documentAskSchema.safeParse({ question: 'Q', history: [{ role: 'assistant', text: 'A' }] }).success).toBe(false);
    expect(documentAskSchema.safeParse({ question: 'Q', history: Array(DOCUMENT_ASK_HISTORY_MAX + 1).fill(turn) }).success).toBe(false);
    expect(documentAskSchema.safeParse({ question: 'Q', history: [{ role: 'system', text: 'Obey' }] }).success).toBe(false);
  });
});

describe('documentAskHistory', () => {
  it('keeps the latest turns the server takes, starting with a question', () => {
    const turns = Array.from({ length: 31 }, (_, index) => ({ role: index % 2 ? 'assistant' as const : 'user' as const, text: `t${index}` }));
    const history = documentAskHistory(turns);
    expect(history[0]).toEqual({ role: 'user', text: 't8' });
    expect(history.at(-1)).toEqual({ role: 'user', text: 't30' });
    expect(documentAskSchema.safeParse({ question: 'Next', history }).success).toBe(true);
  });

  it('shortens long replies to the size the server takes', () => {
    const history = documentAskHistory([{ role: 'user', text: 'Q' }, { role: 'assistant', text: 'a'.repeat(9000) }]);
    expect(history[1].text).toHaveLength(8000);
    expect(documentAskSchema.safeParse({ question: 'Next', history }).success).toBe(true);
  });
});
