/** In-app update UI. Overview and Profile share one state, so a download survives navigation. */
import { formatDateKey } from '@progress-graph/core';
import { FileText, Smartphone, X } from 'lucide-react-native';
import { Fragment, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Animated, AppState, Modal, PanResponder, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Divider, IconButton, ListRow, ProgressBar, Row, Section, T, useDrawerMotion } from '../components/ui';
import { errorMessage, getApiUrl } from '../lib/api';
import { dateLabel, todayKey } from '../lib/format';
import { restartForOtaUpdate, useOtaUpdateReady } from '../lib/ota';
import type { Palette } from '../lib/palette';
import { formatSizeMb, hasReleaseNotes, parseReleaseNotes } from '../lib/releaseNotes';
import type { ReleaseNote, ReleaseNotes } from '../lib/releaseNotes';
import { useTheme } from '../lib/theme';
import { CONTROL, GUTTER, HAIRLINE, RADIUS, SPACE } from '../lib/tokens';
import {
  InstallNotCompletedError,
  canSelfUpdate,
  checkForAppUpdate,
  downloadAndInstallUpdate,
  getCurrentAppVersion,
  isStagingBuild,
  openInstallPermissionSettings,
} from '../lib/updater';

interface AvailableUpdate {
  version: string;
  apkUrl: string;
  /** Parsed once at the network boundary, so the UI never sees markdown. */
  notes: ReleaseNotes;
  sizeBytes: number | null;
  publishedAt: string | null;
}

interface UpdateState {
  phase: 'idle' | 'checking' | 'downloading';
  /** Set only when the server has a newer build than this one. */
  update: AvailableUpdate | null;
  upToDate: boolean;
  progress: number;
  error: string | null;
  needsPermission: boolean;
}

let state: UpdateState = {
  phase: 'idle',
  update: null,
  upToDate: false,
  progress: 0,
  error: null,
  needsPermission: false,
};
const listeners = new Set<() => void>();

function set(patch: Partial<UpdateState>) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function useUpdateState(): UpdateState {
  return useSyncExternalStore(subscribe, () => state);
}

/** A silent check leaves no spinner or error behind. */
async function check({ silent = false } = {}) {
  if (state.phase !== 'idle') return;
  if (!silent) set({ phase: 'checking', error: null, needsPermission: false, upToDate: false });
  try {
    const { hasUpdate, latest } = await checkForAppUpdate(await getApiUrl());
    // A silent check may resolve after the user started a download.
    if (silent && state.phase !== 'idle') return;
    set({
      phase: 'idle',
      update: hasUpdate
        ? {
            version: latest.version!,
            apkUrl: latest.apkUrl!,
            notes: parseReleaseNotes(latest.releaseNotes),
            sizeBytes: latest.apkSizeBytes ?? null,
            publishedAt: latest.publishedAt ?? null,
          }
        : null,
      upToDate: !hasUpdate,
    });
  } catch (error) {
    if (!silent) set({ phase: 'idle', error: errorMessage(error) });
  }
}

async function install() {
  const { update, phase } = state;
  if (!update || phase === 'downloading') return;
  set({ phase: 'downloading', progress: 0, error: null, needsPermission: false });
  try {
    await downloadAndInstallUpdate(update.apkUrl, (progress) => set({ progress }));
    set({ phase: 'idle' });
  } catch (error) {
    set({ phase: 'idle', error: errorMessage(error), needsPermission: error instanceof InstallNotCompletedError });
  }
}

function allowInstalls() {
  openInstallPermissionSettings().catch(() =>
    set({ error: 'Open Android Settings, find “Install unknown apps” and allow Progress Graph.' }),
  );
}

/** Staging builds name their channel, so a tester never mistakes one for the production app. */
const UPDATE_NOUN = isStagingBuild ? 'Staging update' : 'Update';
const VERSION_CHANNEL = isStagingBuild ? ' · Staging' : '';
const OTA_RESTART_LABEL = 'Instant update ready · Restart';

function progressLabel(progress: number): string {
  return progress < 100 ? `Downloading ${progress}%…` : 'Opening installer…';
}

function UpdateError({ message, needsPermission }: { message: string; needsPermission: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: SPACE.sm, alignItems: 'flex-start' }}>
      <T variant="label" color={colors.miss} accessibilityRole="alert">
        {message}
      </T>
      {needsPermission ? <Button small variant="secondary" label="Allow installs" onPress={allowInstalls} /> : null}
    </View>
  );
}

