/* global __dirname */
const fs = require('node:fs')
const path = require('node:path')
const { withAndroidManifest, withDangerousMod, withMainApplication } = require('expo/config-plugins')

const REQUEST_INSTALL_PACKAGES_PERMISSION = 'android.permission.REQUEST_INSTALL_PACKAGES'
const FORBIDDEN_PERMISSION = 'android.permission.QUERY_ALL_PACKAGES'
const AZCADE_GAME_INTENT_ACTION = 'com.azcade.GAME'
const FILE_PROVIDER_NAME = 'androidx.core.content.FileProvider'
const FILE_PROVIDER_AUTHORITY = '${applicationId}.azcade.fileprovider'
const FILE_PROVIDER_META_NAME = 'android.support.FILE_PROVIDER_PATHS'
const FILE_PROVIDER_META_RESOURCE = '@xml/azcade_file_paths'
const INSTALL_RESULT_RECEIVER_NAME = 'com.azcade.lobby.installer.AzcadeInstallResultReceiver'
const INSTALLER_PACKAGE_IMPORT = 'import com.azcade.lobby.installer.AzcadePackageInstallerPackage'
const INSTALLER_PACKAGE_REGISTRATION = 'add(AzcadePackageInstallerPackage())'

const TEMPLATE_DIR = path.join(__dirname, 'android')
const NATIVE_FILES = [
  {
    source: 'azcade_file_paths.xml',
    target: path.join('app', 'src', 'main', 'res', 'xml', 'azcade_file_paths.xml'),
  },
  {
    source: 'AzcadePackageInstallerPackage.kt',
    target: path.join(
      'app',
      'src',
      'main',
      'java',
      'com',
      'azcade',
      'lobby',
      'installer',
      'AzcadePackageInstallerPackage.kt',
    ),
  },
  {
    source: 'AzcadeInstallResultReceiver.kt',
    target: path.join(
      'app',
      'src',
      'main',
      'java',
      'com',
      'azcade',
      'lobby',
      'installer',
      'AzcadeInstallResultReceiver.kt',
    ),
  },
  {
    source: 'AzcadePackageInstallerModule.kt',
    target: path.join(
      'app',
      'src',
      'main',
      'java',
      'com',
      'azcade',
      'lobby',
      'installer',
      'AzcadePackageInstallerModule.kt',
    ),
  },
]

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

