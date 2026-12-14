// Dev only: every shared component and its Figma states on one screen (issue #27).
import { Link, Redirect } from 'expo-router'
import { useState, type ReactNode } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { ActionRow } from '@/components/ui/action-row'
import { Button, ButtonPair, IconButton, PriceButton } from '@/components/ui/button'
import { ChipRow, MockBadge, OnDeviceBadge, StatusChip } from '@/components/ui/chip'
import { Icon } from '@/components/ui/icon'
import { PaintChip } from '@/components/ui/paint-chip'
import { GlassPillButton, PillButton } from '@/components/ui/pill-button'
import { SectionHeader } from '@/components/ui/section-header'
import { SettingsRow } from '@/components/ui/settings-row'
import { Text } from '@/components/ui/text'
import { Toggle } from '@/components/ui/toggle'
import { colors, radius, spacing } from '@/theme'

// MOCK labels only: real copy and numbers come from the screens that use these components.
const CHIPS = [
  { key: 'all', label: 'All games', icon: 'layers' as const },
  { key: 'gamefi', label: 'GameFi' },
  { key: 'action', label: 'Action' },
  { key: 'puzzle', label: 'Puzzle' },
  { key: 'casual', label: 'Casual' },
]

export default function GalleryScreen() {
  const [chip, setChip] = useState('all')
  const [notify, setNotify] = useState(true)
  if (!__DEV__) return <Redirect href="/" />

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text variant="ui.largeTitle">Components</Text>
        <Row>
          <MockBadge />
          <Link href="/dev/gallery-store">
            <Text variant="ui.body" color={colors.action.text}>
              Store parts
            </Text>
          </Link>
        </Row>

        <Section title="Button (primary, ghost)">
          <Button label="Play" icon="play" />
          <Button label="Play" icon="play" disabled />
          <Button label="Play" loading />
          <Button label="Cancel" hierarchy="ghost" />
          <Button label="Connect wallet" icon="wallet" fullWidth />
          <ButtonPair secondary={{ label: 'Cancel' }} primary={{ label: 'Spray' }} />
        </Section>

        <Section title="Price button">
          <PriceButton label="Buy" price="[TBD] USDC" />
          <PriceButton label="Buy" price="[TBD] USDC" disabled />
          <PriceButton label="Buy" price="[TBD] USDC" processing processingLabel="Confirm in your wallet" />
        </Section>

        <Section title="Pill button (small buttons sit on the right)">
          <Row>
            <PillButton label="Get" />
            <PillButton label="View" tone="solid" />
            <PillButton label="Play" disabled />
          </Row>
          <View style={styles.art}>
            <Row>
              <PillButton label="Open" tone="onColor" />
              <PillButton label="Open" tone="onColor" disabled />
            </Row>
            <GlassPillButton label="View collection" />
          </View>
          <ActionRow leading={<View style={styles.iconStub} />} action={<PillButton label="View" />} />
        </Section>

        <Section title="Icon button">
          <Row>
            <IconButton icon="close" accessibilityLabel="Close" />
            <IconButton icon="back" accessibilityLabel="Back" />
            <IconButton icon="close" accessibilityLabel="Close" disabled />
          </Row>
        </Section>

        <Section title="Chip row and status chips">
          <ChipRow chips={CHIPS} selectedKey={chip} onSelect={setChip} />
          <Row>
            <StatusChip kind="success" label="Sprayed" />
            <StatusChip kind="warning" label="Short on paint" />
            <StatusChip kind="error" label="Failed" />
          </Row>
          <Row>
            <StatusChip kind="paint" label="+[TBD] paint" />
            <StatusChip kind="neutral" label="Mock round" />
          </Row>
          <View style={styles.art}>
            <Row>
              <StatusChip kind="onColor" label="Earns paint" />
            </Row>
          </View>
        </Section>

        <Section title="Badges and paint chip">
          <Row>
            <OnDeviceBadge />
            <OnDeviceBadge style="onIcon" />
            <MockBadge />
            <PaintChip balance="[TBD]" />
          </Row>
        </Section>

        <Section title="Section header">
          <SectionHeader
            eyebrow={{ kind: 'season', label: 'Season 0' }}
            title="Top charts"
            subtitle="The most played games this week"
            onPress={() => {}}
          />
          <SectionHeader eyebrow={{ kind: 'picks', label: 'AZCADE picks' }} title="Top charts" onPress={() => {}} />
          <SectionHeader title="Continue playing" />
        </Section>

        <Section title="Toggle and settings rows">
          <Row>
            <Toggle value={notify} onValueChange={setNotify} accessibilityLabel="Demo toggle" />
            <Toggle value={false} />
            <Toggle value disabled />
            <Toggle value={false} disabled />
          </Row>
          <View style={styles.group}>
            <SettingsRow kind="nav" icon="appearance" title="Appearance" onPress={() => {}} />
            <SettingsRow kind="value" icon="wallet" title="Wallet" value="[TBD]" onPress={() => {}} />
            <SettingsRow kind="toggle" icon="bell" title="Notifications" value={notify} onValueChange={setNotify} />
            <SettingsRow
              kind="badge"
              icon="globe"
              title="Network"
              badge={<StatusChip kind="warning" label="Devnet" />}
            />
            <SettingsRow kind="info" icon="info" title="Version" value="[TBD]" />
            <SettingsRow kind="destructive" icon="logout" title="Disconnect wallet" onPress={() => {}} />
          </View>
        </Section>

        <Section title="Icons">
          <Row>
            {(['home', 'canvas', 'library', 'search', 'paint', 'check', 'alert', 'offline'] as const).map((name) => (
              <Icon key={name} name={name} color={colors.text.primary} />
            ))}
          </Row>
        </Section>
      </ScrollView>
    </SafeAreaView>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text variant="ui.eyebrowCaps" color={colors.text.muted}>
        {title}
      </Text>
      {children}
    </View>
  )
}

function Row({ children }: { children: ReactNode }) {
  return <View style={styles.row}>{children}</View>
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.base.bg },
  content: { padding: spacing[5], gap: spacing[8] },
  section: { gap: spacing[4] },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing[3] },
  art: { padding: spacing[5], gap: spacing[4], borderRadius: radius.card, backgroundColor: colors.game.emberRun.card },
  group: { borderRadius: radius.card, backgroundColor: colors.surface.default, overflow: 'hidden' },
  iconStub: {
    width: spacing[10],
    height: spacing[10],
    borderRadius: radius.card,
    backgroundColor: colors.surface.raised,
  },
})
