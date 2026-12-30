import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import raw from '../../../docs/design/tokens.json'
import { colors, effects, radius, spacing, typography } from '@/theme'
import { fontName, getToken, letterSpacingDp, requiredFontNames, resolveValue, type TokenTree } from '@/theme/tokens'

const root = raw as unknown as TokenTree
const HEX = /^#[0-9A-F]{6}([0-9A-F]{2})?$/

function leaves(tree: unknown, prefix = ''): [string, unknown][] {
  if (typeof tree !== 'object' || tree === null) return [[prefix, tree]]
  return Object.entries(tree).flatMap(([key, value]) => leaves(value, prefix ? `${prefix}.${key}` : key))
}

describe('colors', () => {
  it('resolves every color to hex, aliases included', () => {
    for (const [path, value] of leaves(colors)) expect(value, path).toMatch(HEX)
    expect(colors.paint.earned).toBe(raw.color.paint.accent.$value)
  })

  it('limits Lobby roles to the approved brand palette and opacity variants', () => {
    const brand = ['#D61723', '#F2F1EE', '#121212']
    expect(colors.mobileLean).toMatchObject({ accent: brand[0], text: brand[1], background: brand[2] })
    for (const [path, color] of leaves({
      lobby: colors.mobileLobby,
      lean: colors.mobileLean,
      base: colors.base,
      status: colors.status,
      header: colors.material.header,
      text: colors.text.primary,
      muted: colors.text.muted,
      action: colors.action,
      controls: colors.control,
      onAccent: colors.text.onAccent,
      paintLabel: colors.paint.text,
      sheet: colors.surface.elevated,
      disabled: colors.surface.raised,
      primaryGlow: effects.v3.glow.primary.boxShadow.map((shadow) => shadow.color),
      sheetShadow: effects.v3.material.sheet.boxShadow.map((shadow) => shadow.color),
      scrim: colors.scrim.modal,
    })) {
      expect(brand, path).toContain(String(color).slice(0, 7))
    }
  })

  it('keeps the Settings switch and consent actions distinct in each state', () => {
    expect(colors.action.primary).toBe(colors.mobileLean.accent)
    expect(colors.action.pressed).not.toBe(colors.action.primary)
    expect(colors.control.toggleOff).not.toBe(colors.action.primary)
    expect(colors.control.thumb).toBe(colors.mobileLean.text)
    expect(colors.text.onAccent).toBe(colors.mobileLean.text)
    expect(colors.control.secondaryPressed).not.toBe(colors.control.secondary)
    expect(colors.surface.elevated).toBe(colors.mobileLean.background)
  })

  it('retains contrasting cutouts on active Lobby and Discover glyphs', () => {
    for (const asset of ['brand/lobby-tab.svg', 'browse/tab-discover.svg']) {
      const svg = readFileSync(join(__dirname, '../assets', asset), 'utf8')
      expect(svg).toContain(`fill="var(--active, ${colors.mobileLean.accent})"`)
      expect(svg).toContain(`stroke="var(--cutout, ${colors.mobileLean.background})"`)
    }
  })

  it('uses the Lobby background for both splash modes and the accent for native controls and adaptive icons', () => {
    const { expo } = JSON.parse(readFileSync(join(__dirname, '../app.json'), 'utf8'))
    const splash = expo.plugins.find(([name]: [string]) => name === 'expo-splash-screen')[1]
    expect(expo.primaryColor).toEqual(colors.mobileLean.accent)
    expect(splash.backgroundColor).toEqual(colors.mobileLean.background)
    expect(splash.dark.backgroundColor).toEqual(colors.mobileLean.background)
    expect(expo.android.adaptiveIcon.backgroundColor).toEqual(colors.mobileLean.accent)
    expect(expo.android.adaptiveIcon.backgroundImage).toBeUndefined()
  })

  it('keeps one mode and every non deprecated color token', () => {
    const tokenCount = leaves(raw.color).filter(([path]) => path.endsWith('.$type')).length
    expect(leaves(colors)).toHaveLength(tokenCount - 6)
  })

  it('does not expose the deprecated faction colors', () => {
    expect(colors).not.toHaveProperty('faction')
    expect(colors.tint).not.toHaveProperty('factionA')
    expect(colors.tint).not.toHaveProperty('factionB')
    expect(colors.tint).not.toHaveProperty('factionC')
    expect(JSON.stringify(colors)).not.toContain(raw.color.faction.a.$value)
  })
})

describe('typography', () => {
  it('converts letter spacing from percent of the font size to dp', () => {
    expect(letterSpacingDp('12%', 28)).toBe(3.36)
    expect(letterSpacingDp('-0.5%', 22)).toBe(-0.11)
    expect(typography.wordmark.letterSpacing).toBe(3.36)
    expect(typography['ui.eyebrowCaps'].letterSpacing).toBe(0.78)
    expect(typography['display.rank'].letterSpacing).toBe(-4.48)
  })

  it('maps family and weight to one font file name', () => {
    expect(typography['ui.title'].fontFamily).toBe('BeVietnamPro-SemiBold')
    expect(typography['display.xl'].fontFamily).toBe('Unbounded-Black')
    expect(typography['mono.value'].fontFamily).toBe('JetBrainsMono-Medium')
    expect(() => fontName('Unbounded', 800)).toThrow()
  })

  it('maps text case to textTransform and keeps size and line height in dp', () => {
    expect(typography['ui.eyebrowCaps'].textTransform).toBe('uppercase')
    expect(typography['ui.body']).toMatchObject({ fontSize: 15, lineHeight: 22, textTransform: 'none' })
  })

  it('keeps the v4.1 mirror and resolves the new Lobby frame styles separately', () => {
    const variants = Object.keys(typography)
    expect(variants.filter((name) => !name.startsWith('mobileLobby.'))).toHaveLength(
      raw.$extensions.azcade.figma.textStyles,
    )
    expect(typography['mobileLobby.heading']).toMatchObject({
      fontFamily: 'Unbounded-Bold',
      fontSize: 22,
      lineHeight: 28,
    })
  })

  it('has a font file for every family and weight in use', () => {
    const fontsSource = readFileSync(join(__dirname, 'fonts.ts'), 'utf8')
    for (const name of requiredFontNames(root)) {
      expect(fontsSource, name).toContain(`'${name}': require('@/assets/fonts/${name}.ttf')`)
      expect(existsSync(join(__dirname, '..', 'assets', 'fonts', `${name}.ttf`)), name).toBe(true)
    }
  })
})

describe('dimensions and effects', () => {
  it('reads spacing and radius in dp', () => {
    expect(spacing[5]).toBe(16)
    expect(spacing.touchTargetMin).toBe(44)
    expect(radius.button).toBe(12)
    expect(radius.full).toBe(999)
  })

  it('turns effects into boxShadow with resolved colors', () => {
    expect(effects.v3.glow.primary.boxShadow).toEqual([
      { color: colors.action.glow, offsetX: 0, offsetY: 6, blurRadius: 20, spreadDistance: 0 },
    ])
    expect(effects.surface.glassBlur.backgroundBlur).toBe(24)
  })
})

describe('alias resolution', () => {
  it('follows chains and rejects unknown tokens', () => {
    expect(resolveValue(root, '{color.paint.spray}')).toMatch(HEX)
    expect(resolveValue(root, 'plain')).toBe('plain')
    expect(() => getToken(root, 'color.nope')).toThrow('Unknown token: color.nope')
  })
})