function applyPackageInstallerManifest(androidManifest) {
  const manifest = androidManifest.manifest ?? (androidManifest.manifest = {})

  if (!Array.isArray(manifest['uses-permission'])) {
    manifest['uses-permission'] = []
  }

  manifest['uses-permission'] = manifest['uses-permission'].filter(
    (permission) => permission?.$?.['android:name'] !== FORBIDDEN_PERMISSION,
  )

  const hasInstallPermission = manifest['uses-permission'].some(
    (permission) => permission?.$?.['android:name'] === REQUEST_INSTALL_PACKAGES_PERMISSION,
  )
  if (!hasInstallPermission) {
    manifest['uses-permission'].push({
      $: { 'android:name': REQUEST_INSTALL_PACKAGES_PERMISSION },
    })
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

  if (!Array.isArray(manifest.application) || manifest.application.length === 0) {
    manifest.application = [{ $: {} }]
  }
  const application = manifest.application[0]

  if (!Array.isArray(application.provider)) {
    application.provider = []
  }
  const hasFileProvider = application.provider.some(
    (provider) => provider?.$?.['android:authorities'] === FILE_PROVIDER_AUTHORITY,
  )
  if (!hasFileProvider) {
    application.provider.push({
      $: {
        'android:name': FILE_PROVIDER_NAME,
        'android:authorities': FILE_PROVIDER_AUTHORITY,
        'android:exported': 'false',
        'android:grantUriPermissions': 'true',
      },
      'meta-data': [
        {
          $: {
            'android:name': FILE_PROVIDER_META_NAME,
            'android:resource': FILE_PROVIDER_META_RESOURCE,
          },
        },
      ],
    })
  }

  if (!Array.isArray(application.receiver)) {
    application.receiver = []
  }
  const hasReceiver = application.receiver.some(
    (receiver) => receiver?.$?.['android:name'] === INSTALL_RESULT_RECEIVER_NAME,
  )
  if (!hasReceiver) {
    application.receiver.push({
      $: {
        'android:name': INSTALL_RESULT_RECEIVER_NAME,
        'android:exported': 'false',
      },
    })
  }

  const receiver = application.receiver.find((entry) => entry?.$?.['android:name'] === INSTALL_RESULT_RECEIVER_NAME)
  if (!Array.isArray(receiver['intent-filter'])) receiver['intent-filter'] = []
  if (
    !receiver['intent-filter'].some((filter) =>
      filter.action?.some((action) => action?.$?.['android:name'] === 'android.intent.action.PACKAGE_REMOVED'),
    )
  ) {
    receiver['intent-filter'].push({
      action: [{ $: { 'android:name': 'android.intent.action.PACKAGE_REMOVED' } }],
      data: [{ $: { 'android:scheme': 'package' } }],
    })
  }
  return androidManifest
}

function registerInstallerInMainApplication(contents) {
  let next = contents

  if (!next.includes(INSTALLER_PACKAGE_IMPORT)) {
    const packageLineMatch = next.match(/^package\s+[^\r\n]+/m)
    if (packageLineMatch) {
      const insertAt = packageLineMatch.index + packageLineMatch[0].length
      next = `${next.slice(0, insertAt)}\n\n${INSTALLER_PACKAGE_IMPORT}${next.slice(insertAt)}`
    } else {
      next = `${INSTALLER_PACKAGE_IMPORT}\n${next}`
    }
  }

  if (!next.includes(INSTALLER_PACKAGE_REGISTRATION)) {
    const applyPattern = /PackageList\(this\)\.packages\.apply\s*\{/
    if (!applyPattern.test(next)) {
      throw new Error('Could not find PackageList(this).packages.apply block in MainApplication.kt')
    }
    next = next.replace(applyPattern, (match) => `${match}\n          ${INSTALLER_PACKAGE_REGISTRATION}`)
  }

  return next
}

function writeNativeInstallerFiles(platformProjectRoot) {
  const written = []
  for (const entry of NATIVE_FILES) {
    const sourcePath = path.join(TEMPLATE_DIR, entry.source)
    const targetPath = path.join(platformProjectRoot, entry.target)
    fs.mkdirSync(path.dirname(targetPath), { recursive: true })
    fs.writeFileSync(targetPath, fs.readFileSync(sourcePath, 'utf8'), 'utf8')
    written.push(targetPath)
  }
  return written
}

function withAzcadePackageInstaller(config) {
  let next = withAndroidManifest(config, (modConfig) => {
    modConfig.modResults = applyPackageInstallerManifest(modConfig.modResults)
    return modConfig
  })

  next = withDangerousMod(next, [
    'android',
    async (modConfig) => {
      writeNativeInstallerFiles(modConfig.modRequest.platformProjectRoot)
      return modConfig
    },
  ])

  next = withMainApplication(next, (modConfig) => {
    modConfig.modResults.contents = registerInstallerInMainApplication(modConfig.modResults.contents)
    return modConfig
  })

  return next
}

withAzcadePackageInstaller.REQUEST_INSTALL_PACKAGES_PERMISSION = REQUEST_INSTALL_PACKAGES_PERMISSION
withAzcadePackageInstaller.FORBIDDEN_PERMISSION = FORBIDDEN_PERMISSION
withAzcadePackageInstaller.AZCADE_GAME_INTENT_ACTION = AZCADE_GAME_INTENT_ACTION
withAzcadePackageInstaller.FILE_PROVIDER_NAME = FILE_PROVIDER_NAME
withAzcadePackageInstaller.FILE_PROVIDER_AUTHORITY = FILE_PROVIDER_AUTHORITY
withAzcadePackageInstaller.INSTALL_RESULT_RECEIVER_NAME = INSTALL_RESULT_RECEIVER_NAME
withAzcadePackageInstaller.INSTALLER_PACKAGE_IMPORT = INSTALLER_PACKAGE_IMPORT
withAzcadePackageInstaller.INSTALLER_PACKAGE_REGISTRATION = INSTALLER_PACKAGE_REGISTRATION
withAzcadePackageInstaller.NATIVE_FILES = NATIVE_FILES
withAzcadePackageInstaller.applyPackageInstallerManifest = applyPackageInstallerManifest
withAzcadePackageInstaller.registerInstallerInMainApplication = registerInstallerInMainApplication
withAzcadePackageInstaller.writeNativeInstallerFiles = writeNativeInstallerFiles

module.exports = withAzcadePackageInstaller
