package com.jarvis.operator.setup

import android.Manifest
import android.app.role.RoleManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.speech.SpeechRecognizer
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.jarvis.operator.accessibility.JarvisAccessibilityService
import com.jarvis.operator.admin.JarvisDeviceAdminReceiver
import com.jarvis.operator.assistant.JarvisVoiceInteractionService

enum class SetupActionType {
    RUNTIME_PERMISSION,
    OPEN_DEVICE_ADMIN_SETTINGS,
    OPEN_WRITE_SETTINGS,
    OPEN_NOTIFICATION_LISTENER_SETTINGS,
    OPEN_ACCESSIBILITY_SETTINGS,
    OPEN_BATTERY_OPTIMIZATION,
    REQUEST_DEFAULT_ASSISTANT,
    OPEN_APP_DETAILS,
    INFO_ONLY
}

data class AndroidPermissionStatusItem(
    val id: String,
    val label: String,
    val granted: Boolean,
    val statusText: String,
    val explanation: String,
    val actionType: SetupActionType,
    val runtimePermissions: Array<String> = emptyArray(),
    val optional: Boolean = false
)

data class PhoneConnectionSnapshot(
    val permissions: List<AndroidPermissionStatusItem>,
    val speechRecognitionAvailable: Boolean,
    val connectedFeaturesCount: Int,
    val totalFeaturesCount: Int
)

/**
 * Module 11: Automatic First-Launch Phone Setup Wizard & Real Android 15 Permission Dashboard Engine
 * - Inspects actual Android 15 permission, service, and capability statuses
 * - Never pretends a permission is granted if Android has not approved it
 * - Launches official Android permission dialogs and system Settings screens
 */
class PhoneSetupManager(private val context: Context) {

    fun scanAllPermissionsAndCapabilities(): PhoneConnectionSnapshot {
        val micGranted = hasPerm(Manifest.permission.RECORD_AUDIO)
        val speechAvailable = SpeechRecognizer.isRecognitionAvailable(context)
        val contactsGranted = hasPerm(Manifest.permission.READ_CONTACTS)
        val phoneGranted = hasPerm(Manifest.permission.CALL_PHONE)
        val smsIntentSupported = canHandleSmsIntent()
        val postNotifGranted = if (Build.VERSION.SDK_INT >= 33) {
            hasPerm(Manifest.permission.POST_NOTIFICATIONS)
        } else true
        val notifListenerEnabled = NotificationManagerCompat
            .getEnabledListenerPackages(context)
            .contains(context.packageName)
        val a11yEnabled = JarvisAccessibilityService.isConnected.value
        val cameraGranted = hasPerm(Manifest.permission.CAMERA)
        val mediaGranted = if (Build.VERSION.SDK_INT >= 33) {
            hasPerm(Manifest.permission.READ_MEDIA_IMAGES) && hasPerm(Manifest.permission.READ_MEDIA_VIDEO)
        } else {
            hasPerm(Manifest.permission.READ_EXTERNAL_STORAGE)
        }
        val bluetoothGranted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            hasPerm(Manifest.permission.BLUETOOTH_CONNECT)
        } else true
        val locationGranted = hasPerm(Manifest.permission.ACCESS_COARSE_LOCATION)
        val batteryUnrestricted = isIgnoringBatteryOptimizations()
        val defaultAssistant = isDefaultAssistant()
        val deviceAdminActive = JarvisDeviceAdminReceiver.isAdminActive(context)
        val writeSettingsGranted = Settings.System.canWrite(context)

