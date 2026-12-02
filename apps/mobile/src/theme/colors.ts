// Fixed, not system-adaptive: the app is used in direct sun with wet hands, so every pairing
// here is chosen for maximum contrast and the app is locked to light mode in app.json.
export const colors = {
  background: '#FFFFFF',
  surface: '#F1F4F6',
  border: '#C7D0D8',
  text: '#0A0A0A',
  textMuted: '#3F4A54',
  brand: '#0B3D5C',
  go: '#0B6B2E',
  stop: '#A61B1B',
  onAction: '#FFFFFF',
  notice: '#FFF3C4',
  onNotice: '#3D2F00',
  danger: '#FBE3E3',
  onDanger: '#7A1010',
  good: '#DDF3E4',
  onGood: '#0B4A22',
  star: '#D49B00',
  project: '#5B3FB0',
  maintenance: '#C25A00',
} as const;
