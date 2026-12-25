/**
 * Ends a running call before the account or the app goes away. `features/calls` sets it, so sign-out
 * and updates need not know that calls exist.
 */
let leave: () => Promise<void> = async () => {};

export const setCallExit = (next: typeof leave) => {
  leave = next;
};

/** Closes the microphone and camera at once. Resolves once the server knows, after two seconds at most. */
export const leaveCall = (): Promise<void> => leave().catch(() => {});
