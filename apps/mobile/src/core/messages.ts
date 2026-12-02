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
  unnamedSigner: 'Customer',
  cameraDenied: 'The camera is turned off for Capt Cody. Turn it on in the iPhone Settings, under Capt Cody.',
  cameraFailed: 'The camera did not open. Try again.',
  photoMissing: 'That photo is not on this phone.',
  photoUploadFailed: 'The photo could not be uploaded. It will be tried again.',
  amountRequired: 'Enter an amount, like 150 or 150.50.',
  priceInvalid: 'The trip price does not look like an amount. Use numbers, like 650.',
  hoursRequired: 'Enter the reading from the engine hour meter, like 1500.5.',
  hoursWentBackwards: 'This reading is lower than the one at the start. Check the hour meter.',
  categoryRequired: 'Pick what the expense was for.',
  methodRequired: 'Pick how it was paid.',
  ratingRequired: 'Please tap a star rating.',
  signatureRequired: 'Please sign in the box with your finger.',
  waiverNotAccepted: 'The customer needs to tick the box and sign before the trip can start.',
  charterGone: 'This charter is no longer on this phone.',
  customerModeExit: 'Captain: unlock to leave Customer Mode',
} as const;

export function waitingToSync(count: number) {
  return `${count} ${count === 1 ? 'item' : 'items'} waiting to sync`;
}

export function needsAttention(count: number) {
  return `${count} ${count === 1 ? 'item' : 'items'} could not be sent`;
}

export const STATUS_LABELS = {
  scheduled: 'Scheduled',
  in_progress: 'On the water',
  completed: 'Completed',
  cancelled: 'Cancelled',
} as const;

export const ENGINE_LABELS = { single: 'Engine', port: 'Port engine', starboard: 'Starboard engine' } as const;
export const PAYMENT_LABELS = { deposit: 'Deposit', balance: 'Balance', tip: 'Tip' } as const;
