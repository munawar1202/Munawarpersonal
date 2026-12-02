export const MESSAGES = {
  unreachable: 'Cannot reach the server. Check the connection and try again.',
  timeout: 'The server took too long to answer. Try again.',
  genericFailure: 'Something went wrong. Please try again.',
  lockedOut: 'This phone was locked out by the owner. Ask for a new pairing code.',
  unlockPrompt: 'Unlock Capt Cody',
  syncAllDone: 'All synced',
  syncWorking: 'Syncing…',
  syncOffline: 'No signal. Saved on this phone.',
  pairingCodeRequired: 'Enter the pairing code from the back office.',
  serverRequired: 'Enter the server address.',
} as const;

export function waitingToSync(count: number) {
  return `${count} ${count === 1 ? 'item' : 'items'} waiting to sync`;
}

export function needsAttention(count: number) {
  return `${count} ${count === 1 ? 'item' : 'items'} could not be sent`;
}
