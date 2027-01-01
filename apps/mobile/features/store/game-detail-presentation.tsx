import { Image } from '@/components/ui/lobby-image'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { Text } from '@/components/ui/text'
import { colors, metrics, radius, spacing } from '@/theme'
import type { ImageRef } from '@/features/data/types'
import type { GameMediaItem } from './game-detail-media'
import type { DetailAction, RelatedGamePresentation } from './game-detail-actions'
import { imageSource } from './catalog'

export interface GameReview {
  id: string
  title: string
  author: string
  date: string
  stars: 1 | 2 | 3 | 4 | 5
  played: string
  body: string
  response?: string
}
/** Optional verified presentation data, separate from the catalog wire contract. */
export interface GamePresentation {
  layout: 'landscape' | 'portrait'
  format?: 'Android game' | 'Play instantly in AZCADE'
  action?: DetailAction
  footerCaption?: string
  media?: GameMediaItem[]
  onShare?: () => void
  tagline?: string
  about?: string
  tags?: string[]
  notice?: { kind: 'update' | 'removed'; title: string; body: string; onUpdate?: () => void }
  progress?: { played: string; completed: number; total: number; onPress?: () => void }
  release?: { summary: string; onHistory?: () => void }
  ratings?: {
    average: string
    count: number
    distribution: [number, number, number, number, number]
    reviews: GameReview[]
    canRate: boolean
    onAll?: () => void
    onWrite?: () => void
  }
  awards?: ({ id: string; title: string; description: string } & (
    { kind: 'azcade-pick'; image?: never } | { kind?: undefined; image: ImageRef }
  ))[]
  information?: { label: string; value: string }[]
  related?: RelatedGamePresentation[]
  onRelated?: () => void
  copyright?: string
  onSupport?: () => void
}
const tone = colors.mobileLean

