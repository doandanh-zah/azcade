// Pure helpers that turn docs/design/tokens.json (W3C design tokens draft, see docs/design/README.md)
// into React Native values. No values live here: everything is read from the token file.
import type { BoxShadowValue, TextStyle } from 'react-native'

export type TokenNode = { $type: string; $value: unknown; $description?: string }
export type TokenTree = { [key: string]: unknown }

// Factions were removed from the product (decision 0007). Their tokens stay in Figma for archived frames only.
export const DEPRECATED_COLOR_PATHS = ['faction', 'tint.factionA', 'tint.factionB', 'tint.factionC'] as const

const ALIAS = /^\{([^}]+)\}$/

export function isToken(node: unknown): node is TokenNode {
  return typeof node === 'object' && node !== null && '$type' in node && '$value' in node
}

function isDeprecated(node: TokenNode): boolean {
  return /\bDeprecated:/.test(node.$description ?? '')
}

export function getToken(root: TokenTree, path: string): TokenNode {
  let node: unknown = root
  for (const key of path.split('.')) {
    node = typeof node === 'object' && node !== null ? (node as TokenTree)[key] : undefined
  }
  if (!isToken(node)) throw new Error(`Unknown token: ${path}`)
  return node
}

/** Follows `{group.token}` aliases until it reaches a raw value. */
export function resolveValue(root: TokenTree, value: unknown, seen: string[] = []): unknown {
  if (typeof value !== 'string') return value
  const match = ALIAS.exec(value)
  if (!match) return value
  const path = match[1]
  if (seen.includes(path)) throw new Error(`Alias cycle: ${[...seen, path].join(' -> ')}`)
  return resolveValue(root, getToken(root, path).$value, [...seen, path])
}

/** Walks a group and maps every token, skipping `$` keys and deprecated tokens. */
export function mapGroup<T>(
  root: TokenTree,
  group: TokenTree,
  map: (token: TokenNode, path: string) => T,
  prefix = '',
  skip: readonly string[] = [],
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, node] of Object.entries(group)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (key.startsWith('$') || skip.includes(path)) continue
    if (isToken(node)) {
      if (!isDeprecated(node)) out[key] = map(node, path)
    } else if (typeof node === 'object' && node !== null) {
      out[key] = mapGroup(root, node as TokenTree, map, path, skip)
    }
  }
  return out
}

export function buildColors(root: TokenTree): Record<string, unknown> {
  return mapGroup(root, root.color as TokenTree, (token) => resolveValue(root, token.$value) as string, '', [
    ...DEPRECATED_COLOR_PATHS,
  ])
}

const WEIGHT_NAMES: Record<number, string> = {
  400: 'Regular',
  500: 'Medium',
  600: 'SemiBold',
  700: 'Bold',
  900: 'Black',
}

/** One loaded font file per family and weight, e.g. `BeVietnamPro-SemiBold` (see theme/fonts.ts). */
export function fontName(family: string, weight: number): string {
  const weightName = WEIGHT_NAMES[weight]
  if (!weightName) throw new Error(`No font file for weight ${weight}`)
  return `${family.replace(/\s+/g, '')}-${weightName}`
}

/** Figma letter spacing is a percent of the font size; React Native wants dp. */
export function letterSpacingDp(percent: string | number, fontSize: number): number {
  const value = typeof percent === 'number' ? percent : Number.parseFloat(percent)
  return Math.round(((value * fontSize) / 100) * 100) / 100
}

type TypographyValue = {
  fontFamily: string
  fontWeight: string
  fontSize: number
  lineHeight: number
  letterSpacing: string
  textCase: 'uppercase' | 'none'
}

export function toTextStyle(root: TokenTree, token: TokenNode): TextStyle {
  const value = token.$value as TypographyValue
  const family = resolveValue(root, value.fontFamily) as string
  const weight = Number(resolveValue(root, value.fontWeight))
  return {
    fontFamily: fontName(family, weight),
    fontSize: value.fontSize,
    lineHeight: value.lineHeight,
    letterSpacing: letterSpacingDp(value.letterSpacing, value.fontSize),
    textTransform: value.textCase === 'uppercase' ? 'uppercase' : 'none',
  }
}

/** Every text style as a flat map keyed by its token path without `type.`, e.g. `ui.title`. */
export function buildTypography(root: TokenTree): Record<string, TextStyle> {
  const out: Record<string, TextStyle> = {}
  const walk = (group: TokenTree, prefix: string) => {
    for (const [key, node] of Object.entries(group)) {
      if (key.startsWith('$')) continue
      const path = prefix ? `${prefix}.${key}` : key
      if (isToken(node)) {
        if (node.$type === 'typography') out[path] = toTextStyle(root, node)
      } else if (typeof node === 'object' && node !== null) walk(node as TokenTree, path)
    }
  }
  walk(root.type as TokenTree, '')
  return out
}

export function buildDimensions(root: TokenTree, group: 'spacing' | 'radius'): Record<string, number> {
  return mapGroup(root, root[group] as TokenTree, (token) => Number(resolveValue(root, token.$value))) as Record<
    string,
    number
  >
}

export type Effect = { boxShadow: BoxShadowValue[]; backgroundBlur: number | null }

type EffectValue = {
  backgroundBlur: number | null
  shadows: { color: string; offsetX: number; offsetY: number; blur: number; spread: number }[]
}

export function toEffect(root: TokenTree, token: TokenNode): Effect {
  const value = token.$value as EffectValue
  return {
    // Not applied yet: React Native has no backdrop blur without a new package (see the PR for #27).
    backgroundBlur: value.backgroundBlur,
    boxShadow: value.shadows.map((shadow) => ({
      color: resolveValue(root, shadow.color) as string,
      offsetX: shadow.offsetX,
      offsetY: shadow.offsetY,
      blurRadius: shadow.blur,
      spreadDistance: shadow.spread,
    })),
  }
}

export function buildEffects(root: TokenTree): Record<string, unknown> {
  return mapGroup(root, root.effect as TokenTree, (token) => toEffect(root, token))
}

/** Every (family, weight) pair the text styles need, as font file names. */
export function requiredFontNames(root: TokenTree): string[] {
  const names = Object.values(buildTypography(root)).map((style) => style.fontFamily as string)
  return [...new Set(names)].sort()
}
