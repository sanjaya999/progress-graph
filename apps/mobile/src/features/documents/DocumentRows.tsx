/** Rows of the Documents browser. Memoized, so a long folder scrolls without redrawing every row. */
import { formatBytes } from '@progress-graph/core';
import type { DocFolder, DocumentKind, DocumentRecord } from '@progress-graph/core';
import { BookOpen, Ellipsis, FileSpreadsheet, FileText, Folder, Presentation } from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';
import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { IconButton, T } from '../../components/ui';
import { useTheme } from '../../lib/theme';
import { GUTTER, RADIUS, SPACE } from '../../lib/tokens';

export type DocTarget = { type: 'folder'; folder: DocFolder } | { type: 'document'; document: DocumentRecord };

const KIND_ICON: Record<DocumentKind, LucideIcon> = {
  pdf: FileText,
  docx: FileText,
  xlsx: FileSpreadsheet,
  pptx: Presentation,
  epub: BookOpen,
};

const KIND_LABEL: Record<DocumentKind, string> = {
  pdf: 'PDF',
  docx: 'Word',
  xlsx: 'Excel',
  pptx: 'PowerPoint',
  epub: 'EPUB',
};

const dateLabel = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

function RowShell({
  icon: Icon,
  title,
  detail,
  label,
  onPress,
  onMore,
}: {
  icon: LucideIcon;
  title: string;
  detail: string;
  label: string;
  onPress: () => void;
  onMore: () => void;
}) {
  const { colors, surfaces } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      onLongPress={onMore}
      android_ripple={{ color: colors.hairline }}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
    >
      <View style={[styles.icon, { backgroundColor: surfaces.sunken }]}>
        <Icon size={20} color={colors.ink} strokeWidth={1.8} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <T numberOfLines={1} style={{ fontSize: 16 }}>
          {title}
        </T>
        <T variant="caption" numberOfLines={1}>
          {detail}
        </T>
      </View>
      <IconButton icon={Ellipsis} label={`More for ${title}`} plain onPress={onMore} />
    </Pressable>
  );
}

export const FolderRow = memo(function FolderRow({
  folder,
  count,
  onOpen,
  onMore,
}: {
  folder: DocFolder;
  /** Subfolders inside it. */
  count: number;
  onOpen: (folderId: string) => void;
  onMore: (target: DocTarget) => void;
}) {
  return (
    <RowShell
      icon={Folder}
      title={folder.name}
      detail={count ? `Folder · ${count} ${count === 1 ? 'folder' : 'folders'}` : 'Folder'}
      label={`Open folder ${folder.name}`}
      onPress={() => onOpen(folder.id)}
      onMore={() => onMore({ type: 'folder', folder })}
    />
  );
});

export const DocumentRow = memo(function DocumentRow({
  document,
  location,
  onOpen,
  onMore,
}: {
  document: DocumentRecord;
  /** The folder it sits in, shown in search results. */
  location?: string;
  onOpen: (document: DocumentRecord) => void;
  onMore: (target: DocTarget) => void;
}) {
  const parts = [KIND_LABEL[document.kind], formatBytes(document.sizeBytes), location ?? dateLabel(document.createdAt)];
  return (
    <RowShell
      icon={KIND_ICON[document.kind]}
      title={document.name}
      detail={parts.join(' · ')}
      label={`Open ${document.name}`}
      onPress={() => onOpen(document)}
      onMore={() => onMore({ type: 'document', document })}
    />
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingLeft: GUTTER,
    paddingRight: GUTTER - 8,
    paddingVertical: SPACE.sm,
    minHeight: 64,
  },
  icon: { width: 40, height: 40, borderRadius: RADIUS.md, alignItems: 'center', justifyContent: 'center' },
});
