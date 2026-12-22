import type { ImageSource } from 'expo-image'

type ArtGlyph = { source: ImageSource; width: number; height: number }

// Intrinsic SVG geometry from the approved Discover and Search frames.
export const browseIcons = {
  back: { source: require('../../assets/browse/back.svg'), width: 9.075, height: 15.95 },
  chevron: { source: require('../../assets/browse/chevron.svg'), width: 6.13333, height: 10.8 },
  clear: { source: require('../../assets/browse/clear.svg'), width: 8.28333, height: 8.28333 },
  'discover-search': { source: require('../../assets/browse/discover-search.svg'), width: 18.1, height: 18.1 },
  'grid-action': { source: require('../../assets/browse/grid-action.svg'), width: 39.2, height: 48.5336 },
  'grid-adventure': { source: require('../../assets/browse/grid-adventure.svg'), width: 46.2, height: 46.2 },
  'grid-board': { source: require('../../assets/browse/grid-board.svg'), width: 41.5333, height: 41.5333 },
  'grid-card': { source: require('../../assets/browse/grid-card.svg'), width: 47.708, height: 43.6122 },
  'grid-casual': { source: require('../../assets/browse/grid-casual.svg'), width: 46.2, height: 46.2 },
  'grid-gameFi': { source: require('../../assets/browse/grid-gameFi.svg'), width: 36.8667, height: 41.5333 },
  'grid-multiplayer': { source: require('../../assets/browse/grid-multiplayer.svg'), width: 46.2007, height: 39.6671 },
  'grid-puzzle': { source: require('../../assets/browse/grid-puzzle.svg'), width: 36.8667, height: 46.2 },
  'grid-racing': { source: require('../../assets/browse/grid-racing.svg'), width: 41.5333, height: 25.6667 },
  'grid-retro': { source: require('../../assets/browse/grid-retro.svg'), width: 50.8667, height: 31.5377 },
  'grid-sports': { source: require('../../assets/browse/grid-sports.svg'), width: 46.2, height: 46.201 },
  'grid-strategy': { source: require('../../assets/browse/grid-strategy.svg'), width: 29.8667, height: 43.8667 },
  'row-action': { source: require('../../assets/browse/row-action.svg'), width: 12.6, height: 15.6001 },
  'row-adventure': { source: require('../../assets/browse/row-adventure.svg'), width: 14.85, height: 14.85 },
  'row-casual': { source: require('../../assets/browse/row-casual.svg'), width: 14.85, height: 14.85 },
  'row-gameFi': { source: require('../../assets/browse/row-gameFi.svg'), width: 11.85, height: 13.35 },
  'row-puzzle': { source: require('../../assets/browse/row-puzzle.svg'), width: 11.85, height: 14.85 },
  'row-strategy': { source: require('../../assets/browse/row-strategy.svg'), width: 9.6, height: 14.1 },
  search: { source: require('../../assets/browse/search.svg'), width: 12.0667, height: 12.0667 },
  'tab-discover': { source: require('../../assets/browse/tab-discover.svg'), width: 24, height: 24 },
  'tab-library': { source: require('../../assets/browse/tab-library.svg'), width: 17.8, height: 20 },
  'tab-lobby': { source: require('../../assets/browse/tab-lobby.svg'), width: 17.8, height: 19.8 },
} satisfies Record<string, ArtGlyph>
