import Constants from 'expo-constants';

const scheme = Constants.expoConfig?.scheme;

/** This build's URL scheme: `progressgraph-staging` for staging, `progressgraph` for production. */
export const APP_SCHEME = (Array.isArray(scheme) ? scheme[0] : scheme) ?? 'progressgraph';
