import { Text as NativeText, type TextProps as NativeTextProps } from 'react-native'
import { colors, type TextVariant, typography } from '@/theme'

export type TextProps = NativeTextProps & {
  /** A text style token without `type.`, e.g. `ui.title`. */
  variant: TextVariant
  color?: string
}

export function Text({ variant, color = colors.text.primary, style, ...rest }: TextProps) {
  return <NativeText {...rest} style={[typography[variant], { color }, style]} />
}
