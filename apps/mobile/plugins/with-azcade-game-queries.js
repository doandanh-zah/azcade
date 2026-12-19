const { withAndroidManifest } = require('expo/config-plugins')

const AZCADE_GAME_INTENT_ACTION = 'com.azcade.GAME'
const FORBIDDEN_PERMISSION = 'android.permission.QUERY_ALL_PACKAGES'

function hasAzcadeGameQuery(queriesList) {
  for (const queries of queriesList) {
    const intents = Array.isArray(queries?.intent) ? queries.intent : []
    for (const intent of intents) {
      const actions = Array.isArray(intent?.action) ? intent.action : []
      if (actions.some((action) => action?.$?.['android:name'] === AZCADE_GAME_INTENT_ACTION)) {
        return true
      }
    }
  }
  return false
}

function applyAzcadeGameQueries(androidManifest) {
  const manifest = androidManifest.manifest ?? (androidManifest.manifest = {})

  if (Array.isArray(manifest['uses-permission'])) {
    manifest['uses-permission'] = manifest['uses-permission'].filter(
      (permission) => permission?.$?.['android:name'] !== FORBIDDEN_PERMISSION,
    )
  }

  if (!Array.isArray(manifest.queries)) {
    manifest.queries = []
  }

  if (!hasAzcadeGameQuery(manifest.queries)) {
    const target = manifest.queries[0] ?? (manifest.queries[0] = {})
    if (!Array.isArray(target.intent)) {
      target.intent = []
    }
    target.intent.push({
      action: [{ $: { 'android:name': AZCADE_GAME_INTENT_ACTION } }],
    })
  }

  return androidManifest
}

function withAzcadeGameQueries(config) {
  return withAndroidManifest(config, (modConfig) => {
    modConfig.modResults = applyAzcadeGameQueries(modConfig.modResults)
    return modConfig
  })
}

withAzcadeGameQueries.AZCADE_GAME_INTENT_ACTION = AZCADE_GAME_INTENT_ACTION
withAzcadeGameQueries.FORBIDDEN_PERMISSION = FORBIDDEN_PERMISSION
withAzcadeGameQueries.applyAzcadeGameQueries = applyAzcadeGameQueries

module.exports = withAzcadeGameQueries
