import { cleanup, fireEvent, render, within } from '@testing-library/react-native'
import type React from 'react'
import { StyleSheet } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MediaCard2Column, RankedChartCard, RowCard } from '@/components/ui/cards'
import { TabBar } from '@/components/ui/chrome'
import { StatusChip } from '@/components/ui/chip'
import { AchievementToast } from '@/components/ui/toast'
import { colors, spacing } from '@/theme'
import { ambientGlow } from '@/theme/gradients'

vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('expo-image', () => ({ Image: () => null }))

afterEach(() => cleanup())

const game = { colors: colors.game.cometCourier }
const action = { label: 'View' }

describe('tab bar', () => {
  it('has Home, Rewards, Library and Profile in order, one selected, 44 dp targets, no Canvas tab', async () => {
    const onSelect = vi.fn()
    const screen = await render(<TabBar active="library" onSelect={onSelect} />)
    const tabs = screen.getAllByRole('tab')
    expect(tabs.map((tab) => within(tab).getByText(/.+/).props.children)).toEqual([
      'Home',
      'Rewards',
      'Library',
      'Profile',
    ])
    expect(screen.queryByText('Canvas')).toBeNull()
    expect(tabs.filter((tab) => tab.props.accessibilityState.selected)).toHaveLength(1)
    expect(tabs[2].props.accessibilityState.selected).toBe(true)
    for (const tab of tabs)
      expect(StyleSheet.flatten(tab.props.style).height).toBeGreaterThanOrEqual(spacing.touchTargetMin)
    await fireEvent.press(screen.getByText('Profile'))
    expect(onSelect).toHaveBeenCalledWith('profile')
  })
})

describe('card layout rules', () => {
  it('2 column card: icon before the pill, and the pill does not press the card', async () => {
    const onCard = vi.fn()
    const onPill = vi.fn()
    const screen = await render(
      <MediaCard2Column
        game={game}
        eyebrow="Picks"
        name="Comet"
        subtitle="Sub"
        action={{ label: 'View', onPress: onPill }}
        onPress={onCard}
      />,
    )
    const card = screen.getByLabelText('Picks, Comet, Sub')
    const pill = screen.getByRole('button', { name: 'View' })
    const row = pill.parent?.children ?? []
    expect(row).toHaveLength(2)
    expect(row[1]).toBe(pill)
    await fireEvent.press(screen.getByText('View'))
    expect(onPill).toHaveBeenCalledTimes(1)
    expect(onCard).not.toHaveBeenCalled()
    await fireEvent.press(card)
    expect(onCard).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['row card', <RowCard key="row" game={game} name="Comet" subtitle="Sub" action={action} />],
    [
      'ranked chart card',
      <RankedChartCard key="ranked" game={game} rank={1} name="Comet" subtitle="Sub" action={action} />,
    ],
  ])('puts the pill last in the %s', async (_name, ui) => {
    const screen = await render(ui)
    const texts = screen.getAllByText(/.+/).map((node) => node.props.children)
    expect(texts[texts.length - 1]).toBe('View')
  })

  it('labels cards for screen readers', async () => {
    const screen = await render(<RankedChartCard game={game} rank={2} name="Comet" subtitle="Sub" action={action} />)
    expect(screen.getByLabelText('Rank 2, Comet, Sub')).toBeTruthy()
  })
})

describe('achievement toast', () => {
  it('shows the cap reached chip as the neutral variant, not paint', async () => {
    const fill = async (ui: React.ReactElement, text: string) => {
      const screen = await render(ui)
      const value = StyleSheet.flatten(screen.getByText(text).parent?.props.style).backgroundColor
      await screen.unmount()
      return value
    }
    const toast = (capReached: boolean, reward: string) => (
      <AchievementToast
        variant="sdkOverlay"
        icon={null}
        name="First delivery"
        reward={reward}
        capReached={capReached}
      />
    )
    const neutral = await fill(<StatusChip kind="neutral" label="n" />, 'n')
    const paint = await fill(<StatusChip kind="paint" label="p" />, 'p')
    expect(await fill(toast(true, 'Cap reached'), 'Cap reached')).toBe(neutral)
    expect(await fill(toast(false, '+1 paint'), '+1 paint')).toBe(paint)
    expect(neutral).not.toBe(paint)
  })
})

describe('ambient glow', () => {
  it('uses the Figma stops: ambient 0 and 40%, ambientSoft 70%, ambientClear 100%', () => {
    const [glow] = ambientGlow(colors.game.emberRun).backgroundImage as unknown as {
      colorStops: { color: string; positions: string[] }[]
    }[]
    const e = colors.game.emberRun
    expect(glow.colorStops).toEqual([
      { color: e.ambient, positions: ['0%'] },
      { color: e.ambient, positions: ['40%'] },
      { color: e.ambientSoft, positions: ['70%'] },
      { color: e.ambientClear, positions: ['100%'] },
    ])
  })
})
