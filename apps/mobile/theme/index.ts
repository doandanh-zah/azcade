// The one AZCADE theme (dark only, Figma v4.1). Every value comes from docs/design/tokens.json.
import type { TextStyle } from 'react-native'
import raw from '../../../docs/design/tokens.json'
import {
  buildColors,
  buildDimensions,
  buildEffects,
  buildTypography,
  type Effect,
  type TokenTree,
} from '@/theme/tokens'

type Raw = typeof raw
type Tree<T, Leaf> = {
  [K in keyof T as K extends `$${string}` ? never : K]: T[K] extends { $type: unknown } ? Leaf : Tree<T[K], Leaf>
}
type Leaves<T, P extends string = ''> = {
  [K in keyof T & string]: K extends `$${string}`
    ? never
    : T[K] extends { $type: unknown }
      ? `${P}${K}`
      : Leaves<T[K], `${P}${K}.`>
}[keyof T & string]

type RawColor = Raw['color']
export type Colors = Tree<Omit<RawColor, 'faction' | 'tint'>, string> & {
  tint: Tree<Omit<RawColor['tint'], 'factionA' | 'factionB' | 'factionC'>, string>
}
export type TextVariant = Exclude<Leaves<Raw['type']>, `family.${string}` | `weight.${string}`>
export type Spacing = Tree<Raw['spacing'], number>
export type Radius = Tree<Raw['radius'], number>
export type Effects = Tree<Raw['effect'], Effect>

const root = raw as unknown as TokenTree

// Keep the v4.1 and Lean variable snapshots intact. The Lobby uses the approved
// three-color overrides, including shared text, navigation and feedback roles.
const original = buildColors(root) as unknown as Colors
const lobby = original.mobileLobby
const { core } = lobby
export const colors: Colors = {
  ...original,
  mobileLean: core,
  base: { bg: core.background },
  text: {
    ...original.text,
    primary: core.text,
    onAccent: core.text,
    muted: core.muted,
    onArt: core.text,
    onArtMuted: core.muted,
  },
  material: { ...original.material, header: lobby.heroFadeEnd },
  status: { success: core.text, warning: core.text, error: core.text },
  action: {
    primary: core.accent,
    pressed: lobby.actionPressed,
    glow: lobby.actionGlow,
    text: core.text,
    onTint: core.text,
  },
  control: {
    toggleOff: core.border,
    thumb: core.text,
    secondary: lobby.profileGuestButton,
    secondaryPressed: lobby.secondaryPressed,
    segmentSelected: core.selection,
    segmentTrack: core.panel,
    tabSelected: core.raised,
  },
  paint: { ...original.paint, text: core.text },
  tint: { ...original.tint, action: core.selection, actionPressed: core.border },
  border: { ...original.border, default: lobby.line },
  surface: { ...original.surface, default: core.panel, elevated: core.background, raised: core.raised },
  scrim: { ...original.scrim, modal: lobby.trailerOverlay },
}
export const typography = buildTypography(root) as Record<TextVariant, TextStyle>
export const spacing = buildDimensions(root, 'spacing') as unknown as Spacing
export const radius = buildDimensions(root, 'radius') as unknown as Radius
// Retain Figma shadow geometry. Resolved effects otherwise keep the archived colors.
function recolor(effect: Effect, color: string): Effect {
  return { ...effect, boxShadow: effect.boxShadow.map((shadow) => ({ ...shadow, color })) }
}

export const effects = buildEffects(root) as unknown as Effects
effects.v3.glow.primary = recolor(effects.v3.glow.primary, colors.action.glow)
effects.v3.material.sheet = recolor(effects.v3.material.sheet, lobby.sheetShadow)

export { cardMetrics, metrics } from '@/theme/metrics'
