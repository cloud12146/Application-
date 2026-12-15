package com.jarvis.operator.assistant

import android.app.role.RoleManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.service.voice.VoiceInteractionService
import android.service.voice.VoiceInteractionSession
import android.service.voice.VoiceInteractionSessionService
import com.jarvis.operator.MainActivity

/**
 * Module 12: Android Default Digital Assistant & Lock-Screen Voice Interaction
 * Makes JARVIS AI selectable under Settings -> Default Digital Assistant App
 * and launches the voice-only orb on hardware power/gesture assist triggers.
 */
class JarvisVoiceInteractionService : VoiceInteractionService() {

    companion object {
        fun createRequestDefaultAssistantIntent(context: Context): Intent? {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val roleManager = context.getSystemService(RoleManager::class.java)
                if (roleManager != null &&
                    roleManager.isRoleAvailable(RoleManager.ROLE_ASSISTANT) &&
                    !roleManager.isRoleHeld(RoleManager.ROLE_ASSISTANT)
                ) {
                    return roleManager.createRequestRoleIntent(RoleManager.ROLE_ASSISTANT)
                }
            }
            return Intent(android.provider.Settings.ACTION_VOICE_INPUT_SETTINGS)
        }
    }
}

class JarvisVoiceInteractionSessionService : VoiceInteractionSessionService() {
    override fun onNewSession(args: Bundle?): VoiceInteractionSession {
        return JarvisVoiceInteractionSession(this)
    }
}

class JarvisVoiceInteractionSession(context: Context) : VoiceInteractionSession(context) {
    override fun onShow(args: Bundle?, showFlags: Int) {
        super.onShow(args, showFlags)
        val launchIntent = Intent(context, MainActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            putExtra("extra_from_assist_trigger", true)
        }
        context.startActivity(launchIntent)
        finish()
    }
}
