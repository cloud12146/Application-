package com.jarvis.operator.operator

import com.jarvis.operator.apps.InstalledAppRecord

data class LocalFastAction(
    val toolName: String,
    val args: Map<String, String>
)

enum class VoiceConfirmDecision {
    CONFIRM,
    CANCEL
}

/**
 * Deterministic On-Device Fast-Path Command Router
 * Executes unambiguous hardware, volume, battery, settings, alarm, and direct app-open commands
 * locally in < 2ms with zero Gemini network latency. Complex/multi-turn/pronoun commands return null
 * so GeminiVoiceBrain resolves them with full conversational context.
 */
object LocalFastCommandRouter {

    private val deferKeywords = listOf(
        "message", "msg", "whatsapp par", "sms", "call", "padho", "read",
        "useko", "usko", "use", "pehle", "kya", "kyu", "kaise", "kaun",
        "summarize", "notification", "ocr", "scan", "remember", "yaad",
        "alias", "delete", "pay", "upi", "search", "youtube par", "explain", "meaning"
    )

    fun route(
        rawTranscript: String,
        installedApps: List<InstalledAppRecord>,
        hasPendingRecipient: Boolean
    ): LocalFastAction? {
        if (hasPendingRecipient) return null
        val trimmed = rawTranscript.trim()
        if (trimmed.isEmpty()) return null
        val lower = trimmed.lowercase()

        // Instant greetings & conversational acknowledgments (< 1ms)
        if (Regex("^(hello|hi|hey|namaste|नमस्ते|kaise ho|kya haal|how are you|good morning|good evening|thanks|thank you|shukriya|धन्यवाद)[!.\\s]*$", RegexOption.IGNORE_CASE).matches(trimmed)) {
            val reply = when {
                lower.contains("thanks") || lower.contains("thank") || lower.contains("shukriya") || lower.contains("धन्यवाद") ->
                    "आपका स्वागत है! बताइए, अब क्या करना है?"
                lower.contains("kaise ho") || lower.contains("kya haal") || lower.contains("how are you") ->
                    "मैं बिल्कुल ठीक हूँ! बताइए, मैं आपकी क्या मदद करूँ?"
                else ->
                    "नमस्ते! जी बोलिए, मैं सुन रही हूँ।"
            }
            return LocalFastAction("local_instant_reply", mapOf("reply" to reply))
        }

        // Instant local time/date
        if (lower.contains("time kya") || lower.contains("kitne baje") || lower.contains("what time") || lower.contains("कितने बजे") || lower.contains("क्या समय")) {
            val cal = java.util.Calendar.getInstance()
            val fmt = java.text.SimpleDateFormat("h:mm a", java.util.Locale("en", "IN")).format(cal.time)
            return LocalFastAction("local_instant_reply", mapOf("reply" to "अभी $fmt हो रहे हैं।"))
        }

        // Instant bare self-call / dialer prompt: "mujhe call lagao"
        if (Regex("^(mujhe|me|myself)?\\s*(call\\s*(lagao|karo|kijiye)|कॉल\\s*(लगाओ|करो|कीजिए))[!.\\s]*$", RegexOption.IGNORE_CASE).matches(trimmed)) {
            return LocalFastAction("place_phone_call", mapOf("recipientQuery" to "mujhe"))
        }

        // Instant bare self-call / dialer prompt: "mujhe call lagao"
        if (Regex("^(mujhe|me|myself)?\\s*(call\\s*(lagao|karo|kijiye)|कॉल\\s*(लगाओ|करो|कीजिए))[!.\\s]*$", RegexOption.IGNORE_CASE).matches(trimmed)) {
            return LocalFastAction("place_phone_call", mapOf("recipientQuery" to "mujhe"))
        }

        // Battery check
        if ((lower.contains("battery") || lower.contains("बैटरी")) &&
            (lower.contains("kitni") || lower.contains("percent") || lower.contains("status") ||
                lower.contains("charge") || lower.contains("kya") || lower.contains("कितनी"))
        ) {
            return LocalFastAction("get_battery_status", mapOf("detailLevel" to "short"))
        }

        // Flashlight control
        if (lower.contains("flashlight") || lower.contains("torch") || lower.contains("टॉर्च") || lower.contains("फ्लैशलाइट")) {
            val off = lower.contains("off") || lower.contains("band") || lower.contains("बंद") || lower.contains("disable")
            val on = lower.contains("on") || lower.contains("chalu") || lower.contains("jalao") || lower.contains("चालू") || lower.contains("जलाओ")
            if (off || on) {
                return LocalFastAction("toggle_flashlight", mapOf("enabled" to (!off).toString()))
            }
        }

        // Volume control
        if (lower.contains("volume") || lower.contains("awaz") || lower.contains("aawaz") || lower.contains("वॉल्यूम") || lower.contains("आवाज़") || lower == "mute karo") {
            val dir = when {
                lower.contains("mute") || lower.contains("silent") || lower.contains("म्यूट") -> "mute"
                lower.contains("full") || lower.contains("max") || lower.contains("zyada") || lower.contains("100") -> "max"
                lower.contains("badhao") || lower.contains("up") || lower.contains("increase") || lower.contains("tez") || lower.contains("बढ़ाओ") -> "up"
                lower.contains("kam") || lower.contains("down") || lower.contains("decrease") || lower.contains("slow") || lower.contains("कम") -> "down"
                else -> null
            }
            if (dir != null) {
                return LocalFastAction("control_volume", mapOf("direction" to dir, "stream" to "media"))
            }
        }

        // Phone Administrator & System Navigation Controls (Lock, Home, Back, Recents, Notifications, Screenshot, Brightness, Scroll)
        if (lower.contains("administrator") || lower.contains("device admin") ||
            (lower.contains("admin") && (lower.contains("banao") || lower.contains("bana") || lower.contains("activate") || lower.contains("permission") || lower.contains("on")))
        ) {
            return LocalFastAction("open_device_admin_setup", emptyMap())
        }
        if ((lower.contains("lock") || lower.contains("लॉक")) &&
            (lower.contains("phone") || lower.contains("screen") || lower.contains("फ़ोन") || lower.contains("फोन") || lower.contains("स्क्रीन") || lower == "lock karo")
        ) {
            return LocalFastAction("system_global_action", mapOf("actionType" to "lock_screen"))
        }
        if (lower.contains("screenshot") || lower.contains("स्क्रीनशॉट")) {
            return LocalFastAction("system_global_action", mapOf("actionType" to "screenshot"))
        }
        if (lower == "back karo" || lower == "go back" || lower.contains("peeche jao") || lower.contains("वापस जाओ") || lower.contains("बैक करो")) {
            return LocalFastAction("system_global_action", mapOf("actionType" to "back"))
        }
        if (lower.contains("home screen") || lower == "go home" || lower == "home jao" || lower.contains("होम स्क्रीन")) {
            return LocalFastAction("system_global_action", mapOf("actionType" to "home"))
        }
        if (lower.contains("recent apps") || lower.contains("recents") || lower.contains("रीसेंट ऐप्स")) {
            return LocalFastAction("system_global_action", mapOf("actionType" to "recents"))
        }
        if (lower.contains("quick settings") || lower.contains("क्विक सेटिंग्स")) {
            return LocalFastAction("system_global_action", mapOf("actionType" to "quick_settings"))
        }
        if (lower.contains("notification panel") || lower.contains("notification bar") || lower.contains("नोटिफिकेशन पैनल")) {
            return LocalFastAction("system_global_action", mapOf("actionType" to "notifications"))
        }
        if (lower.contains("brightness") || lower.contains("रोशनी") || lower.contains("ब्राइटनेस")) {
            val dir = when {
                lower.contains("full") || lower.contains("max") || lower.contains("zyada") -> "full"
                lower.contains("min") || lower.contains("zero") -> "low"
                lower.contains("kam") || lower.contains("down") || lower.contains("decrease") || lower.contains("कम") -> "down"
                else -> "up"
            }
            return LocalFastAction("control_brightness", mapOf("direction" to dir))
        }
        if (lower.contains("scroll") || lower.contains("स्क्रॉल")) {
            val dir = if (lower.contains("up") || lower.contains("upar") || lower.contains("ऊपर")) "up" else "down"
            return LocalFastAction("device_scroll", mapOf("direction" to dir))
        }

        if (deferKeywords.any { lower.contains(it) }) return null

        // Settings screens
        if (lower.contains("settings") || lower.contains("सेटिंग")) {
            val type = when {
                lower.contains("bluetooth") -> "bluetooth"
                lower.contains("wifi") || lower.contains("wi-fi") -> "wifi"
                lower.contains("sound") -> "sound"
                lower.contains("display") || lower.contains("brightness") -> "display"
                else -> "main"
            }
            return LocalFastAction("open_settings_screen", mapOf("settingType" to type))
        }

        // Alarm with explicit numeric time
        if (lower.contains("alarm") || lower.contains("अलार्म")) {
            val regex = Regex("\\b(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm|baje|बजे)?\\b", RegexOption.IGNORE_CASE)
            val match = regex.find(lower)
            if (match != null) {
                var hour = match.groupValues[1].toIntOrNull() ?: -1
                val min = match.groupValues[2].toIntOrNull() ?: 0
                val meridiem = match.groupValues[3].lowercase()
                if (meridiem == "pm" && hour < 12) hour += 12
                if (meridiem == "am" && hour == 12) hour = 0
                if ((lower.contains("sham") || lower.contains("shaam") || lower.contains("raat")) && hour in 1..11) {
                    hour += 12
                }
                if (hour in 0..23 && min in 0..59) {
                    return LocalFastAction(
                        "set_alarm",
                        mapOf("hour24" to hour.toString(), "minute" to min.toString(), "label" to "JARVIS Alarm")
                    )
                }
            }
        }

        // Direct app / dialer / camera / gallery launch
        val isOpen = lower.contains("kholo") || lower.contains("open") || lower.contains("launch") || lower.contains("chalao") || lower.contains("खोलो")
        if (isOpen) {
            if (lower.contains("phone") || lower.contains("dialer") || lower.contains("फ़ोन") || lower.contains("फोन")) {
                return LocalFastAction("open_phone_dialer", emptyMap())
            }
            if (lower.contains("gallery") || lower.contains("photos") || lower.contains("गैलरी") || lower.contains("फोटो")) {
                return LocalFastAction("open_gallery", mapOf("filter" to "all"))
            }
            if (lower.contains("camera") || lower.contains("कैमरा")) {
                return LocalFastAction("open_camera", mapOf("mode" to "photo"))
            }
            val matched = installedApps.firstOrNull { app ->
                val primary = app.appName.lowercase().split(' ', '(').firstOrNull().orEmpty()
                lower.contains(app.appName.lowercase()) || (primary.length >= 3 && lower.contains(primary))
            }
            if (matched != null) {
                return LocalFastAction("open_application", mapOf("appQuery" to matched.appName))
            }
        }

        return null
    }

    fun classifyConfirmation(transcript: String): VoiceConfirmDecision? {
        val lower = transcript.trim().lowercase()
        if (lower.isEmpty()) return null
        if (Regex("^(haan|han|ha|yes|confirm|ok|okay|bhej do|send|kar do|thik hai|theek hai|जी|हाँ|हां|भेज दो|कर दो)\\b", RegexOption.IGNORE_CASE).containsMatchIn(lower) ||
            lower.contains("bhej do") || lower.contains("confirm karo")
        ) {
            return VoiceConfirmDecision.CONFIRM
        }
        if (Regex("^(nahi|nahin|no|cancel|mat bhejo|stop|ruk|band|नहीं|मत भेजो|कैंसल)\\b", RegexOption.IGNORE_CASE).containsMatchIn(lower) ||
            lower.contains("mat bhejo")
        ) {
            return VoiceConfirmDecision.CANCEL
        }
        return null
    }
}
