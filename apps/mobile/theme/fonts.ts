// One file per family and weight: Android cannot pick a weight from one family name, so every
// text style uses the exact font name (see fontName in theme/tokens.ts). All three families are
// SIL OFL 1.1 (assets/fonts/OFL-<Family>.txt). The list matches requiredFontNames(tokens), checked in theme.test.ts.
export const fontFiles = {
  'BeVietnamPro-Bold': require('@/assets/fonts/BeVietnamPro-Bold.ttf'),
  'BeVietnamPro-Medium': require('@/assets/fonts/BeVietnamPro-Medium.ttf'),
  'BeVietnamPro-Regular': require('@/assets/fonts/BeVietnamPro-Regular.ttf'),
  'BeVietnamPro-SemiBold': require('@/assets/fonts/BeVietnamPro-SemiBold.ttf'),
  'JetBrainsMono-Bold': require('@/assets/fonts/JetBrainsMono-Bold.ttf'),
  'JetBrainsMono-Medium': require('@/assets/fonts/JetBrainsMono-Medium.ttf'),
  'Unbounded-Black': require('@/assets/fonts/Unbounded-Black.ttf'),
  'Unbounded-Bold': require('@/assets/fonts/Unbounded-Bold.ttf'),
} as const
