import type { ImageSource } from 'expo-image'

type ArtGlyph = { source: ImageSource; width: number; height: number }

// Intrinsic SVG geometry from the approved Discover and Search frames.
export const browseIcons = {
  back: { source: require('../../assets/browse/back.svg'), width: 9.075, height: 15.95 },
  clear: { source: require('../../assets/browse/clear.svg'), width: 8.28333, height: 8.28333 },
  'discover-search': { source: require('../../assets/brand/lobby-search.svg'), width: 18.1, height: 18.1 },
  'grid-action': { source: require('../../assets/browse/grid-action.svg'), width: 181, height: 92 },
  'grid-adventure': { source: require('../../assets/browse/grid-adventure.svg'), width: 181, height: 92 },
  'grid-board': { source: require('../../assets/browse/grid-board.svg'), width: 181, height: 92 },
  'grid-card': { source: require('../../assets/browse/grid-card.svg'), width: 181, height: 92 },
  'grid-casual': { source: require('../../assets/browse/grid-casual.svg'), width: 181, height: 92 },
  'grid-gameFi': { source: require('../../assets/browse/grid-gameFi.svg'), width: 181, height: 92 },
  'grid-multiplayer': { source: require('../../assets/browse/grid-multiplayer.svg'), width: 181, height: 92 },
  'grid-puzzle': { source: require('../../assets/browse/grid-puzzle.svg'), width: 181, height: 92 },
  'grid-racing': { source: require('../../assets/browse/grid-racing.svg'), width: 181, height: 92 },
  'grid-retro': { source: require('../../assets/browse/grid-retro.svg'), width: 181, height: 92 },
  'grid-sports': { source: require('../../assets/browse/grid-sports.svg'), width: 181, height: 92 },
  'grid-strategy': { source: require('../../assets/browse/grid-strategy.svg'), width: 181, height: 92 },
  search: { source: require('../../assets/browse/search.svg'), width: 12.0667, height: 12.0667 },
  'tab-discover': { source: require('../../assets/browse/tab-discover.svg'), width: 24, height: 24 },
  'tab-library': { source: require('../../assets/brand/library-tab.svg'), width: 17.8, height: 20 },
  'tab-lobby': { source: require('../../assets/browse/tab-lobby.svg'), width: 17.8, height: 19.8 },
  'format-install': { source: require('../../assets/browse/format-install.svg'), width: 9.1, height: 10.1833 },
  'format-play': { source: require('../../assets/browse/format-play.svg'), width: 8.55834, height: 11.2667 },
  'progress-award': { source: require('../../assets/browse/progress-award.svg'), width: 12.11, height: 13.725 },
  'progress-chevron': { source: require('../../assets/browse/progress-chevron.svg'), width: 6.13333, height: 10.8 },
} satisfies Record<string, ArtGlyph>
