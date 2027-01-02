/** The app's own offline store, which answers the API's paths as the server does, for the runner to serve over HTTPS. */
export { localRequest, wipeLocalData } from '../../../apps/mobile/src/lib/local/index';
export { write } from '../../../apps/mobile/src/lib/local/db';
export { insertAll } from '../../../apps/mobile/src/lib/local/store';
export * as tables from '../../../apps/mobile/src/lib/local/tables';
export { deterministicUuid } from '../../../apps/mobile/src/lib/local/ids';
export { findStarterExercise } from '../../../packages/core/src/exercises';
