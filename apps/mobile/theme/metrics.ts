// Fixed component sizes read from the Figma v4.1 components (02 Components) that have no dimension
// variable yet. Everything a token covers is taken from tokens.json; only these gaps live here.
// To make one a token: add it to the `AZCADE dimension (dp)` collection in Figma, export tokens.json,
// then replace it here.
export const metrics = {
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
