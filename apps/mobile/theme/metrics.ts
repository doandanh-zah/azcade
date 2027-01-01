// Fixed component sizes read from the Figma v4.1 components (02 Components) that have no dimension
// variable yet. Everything a token covers is taken from tokens.json; only these gaps live here.
// To make one a token: add it to the `AZCADE dimension (dp)` collection in Figma, export tokens.json,
// then replace it here.
export const metrics = {
  /** Intrinsic SVG sizes and slots from 3305:1423, 3305:1867 and 3305:1899. */
  gameInfo: {
    android: { width: 9.8, height: 10.9667 },
    shield: { width: 10.5, height: 12.375 },
    shieldSlot: 15,
    /** Plays in glyphs inside the 14 dp slot (3350:1702, 3305:1890). */
    portrait: { width: 6.88333, height: 11.55 },
    landscape: { width: 11.55, height: 6.88333 },
  },
  /**
   * Profile status chips (3350:107, 3350:114). The lock SVG fills the slot because its viewBox
   * carries the off-center Figma placement. The check is centered, so it keeps its intrinsic size.
   */
  profileChip: {
    minHeight: 20,
    slot: 11,
    gap: 3,
    inset: 7,
    verified: { width: 7.51667, height: 5.68334 },
    private: { width: 11, height: 11 },
  },
  icon: {
    /** On device badge inline glyph (2254:6674). */
    xs: 12,
    /** On device badge on an icon (2254:6674). */
    sm: 14,
    /** Status chip, paint chip, eyebrow icons (759:1680, 1335:13906, 2228:6503). */
    md: 16,
    /** Category chip icon (2228:6529). */
    chip: 18,
    /** Button, settings row, chevron icons (151:73, 2040:28254). */
    lg: 20,
    /** Icon button, tab bar icons (151:83). */
    xl: 24,
  },
  /** Gap between an icon and its label in the category chip and the section eyebrow (2228:6529, 2228:6503). */
  iconGapTight: 6,
  /** Category chip leading padding, 2 dp less than the trailing side for the icon (2228:6529). */
  chipPaddingStart: 14,
  toggle: {
    /** Track width (2040:7564). The height is spacing.8. */
    trackWidth: 52,
    /** Thumb inset inside the track (2040:7564). */
    thumbInset: 3,
    /** Disabled toggles render at 40% opacity (2040:7564). */
    disabledOpacity: 0.4,
  },
  /** Settings row height (2040:28254). */
  settingsRowHeight: 56,
  /** One turn of the loading spinner, in ms. Figma has no motion tokens yet. */
  spinDurationMs: 900,
  /** Glass edge and hairline strokes (2218:6478, 2254:6674). */
  borderWidth: 1,
  /** Price button and glass pill button height (2041:31066, 2218:6478). */
  tallButtonHeight: 52,
  badge: {
    /** On device badge, inline style (2254:6674). */
    inlineHeight: 22,
    inlinePaddingStart: 6,
  },
} as const

/** Part 2 (store components). Same rule: Figma fixed sizes without a dimension variable yet. */
export const cardMetrics = {
  /** Row card and media card icon (2217:6746, 2217:6743). */
  rowIcon: 56,
  /** Big icon row tile and its gap (2228:6504). */
  bigIcon: 96,
  bigIconGap: 14,
  /** Media card screenshot heights (2217:6743, 2217:6749). */
  mediaShot: 214,
  mediaShot2Col: 136,
  /** Media card 2 column bottom row icon and its top padding (2217:6749). */
  smallIcon: 32,
  actionsPaddingTop: 10,
  /** Ranked chart card size and icon tilt (2217:6542). */
  rankedWidth: 182,
  rankedHeight: 300,
  rankedTilt: '-8deg',
  /** Category tile size and its two tilted icons (2229:6540). */
  tileWidth: 180,
  tileHeight: 112,
  tileIconBack: { size: 52, left: 82, top: 22, tilt: '-14deg' },
  tileIconFront: { size: 56, left: 122, top: 6, tilt: '12deg' },
  tileNameTop: 74,
  tilePaddingStart: 14,
  /** Feature card illustration height, glow size and badge (2229:6497). */
  featureArt: 180,
  featureGlow: 360,
  featureBadge: 96,
  /** Live card art height (2229:6541). */
  liveArt: 260,
  /** Toast leading icon and achievement art (811:2238, 2266:6782). */
  toastIcon: 36,
  achievementArt: 52,
  achievementIcon: 44,
  achievementBadge: 26,
  /** Tab bar v4 item height and icon (2217:6479). */
  tabItemHeight: 54,
  tabIcon: 22,
  /** Sheet grabber (2255:6725). */
  grabberWidth: 36,
  grabberHeight: 5,
} as const
