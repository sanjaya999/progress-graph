/** Pure distribution-channel helpers so Node tests can run without React Native. */

export type AppDistribution = 'play' | 'sideload';

export function resolveDistribution(extra: unknown): AppDistribution {
  if (extra && typeof extra === 'object' && 'distribution' in extra) {
    return (extra as { distribution?: unknown }).distribution === 'play' ? 'play' : 'sideload';
  }
  return 'sideload';
}

export function isSelfUpdateAllowed(os: string, distribution: AppDistribution): boolean {
  return os === 'android' && distribution !== 'play';
}
