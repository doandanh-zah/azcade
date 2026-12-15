// Dev only: store components (issue #27 part 2). Game names and colors are the Figma MOCK games.
import { Redirect } from 'expo-router'
import { useState, type ReactNode } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { BalanceCard } from '@/components/ui/balance-card'
import {
  BigIconRow,
  CategoryTile,
  FeatureCard,
  type GameArt,
  LiveCard,
  MediaCard,
  MediaCard2Column,
  RankedChartCard,
  RowCard,
} from '@/components/ui/cards'
import { LargeTitleHeader, Sheet, TabBar, type TabKey } from '@/components/ui/chrome'
import { MockBadge } from '@/components/ui/chip'
import { Icon } from '@/components/ui/icon'
import { PaintChip } from '@/components/ui/paint-chip'
import { Text } from '@/components/ui/text'
import { AchievementToast, Toast } from '@/components/ui/toast'
import { Button } from '@/components/ui/button'
import { cardMetrics, colors, spacing } from '@/theme'

const g = colors.game
const GAMES: Record<string, GameArt> = {
  comet: { colors: g.cometCourier },
  bloom: { colors: g.blockBloom },
  orbit: { colors: g.orbitHop },
  ember: { colors: g.emberRun },
  tide: { colors: g.tideTiles },
  rune: { colors: g.runeRunner },
}
const NAMES: Record<string, string> = {
  comet: 'Comet Courier',
  bloom: 'Block Bloom',
  orbit: 'Orbit Hop',
  ember: 'Ember Run',
  tide: 'Tide Tiles',
  rune: 'Rune Runner',
}
const VIEW = { label: 'View' }

export default function StoreGalleryScreen() {
  const [tab, setTab] = useState<TabKey>('home')
  if (!__DEV__) return <Redirect href="/" />

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <LargeTitleHeader title="Store parts" trailing={<PaintChip balance="[TBD]" />} />
        <View style={styles.pad}>
          <View style={styles.row}>
            <MockBadge />
          </View>
        </View>
        <LargeTitleHeader title="Compact header" compact />

        <Section title="Big icon row">
          <BigIconRow
            games={Object.keys(GAMES).map((key, i) => ({ key, name: NAMES[key], onDevice: i === 1, ...GAMES[key] }))}
          />
        </Section>

        <Section title="Row card and media cards" inset>
          <RowCard game={GAMES.comet} name={NAMES.comet} subtitle="[TBD]" action={VIEW} />
          <RowCard game={GAMES.tide} name={NAMES.tide} subtitle="On this device" action={{ label: 'Open' }} onDevice />
          <MediaCard game={GAMES.bloom} eyebrow="AZCADE picks" name={NAMES.bloom} subtitle="Puzzle" action={VIEW} />
          <View style={styles.row}>
            <MediaCard2Column
              game={GAMES.orbit}
              eyebrow="AZCADE picks"
              name={NAMES.orbit}
              subtitle="[TBD]"
              action={VIEW}
            />
            <MediaCard2Column
              game={GAMES.ember}
              eyebrow="AZCADE picks"
              name={NAMES.ember}
              subtitle="[TBD]"
              action={VIEW}
            />
          </View>
        </Section>

        <Section title="Ranked chart cards and category tiles" inset>
          <View style={styles.row}>
            <RankedChartCard game={GAMES.comet} rank={1} name={NAMES.comet} subtitle="[TBD]" action={VIEW} />
            <RankedChartCard game={GAMES.rune} rank={2} name={NAMES.rune} subtitle="[TBD]" action={VIEW} />
          </View>
          <View style={styles.row}>
            <CategoryTile name="GameFi" tile={colors.category.gameFi} icons={[GAMES.rune, GAMES.comet]} />
            <CategoryTile name="Puzzle" tile={colors.category.puzzle} icons={[GAMES.bloom, GAMES.tide]} />
          </View>
        </Section>

        <Section title="Feature card and live card" inset>
          <FeatureCard
            glow={g.emberRun}
            title="Play a round, earn paint"
            body="Every verified round adds paint, up to the daily cap."
            action={{ label: 'Earn paint today' }}
          />
          <LiveCard
            art={<View style={styles.mapStub} />}
            chip="Canvas live"
            title="Season 0 canvas"
            subtitle="[TBD] pixels today"
            action={{ label: 'Open canvas' }}
          />
        </Section>

        <Section title="Toasts" inset>
          <Toast kind="paintEarned" title="+[TBD] paint" body="From Comet Courier (MOCK)." onClose={() => {}} />
          <Toast kind="sprayed" title="[TBD] pixels sprayed" body="Paint left [TBD]." onClose={() => {}} />
          <Toast kind="error" title="Could not spray" body="Nothing was spent. Try again." />
          <Toast kind="offline" title="You are offline" body="We will retry when you are back." />
          <AchievementToast
            variant="inApp"
            icon={<View style={styles.iconStub} />}
            name="First delivery"
            reward="+[TBD] paint"
          />
          <AchievementToast
            variant="sdkOverlay"
            icon={<View style={styles.iconStub} />}
            name="First delivery"
            reward="Cap reached"
            capReached
          />
        </Section>

        <Section title="Balance card and sheet" inset>
          <BalanceCard
            address="[TBD]"
            chip={<MockBadge />}
            rows={[
              {
                key: 'paint',
                badge: <Icon name="paint" color={colors.paint.accent} size={cardMetrics.tabIcon} />,
                name: 'Paint',
                detail: 'Not a token',
                amount: '[TBD]',
              },
            ]}
          />
          <Sheet>
            <Text variant="ui.sectionTitle">Show games on this device?</Text>
            <Text variant="ui.body" color={colors.text.muted}>
              Your installed games stay on this phone.
            </Text>
            <Button label="Turn on" fullWidth />
          </Sheet>
        </Section>

        <Section title="Tab bar" inset>
          <TabBar active={tab} onSelect={setTab} />
        </Section>
      </ScrollView>
    </SafeAreaView>
  )
}

function Section({ title, inset, children }: { title: string; inset?: boolean; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <View style={styles.pad}>
        <Text variant="ui.eyebrowCaps" color={colors.text.muted}>
          {title}
        </Text>
      </View>
      <View style={[styles.section, inset && styles.pad]}>{children}</View>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.base.bg },
  content: { paddingBottom: spacing[11], gap: spacing[8] },
  pad: { paddingHorizontal: spacing[5] },
  section: { gap: spacing[4] },
  row: { flexDirection: 'row', gap: spacing[4] },
  mapStub: { flex: 1, backgroundColor: colors.map.park },
  iconStub: { flex: 1, backgroundColor: colors.game.cometCourier.base },
})
