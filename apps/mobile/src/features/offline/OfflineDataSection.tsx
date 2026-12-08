/** Profile's section in offline mode: the local name, backups, moving online, and leaving. */
import { CloudUpload, FileDown, FileUp, LogOut, UserRound } from 'lucide-react-native';
import { useState } from 'react';
import { Alert } from 'react-native';

import { Button, Divider, Field, ListRow, Section, Sheet, T } from '../../components/ui';
import { errorMessage } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { haptics, toast } from '../../lib/haptics';
import type { OfflineProfile } from '../../lib/local';
import { writeOfflineProfile } from '../../lib/local/profile';
import { reloadAllData } from '../../lib/sync';
import { GUTTER } from '../../lib/tokens';
import { pickBackup, prepareTransfer, shareBackup } from './backupFiles';
import { backupContents } from './UploadSheet';

function RenameSheet({ name, onClose }: { name: string; onClose: () => void }) {
  const { renameOffline } = useAuth();
  const [value, setValue] = useState(name);
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await renameOffline(value);
      haptics.success();
      setOpen(false);
    } catch (error) {
      haptics.error();
      Alert.alert('Couldn’t save the name', errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      visible={open}
      title="Your name"
      onClose={onClose}
      footer={<Button label="Save" onPress={save} loading={busy} disabled={!value.trim()} />}
    >
      <Field
        label="Name"
        value={value}
        onChangeText={setValue}
        autoFocus
        autoCapitalize="words"
        maxLength={120}
        returnKeyType="done"
        onSubmitEditing={save}
      />
      <T variant="label">Kept on this phone only.</T>
    </Sheet>
  );
}

function LeaveSheet({ onExport, onClose }: { onExport: () => Promise<void>; onClose: () => void }) {
  const { leaveOffline } = useAuth();
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState<'keep' | 'wipe' | null>(null);

  const leave = async (wipe: boolean) => {
    setBusy(wipe ? 'wipe' : 'keep');
    try {
      await leaveOffline({ wipe });
    } catch (error) {
      haptics.error();
      Alert.alert('Couldn’t leave offline mode', errorMessage(error));
      setBusy(null);
    }
  };

  const confirmWipe = () =>
    Alert.alert('Delete everything on this phone?', 'Your goals, check-ins, workouts and food logs are gone for good.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void leave(true) },
    ]);

  return (
    <Sheet
      visible={open}
      title="Leave offline mode"
      onClose={onClose}
      footer={
        <>
          <Button
            label="Leave and keep data"
            onPress={() => void leave(false)}
            loading={busy === 'keep'}
            disabled={busy !== null}
          />
          <Button
            variant="danger"
            label="Leave and delete data"
            onPress={confirmWipe}
            loading={busy === 'wipe'}
            disabled={busy !== null}
          />
        </>
      }
    >
      <T muted>
        You go back to the sign-in screen. Your data stays on this phone and opens again when you continue offline.
      </T>
      <Button
        variant="secondary"
        icon={FileDown}
        label="Export a backup first"
        onPress={() => void onExport()}
        disabled={busy !== null}
      />
      <Button variant="ghost" label="Cancel" onPress={() => setOpen(false)} disabled={busy !== null} />
    </Sheet>
  );
}

export function OfflineDataSection({ profile }: { profile: OfflineProfile }) {
  const { leaveOffline } = useAuth();
  const [sheet, setSheet] = useState<'rename' | 'leave' | null>(null);
  const [working, setWorking] = useState(false);

  /** One file action at a time; the share sheet and picker take over the screen meanwhile. */
  const guarded = async (title: string, action: () => Promise<void>) => {
    if (working) return;
    setWorking(true);
    try {
      await action();
    } catch (error) {
      haptics.error();
      Alert.alert(title, errorMessage(error));
    } finally {
      setWorking(false);
    }
  };

  const exportData = () => guarded('Couldn’t export your data', shareBackup);

  const importData = () =>
    guarded('Couldn’t import that file', async () => {
      const snapshot = await pickBackup();
      if (!snapshot) return;
      Alert.alert(
        'Replace everything on this phone?',
        `The backup has ${backupContents(snapshot)}. What is on this phone now is deleted. Export it first if you want to keep it.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Replace',
            style: 'destructive',
            onPress: () =>
              void guarded('Couldn’t import that file', async () => {
                const { importSnapshot } = await import('../../lib/local');
                await importSnapshot(snapshot);
                // The records change; this phone's profile (and what is keyed to it) stays.
                await writeOfflineProfile(profile);
                await reloadAllData();
                haptics.success();
                toast('Backup imported');
              }),
          },
        ],
      );
    });

  const moveOnline = () =>
    Alert.alert(
      'Move your data online?',
      'You sign in or create an account next, then the app offers to upload everything into it. Your data also stays on this phone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Continue',
          onPress: () =>
            void guarded('Couldn’t get your data ready', async () => {
              await prepareTransfer();
              await leaveOffline({ wipe: false });
            }),
        },
      ],
    );

  return (
    <>
      <Section title="Your data">
        <T variant="label" style={{ paddingHorizontal: GUTTER, paddingBottom: 4 }}>
          Offline mode keeps everything on this phone. Nothing is sent to a server.
        </T>
        <ListRow icon={UserRound} title="Name" detail={profile.name} onPress={() => setSheet('rename')} />
        <Divider inset={GUTTER} />
        <ListRow icon={FileDown} title="Export data" detail="Save or send a .json backup" onPress={exportData} />
        <Divider inset={GUTTER} />
        <ListRow icon={FileUp} title="Import data" detail="Replace this phone’s data with a backup" onPress={importData} />
        <Divider inset={GUTTER} />
        <ListRow
          icon={CloudUpload}
          title="Sign in to move data online"
          detail="Upload everything into an account"
          onPress={moveOnline}
        />
        <Divider inset={GUTTER} />
        <ListRow icon={LogOut} title="Leave offline mode" onPress={() => setSheet('leave')} />
      </Section>
      {sheet === 'rename' ? <RenameSheet name={profile.name} onClose={() => setSheet(null)} /> : null}
      {sheet === 'leave' ? <LeaveSheet onExport={exportData} onClose={() => setSheet(null)} /> : null}
    </>
  );
}
