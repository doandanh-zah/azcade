import { Image, type ImageSource } from 'expo-image'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Text } from '@/components/ui/text'
import { colors, metrics, radius, spacing } from '@/theme'

const tone = colors.mobileLean
const tokens = colors.mobileLobby
const sizes = spacing.mobileLobby

interface Stat {
  label: string
  value: string
}

interface ActivityItem {
  title: string
  art: ImageSource
  detail?: string
  progress?: { unlocked: number; total: number }
  achievements?: ImageSource[]
  open: () => void
}

export interface ProfilePresentation {
  stats?: Stat[]
  played?: ActivityItem[]
  rarity?: { name: string; title: string; artwork: ImageSource; rate: string }[]
  badges?: { title: string; state: string; artwork: ImageSource }[]
  recent?: ActivityItem[]
}

interface ProfileProps {
  name?: string
  wallet?: string
  verified?: boolean
  presentation?: ProfilePresentation
  done: () => void
  children: React.ReactNode
}

export function AchievementProgress({ unlocked, total }: { unlocked: number; total: number }) {
  if (total <= 0) return null
  const percent = Math.round((unlocked / total) * 100)
  return (
    <View style={styles.progressRow}>
      <Text variant="ui.caption" color={tokens.profileHint}>
        {unlocked} of {total} unlocked
      </Text>
      <View
        accessibilityRole="progressbar"
        accessibilityValue={{ min: 0, max: total, now: unlocked }}
        style={styles.track}
      >
        <View style={[styles.fill, { width: `${percent}%` }]} />
      </View>
      <Text variant="ui.caption" color={tokens.profileHint}>
        {percent}%
      </Text>
    </View>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text variant="mobileLobby.heading" accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  )
}

export function ProfileScreen({ name, wallet, verified, presentation, done, children }: ProfileProps) {
  return (
    <SafeAreaView style={styles.page}>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable accessibilityRole="button" onPress={done} style={styles.done}>
          <Text variant="ui.body" color={tone.primary}>
            Done
          </Text>
        </Pressable>
        {name && (
          <View style={styles.identity}>
            <View style={styles.avatar}>
              <Text variant="mobileLobby.profileName">{[...name][0]?.toUpperCase()}</Text>
            </View>
            <Text variant="mobileLobby.profileName" accessibilityRole="header" style={styles.center}>
              {name}
            </Text>
            {!!wallet && (
              <Text variant="mono.value" color={tokens.profileHint}>
                {wallet}
              </Text>
            )}
            <View style={styles.chips}>
              <Text
                variant="ui.caption"
                color={verified ? colors.status.success : tokens.profileHint}
                style={verified && styles.verified}
              >
                {verified ? 'Seeker verified' : 'Seeker not verified'}
              </Text>
              <Text variant="ui.caption" color={tokens.profileHint} style={styles.private}>
                Only you can see this
              </Text>
            </View>
          </View>
        )}
        {!!presentation?.stats?.length && (
          <View style={styles.stats}>
            {presentation.stats.map(({ label, value }) => (
              <View key={label} style={styles.stat}>
                <Text variant="mobileLobby.profileStat">{value}</Text>
                <Text variant="ui.caption" color={tokens.profileHint}>
                  {label}
                </Text>
              </View>
            ))}
          </View>
        )}
        {!!presentation?.played?.length && (
          <Section title="Games played">
            <View style={styles.gameGrid}>
              {presentation.played.map((game) => (
                <Pressable key={game.title} accessibilityRole="link" onPress={game.open} style={styles.gameCard}>
                  <Image source={game.art} contentFit="cover" style={styles.gameArt} />
                  <View style={styles.gameCopy}>
                    <Text variant="ui.title" numberOfLines={1}>
                      {game.title}
                    </Text>
                    {!!game.detail && (
                      <Text variant="ui.caption" color={tokens.profileHint}>
                        {game.detail}
                      </Text>
                    )}
                    {game.progress && <AchievementProgress {...game.progress} />}
                  </View>
                </Pressable>
              ))}
            </View>
          </Section>
        )}
        {!!presentation?.rarity?.length && (
          <Section title="Rarest achievements">
            <Text variant="ui.caption" color={tokens.profileHint}>
              Players who unlocked each achievement
            </Text>
            {presentation.rarity.map(({ name, title, artwork, rate }) => (
              <View key={name} style={styles.item}>
                <Image source={artwork} style={styles.thumb} contentFit="cover" />
                <View style={styles.grow}>
                  <Text variant="ui.title">{name}</Text>
                  <Text variant="ui.caption" color={tokens.profileHint}>
                    {title}
                  </Text>
                </View>
                <Text variant="ui.pill" color={tokens.profileProgress}>
                  {rate}
                </Text>
              </View>
            ))}
          </Section>
        )}
        {!!presentation?.badges?.length && (
          <Section title="Badges">
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.badges}>
              {presentation.badges.map(({ title, state, artwork }) => (
                <View key={title} style={styles.badgeItem}>
                  <Image source={artwork} style={styles.badge} contentFit="contain" />
                  <Text variant="ui.caption" style={styles.center}>
                    {title}
                  </Text>
                  <Text variant="ui.caption" color={tokens.profileHint} style={styles.center}>
                    {state}
                  </Text>
                </View>
              ))}
            </ScrollView>
          </Section>
        )}
        {!!presentation?.recent?.length && (
          <Section title="Recent Activity">
            {presentation.recent.map((game) => (
              <Pressable key={game.title} accessibilityRole="link" onPress={game.open} style={styles.activity}>
                <View style={styles.item}>
                  <Image source={game.art} style={styles.thumb} contentFit="cover" />
                  <View style={styles.grow}>
                    <Text variant="ui.title">{game.title}</Text>
                    {!!game.detail && (
                      <Text variant="ui.caption" color={tokens.profileHint}>
                        {game.detail}
                      </Text>
                    )}
                  </View>
                </View>
                {game.progress && <AchievementProgress {...game.progress} />}
                {!!game.achievements?.length && (
                  <View style={styles.badges}>
                    {game.achievements.map((art, index) => (
                      <Image key={index} source={art} style={styles.thumb} />
                    ))}
                  </View>
                )}
              </Pressable>
            ))}
          </Section>
        )}
        {children}
      </ScrollView>
    </SafeAreaView>
  )
}

