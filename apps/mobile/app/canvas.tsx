import { useQuery } from '@tanstack/react-query'
import { router, useSitemap } from 'expo-router'
import { useEffect, useState } from 'react'
import { Image, Pressable, ScrollView, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Button, IconButton } from '@/components/ui/button'
import { LargeTitleHeader } from '@/components/ui/chrome'
import { Icon } from '@/components/ui/icon'
import { PaintChip } from '@/components/ui/paint-chip'
import { Text } from '@/components/ui/text'
import { avatar } from '@/features/canvas/art'
import { MapView } from '@/features/canvas/map'
import { shortWallet, sortRanks } from '@/features/canvas/model'
import { getClient } from '@/features/data/client'
import { TBD, type PlayerRank } from '@/features/data/types'
import { colors, metrics, radius, spacing } from '@/theme'

export default function CanvasScreen() {
  const [ranks, setRanks] = useState(false)
  const profile = useSitemap()?.children.some((route) => route.href === '/profile')
  const player = useQuery({ queryKey: ['player'], queryFn: getClient().getPlayer, retry: false })
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <View style={{ backgroundColor: colors.material.header, paddingBottom: spacing[3] }}>
        <LargeTitleHeader
          title="Canvas"
          trailing={
            <>
              <PaintChip balance={player.data?.paint.balance.toString() ?? TBD} />
              <IconButton
                icon="me"
                accessibilityLabel="Profile"
                disabled={!profile}
                onPress={() => router.push('/profile')}
              />
            </>
          }
        />
        <View
          accessibilityRole="tablist"
          style={{
            flexDirection: 'row',
            marginHorizontal: spacing[5],
            backgroundColor: colors.control.segmentTrack,
            borderRadius: radius.full,
          }}
        >
          {['Canvas', 'Ranks'].map((label, i) => {
            const selected = ranks === (i === 1)
            return (
              <Pressable
                key={label}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => setRanks(i === 1)}
                style={{
                  flex: 1,
                  minHeight: spacing.touchTargetMin,
                  borderRadius: radius.full,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: selected ? colors.control.segmentSelected : undefined,
                }}
              >
                <Text variant="ui.bodyStrong">{label}</Text>
              </Pressable>
            )
          })}
        </View>
      </View>
      {ranks ? <Ranks onOpen={() => setRanks(false)} /> : <MapView />}
    </SafeAreaView>
  )
}

function Countdown() {
  const season = useQuery({ queryKey: ['season'], queryFn: getClient().getCurrentSeason, retry: false })
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000)
    return () => clearInterval(timer)
  }, [])
  const minutes = season.data ? Math.max(0, Math.floor((Date.parse(season.data.endsAt) - now) / 60000)) : null
  return (
    <View style={{ alignItems: 'center' }}>
      <Text variant="ui.caption">Season ends in</Text>
      <Text variant="ui.title">
        {minutes === null ? (
          TBD
        ) : (
          <>
            <Text variant="mono.numberLg">{Math.floor(minutes / 1440)}</Text>D{' '}
            <Text variant="mono.numberLg">{Math.floor(minutes / 60) % 24}</Text>H{' '}
            <Text variant="mono.numberLg">{minutes % 60}</Text>M
          </>
        )}
      </Text>
    </View>
  )
}

function Ranks({ onOpen }: { onOpen: () => void }) {
  const ranks = useQuery({ queryKey: ['ranks'], queryFn: getClient().getPlayerRanks, select: sortRanks, retry: false })
  const rows = ranks.data ?? []
  const loading = ranks.isPending
  const error = ranks.isError
  const name = (row: PlayerRank) => (row.isYou ? 'You' : shortWallet(row.wallet))
  return (
    <ScrollView
      contentContainerStyle={{ padding: spacing[5], paddingBottom: spacing[11] + spacing[9], gap: spacing[6] }}
    >
      <Countdown />
      {!loading && (error || !rows.length) ? (
        <View
          style={{
            gap: spacing[4],
            padding: spacing[7],
            alignItems: 'center',
            backgroundColor: colors.surface.default,
            borderRadius: radius.card,
          }}
        >
          <Icon name={error ? 'alert' : 'canvas'} color={error ? colors.status.error : colors.text.muted} />
          <Text variant="ui.title">{error ? 'Could not load' : 'No pixels yet'}</Text>
          <Text variant="ui.body">
            {error ? 'Check your connection and try again.' : 'Nobody has sprayed this season.'}
          </Text>
          <Button
            fullWidth
            label={error ? 'Retry' : 'Open the canvas'}
            onPress={error ? () => void ranks.refetch() : onOpen}
          />
        </View>
      ) : (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: spacing[3] }}>
            {[1, 0, 2].map((i) => {
              const row = rows[i]
              if (!row && !loading) return null
              return (
                <View key={i} style={{ flex: 1, gap: spacing[2], alignItems: 'center' }}>
                  <View
                    style={{
                      width: metrics.settingsRowHeight,
                      height: metrics.settingsRowHeight,
                      borderRadius: radius.full,
                      backgroundColor: colors.surface.raised,
                    }}
                  >
                    {row && <Image source={avatar(row.wallet)} style={{ width: '100%', height: '100%' }} />}
                  </View>
                  {row && (
                    <>
                      <Text variant="mono.value" numberOfLines={1}>
                        {name(row)}
                      </Text>
                      <Text variant="ui.caption">
                        <Text variant="mono.numberMd">{row.pixelsSprayed.toLocaleString('en-US')}</Text> pixels
                      </Text>
                    </>
                  )}
                  <View
                    style={{
                      width: '100%',
                      alignItems: 'center',
                      justifyContent: 'center',
                      height: spacing[11] + [spacing[10], spacing[8], spacing[5]][i],
                      borderRadius: radius.card,
                      backgroundColor: row?.isYou ? colors.control.segmentSelected : colors.surface.default,
                    }}
                  >
                    {row && <Text variant="mono.numberLg">{row.rank}</Text>}
                  </View>
                </View>
              )
            })}
          </View>
          <Text variant="ui.sectionTitle">All players</Text>
          <View style={{ gap: spacing[1] }} accessibilityState={{ busy: loading }}>
            {loading
              ? [0, 1, 2, 3].map((i) => (
                  <View
                    key={i}
                    style={{ height: spacing[11], backgroundColor: colors.surface.default, borderRadius: radius.card }}
                  />
                ))
              : rows.slice(3).map((row) => (
                  <View
                    key={row.wallet}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: spacing[4],
                      padding: spacing[4],
                      backgroundColor: row.isYou ? colors.control.segmentSelected : colors.surface.default,
                      borderRadius: radius.card,
                    }}
                  >
                    <Text variant="mono.numberLg">{row.rank}</Text>
                    <Image source={avatar(row.wallet)} style={{ width: spacing[8], height: spacing[8] }} />
                    <Text variant="mono.value" style={{ flex: 1 }}>
                      {shortWallet(row.wallet)}
                    </Text>
                    {row.isYou && <Text variant="ui.caption">You</Text>}
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text variant="mono.numberMd">{row.pixelsSprayed}</Text>
                      <Text variant="ui.caption">pixels</Text>
                    </View>
                  </View>
                ))}
          </View>
        </>
      )}
    </ScrollView>
  )
}
