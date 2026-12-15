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
}
