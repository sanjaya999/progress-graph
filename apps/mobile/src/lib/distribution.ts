/** Runtime distribution channel of this native build (`play` or `sideload`). */
import Constants from 'expo-constants';

import { isSelfUpdateAllowed, resolveDistribution } from './distributionCore';
import type { AppDistribution } from './distributionCore';

export { isSelfUpdateAllowed, resolveDistribution };
export type { AppDistribution };

export const appDistribution: AppDistribution = resolveDistribution(Constants.expoConfig?.extra);

export const isPlayStoreBuild = appDistribution === 'play';