export function DetailLink({ children, onPress }: { children: string; onPress?: () => void }) {
  return (
    <Pressable accessibilityRole="button" disabled={!onPress} onPress={onPress}>
      <Text variant="ui.caption" color={tone.primary}>
        {children}
      </Text>
    </Pressable>
  )
}
export function DetailSection({
  title,
  action,
  children,
}: {
  title: string
  action?: { label: string; onPress?: () => void }
  children: React.ReactNode
}) {
  return (
    <View style={styles.section}>
      <View style={styles.row}>
        <Text variant="mobileLobby.heading" color={tone.text}>
          {title}
        </Text>
        {action && <DetailLink onPress={action.onPress}>{action.label}</DetailLink>}
      </View>
      {children}
    </View>
  )
}
export function ReviewCard({ review }: { review: GameReview }) {
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text variant="ui.bodyStrong" color={tone.text}>
          {review.title}
        </Text>
        <Text variant="ui.caption" color={tone.muted}>
          {review.date}
        </Text>
      </View>
      <View style={styles.row}>
        <Text variant="ui.caption" color={tone.text}>
          {'★'.repeat(review.stars)}
          {'☆'.repeat(5 - review.stars)}
        </Text>
        <Text variant="ui.caption" color={tone.muted}>
          {review.author} · {review.played} played
        </Text>
      </View>
      <Text variant="mobileLobby.gameBody" color={tone.text}>
        {review.body}
      </Text>
      {review.response && (
        <View style={styles.response}>
          <Text variant="ui.bodyStrong" color={tone.text}>
            Developer Response
          </Text>
          <Text variant="ui.caption" color={tone.muted}>
            {review.response}
          </Text>
        </View>
      )}
    </View>
  )
}
/** Figma 3305:1413. Directly under the tagline, above the install check and the removed notice. */
export function GameTags({ tags }: { tags?: string[] }) {
  if (!tags?.length) return null
  return (
    <View style={styles.tags}>
      {tags.map((tag) => (
        <View key={tag} style={[styles.tag, styles.gameTag]}>
          <Text variant="ui.caption" color={tone.text}>
            {tag}
          </Text>
        </View>
      ))}
    </View>
  )
}
export function GameExtras({ data, installed }: { data: GamePresentation; installed: boolean }) {
  const progress = data.progress
  return (
    <>
      {data.notice && (
        <View style={[styles.card, data.notice.kind === 'removed' && styles.removed]}>
          {data.notice.kind === 'removed' && (
            <View style={styles.noticeSlot}>
              <Image
                source={require('../../assets/library/removed.svg')}
                tintColor={tone.muted}
                contentFit="contain"
                style={styles.noticeIcon}
              />
            </View>
          )}
          <View style={data.notice.kind === 'removed' ? styles.removedCopy : styles.noticeCopy}>
            <Text variant="ui.bodyStrong" color={tone.text}>
              {data.notice.title}
            </Text>
            <Text variant="ui.caption" color={tone.text}>
              {data.notice.body}
            </Text>
          </View>
          {data.notice.kind === 'update' && <DetailLink onPress={data.notice.onUpdate}>Update</DetailLink>}
        </View>
      )}
      {progress && progress.total > 0 && (
        <Pressable
          accessibilityRole="button"
          disabled={!progress.onPress}
          onPress={progress.onPress}
          style={styles.card}
        >
          <Text variant="ui.bodyStrong" color={tone.text}>
            Your progress
          </Text>
          <View style={styles.row}>
            <Text variant="ui.caption" color={tone.muted}>
              {progress.played} played
            </Text>
            <View style={styles.track}>
              <View
                style={[
                  styles.fill,
                  { width: `${Math.max(0, Math.min(1, progress.completed / progress.total)) * 100}%` },
                ]}
              />
            </View>
            <Text variant="ui.caption" color={tone.muted}>
              {progress.completed} of {progress.total}
            </Text>
          </View>
        </Pressable>
      )}
      {data.about && (
        <View style={styles.section}>
          <Text variant="mobileLobby.gameBody" color={tone.text}>
            {data.about}
          </Text>
        </View>
      )}
      {data.release && (
        <DetailSection
          title="What's New"
          action={data.release.onHistory ? { label: 'Version History', onPress: data.release.onHistory } : undefined}
        >
          <Text variant="mobileLobby.gameBody" color={tone.text}>
            {data.release.summary}
          </Text>
        </DetailSection>
      )}
      {data.ratings && (
        <DetailSection title="Ratings & Reviews" action={{ label: 'See All', onPress: data.ratings.onAll }}>
          <View style={styles.row}>
            <View>
              <Text variant="mobileLobby.title" color={tone.text}>
                {data.ratings.average}
              </Text>
              <Text variant="ui.caption" color={tone.muted}>
                out of 5
              </Text>
            </View>
            <View style={styles.grow}>
              {data.ratings.distribution.map((percent, index) => (
                <View key={index} style={styles.track}>
                  <View style={[styles.ratingFill, { width: `${Math.max(0, Math.min(100, percent))}%` }]} />
                </View>
              ))}
              <Text variant="ui.caption" color={tone.muted}>
                {data.ratings.count} Ratings
              </Text>
            </View>
          </View>
          {!data.ratings.canRate && (
            <View style={styles.card}>
              <Text variant="ui.caption" color={tone.muted}>
                {installed || data.format === 'Play instantly in AZCADE'
                  ? 'Play this game to rate it.'
                  : 'Install this game to rate it.'}
              </Text>
            </View>
          )}
          <ScrollView horizontal contentContainerStyle={styles.reviewRail}>
            {data.ratings.reviews.map((review) => (
              <View key={review.id} style={styles.review}>
                <ReviewCard review={review} />
              </View>
            ))}
          </ScrollView>
          {data.ratings.canRate && (
            <>
              <View style={styles.row}>
                <Text variant="ui.caption" color={tone.muted}>
                  Tap to Rate:
                </Text>
                <DetailLink onPress={data.ratings.onWrite}>☆ ☆ ☆ ☆ ☆</DetailLink>
              </View>
              <DetailLink onPress={data.ratings.onWrite}>Write a Review</DetailLink>
            </>
          )}
        </DetailSection>
      )}
      {data.onSupport && <DetailLink onPress={data.onSupport}>Game Support</DetailLink>}
      {!!data.awards?.length && (
        <DetailSection title="Awards & Badges">
          {data.awards.map((award) => (
            <View key={award.id} style={styles.row}>
              <Image
                source={
                  award.kind === 'azcade-pick'
                    ? require('../../assets/game/azcade-pick-medal.svg')
                    : imageSource(award.image)
                }
                style={award.kind === 'azcade-pick' ? styles.medal : styles.badge}
              />
              <View style={styles.grow}>
                <Text variant="ui.bodyStrong" color={tone.text}>
                  {award.title}
                </Text>
                <Text variant="ui.caption" color={tone.muted}>
                  {award.description}
                </Text>
              </View>
            </View>
          ))}
        </DetailSection>
      )}
    </>
  )
}
/** Full reviews state shown only when a verified provider supplies the collection. */
export function GameReviews({
  name,
  icon,
  ratings,
  sort,
  onSort,
}: {
  name: string
  icon: ImageRef
  ratings: NonNullable<GamePresentation['ratings']>
  sort: string
  onSort: (sort: string) => void
}) {
  return (
    <View style={styles.section}>
      <View style={styles.row}>
        <Image source={imageSource(icon)} style={styles.badge} />
        <View style={styles.grow}>
          <Text variant="ui.bodyStrong" color={tone.text}>
            {name}
          </Text>
          <Text variant="ui.caption" color={tone.muted}>
            {ratings.average} · {ratings.count} Ratings
          </Text>
        </View>
        <DetailLink onPress={ratings.onWrite}>Write</DetailLink>
      </View>
      <ScrollView horizontal contentContainerStyle={styles.tags}>
        {['Most Helpful', 'Most Recent', 'Most Favorable', 'Most Critical'].map((option) => (
          <Pressable
            key={option}
            accessibilityRole="button"
            accessibilityState={{ selected: sort === option }}
            onPress={() => onSort(option)}
            style={styles.tag}
          >
            <Text variant="ui.caption" color={tone.text}>
              {option}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
      {ratings.reviews.map((review) => (
        <ReviewCard key={review.id} review={review} />
      ))}
    </View>
  )
}
const styles = StyleSheet.create({
  section: {
    gap: spacing[4],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.mobileLobby.line,
    paddingTop: spacing[6],
  },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[4] },
  grow: { flex: 1, gap: spacing[2] },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[3] },
  tag: {
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[2],
    borderRadius: radius.full,
    backgroundColor: tone.raised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.mobileLobby.line,
  },
  gameTag: { minHeight: spacing.mobileLobby.formatHeight, justifyContent: 'center' },
  card: { padding: spacing[5], borderRadius: radius.button, backgroundColor: tone.raised, gap: spacing[3] },
  removed: { flexDirection: 'row', alignItems: 'flex-start' },
  // Figma 3350:2383: the glyph fills 82.5% of its 18 dp slot.
  noticeSlot: { width: metrics.icon.chip, height: metrics.icon.chip, alignItems: 'center', justifyContent: 'center' },
  noticeIcon: { width: '82.5%', height: '82.5%' },
  noticeCopy: { gap: spacing[3] },
  removedCopy: { flex: 1, gap: spacing[1] },
  response: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.mobileLobby.line,
    paddingTop: spacing[4],
    gap: spacing[2],
  },
  track: { height: spacing[2], backgroundColor: tone.panel, flex: 1, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: tone.accent },
  ratingFill: { height: '100%', backgroundColor: tone.muted },
  reviewRail: { gap: spacing[4] },
  review: { width: spacing.mobileLobby.gameMediaWidth },
  medal: { width: spacing.mobileLobby.gameMedal, height: spacing.mobileLobby.gameMedal },
  badge: { height: spacing[10], width: spacing[10] },
})
