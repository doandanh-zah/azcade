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

export const colors = buildColors(root) as unknown as Colors
export const typography = buildTypography(root) as Record<TextVariant, TextStyle>
export const spacing = buildDimensions(root, 'spacing') as unknown as Spacing
export const radius = buildDimensions(root, 'radius') as unknown as Radius
export const effects = buildEffects(root) as unknown as Effects

export { cardMetrics, metrics } from '@/theme/metrics'
