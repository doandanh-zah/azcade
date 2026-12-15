import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query'
import { Image } from 'expo-image'
import { useEffect, useId, useRef, useState } from 'react'
import { Modal, ScrollView, View } from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { Button, IconButton } from '@/components/ui/button'
import { MockBadge } from '@/components/ui/chip'
import { Text } from '@/components/ui/text'
import { AchievementToast, Toast, type ToastKind } from '@/components/ui/toast'
import { getClient } from '../data/client'
import type { AchievementUnlockEvent, Game, RoundSession } from '../data/types'
import { cardMetrics as m, colors, spacing as s } from '@/theme'
import { gameArt } from './catalog'
import { finishMockRound, unlockMockAchievement } from './round-result'

const noticeKey = ['round-notice']
type Notice = { owner: string; kind: ToastKind; title: string; body: string }

export function RoundNotice({ owner }: { owner?: string }) {
  const cache = useQueryClient()
  const insets = useSafeAreaInsets()
  const { data } = useQuery<Notice | null>({ queryKey: noticeKey, queryFn: skipToken, initialData: null })
  useEffect(() => {
    if (!data) return
    const timer = setTimeout(() => {
      if (cache.getQueryData(noticeKey) === data) cache.setQueryData(noticeKey, null)
    }, 5000)
    return () => clearTimeout(timer)
  }, [cache, data])
  return (
    data &&
    (!owner || owner === data.owner) && (
      <View style={{ position: 'absolute', left: s[5], right: s[5], top: insets.top + s[5] + s.touchTargetMin + s[3] }}>
        <Toast {...data} onClose={() => cache.setQueryData(noticeKey, null)} />
      </View>
    )
  )
}

export function useRound(game: Game) {
  const client = getClient()
  const cache = useQueryClient()
  const busy = useRef(false)
  const [session, setSession] = useState<RoundSession>()
  const [checking, setChecking] = useState(false)
  const [unlock, setUnlock] = useState<AchievementUnlockEvent>()
  useEffect(() => {
    if (!unlock || session) return
    const timer = setTimeout(() => setUnlock(undefined), 4000)
    return () => clearTimeout(timer)
  }, [session, unlock])
  const art = gameArt(game)
  const owner = useId()
  const activeKey = ['round-owner']
  useEffect(() => {
    cache.setQueryData(['round-owner'], owner)
    cache.setQueryData(noticeKey, null)
  }, [cache, owner])
  const notify = (notice: Omit<Notice, 'owner'> | null) => {
    if (cache.getQueryData(activeKey) === owner) cache.setQueryData(noticeKey, notice && { ...notice, owner })
  }
  const dismiss = () => {
    setSession(undefined)
    setUnlock(undefined)
  }
  const error = () =>
    notify({ kind: 'error', title: 'Could not check your round', body: 'Check your connection and try again.' })

  async function play() {
    if (busy.current) return
    busy.current = true
    setChecking(true)
    dismiss()
    notify(null)
    try {
      setSession(await client.startRound(game.id))
    } catch {
      error()
    } finally {
      busy.current = false
      setChecking(false)
    }
  }

  async function finish() {
    if (!session || busy.current) return
    busy.current = true
    setChecking(true)
    try {
      const result = await finishMockRound(client, session, () => {
        setSession(undefined)
        notify({ kind: 'paintEarned', title: 'Paint pending', body: game.name })
      })
      if (result.status === 'rejected') {
        notify({ kind: 'error', title: 'Round not verified', body: 'No paint added. Play a full round to earn paint.' })
        return
      }
      cache.setQueryData<string[]>(['played-games'], (previous) =>
        previous ? [...new Set([game.id, ...previous])] : undefined,
      )
      const event = await unlockMockAchievement(client, game.id, result).catch(() => undefined)
      setUnlock(event)
      if (result.status === 'confirmed') {
        const balance = (event?.grant ?? result.grant).paint.balance
        notify({
          kind: 'paintEarned',
          title: `+${result.grant.awarded} paint`,
          body: `From ${game.name}. Balance ${balance}.`,
        })
      } else notify({ kind: 'paintEarned', title: 'Daily cap reached', body: 'No paint added. You can still play.' })
      void cache.invalidateQueries({ queryKey: ['player'] })
      void cache.invalidateQueries({ queryKey: ['achievements', game.id] })
      if (event) await new Promise((resolve) => setTimeout(resolve, 2000))
    } catch {
      error()
    } finally {
      setSession(undefined)
      busy.current = false
      setChecking(false)
    }
  }

  const capped = unlock?.grant.awarded === 0
  const achievement = unlock && (
    <AchievementToast
      variant={session ? 'sdkOverlay' : 'inApp'}
      icon={<Image source={art.icon} style={{ flex: 1, backgroundColor: art.colors.base }} />}
      name={unlock.achievement.title ?? '[TBD]'}
      capMessage="Daily paint cap reached. No paint today."
      reward={capped ? 'Cap reached' : `+${unlock.grant.awarded} paint`}
      capReached={capped}
    />
  )
  const overlay = (
    <Modal visible={!!session} onRequestClose={dismiss}>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.base.bg, padding: s[5] }}>
        {achievement ?? (
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <IconButton icon="close" accessibilityLabel="Close" onPress={dismiss} />
            <Text variant="ui.bodyStrong" numberOfLines={1} style={{ flex: 1 }}>
              {game.name}
            </Text>
            <MockBadge />
          </View>
        )}
        <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: s[5] }}>
          <Image source={art.icon} style={{ width: m.liveArt, height: m.liveArt, backgroundColor: art.colors.base }} />
          <Text variant="ui.sectionTitle">Mock round</Text>
          <Text variant="ui.body" color={colors.text.muted} style={{ textAlign: 'center' }}>
            Gate 1 runs a mock round in place of the real game (decision 0004). The SDK reports the result when the
            round ends.
          </Text>
        </ScrollView>
        <Button
          fullWidth
          label={checking ? 'Checking your round' : 'Finish round'}
          loading={checking}
          onPress={() => void finish()}
        />
      </SafeAreaView>
    </Modal>
  )
  return { play, checking, overlay, achievement, owner }
}
