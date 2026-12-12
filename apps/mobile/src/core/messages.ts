export const MESSAGES = {
  unreachable: 'Cannot reach the server. Check the connection and try again.',
  timeout: 'The server took too long to answer. Try again.',
  genericFailure: 'Something went wrong. Please try again.',
  lockedOut: 'This phone was signed out by the owner. Sign in again to keep syncing.',
  unlockPrompt: 'Unlock Capt Cody',
  syncAllDone: 'All synced',
  syncWorking: 'Syncing…',
  syncOffline: 'No signal. Saved on this phone.',
  usernameRequired: 'Enter your user ID.',
  passwordRequired: 'Enter your password.',
  serverRequired: 'Enter the server address.',
  unnamedSigner: 'Customer',
  reasonRequired: 'Pick a reason.',
  workNotesRequired: 'Write what you did.',
  workNotesMissing: 'Nothing written for this day yet. The owner would like to know what you did.',
  workHoursRequired: 'Pick how many hours, up to 24.',
  changeInWix: 'This booking came from Wix. Ask the owner to cancel, move or refund it in Wix; the app follows within 2 hours.',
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
  receiptMissing: 'No receipt yet. The business only pays this back once a receipt photo is added.',
  estimateRequired: "This repair is over the limit that needs the owner's OK. Take a photo of the shop's estimate first.",
  needsApproval: "Needs the owner's approval before the work starts.",
  approved: 'Approved by the owner.',
  declined: 'Declined by the owner.',
  captainPays: 'Recorded as your own cost. It is not a business expense.',
  projectLate: 'Arrived after the latest start time, so this counts as a half day.',
  projectTooShort: 'Left before the minimum hours, so this counts as a half day.',
  maintenanceOverLimit: 'More maintenance days than allowed this month.',
  photosDenied: 'Capt Cody cannot see your photos. Allow it in the iPhone Settings, under Capt Cody, then Photos.',
  videoTooBig: 'That video is too long to upload. Trim it to under a minute in the Photos app first.',
  photoConsentRequired: 'Ask the customer the photo question and tap their answer.',
  noPhotoConsent: 'The customer said no to photos. Keep them out of anything that gets posted.',
  photoConsentNotAsked: 'The customer was not asked about photos on this trip.',
  removeTripMediaTitle: 'Remove this from the trip?',
  removeTripMediaBody: 'It will also disappear from the back office.',
  savePhotosDenied: 'Capt Cody cannot save to your photos. Allow it in the iPhone Settings, under Capt Cody, then Photos.',
  filesNeedSignal: 'Getting the files needs a signal. Try again when you have one.',
  photosSaved: 'Saved to your Photos.',
  postReady: 'Saved to your Photos and the caption is copied. Open the app, pick the newest photos and paste the caption.',
  cantDoReasonRequired: 'Write why it cannot be done, so the office can fix it.',
  taskGone: 'This task was removed.',
  onlyOnIphone: 'Files only open and save on the iPhone.',
  cannotOpenFile: 'This iPhone cannot show that file.',
  documentRefused: 'Only PDF, Word and Excel files up to 25 MB can be added.',
  tooManyFiles: 'A task can have up to 20 files.',
  taskTitleRequired: 'Give the task a title.',
  taskTypeRequired: 'Pick a type.',
  taskTypeNameRequired: 'Type a name for the new type.',
  platformRequired: 'Pick at least one place to post.',
  removeTaskTitle: 'Remove this task?',
  removeTaskBody: 'It will also disappear from the back office.',
} as const;

export function videosWaiting(count: number) {
  return `${count} ${count === 1 ? 'video is' : 'videos are'} waiting for Wi-Fi to upload.`;
}

export function savingTaskFiles(done: number, total: number) {
  return `Saving ${done} of ${total} to Photos…`;
}

export function tasksWaiting(count: number) {
  return `${count} ${count === 1 ? 'task is' : 'tasks are'} waiting for you`;
}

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

export const PLATFORM_LABELS = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok' } as const;
export const TASK_STATUS_LABELS = { waiting: 'To do', posted: 'Done', cant_post: "Can't do" } as const;

export const DAY_LABELS = { project: 'Project day', maintenance: 'Boat maintenance day', off: 'Day off' } as const;
export const PAID_BY_LABELS = { company: 'The business pays', shared: 'Shared repair', captain: 'Your own cost' } as const;
export const ENGINE_LABELS = { single: 'Engine', port: 'Port engine', starboard: 'Starboard engine' } as const;
export const PAYMENT_LABELS = { deposit: 'Deposit', balance: 'Balance', tip: 'Tip', refund: 'Refund' } as const;
export const EVENT_LABELS = { cancelled: 'Cancelled', rescheduled: 'Moved', restored: 'Put back on the calendar' } as const;
export const CHANGED_BY_LABELS = { phone: 'on the phone', back_office: 'in the back office', wix: 'in Wix' } as const;
