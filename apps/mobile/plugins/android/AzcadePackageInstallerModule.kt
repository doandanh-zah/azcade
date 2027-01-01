package com.azcade.lobby.installer

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.IntentSender
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Base64
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.security.MessageDigest
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

class AzcadePackageInstallerModule(
    reactContext: ReactApplicationContext,
) : ReactContextBaseJavaModule(reactContext) {
    init { activeContext = reactContext }

    private val executor = Executors.newSingleThreadExecutor()

    override fun getName(): String = NAME

    override fun invalidate() {
        if (activeContext === reactApplicationContext) activeContext = null
        super.invalidate()
        executor.shutdown()
    }

    @ReactMethod
    fun canRequestPackageInstalls(promise: Promise) {
        try {
            val allowed =
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    reactApplicationContext.packageManager.canRequestPackageInstalls()
                } else {
                    true
                }
            promise.resolve(allowed)
        } catch (error: Exception) {
            promise.reject("PERMISSION_CHECK_FAILED", error.message ?: "Could not check install permission.", error)
        }
    }

    @ReactMethod
    fun openInstallPermissionSettings(promise: Promise) {
        try {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
                promise.resolve(true)
                return
            }
            val intent =
                Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:${reactApplicationContext.packageName}"),
                ).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
            reactApplicationContext.startActivity(intent)
            promise.resolve(true)
        } catch (error: Exception) {
            promise.reject("SETTINGS_OPEN_FAILED", error.message ?: "Could not open Android install settings.", error)
        }
    }

    @ReactMethod
    fun installApkFromUrl(payload: ReadableMap, promise: Promise) {
        val gameId = payload.getString("gameId")?.trim().orEmpty()
        val downloadUrl = payload.getString("downloadUrl")?.trim().orEmpty()
        val expectedSha256 = payload.getString("sha256")?.trim()?.lowercase(Locale.US).orEmpty()
        val expectedByteLength = if (payload.hasKey("byteLength")) payload.getDouble("byteLength").toLong() else -1L
        val packageName =
            if (payload.hasKey("packageName") && !payload.isNull("packageName")) {
                payload.getString("packageName")?.trim()?.takeIf { it.isNotEmpty() }
            } else {
                null
            }
        val installId = if (payload.hasKey("installId")) payload.getString("installId") else null

        if (gameId.isEmpty()) {
            promise.reject("INVALID_DOWNLOAD", "Game identifier is required.")
            return
        }
        if (!isValidDownloadUrl(downloadUrl)) {
            promise.reject("INVALID_DOWNLOAD", "Download URL must use HTTPS or localhost.")
            return
        }
        if (!SHA256_REGEX.matches(expectedSha256)) {
            promise.reject("INVALID_DOWNLOAD", "Expected SHA-256 digest is invalid.")
            return
        }
        if (expectedByteLength <= 0L || expectedByteLength > MAX_APK_BYTE_LENGTH) {
            promise.reject("INVALID_DOWNLOAD", "Expected APK size is out of bounds.")
            return
        }

        executor.execute {
            val cacheDir = File(reactApplicationContext.cacheDir, APK_CACHE_SUBDIR)
            if (!cacheDir.exists() && !cacheDir.mkdirs()) {
                promise.reject("INSTALL_FAILED", "Could not create APK cache directory.")
                return@execute
            }

            val safeName = sanitizeFileName(gameId)
            val tempFile = File(cacheDir, "$safeName-${System.currentTimeMillis()}.apk")

            try {
                downloadAndVerifyApk(
                    downloadUrl = downloadUrl,
                    destination = tempFile,
                    expectedSha256 = expectedSha256,
                    expectedByteLength = expectedByteLength,
                    installId = installId,
                )
                commitApkFileSession(
                    apkFile = tempFile,
                    expectedByteLength = expectedByteLength,
                    packageName = packageName,
                    installId = installId,
                    promise = promise,
                )
            } catch (error: NativeInstallerException) {
                deleteQuietly(tempFile)
                promise.reject(error.code, error.message, error)
            } catch (error: Exception) {
                deleteQuietly(tempFile)
                promise.reject("INSTALL_FAILED", error.message ?: "Could not install APK.", error)
            }
        }
    }

    @ReactMethod
    fun installApk(payload: ReadableMap, promise: Promise) {
        val gameId = payload.getString("gameId")?.trim().orEmpty()
        val apkBase64 = payload.getString("apkBase64").orEmpty()
        val expectedSha256 = payload.getString("sha256")?.trim()?.lowercase(Locale.US).orEmpty()
        val expectedByteLength = if (payload.hasKey("byteLength")) payload.getDouble("byteLength").toLong() else -1L
        val packageName =
            if (payload.hasKey("packageName") && !payload.isNull("packageName")) {
                payload.getString("packageName")?.trim()?.takeIf { it.isNotEmpty() }
            } else {
                null
            }

        if (gameId.isEmpty() || apkBase64.isEmpty()) {
            promise.reject("INVALID_DOWNLOAD", "APK payload is incomplete.")
            return
        }
        if (!SHA256_REGEX.matches(expectedSha256)) {
            promise.reject("INVALID_DOWNLOAD", "Expected SHA-256 digest is invalid.")
            return
        }
        if (expectedByteLength <= 0L || expectedByteLength > MAX_APK_BYTE_LENGTH) {
            promise.reject("INVALID_DOWNLOAD", "Expected APK size is out of bounds.")
            return
        }

        executor.execute {
            try {
                val bytes = Base64.decode(apkBase64, Base64.DEFAULT)
                if (bytes.size.toLong() != expectedByteLength) {
                    promise.reject(
                        "SIZE_MISMATCH",
                        "Decoded APK size (${bytes.size} bytes) does not match expected size ($expectedByteLength bytes).",
                    )
                    return@execute
                }
                val digest = MessageDigest.getInstance("SHA-256")
                val actualSha256 = bytesToHex(digest.digest(bytes))
                if (actualSha256 != expectedSha256) {
                    promise.reject("HASH_MISMATCH", "Decoded APK failed SHA-256 verification.")
                    return@execute
                }
                commitApkBytesSession(
                    bytes = bytes,
                    packageName = packageName,
                    promise = promise,
                )
            } catch (error: IllegalArgumentException) {
                promise.reject("INVALID_DOWNLOAD", "APK base64 payload is invalid.", error)
            } catch (error: Exception) {
                promise.reject("INSTALL_FAILED", error.message ?: "Could not install APK.", error)
            }
        }
    }

    @ReactMethod
    fun queryAzcadeGames(intentAction: String, promise: Promise) {
        val action = intentAction.trim()
        if (action.isEmpty()) {
            promise.resolve(Arguments.createArray())
            return
        }

        try {
            val pm = reactApplicationContext.packageManager
            val queryIntent = Intent(action)
            val resolved =
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    pm.queryIntentActivities(queryIntent, PackageManager.ResolveInfoFlags.of(0L))
                } else {
                    @Suppress("DEPRECATION")
                    pm.queryIntentActivities(queryIntent, 0)
                }

            val seenPackages = LinkedHashSet<String>()
            val results = Arguments.createArray()

            for (info in resolved) {
                val pkg = info.activityInfo?.packageName?.trim().orEmpty()
                if (pkg.isEmpty() || !seenPackages.add(pkg)) continue

                val label = info.loadLabel(pm)?.toString()?.trim().takeUnless { it.isNullOrEmpty() } ?: pkg
                val entry = Arguments.createMap()
                entry.putString("packageName", pkg)
                entry.putString("name", label)

                try {
                    val pkgInfo =
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                            pm.getPackageInfo(pkg, PackageManager.PackageInfoFlags.of(0L))
                        } else {
                            @Suppress("DEPRECATION")
                            pm.getPackageInfo(pkg, 0)
                        }
                    val versionName = pkgInfo.versionName?.trim()
                    if (!versionName.isNullOrEmpty()) {
                        entry.putString("versionName", versionName)
                    }
                    val versionCode =
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                            pkgInfo.longVersionCode
                        } else {
                            @Suppress("DEPRECATION")
                            pkgInfo.versionCode.toLong()
                        }
                    if (versionCode > 0L) {
                        entry.putDouble("versionCode", versionCode.toDouble())
                    }
                } catch (_: PackageManager.NameNotFoundException) {
                    // Package metadata is optional when intent activity resolved.
                }

                results.pushMap(entry)
            }

            promise.resolve(results)
        } catch (error: Exception) {
            promise.reject("QUERY_FAILED", error.message ?: "Could not query installed AZCADE games.", error)
        }
    }

    @ReactMethod
    fun launchPackage(packageName: String, promise: Promise) {
        val target = packageName.trim()
        if (target.isEmpty()) {
            promise.resolve(false)
            return
        }

        try {
            val packageManager = reactApplicationContext.packageManager
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                // Open the known catalog/tracked package without broadening package visibility.
                packageManager.getLaunchIntentSenderForPackage(target).sendIntent(
                    reactApplicationContext, 0, null, null, null,
                )
            } else {
                val launchIntent = packageManager.getLaunchIntentForPackage(target)
                if (launchIntent == null) {
                    promise.resolve(false)
                    return
                }
                launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                reactApplicationContext.startActivity(launchIntent)
            }
            promise.resolve(true)
        } catch (_: IntentSender.SendIntentException) {
            promise.reject("LAUNCH_UNAVAILABLE", "Android could not find a launch target for this package.")
        } catch (_: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun acknowledgeRemovals(evidence: ReadableArray, promise: Promise) {
        synchronized(removalLock) {
            val prefs = reactApplicationContext.getSharedPreferences(REMOVALS, Context.MODE_PRIVATE)
            val edit = prefs.edit()
            for (index in 0 until evidence.size()) {
                val item = evidence.getMap(index) ?: continue
                val name = item.getString("packageName") ?: continue
                if (prefs.getLong(name, -1L) == item.getDouble("removedAt").toLong()) edit.remove(name)
            }
            edit.commit()
        }
        promise.resolve(null)
    }

    @ReactMethod
    fun getRemovedPackages(promise: Promise) {
        val result = Arguments.createArray()
        synchronized(removalLock) {
            reactApplicationContext.getSharedPreferences(REMOVALS, Context.MODE_PRIVATE).all.forEach { (name, value) ->
                if (value is Long) {
                    val item = Arguments.createMap()
                    item.putString("packageName", name)
                    item.putDouble("removedAt", value.toDouble())
                    result.pushMap(item)
                }
            }
        }
        promise.resolve(result)
    }

    private fun downloadAndVerifyApk(
        downloadUrl: String,
        destination: File,
        expectedSha256: String,
        expectedByteLength: Long,
        installId: String?,
    ) {
        val connection = (URL(downloadUrl).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = CONNECT_TIMEOUT_MS
            readTimeout = READ_TIMEOUT_MS
            instanceFollowRedirects = true
            useCaches = false
        }

        try {
            val statusCode = connection.responseCode
            if (statusCode !in 200..299) {
                throw NativeInstallerException("DOWNLOAD_FAILED", "APK download failed ($statusCode).")
            }

            val digest = MessageDigest.getInstance("SHA-256")
            val buffer = ByteArray(STREAM_BUFFER_SIZE)
            var totalBytes = 0L

            connection.inputStream.use { input ->
                FileOutputStream(destination).use { output ->
                    while (true) {
                        val read = input.read(buffer)
                        if (read == -1) break
                        totalBytes += read
                        if (totalBytes > expectedByteLength) {
                            throw NativeInstallerException(
                                "SIZE_MISMATCH",
                                "Downloaded APK exceeded expected size ($expectedByteLength bytes).",
                            )
                        }
                        digest.update(buffer, 0, read)
                        output.write(buffer, 0, read)
                    }
                    output.flush()
                }
            }

            emitStage(installId, STAGE_VERIFY)
            if (totalBytes != expectedByteLength) {
                throw NativeInstallerException(
                    "SIZE_MISMATCH",
                    "Downloaded APK size ($totalBytes bytes) does not match expected size ($expectedByteLength bytes).",
                )
            }

            val actualSha256 = bytesToHex(digest.digest())
            if (actualSha256 != expectedSha256) {
                throw NativeInstallerException("HASH_MISMATCH", "Downloaded APK failed SHA-256 verification.")
            }
        } catch (error: NativeInstallerException) {
            throw error
        } catch (error: Exception) {
            throw NativeInstallerException("DOWNLOAD_FAILED", error.message ?: "Could not download APK.", error)
        } finally {
            connection.disconnect()
        }
    }

    private fun commitApkFileSession(
        apkFile: File,
        expectedByteLength: Long,
        packageName: String?,
        installId: String?,
        promise: Promise,
    ) {
        val packageInstaller = reactApplicationContext.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setSize(expectedByteLength)
            if (!packageName.isNullOrBlank()) {
                setAppPackageName(packageName)
            }
        }

        val sessionId = packageInstaller.createSession(params)
        var session: PackageInstaller.Session? = null
        try {
            session = packageInstaller.openSession(sessionId)
            FileInputStream(apkFile).use { input ->
                session.openWrite("base.apk", 0L, expectedByteLength).use { output ->
                    val buffer = ByteArray(STREAM_BUFFER_SIZE)
                    while (true) {
                        val read = input.read(buffer)
                        if (read == -1) break
                        output.write(buffer, 0, read)
                    }
                    session.fsync(output)
                }
            }

            val callbackIntent = Intent(reactApplicationContext, AzcadeInstallResultReceiver::class.java)
            val pendingFlags =
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
                } else {
                    PendingIntent.FLAG_UPDATE_CURRENT
                }
            val pendingIntent =
                PendingIntent.getBroadcast(
                    reactApplicationContext,
                    sessionId,
                    callbackIntent,
                    pendingFlags,
                )

            pendingSessions[sessionId] =
                PendingInstall(promise = promise, packageName = packageName, tempFile = apkFile, installId = installId)
            session.commit(pendingIntent.intentSender)
        } catch (error: Exception) {
            pendingSessions.remove(sessionId)
            runCatching { session?.abandon() }
            deleteQuietly(apkFile)
            throw error
        } finally {
            runCatching { session?.close() }
        }
    }

    private fun commitApkBytesSession(
        bytes: ByteArray,
        packageName: String?,
        promise: Promise,
    ) {
        val packageInstaller = reactApplicationContext.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setSize(bytes.size.toLong())
            if (!packageName.isNullOrBlank()) {
                setAppPackageName(packageName)
            }
        }

        val sessionId = packageInstaller.createSession(params)
        var session: PackageInstaller.Session? = null
        try {
            session = packageInstaller.openSession(sessionId)
            session.openWrite("base.apk", 0L, bytes.size.toLong()).use { output ->
                output.write(bytes)
                session.fsync(output)
            }

            val callbackIntent = Intent(reactApplicationContext, AzcadeInstallResultReceiver::class.java)
            val pendingFlags =
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
                } else {
                    PendingIntent.FLAG_UPDATE_CURRENT
                }
            val pendingIntent =
                PendingIntent.getBroadcast(
                    reactApplicationContext,
                    sessionId,
                    callbackIntent,
                    pendingFlags,
                )

            pendingSessions[sessionId] = PendingInstall(promise = promise, packageName = packageName, tempFile = null)
            session.commit(pendingIntent.intentSender)
        } catch (error: Exception) {
            pendingSessions.remove(sessionId)
            runCatching { session?.abandon() }
            throw error
        } finally {
            runCatching { session?.close() }
        }
    }

    private class NativeInstallerException(
        val code: String,
        override val message: String,
        cause: Throwable? = null,
    ) : Exception(message, cause)

    private data class PendingInstall(
        val promise: Promise,
        val packageName: String?,
        val tempFile: File?,
        val installId: String? = null,
    )

    companion object {
        private const val OWNED = "azcade-owned-packages"
        private const val REMOVALS = "azcade-package-removals"
        private val removalLock = Any()
        @Volatile private var activeContext: ReactApplicationContext? = null

        fun recordRemoval(context: Context, name: String) {
            synchronized(removalLock) {
                if (!context.getSharedPreferences(OWNED, Context.MODE_PRIVATE).getBoolean(name, false)) return
                context.getSharedPreferences(REMOVALS, Context.MODE_PRIVATE).edit().putLong(name, System.currentTimeMillis()).commit()
                context.getSharedPreferences(OWNED, Context.MODE_PRIVATE).edit().remove(name).commit()
            }
            runCatching {
                activeContext?.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)?.emit("AzcadePackagesChanged", null)
            }
        }

        const val NAME = "AzcadePackageInstaller"
        private const val STAGE_EVENT = "AzcadeInstallStage"
        private const val STAGE_VERIFY = "verify"
        private const val STAGE_CONFIRM = "confirm"
        private const val APK_CACHE_SUBDIR = "azcade-apks"
        private const val MAX_APK_BYTE_LENGTH = 536_870_912L
        private const val STREAM_BUFFER_SIZE = 65_536
        private const val CONNECT_TIMEOUT_MS = 30_000
        private const val READ_TIMEOUT_MS = 60_000
        private val SHA256_REGEX = Regex("^[0-9a-f]{64}$")
        private val LOCAL_HOSTS = setOf("localhost", "127.0.0.1", "::1", "[::1]")
        private val HEX_CHARS = "0123456789abcdef".toCharArray()

        private val pendingSessions = ConcurrentHashMap<Int, PendingInstall>()

        fun reportConfirmStage(sessionId: Int) = emitStage(pendingSessions[sessionId]?.installId, STAGE_CONFIRM)

        /** Progress only: a failed or unmatched event must never change the install result. */
        private fun emitStage(installId: String?, stage: String) {
            if (installId.isNullOrEmpty()) return
            runCatching {
                val event = Arguments.createMap()
                event.putString("installId", installId)
                event.putString("stage", stage)
                activeContext?.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)?.emit(STAGE_EVENT, event)
            }
        }

        fun completeSession(
            sessionId: Int,
            status: Int,
            packageName: String?,
            message: String?,
            context: Context? = null,
        ) {
            val pending = pendingSessions.remove(sessionId) ?: return
            deleteQuietly(pending.tempFile)

            val result = Arguments.createMap()
            result.putInt("sessionId", sessionId)
            val resolvedPackage = packageName?.trim()?.takeIf { it.isNotEmpty() } ?: pending.packageName
            if (!resolvedPackage.isNullOrEmpty()) {
                result.putString("packageName", resolvedPackage)
            }
            result.putString("status", mapStatus(status))
            if (status == PackageInstaller.STATUS_SUCCESS) result.putDouble("installedAt", System.currentTimeMillis().toDouble())
            val resolvedMessage = message?.trim()?.takeIf { it.isNotEmpty() }
            if (!resolvedMessage.isNullOrEmpty()) {
                result.putString("message", resolvedMessage)
            }
            if (status == PackageInstaller.STATUS_SUCCESS && context != null && !resolvedPackage.isNullOrEmpty()) {
                synchronized(removalLock) {
                    context.getSharedPreferences(OWNED, Context.MODE_PRIVATE).edit().putBoolean(resolvedPackage, true).commit()
                    context.getSharedPreferences(REMOVALS, Context.MODE_PRIVATE).edit().remove(resolvedPackage).commit()
                }
            }
            pending.promise.resolve(result)
        }

        private fun mapStatus(status: Int): String =
            when (status) {
                PackageInstaller.STATUS_SUCCESS -> "STATUS_SUCCESS"
                PackageInstaller.STATUS_PENDING_USER_ACTION -> "STATUS_PENDING_USER_ACTION"
                PackageInstaller.STATUS_FAILURE_ABORTED -> "STATUS_FAILURE_ABORTED"
                PackageInstaller.STATUS_FAILURE_STORAGE -> "STATUS_FAILURE_STORAGE"
                PackageInstaller.STATUS_FAILURE_INVALID -> "STATUS_FAILURE_INVALID"
                PackageInstaller.STATUS_FAILURE_CONFLICT -> "STATUS_FAILURE_CONFLICT"
                PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> "STATUS_FAILURE_INCOMPATIBLE"
                PackageInstaller.STATUS_FAILURE_BLOCKED -> "STATUS_FAILURE_BLOCKED"
                // Added in API 34. Older Android versions never send it.
                PackageInstaller.STATUS_FAILURE_TIMEOUT -> "STATUS_FAILURE_TIMEOUT"
                else -> "STATUS_FAILURE"
            }

        private fun isValidDownloadUrl(raw: String): Boolean {
            if (raw.isEmpty()) return false
            return try {
                val uri = URI(raw)
                val scheme = uri.scheme?.lowercase(Locale.US) ?: return false
                val host = uri.host?.lowercase(Locale.US) ?: return false
                if (!uri.userInfo.isNullOrEmpty()) return false
                scheme == "https" || (scheme == "http" && LOCAL_HOSTS.contains(host))
            } catch (_: Exception) {
                false
            }
        }

        private fun sanitizeFileName(raw: String): String =
            raw.replace(Regex("[^a-zA-Z0-9._-]"), "_").ifBlank { "azcade-game" }

        private fun bytesToHex(bytes: ByteArray): String {
            val out = CharArray(bytes.size * 2)
            for (i in bytes.indices) {
                val value = bytes[i].toInt() and 0xFF
                out[i * 2] = HEX_CHARS[value ushr 4]
                out[i * 2 + 1] = HEX_CHARS[value and 0x0F]
            }
            return String(out)
        }

        private fun deleteQuietly(file: File?) {
            if (file == null) return
            runCatching {
                if (file.exists()) {
                    file.delete()
                }
            }
        }
    }
}
