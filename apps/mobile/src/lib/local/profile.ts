/** The offline user's details: a JSON file in the app's documents, never sent anywhere. */
import * as FileSystem from 'expo-file-system';

import type { OfflineProfile } from './snapshot';
import { parseProfile } from './snapshotFile';

function profileFile(): { directory: string; file: string } {
  if (!FileSystem.documentDirectory) throw new Error('This device has no app documents folder for offline mode.');
  const directory = `${FileSystem.documentDirectory}offline/`;
  return { directory, file: `${directory}profile.json` };
}

/** Null when none is saved, or the file is unreadable. */
export async function readOfflineProfile(): Promise<OfflineProfile | null> {
  const { file } = profileFile();
  if (!(await FileSystem.getInfoAsync(file)).exists) return null;
  try {
    return parseProfile(JSON.parse(await FileSystem.readAsStringAsync(file)));
  } catch {
    return null;
  }
}

export async function writeOfflineProfile(profile: OfflineProfile): Promise<void> {
  const valid = parseProfile(profile);
  if (!valid) throw new Error('An offline profile needs an id, a name of 1 to 120 characters, a creation time and a time zone.');
  const { directory, file } = profileFile();
  await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
  await FileSystem.writeAsStringAsync(file, JSON.stringify(valid));
}

export async function clearOfflineProfile(): Promise<void> {
  await FileSystem.deleteAsync(profileFile().file, { idempotent: true });
}