/** "65.7 MB · Released Dec 3", leaving out whatever the server didn't send. */
function updateMeta({ sizeBytes, publishedAt }: AvailableUpdate): string {
  const released = publishedAt ? new Date(publishedAt) : null;
  return [
    formatSizeMb(sizeBytes),
    released && !Number.isNaN(released.getTime()) ? `Released ${dateLabel(formatDateKey(released), todayKey())}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

const NOTE_SECTIONS: { key: keyof ReleaseNotes; title: string; dot: (colors: Palette) => string }[] = [
  { key: 'features', title: 'Features', dot: (colors) => colors.done },
  { key: 'fixes', title: 'Bug Fixes', dot: (colors) => colors.semi },
  { key: 'other', title: 'Also in this release', dot: (colors) => colors.ink3 },
];

const FALLBACK_NOTE: ReleaseNote = { title: 'Performance improvements and bug fixes.' };

function NoteRow({ note }: { note: ReleaseNote }) {
  return (
    <View style={{ paddingHorizontal: GUTTER, paddingVertical: SPACE.md, gap: 2 }}>
      <T variant="strong">{note.title}</T>
      {note.detail ? <T muted>{note.detail}</T> : null}
    </View>
  );
}

function NotesBody({ notes }: { notes: ReleaseNotes }) {
  const { colors } = useTheme();
  if (!hasReleaseNotes(notes)) return <NoteRow note={FALLBACK_NOTE} />;
  return NOTE_SECTIONS.filter(({ key }) => notes[key].length > 0).map(({ key, title, dot }, index) => (
    <View key={key}>
      {index > 0 ? <Divider /> : null}
      <Row style={{ gap: SPACE.sm, paddingHorizontal: GUTTER, paddingTop: SPACE.xl, paddingBottom: 2 }}>
        <View style={{ width: 8, height: 8, borderRadius: RADIUS.pill, backgroundColor: dot(colors) }} />
        <T variant="label" color={colors.ink} style={{ fontWeight: '700' }} accessibilityRole="header">
          {title}
        </T>
      </Row>
      {notes[key].map((note, i) => (
        <Fragment key={i}>
          {i > 0 ? <Divider inset={GUTTER} /> : null}
          <NoteRow note={note} />
        </Fragment>
      ))}
    </View>
  ));
}

/** Footer of the sheet: the same install flow as the Overview strip, driven by the same store. */
function SheetInstall({ update }: { update: AvailableUpdate }) {
  const { phase, progress, error, needsPermission } = useUpdateState();
  return (
    <View style={{ gap: SPACE.md }}>
      {error ? <UpdateError message={error} needsPermission={needsPermission} /> : null}
      {phase === 'downloading' ? (
        <View style={{ gap: SPACE.sm, paddingVertical: SPACE.xs }}>
          <T variant="strong">{progressLabel(progress)}</T>
          <ProgressBar percent={progress} />
        </View>
      ) : (
        <Button label={`Download & Install v${update.version}`} onPress={install} />
      )}
    </View>
  );
}

const SWIPE_CLOSE_DISTANCE = 90;

/** What's New: release notes for the pending update, with install pinned at the bottom. */
function ChangelogSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { colors, surfaces } = useTheme();
  const insets = useSafeAreaInsets();
  const { update } = useUpdateState();
  const motion = useDrawerMotion(visible);
  const dragY = useRef(new Animated.Value(0)).current;
  const sheetY = useRef(Animated.add(motion.translateY, dragY)).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const { dismiss } = motion;
  const close = () => dismiss(onCloseRef.current);

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, { dy, dx }) => dy > 6 && Math.abs(dy) > Math.abs(dx),
      onPanResponderMove: (_, { dy }) => dragY.setValue(Math.max(0, dy)),
      onPanResponderRelease: (_, { dy, vy }) => {
        // Slides out from where the finger let go.
        if (dy > SWIPE_CLOSE_DISTANCE || vy > 1) close();
        else Animated.spring(dragY, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start();
      },
      onPanResponderTerminate: () => Animated.spring(dragY, { toValue: 0, useNativeDriver: true }).start(),
    }),
  ).current;

  useEffect(() => {
    if (visible) dragY.setValue(0);
  }, [visible, dragY]);

  if (!update) return null;
  const meta = updateMeta(update);

  return (
    <Modal visible={motion.rendered} transparent animationType="none" statusBarTranslucent onRequestClose={close}>
      <View style={[styles.layer, { paddingTop: insets.top + SPACE.xxl }]}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, { opacity: motion.opacity }]}>
          <Pressable style={StyleSheet.absoluteFill} accessibilityLabel="Close changelog" onPress={close} />
        </Animated.View>
        <Animated.View
          onLayout={motion.onSheetLayout}
          style={[
            styles.sheet,
            { backgroundColor: surfaces.canvas, borderColor: colors.hairline, transform: [{ translateY: sheetY }] },
          ]}
        >
          <View {...pan.panHandlers}>
            <View style={[styles.handle, { backgroundColor: colors.strong }]} />
            <Row style={{ gap: SPACE.md, paddingLeft: GUTTER, paddingRight: GUTTER - SPACE.xs, paddingTop: SPACE.sm, paddingBottom: SPACE.md }}>
              <View style={{ flex: 1, gap: 2 }}>
                <T variant="heading" accessibilityRole="header">{`What’s new in v${update.version}`}</T>
                {meta ? <T variant="label">{meta}</T> : null}
              </View>
              <IconButton icon={X} label="Close changelog" size={CONTROL.buttonSmall} onPress={close} />
            </Row>
          </View>
          <Divider />
          <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ paddingBottom: SPACE.lg }}>
            <NotesBody notes={update.notes} />
          </ScrollView>
          <Divider />
          <View style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.md, paddingBottom: Math.max(insets.bottom, SPACE.md) + SPACE.xs }}>
            <SheetInstall update={update} />
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

function ApkUpdateSection() {
  const { phase, update, upToDate, progress, error, needsPermission } = useUpdateState();
  const [changelogOpen, setChangelogOpen] = useState(false);
  const otaReady = useOtaUpdateReady();
  return (
    <Section title="App Updates">
      <View style={{ paddingHorizontal: GUTTER, paddingBottom: SPACE.xl, gap: SPACE.md }}>
        <T variant="label">
          {`Current version v${getCurrentAppVersion()}${VERSION_CHANNEL}${upToDate && !otaReady ? ' · You’re up to date' : ''}`}
        </T>
        {otaReady ? <Button variant="secondary" label={OTA_RESTART_LABEL} onPress={restartForOtaUpdate} /> : null}
        {phase === 'downloading' ? (
          <>
            <T variant="strong">{progressLabel(progress)}</T>
            <ProgressBar percent={progress} />
          </>
        ) : (
          <>
            {update ? (
              <Row style={{ gap: SPACE.sm }}>
                <Button label={`Update to v${update.version}`} onPress={install} style={{ flex: 1 }} />
                <Button variant="secondary" icon={FileText} label="What’s new" onPress={() => setChangelogOpen(true)} />
              </Row>
            ) : null}
            <Button
              variant="secondary"
              label="Check for updates"
              loading={phase === 'checking'}
              onPress={() => check()}
            />
          </>
        )}
        {error ? <UpdateError message={error} needsPermission={needsPermission} /> : null}
      </View>
      <ChangelogSheet visible={changelogOpen} onClose={() => setChangelogOpen(false)} />
    </Section>
  );
}

let lastSilentCheckAt = 0;
const SILENT_CHECK_MIN_INTERVAL_MS = 10 * 60 * 1000;

function ApkUpdateStrip() {
  const { colors } = useTheme();
  const { phase, update, progress, error, needsPermission } = useUpdateState();
  const [dismissed, setDismissed] = useState(false);
  const [changelogOpen, setChangelogOpen] = useState(false);

  useEffect(() => {
    const runSilentCheck = () => {
      const now = Date.now();
      if (now - lastSilentCheckAt < SILENT_CHECK_MIN_INTERVAL_MS) return;
      lastSilentCheckAt = now;
      check({ silent: true });
    };
    runSilentCheck();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') runSilentCheck();
    });
    return () => sub.remove();
  }, []);

  if (!update || dismissed) return null;
  const busy = phase === 'downloading';

  return (
    <View>
      <Divider />
      <Row style={{ paddingLeft: GUTTER, paddingRight: GUTTER - SPACE.sm, gap: SPACE.sm }}>
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={install}
          android_ripple={{ color: colors.hairline }}
          style={{ flex: 1, paddingVertical: SPACE.md }}
        >
          <T variant="label" color={colors.ink} numberOfLines={1}>
            {busy ? progressLabel(progress) : `${UPDATE_NOUN} v${update.version} available · `}
            {busy ? null : (
              <T variant="label" color={colors.ink} style={{ fontWeight: '700' }}>
                Install
              </T>
            )}
          </T>
        </Pressable>
        <IconButton plain icon={FileText} label="View changelog" size={32} onPress={() => setChangelogOpen(true)} />
        <IconButton plain icon={X} label="Dismiss update notice" size={32} onPress={() => setDismissed(true)} />
      </Row>
      {error ? (
        <View style={{ paddingHorizontal: GUTTER, paddingBottom: SPACE.md }}>
          <UpdateError message={error} needsPermission={needsPermission} />
        </View>
      ) : null}
      <Divider />
      <ChangelogSheet visible={changelogOpen} onClose={() => setChangelogOpen(false)} />
    </View>
  );
}

function VersionRow() {
  const otaReady = useOtaUpdateReady();
  return (
    <>
      <ListRow icon={Smartphone} title={`Version v${getCurrentAppVersion()} · Running on iOS`} />
      {otaReady ? <ListRow title={OTA_RESTART_LABEL} onPress={restartForOtaUpdate} /> : null}
    </>
  );
}

/** Profile's "App Updates" section. */
export const AppUpdateSection = canSelfUpdate ? ApkUpdateSection : VersionRow;

export function UpdateStrip() {
  const otaReady = useOtaUpdateReady();
  return (
    <>
      {otaReady ? <ListRow title={OTA_RESTART_LABEL} onPress={restartForOtaUpdate} /> : null}
      {canSelfUpdate ? <ApkUpdateStrip /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFillObject, justifyContent: 'flex-end' },
  scrim: { backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: {
    maxHeight: '100%',
    borderTopLeftRadius: RADIUS.sheet,
    borderTopRightRadius: RADIUS.sheet,
    borderWidth: HAIRLINE,
    borderBottomWidth: 0,
  },
  handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: RADIUS.pill, marginTop: SPACE.sm },
});
