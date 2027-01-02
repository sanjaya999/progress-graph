/**
 * The one line above the recording page's map. Several things can be wrong at once; the most
 * important one is shown, and the ones that only inform can be closed to see the next.
 */

export type NoticeAct = 'allowLocation' | 'openLocation' | 'openApp' | 'allowSteps' | 'openMaps' | 'close';

export interface Notice {
  id: string;
  text: string;
  more: string;
  /** What its button says; without one there is nothing to do about it. */
  label?: string;
  act?: NoticeAct;
}

export interface NoticeFacts {
  isReady: boolean;
  /** What the phone allows, before the start; null while not known. */
  permissions: { location: 'fine' | 'coarse' | 'none'; locationEnabled: boolean; hasStepSensor: boolean; activityRecognition: boolean } | null;
  /** What the recorder says; null before it runs. */
  walk: {
    status: 'recording' | 'paused' | 'auto_paused' | 'permission_lost';
    gpsQuality: 'good' | 'weak' | 'none';
    locationEnabled: boolean;
    approximateOnly: boolean;
    batterySaver: boolean;
    backgroundRestricted?: boolean;
    usingGpsFallback?: boolean;
    storageFull?: boolean;
  } | null;
  /** Started without GPS, and no point has come yet. */
  hasNoRoute: boolean;
  isMapMissing: boolean;
  isMapNew: boolean;
}

/** Everything there is to say, the most important first. */
export function noticesOf({ isReady, permissions, walk, hasNoRoute, isMapMissing, isMapNew }: NoticeFacts): Notice[] {
  const found: Notice[] = [];
  const add = (when: boolean | undefined, notice: Notice) => { if (when) found.push(notice); };
  const live = isReady ? null : walk;

  // What stops the recording, or keeps it from being saved.
  add(walk?.storageFull, { id: 'storage', text: 'Storage is full', more: 'Free space, or this walk cannot be saved.' });
  add(walk?.status === 'permission_lost', { id: 'lost', text: 'Location is no longer allowed', more: 'Your walk waits until it is.', label: 'Allow', act: 'allowLocation' });
  add(isReady ? permissions?.locationEnabled === false : live?.locationEnabled === false, { id: 'off', text: 'Location is off', more: isReady ? 'A walk needs it for its route.' : 'No route until it is on.', label: 'Turn on', act: 'openLocation' });
  add(isReady && permissions?.location === 'none', { id: 'denied', text: 'Location is not allowed', more: 'A walk needs it for its route.', label: 'Allow', act: 'allowLocation' });

  // What makes it worse than it could be.
  add((isReady && permissions?.location === 'coarse') || walk?.approximateOnly, { id: 'approximate', text: 'Approximate location only', more: 'Your route needs the precise one.', label: 'Change', act: 'openApp' });
  add(walk?.backgroundRestricted, { id: 'background', text: 'Background use is restricted', more: 'The phone may close your walk.', label: 'Change', act: 'openApp' });
  add(isReady && permissions !== null && permissions.location !== 'none' && permissions.hasStepSensor && !permissions.activityRecognition, { id: 'steps', text: 'Steps are not counted', more: 'Allow the step counter.', label: 'Allow', act: 'allowSteps' });
  if (live && hasNoRoute) add(true, { id: 'route', text: 'No route yet', more: 'Steps and time still count.' });
  else if (live?.locationEnabled) {
    add(live.gpsQuality === 'none', { id: 'gps', text: 'Waiting for GPS', more: 'Steps and time still count.' });
    add(live.gpsQuality === 'weak', { id: 'gps', text: 'Weak GPS', more: 'It works best under open sky.' });
  }
  add(isMapMissing, { id: 'map', text: 'No internet, so no streets', more: isReady ? 'Your walk will still record.' : 'Your walk still records.', label: 'Offline maps', act: 'openMaps' });

  // What is only good to know.
  add(live?.status === 'auto_paused', { id: 'still', text: 'You are standing still', more: 'Starts again when you walk.' });
  add(walk?.batterySaver, { id: 'battery', text: 'Battery saver is on', more: 'GPS may be slower.', act: 'close' });
  add(walk?.usingGpsFallback, { id: 'fallback', text: 'No Play services', more: 'Using the phone’s own GPS.', act: 'close' });
  add(isMapNew, { id: 'credit', text: 'Map from OpenFreeMap', more: 'It loads the area around you.', act: 'close' });
  return found;
}

/** The one to show. `closed` holds the ids put away on this page. */
export const noticeOf = (facts: NoticeFacts, closed: ReadonlySet<string> = new Set()): Notice | null => noticesOf(facts).find(({ id }) => !closed.has(id)) ?? null;

/** The words at the top of the page. */
export function recorderWord(facts: Pick<NoticeFacts, 'isReady' | 'walk'>): string {
  if (facts.isReady || !facts.walk) return '';
  return { recording: 'Walking', paused: 'Paused', auto_paused: 'Paused by itself', permission_lost: 'Waiting' }[facts.walk.status];
}
