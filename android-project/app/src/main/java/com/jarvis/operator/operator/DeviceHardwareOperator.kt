package com.jarvis.operator.operator

import android.content.Context
import android.content.Intent
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioManager
import android.net.Uri
import android.os.BatteryManager
import android.provider.MediaStore
import android.provider.Settings
import com.jarvis.operator.contact.ContactIntelligenceEngine

/**
 * Module 7: Native Device Hardware, Volume, SMS & Settings Operator
 * Controls Flashlight, Volume, Battery, Settings screens, Camera, and SMS preparation.
 */
class DeviceHardwareOperator(
    private val context: Context,
    private val contactEngine: ContactIntelligenceEngine
) {

    fun setFlashlight(enabled: Boolean): AutomationStepResult {
        return runCatching {
            val cameraManager = context.getSystemService(Context.CAMERA_SERVICE) as CameraManager
            val cameraId = cameraManager.cameraIdList.firstOrNull { id ->
                cameraManager.getCameraCharacteristics(id)
                    .get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
            } ?: return AutomationStepResult("Flashlight", false, "Device camera flash unavailable.")
            cameraManager.setTorchMode(cameraId, enabled)
            AutomationStepResult(
                stepName = "Flashlight",
                success = true,
                evidence = if (enabled) "Flashlight on kar di hai." else "Flashlight band kar di hai."
            )
        }.getOrElse {
            AutomationStepResult("Flashlight", false, it.localizedMessage ?: "Flashlight permission or hardware error")
        }
    }

    fun controlVolume(direction: String, stream: String = "media"): AutomationStepResult {
        val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val streamType = when (stream.lowercase()) {
            "ring" -> AudioManager.STREAM_RING
            "alarm" -> AudioManager.STREAM_ALARM
            else -> AudioManager.STREAM_MUSIC
        }
        return when (direction.lowercase()) {
            "up" -> {
                audioManager.adjustStreamVolume(streamType, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI)
                AutomationStepResult("Volume", true, "Volume badha diya hai.")
            }
            "down" -> {
                audioManager.adjustStreamVolume(streamType, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI)
                AutomationStepResult("Volume", true, "Volume kam kar diya hai.")
            }
            "mute" -> {
                audioManager.adjustStreamVolume(streamType, AudioManager.ADJUST_MUTE, AudioManager.FLAG_SHOW_UI)
                AutomationStepResult("Volume", true, "Volume mute kar diya hai.")
            }
            else -> {
                val max = audioManager.getStreamMaxVolume(streamType)
                audioManager.setStreamVolume(streamType, max, AudioManager.FLAG_SHOW_UI)
                AutomationStepResult("Volume", true, "Volume full kar diya hai.")
            }
        }
    }

    fun getBatteryStatus(): AutomationStepResult {
        val batteryManager = context.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
        val level = batteryManager.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
        val isCharging = batteryManager.isCharging
        val spoken = if (isCharging) {
            "Phone ki battery $level percent hai aur charging chal rahi hai."
        } else {
            "Phone ki battery abhi $level percent hai."
        }
        return AutomationStepResult("Battery Status", true, spoken)
    }

    fun openSettingsScreen(settingType: String): AutomationStepResult {
        val action = when (settingType.lowercase()) {
            "bluetooth" -> Settings.ACTION_BLUETOOTH_SETTINGS
            "wifi", "wi-fi" -> Settings.ACTION_WIFI_SETTINGS
            "sound" -> Settings.ACTION_SOUND_SETTINGS
            "display" -> Settings.ACTION_DISPLAY_SETTINGS
            else -> Settings.ACTION_SETTINGS
        }
        return runCatching {
            val intent = Intent(action).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
            context.startActivity(intent)
            AutomationStepResult("Settings", true, "${settingType.replaceFirstChar { it.uppercase() }} settings khol di hain.")
        }.getOrElse {
            AutomationStepResult("Settings", false, it.localizedMessage ?: "Failed to open settings")
        }
    }

    fun openCamera(): AutomationStepResult {
        return runCatching {
            val intent = Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            AutomationStepResult("Camera", true, "Camera khol diya hai.")
        }.getOrElse {
            AutomationStepResult("Camera", false, it.localizedMessage ?: "Failed to launch camera")
        }
    }

    fun prepareSms(recipientQuery: String, messageText: String, aliases: Map<String, String>): AutomationStepResult {
        val matches = contactEngine.search(recipientQuery, aliases)
        val person = matches.firstOrNull()
            ?: return AutomationStepResult("SMS", false, "Contact '$recipientQuery' not found.")
        val number = person.phoneNumbers.firstOrNull()?.normalizedE164
            ?: return AutomationStepResult("SMS", false, "No phone number for ${person.displayName}.")

        val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:$number")).apply {
            putExtra("sms_body", messageText)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching {
            context.startActivity(intent)
            AutomationStepResult(
                "Prepare SMS",
                true,
                "${person.displayName} ke liye SMS app khol diya hai. Bhejne ke liye tap karein."
            )
        }.getOrElse {
            AutomationStepResult("Prepare SMS", false, it.localizedMessage ?: "No SMS app available")
        }
    }

    fun performSystemAction(actionType: String): AutomationStepResult {
        val normalized = actionType.lowercase()
        if (normalized == "lock_screen") {
            if (com.jarvis.operator.admin.JarvisDeviceAdminReceiver.lockPhoneScreen(context)) {
                return AutomationStepResult("Lock Screen", true, "फ़ोन लॉक कर दिया है।")
            }
            val a11yLocked = com.jarvis.operator.accessibility.JarvisAccessibilityService.instance
                ?.performSystemNavigation("lock_screen") == true
            if (a11yLocked) {
                return AutomationStepResult("Lock Screen", true, "फ़ोन लॉक कर दिया है।")
            }
            return AutomationStepResult(
                "Lock Screen",
                false,
                "फ़ोन लॉक करने के लिए Settings में JARVIS Phone Administrator या Accessibility चालू करें।"
            )
        }

        val a11y = com.jarvis.operator.accessibility.JarvisAccessibilityService.instance
            ?: return AutomationStepResult(
                "System Control",
                false,
                "इसके लिए Android Accessibility Settings में JARVIS Screen Operator चालू करें।"
            )

        val ok = a11y.performSystemNavigation(normalized)
        val label = when (normalized) {
            "home" -> "होम स्क्रीन खोल दी है।"
            "back" -> "पीछे कर दिया है।"
            "recents" -> "रीसेंट ऐप्स खोल दिए हैं।"
            "notifications" -> "नोटिफिकेशन पैनल खोल दिया है।"
            "quick_settings" -> "क्विक सेटिंग्स खोल दी हैं।"
            "screenshot" -> "स्क्रीनशॉट ले लिया है।"
            "power_dialog" -> "पावर मेनू खोल दिया है।"
            else -> "सिस्टम कमांड पूरा हो गया है।"
        }
        return if (ok) {
            AutomationStepResult("System Navigation", true, label)
        } else {
            AutomationStepResult("System Navigation", false, "सिस्टम एक्शन अभी उपलब्ध नहीं हो पाया।")
        }
    }

    fun controlBrightness(direction: String): AutomationStepResult {
        if (!Settings.System.canWrite(context)) {
            val intent = Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS).apply {
                data = Uri.parse("package:${context.packageName}")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            runCatching { context.startActivity(intent) }
            return AutomationStepResult(
                "Brightness",
                false,
                "ब्राइटनेस बदलने के लिए कृपया Modify System Settings की अनुमति ऑन करें।"
            )
        }
        return runCatching {
            Settings.System.putInt(
                context.contentResolver,
                Settings.System.SCREEN_BRIGHTNESS_MODE,
                Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL
            )
            val current = Settings.System.getInt(context.contentResolver, Settings.System.SCREEN_BRIGHTNESS, 128)
            val target = when (direction.lowercase()) {
                "max", "full" -> 255
                "min", "low" -> 25
                "down" -> (current - 55).coerceIn(20, 255)
                else -> (current + 55).coerceIn(20, 255)
            }
            Settings.System.putInt(context.contentResolver, Settings.System.SCREEN_BRIGHTNESS, target)
            val pct = Math.round(target * 100f / 255f)
            AutomationStepResult("Brightness", true, "स्क्रीन ब्राइटनेस $pct प्रतिशत कर दी है।")
        }.getOrElse {
            AutomationStepResult("Brightness", false, it.localizedMessage ?: "Brightness change error")
        }
    }

    fun scrollScreen(direction: String): AutomationStepResult {
        val a11y = com.jarvis.operator.accessibility.JarvisAccessibilityService.instance
            ?: return AutomationStepResult("Scroll", false, "स्क्रीन स्क्रॉल करने के लिए JARVIS Accessibility ऑन करें।")
        val ok = if (direction.lowercase() == "up") a11y.scrollBackward() else a11y.scrollForward()
        return if (ok) {
            AutomationStepResult("Scroll", true, if (direction.lowercase() == "up") "ऊपर स्क्रॉल कर दिया है।" else "नीचे स्क्रॉल कर दिया है।")
        } else {
            AutomationStepResult("Scroll", false, "इस स्क्रीन पर स्क्रॉल नहीं हो पाया।")
        }
    }

    fun clickScreenLabel(labelQuery: String): AutomationStepResult {
        val a11y = com.jarvis.operator.accessibility.JarvisAccessibilityService.instance
            ?: return AutomationStepResult("Screen Click", false, "बटन क्लिक करने के लिए JARVIS Accessibility ऑन करें।")
        val ok = a11y.findAndClickByLabelOrId(labelQuery)
        return if (ok) {
            AutomationStepResult("Screen Click", true, "$labelQuery पर क्लिक कर दिया है।")
        } else {
            AutomationStepResult("Screen Click", false, "स्क्रीन पर $labelQuery बटन नहीं मिला।")
        }
    }
}
