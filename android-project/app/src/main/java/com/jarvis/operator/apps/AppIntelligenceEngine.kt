package com.jarvis.operator.apps

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext

enum class IntegrationTier {
    OFFICIAL_INTENT_AND_ACCESSIBILITY,
    OFFICIAL_INTENT_ONLY,
    LAUNCH_ONLY,
    RESTRICTED_SECURITY_BLOCKED
}

data class InstalledAppRecord(
    val appName: String,
    val packageName: String,
    val launchActivity: String?,
    val integrationTier: IntegrationTier,
    val supportedCapabilities: List<String>,
    val restrictionNote: String? = null
)

/**
 * Module 2: Application Intelligence Engine
 * - Discovers installed launchable apps via Android 11+ / 15 <queries> package visibility
 * - Detects launch activities and official integration capabilities
 * - Refreshes registry automatically when apps are installed or removed
 * - Never bypasses application security or restricted banking/UPI sandboxes
 */
class AppIntelligenceEngine(private val context: Context) {

    private val _apps = MutableStateFlow<List<InstalledAppRecord>>(emptyList())
    val apps: StateFlow<List<InstalledAppRecord>> = _apps.asStateFlow()

    private var packageReceiver: BroadcastReceiver? = null

    fun registerPackageChangeReceiver(onRefreshNeeded: () -> Unit) {
        if (packageReceiver != null) return
        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_PACKAGE_ADDED)
            addAction(Intent.ACTION_PACKAGE_REMOVED)
            addAction(Intent.ACTION_PACKAGE_CHANGED)
            addDataScheme("package")
        }
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(ctx: Context?, intent: Intent?) {
                onRefreshNeeded()
            }
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            context.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("UnspecifiedRegisterReceiverFlag")
            context.registerReceiver(receiver, filter)
        }
        packageReceiver = receiver
    }

    fun unregisterReceiver() {
        packageReceiver?.let { context.unregisterReceiver(it) }
        packageReceiver = null
    }

    suspend fun scanInstalledApps(): List<InstalledAppRecord> = withContext(Dispatchers.IO) {
        val pm = context.packageManager
        val mainIntent = Intent(Intent.ACTION_MAIN).apply {
            addCategory(Intent.CATEGORY_LAUNCHER)
        }

        val resolveInfos = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.queryIntentActivities(mainIntent, PackageManager.ResolveInfoFlags.of(0L))
        } else {
            @Suppress("DEPRECATION")
            pm.queryIntentActivities(mainIntent, 0)
        }

        val records = resolveInfos
            .mapNotNull { info ->
                val pkg = info.activityInfo?.packageName ?: return@mapNotNull null
                val activity = info.activityInfo?.name
                val label = info.loadLabel(pm)?.toString()?.trim() ?: pkg
                val (tier, caps, restriction) = classifyIntegration(pkg, label)
                InstalledAppRecord(
                    appName = label,
                    packageName = pkg,
                    launchActivity = activity,
                    integrationTier = tier,
                    supportedCapabilities = caps,
                    restrictionNote = restriction
                )
            }
            .distinctBy { it.packageName }
            .sortedBy { it.appName.lowercase() }

        _apps.value = records
        records
    }

    fun searchApps(query: String): List<InstalledAppRecord> {
        val q = query.trim().lowercase()
        if (q.isEmpty()) return _apps.value
        return _apps.value.filter {
            it.appName.lowercase().contains(q) || it.packageName.lowercase().contains(q)
        }
    }

    fun launchApp(packageName: String): Result<String> {
        val launchIntent = context.packageManager.getLaunchIntentForPackage(packageName)
            ?: return Result.failure(IllegalStateException("No launch activity exposed for $packageName"))
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(launchIntent)
        return Result.success("Opened $packageName via official PackageManager launch intent")
    }

    private fun classifyIntegration(
        packageName: String,
        label: String
    ): Triple<IntegrationTier, List<String>, String?> {
        val lowerPkg = packageName.lowercase()
        val lowerLabel = label.lowercase()

        // Never automate inside banking, UPI, password manager, or system security apps
        val sensitiveKeywords = listOf("upi", "gpay", "paytm", "phonepe", "bank", "paisa", "yono", "authenticator", "keychain", "settings")
        if (sensitiveKeywords.any { lowerPkg.contains(it) || lowerLabel.contains(it) }) {
            return Triple(
                IntegrationTier.RESTRICTED_SECURITY_BLOCKED,
                listOf("Launch only (No automated input)"),
                "Protected financial/security app: automated typing and payments blocked by JARVIS Safety Policy."
            )
        }

        return when (packageName) {
            "com.whatsapp", "com.whatsapp.w4b" -> Triple(
                IntegrationTier.OFFICIAL_INTENT_AND_ACCESSIBILITY,
                listOf("Launch", "Prefilled Chat Intent (wa.me)", "Share Text/PDF", "Notification Direct-Reply", "Accessibility Confirm"),
                "WhatsApp does not expose a silent background send API; JARVIS opens the chat prefilled or replies via authorized notification."
            )
            "com.google.android.youtube" -> Triple(
                IntegrationTier.OFFICIAL_INTENT_AND_ACCESSIBILITY,
                listOf("Launch", "Deep-Link Search", "Accessibility Library/Saved Videos Navigation"),
                null
            )
            "com.instagram.android" -> Triple(
                IntegrationTier.OFFICIAL_INTENT_ONLY,
                listOf("Launch", "Share Sheet"),
                "Publishing posts or DMs requires explicit owner confirmation."
            )
            "com.google.android.deskclock", "com.oneplus.deskclock", "com.coloros.alarmclock" -> Triple(
                IntegrationTier.OFFICIAL_INTENT_ONLY,
                listOf("Set Alarm (AlarmClock.ACTION_SET_ALARM)"),
                null
            )
            "com.google.android.dialer", "com.android.dialer" -> Triple(
                IntegrationTier.OFFICIAL_INTENT_ONLY,
                listOf("Dial / Call Contact (ACTION_CALL / ACTION_DIAL)"),
                null
            )
            "com.google.android.apps.photos", "com.oneplus.gallery", "com.coloros.gallery3d" -> Triple(
                IntegrationTier.OFFICIAL_INTENT_ONLY,
                listOf("MediaStore Date/Album Query", "Open Image Viewer"),
                null
            )
            else -> Triple(
                IntegrationTier.LAUNCH_ONLY,
                listOf("Official PackageManager Launch"),
                null
            )
        }
    }
}
