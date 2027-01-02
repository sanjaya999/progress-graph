/**
 * Documents: PDF, Word, Excel, PowerPoint and EPUB files in folders. Off until the
 * person turns it on in Profile → Miscellaneous. Each folder is one cached
 * request that also carries the whole folder tree, so breadcrumbs and moves
 * need nothing more.
 */
import { childFolders, DOCUMENT_TYPES_HINT, folderPath, formatBytes, isWithinFolder } from '@progress-graph/core';
import type { DocFolder, DocumentRecord } from '@progress-graph/core';
import { Redirect, router, useFocusEffect } from 'expo-router';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Pencil,
  Trash2,
  Upload,
  X,
} from 'lucide-react-native';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, BackHandler, FlatList, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  Button,
  Divider,
  EmptyState,
  ErrorBanner,
  Field,
  IconButton,
  ListRow,
  Loading,
  ProgressBar,
  Row,
  Sheet,
  T,
} from '../../src/components/ui';
import { useBarSpace } from '../../src/components/BottomBar';
import { BarFade } from '../../src/features/today/BarFade';
import { DocumentRow, FolderRow } from '../../src/features/documents/DocumentRows';
import type { DocTarget } from '../../src/features/documents/DocumentRows';
import { openDocumentElsewhere } from '../../src/features/documents/download';
import { pickDocument, uploadDocument, UploadError } from '../../src/features/documents/upload';
import type { PickedDocument, UploadHandle } from '../../src/features/documents/upload';
import { api, ApiError, errorMessage } from '../../src/lib/api';
import { useAuth } from '../../src/lib/auth';
import { withExtension } from '../../src/lib/documentFiles';
import { haptics, toast } from '../../src/lib/haptics';
import { useResource } from '../../src/lib/hooks';
import { usePreferences } from '../../src/lib/preferences';
import { useTheme } from '../../src/lib/theme';
import { useInTab, useTabBack } from '../../src/lib/useBarTabs';
import { GUTTER, SPACE } from '../../src/lib/tokens';

type Item = { key: string; folder: DocFolder } | { key: string; document: DocumentRecord };

type SheetState =
  | { mode: 'actions'; target: DocTarget }
  | { mode: 'rename'; target: DocTarget }
  | { mode: 'move'; target: DocTarget }
  | { mode: 'newFolder' };

const SEARCH_DELAY_MS = 300;

const targetName = (target: DocTarget) => (target.type === 'folder' ? target.folder.name : target.document.name);

export default function DocumentsScreen() {
  const { status } = useAuth();
  const { preferences, ready } = usePreferences();
  // The assistant and Documents live on the server; offline mode has neither.
  if (status === 'offline') return <Redirect href="/" />;
  if (status !== 'signedIn') return <Redirect href="/login" />;
  if (!ready) return <Loading />;
  if (preferences.documentsEnabled !== true) return <Redirect href="/" />;
  return <Documents />;
}

