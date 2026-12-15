import { Canvas, Group, Path } from '@shopify/react-native-skia'
import { useEffect } from 'react'
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import { iconPaths, type IconName, type IconPath } from '@/components/ui/icon-paths'
import { metrics } from '@/theme'

export type { IconName }

type IconProps = {
  name: IconName
  color: string
  /** Rendered size in dp. Strokes keep their Figma width at every size, as in Figma instances. */
  size?: number
  /** Rotates forever (the loading spinner). */
  spin?: boolean
}

const GRID = metrics.icon.xl

export function Icon({ name, color, size = GRID, spin = false }: IconProps) {
  const icon: IconPath = iconPaths[name]
  const scale = size / GRID
  const glyph = (
    <Canvas style={{ width: size, height: size }} pointerEvents="none">
      <Group transform={[{ scale }]}>
        <Path
          path={icon.d}
          color={color}
          style={icon.stroke ? 'stroke' : 'fill'}
          strokeWidth={icon.stroke ? icon.stroke / scale : undefined}
          strokeCap={icon.cap ?? 'butt'}
          strokeJoin={icon.join ?? 'miter'}
        />
      </Group>
    </Canvas>
  )
  return spin ? <Spin size={size}>{glyph}</Spin> : glyph
}

function Spin({ children, size }: { children: React.ReactNode; size: number }) {
  const turn = useSharedValue(0)
  useEffect(() => {
    turn.value = withRepeat(withTiming(360, { duration: metrics.spinDurationMs, easing: Easing.linear }), -1)
    return () => cancelAnimation(turn)
  }, [turn])
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value}deg` }] }))
  return <Animated.View style={[{ width: size, height: size }, style]}>{children}</Animated.View>
}
