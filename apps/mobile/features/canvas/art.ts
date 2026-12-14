// 03 Screens > 0 Map layers, 2035:40822, 2035:40971, 2035:40855, 2065:64694.
// Natural image dimensions are source coordinates, independent of screen density.
export const worldArt = {
  width: 1200,
  height: 931,
  base: require('../../assets/canvas/world.png'),
  heat: require('../../assets/canvas/heat.png'),
}
export const cityArt = {
  width: 412,
  height: 917,
  base: require('../../assets/canvas/city.png'),
  detail: require('../../assets/canvas/pixel.png'),
}

// Frame 7o mock avatars follow the wallet, even if ranking changes.
const avatars = [
  require('../../assets/canvas/avatar1.png'),
  require('../../assets/canvas/avatar2.png'),
  require('../../assets/canvas/avatar3.png'),
  require('../../assets/canvas/avatar4.png'),
]
export function avatar(wallet: string) {
  const id = Number(wallet.split('-').at(-1))
  return avatars[id > 0 ? 1 + ((id - 1) % 3) : 0]
}