function Documents() {
  const { colors, surfaces } = useTheme();
  const insets = useSafeAreaInsets();
  const inTab = useInTab();
  const tabBack = useTabBack();
  const barSpace = useBarSpace();
  const [folderId, setFolderId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [upload, setUpload] = useState<{ name: string; progress: number } | null>(null);
  const uploadHandle = useRef<UploadHandle | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [query]);

  const key = search ? `docs:search:${search.toLowerCase()}` : `docs:folder:${folderId ?? 'top'}`;
  const listing = useResource(
    key,
    () => api.docs.list(search ? { q: search } : { folderId: folderId ?? undefined }),
    { keepPrevious: true },
  );
  const folders = useMemo(() => listing.data?.folders ?? [], [listing.data]);
  const path = useMemo(() => folderPath(folders, folderId), [folders, folderId]);
  const folderNames = useMemo(() => new Map(folders.map((folder) => [folder.id, folder.name])), [folders]);

  const items = useMemo<Item[]>(() => {
    const documents = (listing.data?.documents ?? []).map((document) => ({ key: `d:${document.id}`, document }));
    // Another folder's or search's rows would be wrong here, so show none while this one loads.
    if (listing.placeholder) return [];
    if (search) return documents;
    return [...childFolders(folders, folderId).map((folder) => ({ key: `f:${folder.id}`, folder })), ...documents];
  }, [listing.data, listing.placeholder, folders, folderId, search]);

  const subfolderCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const folder of folders) if (folder.parentId) counts.set(folder.parentId, (counts.get(folder.parentId) ?? 0) + 1);
    return counts;
  }, [folders]);

  const stepBack = useCallback(() => {
    if (search || query) {
      setQuery('');
      setSearch('');
      return true;
    }
    if (folderId) {
      setFolderId(path.length > 1 ? path[path.length - 2].id : null);
      return true;
    }
    return false;
  }, [search, query, folderId, path]);

  // Android hardware back and the header arrow share one navigation step.
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', stepBack);
      return () => subscription.remove();
    }, [stepBack]),
  );

  const openFolder = useCallback((id: string | null) => {
    haptics.select();
    setQuery('');
    setSearch('');
    setFolderId(id);
  }, []);

  const openDocument = useCallback((document: DocumentRecord) => {
    haptics.tap();
    router.push({ pathname: '/documents/[id]', params: { id: document.id, name: document.name, mime: document.mime } });
  }, []);

  const showActions = useCallback((target: DocTarget) => {
    haptics.select();
    setSheet({ mode: 'actions', target });
    setSheetOpen(true);
  }, []);

  const closeSheet = () => setSheetOpen(false);

  /** Runs a change, then reloads the folder; a failure keeps the sheet open to try again. */
  const run = async (change: () => Promise<unknown>, done?: string) => {
    try {
      await change();
      haptics.success();
      if (done) toast(done);
      closeSheet();
      await listing.reload();
      return true;
    } catch (error) {
      haptics.error();
      toast(errorMessage(error), { alert: true });
      return false;
    }
  };

  const startUpload = async () => {
    if (upload) return;
    let file: PickedDocument | null;
    try {
      file = await pickDocument();
    } catch (error) {
      haptics.error();
      Alert.alert('Can’t upload this file', errorMessage(error));
      return;
    }
    if (!file) return;
    haptics.tap();
    setUpload({ name: file.name, progress: 0 });
    const handle = uploadDocument(file, search ? null : folderId, (progress) =>
      setUpload((current) => (current ? { ...current, progress } : current)),
    );
    uploadHandle.current = handle;
    try {
      const document = await handle.done;
      haptics.success();
      toast(`Uploaded ${document.name}`);
      await listing.reload();
    } catch (error) {
      if (!(error instanceof UploadError && error.message === 'Upload cancelled.')) {
        haptics.error();
        Alert.alert('Upload failed', error instanceof UploadError ? error.message : errorMessage(error));
      }
    } finally {
      uploadHandle.current = null;
      setUpload(null);
    }
  };

  const confirmDelete = (target: DocTarget) => {
    closeSheet();
    const name = targetName(target);
    if (target.type === 'document') {
      Alert.alert(`Delete ${name}?`, 'The file is deleted for good.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => void run(() => api.docs.remove(target.document.id), 'Deleted') },
      ]);
      return;
    }
    const removeAll = () => void run(() => api.docs.removeFolder(target.folder.id, true), 'Deleted');
    Alert.alert(`Delete ${name}?`, undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.docs.removeFolder(target.folder.id);
            haptics.success();
            toast('Deleted');
            await listing.reload();
          } catch (error) {
            if (error instanceof ApiError && error.status === 409) {
              Alert.alert(`${name} isn’t empty`, 'Delete it with every folder and file inside? This can’t be undone.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Delete all', style: 'destructive', onPress: removeAll },
              ]);
            } else {
              haptics.error();
              toast(errorMessage(error), { alert: true });
            }
          }
        },
      },
    ]);
  };

  const usage = listing.data?.usage;
  const sheetKey = sheet
    ? sheet.mode === 'newFolder'
      ? 'newFolder'
      : `${sheet.mode}:${sheet.target.type === 'folder' ? sheet.target.folder.id : sheet.target.document.id}`
    : '';

  return (
    <View style={{ flex: 1, backgroundColor: surfaces.canvas, paddingTop: insets.top }}>
      <Row style={{ paddingHorizontal: GUTTER - 4, paddingVertical: SPACE.sm, gap: SPACE.sm }}>
        {/* In the bar there is nothing to go back to from the top folder. */}
        {inTab && !tabBack && !search && !query && !folderId ? null : (
          <IconButton
            icon={ChevronLeft}
            label={search || query ? 'Clear search' : folderId ? 'Up a folder' : 'Back'}
            plain
            onPress={() => {
              if (!stepBack()) {
                if (tabBack) tabBack();
                else if (router.canGoBack()) router.back();
                else router.replace('/');
              }
            }}
          />
        )}
        <View style={{ flex: 1 }}>
          <T variant="strong" accessibilityRole="header" style={{ fontSize: 17 }}>
            Documents
          </T>
          {usage ? (
            <T variant="caption" numberOfLines={1}>
              {formatBytes(usage.usedBytes)} of {formatBytes(usage.quotaBytes)} used
            </T>
          ) : null}
        </View>
        <IconButton
          icon={FolderPlus}
          label="New folder"
          onPress={() => {
            haptics.tap();
            setSheet({ mode: 'newFolder' });
            setSheetOpen(true);
          }}
        />
        <IconButton icon={Upload} label="Upload a file" onPress={startUpload} />
      </Row>

      <View style={{ paddingHorizontal: GUTTER, paddingBottom: SPACE.sm }}>
        <Field
          placeholder="Search all documents"
          value={query}
          onChangeText={setQuery}
          returnKeyType="search"
          autoCorrect={false}
        />
      </View>

      {search ? (
        <Row style={{ paddingHorizontal: GUTTER, paddingVertical: SPACE.sm, gap: SPACE.sm }}>
          <T variant="label" style={{ flex: 1 }} numberOfLines={1}>
            Results for “{search}”
          </T>
          <Button small variant="ghost" label="Clear" icon={X} onPress={() => setQuery('')} />
        </Row>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: GUTTER, gap: SPACE.xs, alignItems: 'center', paddingVertical: SPACE.sm }} style={{ flexGrow: 0, flexShrink: 0 }}>
          {[{ id: null as string | null, name: 'All documents' }, ...path].map((crumb, index, all) => {
            const last = index === all.length - 1;
            return (
              <Fragment key={crumb.id ?? 'top'}>
                {index > 0 ? <ChevronRight size={14} color={colors.ink2} /> : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Go to ${crumb.name}`}
                  disabled={last}
                  onPress={() => openFolder(crumb.id)}
                  hitSlop={6}
                >
                  <T variant={last ? 'strong' : 'label'} numberOfLines={1} style={{ maxWidth: 180 }}>
                    {crumb.name}
                  </T>
                </Pressable>
              </Fragment>
            );
          })}
        </ScrollView>
      )}

      {upload ? (
        <View style={{ paddingHorizontal: GUTTER, paddingVertical: SPACE.sm, gap: SPACE.xs }}>
          <Row style={{ gap: SPACE.sm }}>
            <T variant="label" numberOfLines={1} style={{ flex: 1 }}>
              Uploading {upload.name}
            </T>
            <T variant="label">{Math.round(upload.progress * 100)}%</T>
            <IconButton icon={X} label="Cancel upload" size={32} plain onPress={() => uploadHandle.current?.cancel()} />
          </Row>
          <ProgressBar percent={upload.progress * 100} height={6} />
        </View>
      ) : null}
      <Divider />

      {listing.error ? <ErrorBanner message={listing.error} onRetry={listing.reload} /> : null}
      {listing.data === undefined ? (
        listing.error ? null : <Loading />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.key}
          renderItem={({ item }) =>
            'folder' in item ? (
              <FolderRow
                folder={item.folder}
                count={subfolderCounts.get(item.folder.id) ?? 0}
                onOpen={openFolder}
                onMore={showActions}
              />
            ) : (
              <DocumentRow
                document={item.document}
                location={search ? (item.document.folderId ? folderNames.get(item.document.folderId) : 'All documents') : undefined}
                onOpen={openDocument}
                onMore={showActions}
              />
            )
          }
          ItemSeparatorComponent={Separator}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={16}
          windowSize={7}
          removeClippedSubviews
          contentContainerStyle={{ paddingBottom: (inTab ? barSpace : insets.bottom) + SPACE.xxl + SPACE.sm }}
          refreshControl={
            <RefreshControl
              refreshing={listing.refreshing}
              onRefresh={listing.refresh}
              colors={[colors.ink]}
              progressBackgroundColor={colors.sheet}
            />
          }
          ListEmptyComponent={
            listing.placeholder ? (
              <Loading />
            ) : (
              <EmptyState
                text={search ? 'No documents match.' : `Nothing here yet. ${DOCUMENT_TYPES_HINT}.`}
                action={search ? undefined : <Button small label="Upload a file" icon={Upload} onPress={startUpload} />}
              />
            )
          }
        />
      )}

      {inTab ? <BarFade height={barSpace + SPACE.xxl + SPACE.sm} /> : null}

      {sheet ? (
        <DocSheet
          key={sheetKey}
          state={sheet}
          visible={sheetOpen}
          folders={folders}
          onClose={() => setSheet(null)}
          onDismiss={closeSheet}
          onMode={setSheet}
          onOpen={(target) => {
            closeSheet();
            if (target.type === 'folder') openFolder(target.folder.id);
            else openDocument(target.document);
          }}
          onDownload={async (document) => {
            closeSheet();
            try {
              await openDocumentElsewhere(document);
            } catch (error) {
              haptics.error();
              toast(errorMessage(error), { alert: true });
            }
          }}
          onDelete={confirmDelete}
          onRename={(target, name) =>
            run(() =>
              target.type === 'folder'
                ? api.docs.updateFolder(target.folder.id, { name })
                : api.docs.update(target.document.id, { name: withExtension(name, target.document.kind) }),
            )
          }
          onMove={(target, destination) =>
            run(
              () =>
                target.type === 'folder'
                  ? api.docs.updateFolder(target.folder.id, { parentId: destination })
                  : api.docs.update(target.document.id, { folderId: destination }),
              'Moved',
            )
          }
          onCreateFolder={(name) => run(() => api.docs.createFolder({ name, parentId: folderId }), 'Folder created')}
        />
      ) : null}
    </View>
  );
}

function Separator() {
  return <Divider inset={GUTTER + 52} />;
}

function DocSheet({
  state,
  visible,
  folders,
  onClose,
  onDismiss,
  onMode,
  onOpen,
  onDownload,
  onDelete,
  onRename,
  onMove,
  onCreateFolder,
}: {
  state: SheetState;
  visible: boolean;
  folders: DocFolder[];
  onClose: () => void;
  onDismiss: () => void;
  onMode: (state: SheetState) => void;
  onOpen: (target: DocTarget) => void;
  onDownload: (document: DocumentRecord) => void;
  onDelete: (target: DocTarget) => void;
  onRename: (target: DocTarget, name: string) => Promise<boolean>;
  onMove: (target: DocTarget, destination: string | null) => Promise<boolean>;
  onCreateFolder: (name: string) => Promise<boolean>;
}) {
  const initialName =
    state.mode === 'rename'
      ? state.target.type === 'document'
        ? state.target.document.name.replace(new RegExp(`\\.${state.target.document.kind}$`, 'i'), '')
        : state.target.folder.name
      : '';
  // Remounted per mode and target (see `sheetKey`), so the field starts from the right name.
  const [name, setName] = useState(initialName);
  const [busy, setBusy] = useState(false);
  const { colors } = useTheme();

  const submit = async (action: () => Promise<boolean>) => {
    setBusy(true);
    await action();
    setBusy(false);
  };

  if (state.mode === 'actions') {
    const { target } = state;
    return (
      <Sheet visible={visible} title={targetName(target)} onClose={onClose}>
        <View style={{ marginHorizontal: -GUTTER }}>
          <ListRow icon={target.type === 'folder' ? FolderOpen : FileText} title="Open" onPress={() => onOpen(target)} />
          {target.type === 'document' ? (
            <ListRow icon={Download} title="Download or open in another app" onPress={() => onDownload(target.document)} />
          ) : null}
          <ListRow icon={Pencil} title="Rename" onPress={() => onMode({ mode: 'rename', target })} />
          <ListRow icon={FolderInput} title="Move" onPress={() => onMode({ mode: 'move', target })} />
          <ListRow icon={Trash2} title="Delete" onPress={() => onDelete(target)} />
        </View>
      </Sheet>
    );
  }

  if (state.mode === 'move') {
    const { target } = state;
    const current = target.type === 'folder' ? target.folder.parentId : target.document.folderId;
    // A folder can't move into itself or anything inside it.
    const choices = flatten(folders).filter(
      ({ folder }) => target.type === 'document' || !isWithinFolder(folders, folder.id, target.folder.id),
    );
    return (
      <Sheet visible={visible} title={`Move ${targetName(target)}`} onClose={onClose} full>
        <View style={{ marginHorizontal: -GUTTER }}>
          {[{ folder: null as DocFolder | null, depth: 0 }, ...choices].map(({ folder, depth }) => {
            const id = folder?.id ?? null;
            const here = id === current;
            return (
              <Pressable
                key={id ?? 'top'}
                accessibilityRole="button"
                accessibilityState={{ disabled: here || busy }}
                disabled={here || busy}
                onPress={() => submit(() => onMove(target, id))}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: SPACE.md,
                  paddingVertical: SPACE.md,
                  paddingRight: GUTTER,
                  paddingLeft: GUTTER + depth * 20,
                  opacity: here ? 0.5 : pressed ? 0.7 : 1,
                })}
              >
                <Folder size={20} strokeWidth={1.8} color={colors.ink} />
                <T numberOfLines={1} style={{ flex: 1, fontSize: 16 }}>
                  {folder?.name ?? 'All documents (top level)'}
                </T>
                {here ? <Check size={18} color={colors.ink} /> : null}
              </Pressable>
            );
          })}
        </View>
      </Sheet>
    );
  }

  const renaming = state.mode === 'rename' ? state.target : null;
  const renamingDocument = renaming?.type === 'document' ? renaming.document : null;
  const save = () => {
    const value = name.trim();
    if (!value || busy) return;
    void submit(() => (renaming ? onRename(renaming, value) : onCreateFolder(value)));
  };
  return (
    <Sheet
      visible={visible}
      title={renaming ? `Rename ${targetName(renaming)}` : 'New folder'}
      onClose={onClose}
      footer={<Button label={renaming ? 'Save' : 'Create folder'} loading={busy} disabled={!name.trim()} onPress={save} />}
    >
      <Field
        label="Name"
        value={name}
        onChangeText={setName}
        autoFocus
        maxLength={renamingDocument ? 190 : 120}
        returnKeyType="done"
        onSubmitEditing={save}
      />
      {renamingDocument ? <T variant="caption">The .{renamingDocument.kind} ending stays.</T> : null}
      <Button variant="ghost" label="Cancel" onPress={onDismiss} />
    </Sheet>
  );
}

/** Every folder, parents before children, with how deep each sits. */
function flatten(folders: DocFolder[]): Array<{ folder: DocFolder; depth: number }> {
  const out: Array<{ folder: DocFolder; depth: number }> = [];
  const walk = (parentId: string | null, depth: number) => {
    for (const folder of childFolders(folders, parentId)) {
      out.push({ folder, depth });
      walk(folder.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}