export const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: tone.background },
  content: { paddingHorizontal: spacing[6], paddingBottom: sizes.profileBottom, gap: spacing[6] },
  done: { minHeight: sizes.control, alignSelf: 'flex-end', justifyContent: 'center' },
  identity: { alignItems: 'center', gap: spacing[3] },
  avatar: {
    width: sizes.profileAvatar,
    height: sizes.profileAvatar,
    borderRadius: radius.full,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: tone.accent,
    backgroundImage: [
      {
        type: 'linear-gradient',
        direction: '140deg',
        colorStops: [
          { color: tone.accent, positions: ['3.6706%'] },
          { color: tokens.profileEnd, positions: ['96.329%'] },
        ],
      },
    ],
  },
  center: { textAlign: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing[2] },
  private: { backgroundColor: tokens.profileGuestButton, paddingHorizontal: spacing[3], borderRadius: radius.full },
  verified: { backgroundColor: tokens.profileVerifiedPanel, paddingHorizontal: spacing[3], borderRadius: radius.full },
  stats: {
    flexDirection: 'row',
    borderRadius: radius.mobileLobby.profilePanel,
    padding: spacing[3],
    backgroundColor: tone.panel,
  },
  stat: { flex: 1, alignItems: 'center' },
  section: {
    gap: spacing[3],
    paddingTop: spacing[5],
    borderTopWidth: metrics.borderWidth,
    borderTopColor: tokens.line,
  },
  gameGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[3] },
  gameCard: { width: '48%', borderRadius: radius.button, overflow: 'hidden', backgroundColor: tone.raised },
  gameArt: { width: '100%', aspectRatio: 2 },
  gameCopy: { padding: spacing[3], gap: spacing[1] },
  item: { flexDirection: 'row', alignItems: 'center', gap: spacing[4] },
  grow: { flex: 1 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[3] },
  badgeItem: { alignItems: 'center', width: sizes.profileBadge, gap: spacing[2] },
  badge: { width: sizes.profileBadge, height: sizes.profileBadge, borderRadius: radius.full },
  activity: {
    gap: spacing[3],
    paddingVertical: spacing[4],
    borderBottomWidth: metrics.borderWidth,
    borderBottomColor: tokens.line,
  },
  thumb: { width: sizes.profileThumbnail, height: sizes.profileThumbnail, borderRadius: radius.button },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  track: {
    flex: 1,
    height: sizes.profileProgress,
    borderRadius: radius.full,
    backgroundColor: tokens.profileGuestButton,
  },
  fill: { height: '100%', backgroundColor: tokens.profileProgress, borderRadius: radius.full },
})
