/** In-app update UI. Overview and Profile share one state, so a download survives navigation. */
import { Smartphone, X } from 'lucide-react-native';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState, Pressable, View } from 'react-native';

import { Button, Divider, GUTTER, IconButton, ListRow, ProgressBar, Row, Section, T } from '../components/ui';
import { errorMessage, getApiUrl } from '../lib/api';
import { useTheme } from '../lib/theme';
import {
  InstallNotCompletedError,
  canSelfUpdate,
  checkForAppUpdate,
  downloadAndInstallUpdate,
  getCurrentAppVersion,
  openInstallPermissionSettings,
} from '../lib/updater';

interface UpdateState {
  phase: 'idle' | 'checking' | 'downloading';
  /** Set only when the server has a newer build than this one. */
  update: { version: string; apkUrl: string } | null;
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
      update: hasUpdate ? { version: latest.version!, apkUrl: latest.apkUrl! } : null,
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

function progressLabel(progress: number): string {
  return progress < 100 ? `Downloading ${progress}%…` : 'Opening installer…';
}

function UpdateError({ message, needsPermission }: { message: string; needsPermission: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 8, alignItems: 'flex-start' }}>
      <T variant="label" color={colors.miss} accessibilityRole="alert">
        {message}
      </T>
      {needsPermission ? <Button small variant="secondary" label="Allow installs" onPress={allowInstalls} /> : null}
    </View>
  );
}

function ApkUpdateSection() {
  const { phase, update, upToDate, progress, error, needsPermission } = useUpdateState();
  return (
    <Section title="App Updates">
      <View style={{ paddingHorizontal: GUTTER, paddingBottom: 20, gap: 12 }}>
        <T variant="label">
          {`Current version v${getCurrentAppVersion()}${upToDate ? ' · You’re up to date' : ''}`}
        </T>
        {phase === 'downloading' ? (
          <>
            <T variant="strong">{progressLabel(progress)}</T>
            <ProgressBar percent={progress} />
          </>
        ) : (
          <>
            {update ? <Button label={`Update to v${update.version}`} onPress={install} /> : null}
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
    </Section>
  );
}

let lastSilentCheckAt = 0;
const SILENT_CHECK_MIN_INTERVAL_MS = 10 * 60 * 1000;

function ApkUpdateStrip() {
  const { colors } = useTheme();
  const { phase, update, progress, error, needsPermission } = useUpdateState();
  const [dismissed, setDismissed] = useState(false);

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
      <Row style={{ paddingLeft: GUTTER, paddingRight: GUTTER - 8, gap: 8 }}>
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={install}
          android_ripple={{ color: colors.hairline }}
          style={{ flex: 1, paddingVertical: 12 }}
        >
          <T variant="label" color={colors.ink} numberOfLines={1}>
            {busy ? progressLabel(progress) : `Update v${update.version} available · `}
            {busy ? null : (
              <T variant="label" color={colors.ink} style={{ fontWeight: '700' }}>
                Install
              </T>
            )}
          </T>
        </Pressable>
        <IconButton plain icon={X} label="Dismiss update notice" size={32} onPress={() => setDismissed(true)} />
      </Row>
      {error ? (
        <View style={{ paddingHorizontal: GUTTER, paddingBottom: 12 }}>
          <UpdateError message={error} needsPermission={needsPermission} />
        </View>
      ) : null}
      <Divider />
    </View>
  );
}

/** Where there is no APK to install, Profile only states the version. */
function VersionRow() {
  return <ListRow icon={Smartphone} title={`Version v${getCurrentAppVersion()} · Running on iOS`} />;
}

/** Profile's "App Updates" section. */
export const AppUpdateSection = canSelfUpdate ? ApkUpdateSection : VersionRow;

/** One-line hairline notice on Overview. Checks once when mounted. Android only. */
export const UpdateStrip = canSelfUpdate ? ApkUpdateStrip : () => null;
