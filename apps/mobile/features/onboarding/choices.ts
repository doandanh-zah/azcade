import type { TasteChoice } from './screen'
import { preferenceIds } from './storage'

export const gamePreferences: TasteChoice[] = [
  { id: preferenceIds[0], label: 'Quick runs', art: require('../../assets/brand/taste-quick-runs.png') },
  { id: preferenceIds[1], label: 'Slow and cozy', art: require('../../assets/brand/taste-slow-cozy.png') },
  { id: preferenceIds[2], label: 'Puzzles', art: require('../../assets/brand/taste-puzzles.png') },
  { id: preferenceIds[3], label: 'Racing', art: require('../../assets/brand/taste-racing.png') },
  { id: preferenceIds[4], label: 'Tactics', art: require('../../assets/brand/taste-tactics.png'), wide: true },
]
