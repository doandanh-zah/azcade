import { fireEvent, render } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { describe, expect, it, vi } from 'vitest'
import { ButtonPair, IconButton } from '@/components/ui/button'
import { ChipRow } from '@/components/ui/chip'
import { PillButton } from '@/components/ui/pill-button'
import { Toggle } from '@/components/ui/toggle'
import { spacing } from '@/theme'

// Skia draws the icons natively; tests only check layout and behavior.
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))

const MIN = spacing.touchTargetMin

describe('button rules', () => {
  it('puts the primary on the right of a pair', async () => {
    const screen = await render(<ButtonPair secondary={{ label: 'Cancel' }} primary={{ label: 'Spray' }} />)
    expect(screen.getAllByRole('button')).toHaveLength(2)
    expect(screen.getAllByText(/Cancel|Spray/).map((node) => node.props.children)).toEqual(['Cancel', 'Spray'])
  })

  it('keeps small buttons at a 44 dp touch target', async () => {
    const screen = await render(
      <>
        <PillButton label="Get" />
        <IconButton icon="close" accessibilityLabel="Close" />
      </>,
    )
    const [pill, icon] = screen.getAllByRole('button').map((node) => StyleSheet.flatten(node.props.style))
    expect(pill.minHeight).toBeGreaterThanOrEqual(MIN)
    expect(pill.minWidth).toBeGreaterThanOrEqual(MIN)
    expect(icon.width).toBeGreaterThanOrEqual(MIN)
    expect(icon.height).toBeGreaterThanOrEqual(MIN)
  })
})

describe('chip row', () => {
  it('selects exactly one chip and reports taps', async () => {
    const onSelect = vi.fn()
    const chips = [
      { key: 'all', label: 'All games' },
      { key: 'puzzle', label: 'Puzzle' },
    ]
    const screen = await render(<ChipRow chips={chips} selectedKey="all" onSelect={onSelect} />)
    const tabs = screen.getAllByRole('tab')
    expect(tabs.filter((tab) => tab.props.accessibilityState.selected)).toHaveLength(1)
    const style = StyleSheet.flatten(tabs[0].props.style)
    expect(style.height + tabs[0].props.hitSlop.top + tabs[0].props.hitSlop.bottom).toBeGreaterThanOrEqual(MIN)
    fireEvent.press(screen.getByText('Puzzle'))
    expect(onSelect).toHaveBeenCalledWith('puzzle')
  })
})

describe('toggle', () => {
  it('flips the value and ignores taps when disabled', async () => {
    const onValueChange = vi.fn()
    const screen = await render(<Toggle value={false} onValueChange={onValueChange} accessibilityLabel="Sound" />)
    fireEvent.press(screen.getByRole('switch'))
    expect(onValueChange).toHaveBeenCalledWith(true)
    expect(StyleSheet.flatten(screen.getByRole('switch').props.style).height).toBeGreaterThanOrEqual(MIN)

    onValueChange.mockClear()
    await screen.rerender(<Toggle value={false} onValueChange={onValueChange} disabled />)
    fireEvent.press(screen.getByRole('switch'))
    expect(onValueChange).not.toHaveBeenCalled()
  })
})
