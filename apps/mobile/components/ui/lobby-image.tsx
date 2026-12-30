import { Image as ExpoImage, type ImageProps } from 'expo-image'
export type { ImageSource } from 'expo-image'

// Metro resolves bundled PNG and SVG imports to numeric resource IDs. Android can
// reassign those IDs on update, so disk cache entries may belong to another asset.
export function Image({ source, cachePolicy, ...props }: ImageProps) {
  return <ExpoImage {...props} source={source} cachePolicy={typeof source === 'number' ? 'memory' : cachePolicy} />
}
