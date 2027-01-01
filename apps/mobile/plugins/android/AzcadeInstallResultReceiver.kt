package com.azcade.lobby.installer

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build

class AzcadeInstallResultReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_PACKAGE_REMOVED) {
            val name = intent.data?.schemeSpecificPart
            if (!intent.getBooleanExtra(Intent.EXTRA_REPLACING, false) && intent.getBooleanExtra(Intent.EXTRA_DATA_REMOVED, false) && !name.isNullOrBlank()) {
                AzcadePackageInstallerModule.recordRemoval(context, name)
            }
            return
        }
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        val sessionId = intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1)
        val packageName = intent.getStringExtra(PackageInstaller.EXTRA_PACKAGE_NAME)
        val message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)

        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            val confirmIntent = extractConfirmIntent(intent)
            if (confirmIntent != null) {
                confirmIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                try {
                    context.startActivity(confirmIntent)
                    AzcadePackageInstallerModule.reportConfirmStage(sessionId)
                    return
                } catch (error: Exception) {
                    AzcadePackageInstallerModule.completeSession(
                        context = context,
                        sessionId = sessionId,
                        status = PackageInstaller.STATUS_FAILURE,
                        packageName = packageName,
                        message = error.message ?: "Could not open Android install confirmation.",
                    )
                    return
                }
            }
        }

        AzcadePackageInstallerModule.completeSession(
            context = context,
            sessionId = sessionId,
            status = status,
            packageName = packageName,
            message = message,
        )
    }

    private fun extractConfirmIntent(intent: Intent): Intent? =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent.getParcelableExtra(Intent.EXTRA_INTENT)
        }
}
