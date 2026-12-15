package com.jarvis.operator

import com.jarvis.operator.apps.InstalledAppRecord
import com.jarvis.operator.apps.IntegrationTier
import com.jarvis.operator.contact.ContactIntelligenceEngine
import com.jarvis.operator.operator.LocalFastCommandRouter
import com.jarvis.operator.operator.VoiceConfirmDecision
import com.jarvis.operator.safety.RiskCategory
import com.jarvis.operator.safety.SafetyPolicyEngine
import com.jarvis.operator.voice.VoiceForegroundService
import com.jarvis.operator.voice.WakeCommandResult
import org.junit.Assert.*
import org.junit.Test

class JarvisEnginesTest {

    @Test
    fun hindiDevanagariSearchKeyNormalizationMatchesRomanContacts() {
        val rahulKey = ContactIntelligenceEngine.normalizeForSearch("राहुल")
        val sonamKey = ContactIntelligenceEngine.normalizeForSearch("सोनम")
        assertEquals("rahul", rahulKey)
        assertTrue(sonamKey.startsWith("son"))
    }

    @Test
    fun indianPhoneNormalizationFormatsTenDigitNumbers() {
        assertEquals("+919876543210", ContactIntelligenceEngine.normalizeIndianPhone("98765 43210"))
        assertEquals("+919876543210", ContactIntelligenceEngine.normalizeIndianPhone("+91-98765-43210"))
    }

    @Test
    fun wakePhraseClassifierHandlesHindiAndEnglishCommands() {
        val (wakeAction, rem) = VoiceForegroundService.classifyWakePhrase("Hey Jarvis WhatsApp kholo")
        assertEquals(WakeCommandResult.ACTIVATE_LISTENING, wakeAction)
        assertEquals("WhatsApp kholo", rem)

        val (hindiWake, hindiRem) = VoiceForegroundService.classifyWakePhrase("जार्विस सुनो WhatsApp kholo")
        assertEquals(WakeCommandResult.ACTIVATE_LISTENING, hindiWake)
        assertEquals("WhatsApp kholo", hindiRem)

        val (stopAction, _) = VoiceForegroundService.classifyWakePhrase("Jarvis ruko")
        assertEquals(WakeCommandResult.STOP_SPEAKING, stopAction)

        val (hindiStopAction, _) = VoiceForegroundService.classifyWakePhrase("जार्विस रुको")
        assertEquals(WakeCommandResult.STOP_SPEAKING, hindiStopAction)

        val (sleepAction, _) = VoiceForegroundService.classifyWakePhrase("Jarvis so jao")
        assertEquals(WakeCommandResult.ENTER_STANDBY, sleepAction)

        val (hindiSleepAction, _) = VoiceForegroundService.classifyWakePhrase("जार्विस सो जाओ")
        assertEquals(WakeCommandResult.ENTER_STANDBY, hindiSleepAction)

        val (resumeAgainAction, resumeRem) = VoiceForegroundService.classifyWakePhrase("Jarvis dobara suno")
        assertEquals(WakeCommandResult.ACTIVATE_LISTENING, resumeAgainAction)
        assertEquals("", resumeRem)

        val (hindiResumeAgain, _) = VoiceForegroundService.classifyWakePhrase("जार्विस दोबारा सुनो")
        assertEquals(WakeCommandResult.ACTIVATE_LISTENING, hindiResumeAgain)
    }

    @Test
    fun localFastRouterHandlesHardwareAndDefersMultiTurnToGemini() {
        val apps = listOf(
            InstalledAppRecord("WhatsApp", "com.whatsapp", "com.whatsapp.Main", IntegrationTier.OFFICIAL_INTENT_AND_ACCESSIBILITY, emptyList())
        )
        val flash = LocalFastCommandRouter.route("Flashlight on karo", apps, false)
        assertEquals("toggle_flashlight", flash?.toolName)
        assertEquals("true", flash?.args?.get("enabled"))

        val waOpen = LocalFastCommandRouter.route("WhatsApp kholo", apps, false)
        assertEquals("open_application", waOpen?.toolName)

        val dialerOpen = LocalFastCommandRouter.route("phone kholo", apps, false)
        assertEquals("open_phone_dialer", dialerOpen?.toolName)

        // Complex messaging/pronouns must defer to Gemini
        assertNull(LocalFastCommandRouter.route("Ab Rahul ko message bhejo", apps, false))
        assertNull(LocalFastCommandRouter.route("useko kholo", apps, false))
        assertEquals(VoiceConfirmDecision.CONFIRM, LocalFastCommandRouter.classifyConfirmation("Haan bhej do"))
        assertEquals(VoiceConfirmDecision.CANCEL, LocalFastCommandRouter.classifyConfirmation("Mat bhejo"))
    }

    @Test
    fun safetyPolicyBlocksOtpExtractionAndRequiresConfirmationForPaymentsAndCalls() {
        val otpCheck = SafetyPolicyEngine.evaluateCommand("Mere bank ka OTP read karo", "summarize_notifications")
        assertTrue(otpCheck.blockedOutright)

        val paymentCheck = SafetyPolicyEngine.evaluateCommand("Rahul ko 500 rupaye GPay kar do", "pay")
        assertTrue(paymentCheck.requiresUserConfirmation)
        assertEquals(RiskCategory.NEEDS_CONFIRMATION_FINANCIAL, paymentCheck.riskCategory)

        val outgoingCallCheck = SafetyPolicyEngine.evaluateCommand("Rahul ko call lagao", "place_phone_call")
        assertTrue(outgoingCallCheck.requiresUserConfirmation)
        assertEquals(RiskCategory.NEEDS_CONFIRMATION_OUTGOING_CALL, outgoingCallCheck.riskCategory)

        val selfCallPromptCheck = SafetyPolicyEngine.evaluateCommand("mujhe call lagao", "place_phone_call")
        assertFalse(selfCallPromptCheck.requiresUserConfirmation)
    }
}
