const { getDefaultConfig } = require('expo/metro-config')
const path = require('path')

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname)

// Cache transforms per project; the machine-wide Metro cache can serve stale transforms from other projects.
config.cacheStores = ({ FileStore }) => [
  new FileStore({ root: path.join(__dirname, 'node_modules', '.cache', 'metro') }),
]

// The theme reads docs/design/tokens.json, the single source of design tokens, from outside the app.
config.watchFolders = [...(config.watchFolders ?? []), path.resolve(__dirname, '../../docs/design')]

module.exports = config
