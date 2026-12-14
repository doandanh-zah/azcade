// Gradients built from tokens with React Native's own backgroundImage (no package needed).
import type { ViewStyle } from 'react-native'
import { colors, type Colors } from '@/theme'

export type GameColors = Colors['game']['cometCourier']

/** Ambient glow behind a game (Figma `Ambient glow`, 2121:6293): radial stops at 0, 40%, 70%, 100%. */
export function ambientGlow(game: GameColors): ViewStyle {
  return {
    backgroundImage: [
      {
        type: 'radial-gradient',
        shape: 'circle',
        size: 'closest-side',
        position: { top: '50%', left: '50%' },
        colorStops: [
          { color: game.ambient, positions: ['0%'] },
          { color: game.ambient, positions: ['40%'] },
          { color: game.ambientSoft, positions: ['70%'] },
          { color: game.ambientClear, positions: ['100%'] },
        ],
      },
    ],
  }
}

/** Game detail header: `header` to `deep` to the page (docs/DESIGN.md). */
export function gameHeader(game: GameColors): ViewStyle {
  return {
    backgroundImage: [
      {
        type: 'linear-gradient',
        direction: 'to bottom',
        colorStops: [{ color: game.header }, { color: game.deep }, { color: colors.base.bg }],
      },
    ],
  }
}
