/** What this phone keeps of one account, for when that account is deleted. The Vault belongs to the phone and stays. */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { removeKeys, STORAGE_KEYS } from './storage';
import { deleteWalkFiles } from './walk/store';

/** These carry no account id, but hold what the signed-in account wrote. */
const UNNAMED = [STORAGE_KEYS.outbox, STORAGE_KEYS.workoutDraft, STORAGE_KEYS.gymToday, STORAGE_KEYS.walkCounting];

/** Call after signing out, when nothing writes for the account any more. */
export async function forgetAccount(accountId: string): Promise<void> {
  const keys = await AsyncStorage.getAllKeys().catch(() => []);
  await removeKeys(...UNNAMED, ...keys.filter((key) => key.includes(accountId)));
  await deleteWalkFiles(accountId).catch(() => {});
}