        val items = listOf(
            AndroidPermissionStatusItem(
                id = "device_admin",
                label = "Phone Administrator (Device Admin)",
                granted = deviceAdminActive,
                statusText = if (deviceAdminActive) "Active (Admin)" else "Not active",
                explanation = "JARVIS ko official Android Device Administrator banane aur voice se phone lock karne ke liye.",
                actionType = SetupActionType.OPEN_DEVICE_ADMIN_SETTINGS
            ),
            AndroidPermissionStatusItem(
                id = "microphone",
                label = "Microphone",
                granted = micGranted,
                statusText = if (micGranted) "Granted" else "Not granted",
                explanation = "Voice commands, \"Hey Jarvis\" wake listening, and multi-turn conversation ke liye zaroori hai.",
                actionType = SetupActionType.RUNTIME_PERMISSION,
                runtimePermissions = arrayOf(Manifest.permission.RECORD_AUDIO)
            ),
            AndroidPermissionStatusItem(
                id = "speech_recognition",
                label = "Speech Recognition",
                granted = speechAvailable,
                statusText = if (speechAvailable) "Available" else "Unavailable",
                explanation = "Android SpeechRecognizer voice-to-text ke liye Google Speech Services check karta hai.",
                actionType = SetupActionType.INFO_ONLY
            ),
            AndroidPermissionStatusItem(
                id = "contacts",
                label = "Contacts",
                granted = contactsGranted,
                statusText = if (contactsGranted) "Granted" else "Not granted",
                explanation = "Local phone contacts aur Hindi/English nicknames match karne ke liye (data phone par hi rehta hai).",
                actionType = SetupActionType.RUNTIME_PERMISSION,
                runtimePermissions = arrayOf(Manifest.permission.READ_CONTACTS)
            ),
            AndroidPermissionStatusItem(
                id = "phone",
                label = "Phone & Calls",
                granted = phoneGranted,
                statusText = if (phoneGranted) "Granted" else "Not granted",
                explanation = "\"Rahul ko call lagao\" jaise voice commands se direct call karne ke liye.",
                actionType = SetupActionType.RUNTIME_PERMISSION,
                runtimePermissions = arrayOf(Manifest.permission.CALL_PHONE)
            ),
            AndroidPermissionStatusItem(
                id = "sms",
                label = "SMS Messaging",
                granted = smsIntentSupported,
                statusText = if (smsIntentSupported) "Ready (Official SMS Intent)" else "No SMS App",
                explanation = "Official Android ACTION_SENDTO smsto: intent se safe confirmation ke saath SMS taiyaar karta hai.",
                actionType = SetupActionType.INFO_ONLY
            ),
            AndroidPermissionStatusItem(
                id = "notifications",
                label = "Notification Access",
                granted = postNotifGranted && notifListenerEnabled,
                statusText = if (postNotifGranted && notifListenerEnabled) "Enabled" else if (!postNotifGranted) "Post Notif Off" else "Disabled",
                explanation = "Unread WhatsApp/SMS notifications padhne aur Foreground Voice Service dikhane ke liye.",
                actionType = if (!postNotifGranted && Build.VERSION.SDK_INT >= 33) {
                    SetupActionType.RUNTIME_PERMISSION
                } else {
                    SetupActionType.OPEN_NOTIFICATION_LISTENER_SETTINGS
                },
                runtimePermissions = if (Build.VERSION.SDK_INT >= 33) {
                    arrayOf(Manifest.permission.POST_NOTIFICATIONS)
                } else emptyArray()
            ),
            AndroidPermissionStatusItem(
                id = "accessibility",
                label = "Accessibility Screen Control",
                granted = a11yEnabled,
                statusText = if (a11yEnabled) "Enabled" else "Disabled",
                explanation = "Bolkar kisi bhi app mein Home, Back, Scroll, Screenshot aur Buttons click karne ke liye zaroori hai.",
                actionType = SetupActionType.OPEN_ACCESSIBILITY_SETTINGS
            ),
            AndroidPermissionStatusItem(
                id = "write_settings",
                label = "System Brightness & Audio Control",
                granted = writeSettingsGranted,
                statusText = if (writeSettingsGranted) "Granted" else "Not granted",
                explanation = "Voice se screen brightness kam/zyada karne ke liye system settings permission.",
                actionType = SetupActionType.OPEN_WRITE_SETTINGS
            ),
            AndroidPermissionStatusItem(
                id = "camera",
                label = "Camera & Flashlight",
                granted = cameraGranted,
                statusText = if (cameraGranted) "Granted" else "Not granted",
                explanation = "Camera launch aur flashlight torch on/off karne ke liye.",
                actionType = SetupActionType.RUNTIME_PERMISSION,
                runtimePermissions = arrayOf(Manifest.permission.CAMERA)
            ),
            AndroidPermissionStatusItem(
                id = "media_files",
                label = "Photos, Videos & Files",
                granted = mediaGranted,
                statusText = if (mediaGranted) "Granted" else "Not granted",
                explanation = "Local gallery photos search karne aur document/image OCR scan karne ke liye.",
                actionType = SetupActionType.RUNTIME_PERMISSION,
                runtimePermissions = if (Build.VERSION.SDK_INT >= 33) {
                    arrayOf(Manifest.permission.READ_MEDIA_IMAGES, Manifest.permission.READ_MEDIA_VIDEO)
                } else {
                    arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE)
                }
            ),
            AndroidPermissionStatusItem(
                id = "bluetooth",
                label = "Bluetooth",
                granted = bluetoothGranted,
                statusText = if (bluetoothGranted) "Granted" else "Not granted",
                explanation = "Bluetooth headset audio routing aur settings integration ke liye.",
                actionType = SetupActionType.RUNTIME_PERMISSION,
                runtimePermissions = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    arrayOf(Manifest.permission.BLUETOOTH_CONNECT)
                } else emptyArray(),
                optional = true
            ),
            AndroidPermissionStatusItem(
                id = "location",
                label = "Location (Only When Needed)",
                granted = locationGranted,
                statusText = if (locationGranted) "Granted" else "Optional · Not granted",
                explanation = "Sirf tab maanga jaata hai jab aap location-based request karein (background mein kabhi nahi).",
                actionType = SetupActionType.RUNTIME_PERMISSION,
                runtimePermissions = arrayOf(Manifest.permission.ACCESS_COARSE_LOCATION),
                optional = true
            ),
            AndroidPermissionStatusItem(
                id = "battery",
                label = "Battery Optimization (OxygenOS 15)",
                granted = batteryUnrestricted,
                statusText = if (batteryUnrestricted) "Unrestricted" else "Restricted",
                explanation = "OnePlus Nord 3 Lite par wake foreground service ko background mein band hone se bachane ke liye.",
                actionType = SetupActionType.OPEN_BATTERY_OPTIMIZATION,
                optional = true
            ),
            AndroidPermissionStatusItem(
                id = "default_assistant",
                label = "Default Digital Assistant",
                granted = defaultAssistant,
                statusText = if (defaultAssistant) "Active" else "Not set",
                explanation = "Power button hold ya gesture se seedha JARVIS AI launch karne ke liye.",
                actionType = SetupActionType.REQUEST_DEFAULT_ASSISTANT,
                optional = true
            )
        )

        return PhoneConnectionSnapshot(
            permissions = items,
            speechRecognitionAvailable = speechAvailable,
            connectedFeaturesCount = items.count { it.granted },
            totalFeaturesCount = items.size
        )
    }

    fun buildSettingsIntent(actionType: SetupActionType): Intent? {
        return when (actionType) {
            SetupActionType.OPEN_DEVICE_ADMIN_SETTINGS ->
                JarvisDeviceAdminReceiver.createActivationIntent(context)
            SetupActionType.OPEN_WRITE_SETTINGS ->
                Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS).apply {
                    data = Uri.parse("package:${context.packageName}")
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
            SetupActionType.OPEN_NOTIFICATION_LISTENER_SETTINGS ->
                Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            SetupActionType.OPEN_ACCESSIBILITY_SETTINGS ->
                Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            SetupActionType.OPEN_BATTERY_OPTIMIZATION ->
                Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                    data = Uri.parse("package:${context.packageName}")
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
            SetupActionType.REQUEST_DEFAULT_ASSISTANT ->
                JarvisVoiceInteractionService.createRequestDefaultAssistantIntent(context)
            SetupActionType.OPEN_APP_DETAILS ->
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                    data = Uri.parse("package:${context.packageName}")
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
            else -> null
        }
    }

    fun getAllMissingRuntimePermissions(): Array<String> {
        val needed = mutableListOf<String>()
        val candidates = mutableListOf(
            Manifest.permission.RECORD_AUDIO,
            Manifest.permission.READ_CONTACTS,
            Manifest.permission.CALL_PHONE,
            Manifest.permission.CAMERA,
            Manifest.permission.ACCESS_COARSE_LOCATION
        )
        if (Build.VERSION.SDK_INT >= 33) {
            candidates.add(Manifest.permission.POST_NOTIFICATIONS)
            candidates.add(Manifest.permission.READ_MEDIA_IMAGES)
            candidates.add(Manifest.permission.READ_MEDIA_VIDEO)
        } else {
            candidates.add(Manifest.permission.READ_EXTERNAL_STORAGE)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            candidates.add(Manifest.permission.BLUETOOTH_CONNECT)
        }
        for (perm in candidates) {
            if (!hasPerm(perm)) needed.add(perm)
        }
        return needed.toTypedArray()
    }

    fun getPendingSpecialSettingsOrder(): List<AndroidPermissionStatusItem> {
        val snapshot = scanAllPermissionsAndCapabilities()
        return snapshot.permissions.filter {
            !it.granted && it.actionType in listOf(
                SetupActionType.OPEN_DEVICE_ADMIN_SETTINGS,
                SetupActionType.OPEN_ACCESSIBILITY_SETTINGS,
                SetupActionType.OPEN_WRITE_SETTINGS,
                SetupActionType.OPEN_BATTERY_OPTIMIZATION,
                SetupActionType.OPEN_NOTIFICATION_LISTENER_SETTINGS,
                SetupActionType.REQUEST_DEFAULT_ASSISTANT
            )
        }
    }

    private fun hasPerm(permission: String): Boolean =
        ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED

    private fun canHandleSmsIntent(): Boolean {
        val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:+910000000000"))
        return context.packageManager.resolveActivity(intent, PackageManager.MATCH_DEFAULT_ONLY) != null
    }

    private fun isIgnoringBatteryOptimizations(): Boolean {
        val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        return pm.isIgnoringBatteryOptimizations(context.packageName)
    }

    private fun isDefaultAssistant(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return false
        val rm = context.getSystemService(Context.ROLE_SERVICE) as? RoleManager ?: return false
        return rm.isRoleHeld(RoleManager.ROLE_ASSISTANT)
    }
}
