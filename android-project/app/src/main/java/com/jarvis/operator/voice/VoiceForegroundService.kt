package com.jarvis.operator.voice

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.jarvis.operator.MainActivity
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

enum class VoiceSessionMode {
    PAUSED,
    ACTIVE_LISTENING,
    THINKING,
    SPEAKING,
    INTERRUPTED,
    PERMISSION_REQUIRED
}

enum class WakeCommandResult {
    ACTIVATE_LISTENING,
    STOP_SPEAKING,
    END_SESSION,
    ENTER_STANDBY,
    NORMAL_UTTERANCE
}

/**
 * Module 2: Android 15 Foreground Voice Service & Wake Phrase Classifier
 * - Runs as foregroundServiceType="microphone" when explicitly armed in foreground with RECORD_AUDIO granted
 * - Pauses recognition during TTS output to prevent Android audio-focus and speaker feedback conflicts
 * - Respects Android 15 background mic restrictions; never captures audio silently when closed
 */
class VoiceForegroundService : Service() {

    private var speechRecognizer: SpeechRecognizer? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private var serviceRunning = false

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val hasMic = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED

        if (!hasMic && intent?.action != ACTION_STOP_SERVICE) {
            _sessionMode.value = VoiceSessionMode.PERMISSION_REQUIRED
            stopSelf()
            return START_NOT_STICKY
        }

        when (intent?.action) {
            ACTION_START_WAKE -> {
                serviceRunning = true
                startForeground(NOTIFICATION_ID, buildNotification("JARVIS Listening — Say \"Jarvis so jao\" to pause"))
                if (_sessionMode.value != VoiceSessionMode.PAUSED) {
                    _sessionMode.value = VoiceSessionMode.ACTIVE_LISTENING
                }
                startContinuousRecognizer()
            }
            ACTION_PAUSE_LISTENING -> {
                stopRecognizer()
                _sessionMode.value = VoiceSessionMode.PAUSED
                if (serviceRunning) {
                    startForeground(NOTIFICATION_ID, buildNotification("JARVIS Standby — Say \"Jarvis suno\" to wake"))
                }
            }
            ACTION_STOP_SERVICE -> {
                serviceRunning = false
                mainHandler.removeCallbacksAndMessages(null)
                stopRecognizer()
                _audioRms.value = 0f
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
            }
        }
        return START_NOT_STICKY
    }

    private fun startContinuousRecognizer() {
        if (!serviceRunning || !SpeechRecognizer.isRecognitionAvailable(this)) return
        if (_sessionMode.value == VoiceSessionMode.SPEAKING || _sessionMode.value == VoiceSessionMode.THINKING) {
            return
        }
        stopRecognizer()

        val recognizer = SpeechRecognizer.createSpeechRecognizer(this)
        recognizer.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) {}
            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(rmsdB: Float) {
                if (_sessionMode.value == VoiceSessionMode.ACTIVE_LISTENING) {
                    _audioRms.value = ((rmsdB + 2f) / 12f).coerceIn(0f, 1f)
                }
            }
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {
                _audioRms.value = 0f
            }
            override fun onError(error: Int) {
                _audioRms.value = 0f
                if (serviceRunning && (_sessionMode.value == VoiceSessionMode.ACTIVE_LISTENING || _sessionMode.value == VoiceSessionMode.PAUSED)) {
                    mainHandler.postDelayed({ startContinuousRecognizer() }, 350L)
                }
            }
            override fun onResults(results: Bundle?) {
                _audioRms.value = 0f
                val transcript = results
                    ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                    ?.firstOrNull()
                    ?.trim()
                    .orEmpty()
                if (transcript.isNotEmpty()) {
                    _lastTranscript.value = transcript
                    val wake = classifyWakePhrase(transcript).first
                    // In standby, ignore ordinary conversation and only react to an explicit wake phrase.
                    if (_sessionMode.value != VoiceSessionMode.PAUSED ||
                        wake == WakeCommandResult.ACTIVATE_LISTENING ||
                        wake == WakeCommandResult.END_SESSION
                    ) {
                        onTranscriptCallback?.invoke(transcript)
                    } else if (serviceRunning) {
                        mainHandler.postDelayed({ startContinuousRecognizer() }, 250L)
                    }
                } else if (serviceRunning && (_sessionMode.value == VoiceSessionMode.ACTIVE_LISTENING || _sessionMode.value == VoiceSessionMode.PAUSED)) {
                    mainHandler.postDelayed({ startContinuousRecognizer() }, 250L)
                }
            }
            override fun onPartialResults(partialResults: Bundle?) {}
            override fun onEvent(eventType: Int, params: Bundle?) {}
        })

        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, "hi-IN")
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "hi-IN")
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
        }
        speechRecognizer = recognizer
        recognizer.startListening(intent)
    }

    private fun stopRecognizer() {
        runCatching {
            speechRecognizer?.stopListening()
            speechRecognizer?.destroy()
        }
        speechRecognizer = null
    }

    override fun onDestroy() {
        super.onDestroy()
        serviceRunning = false
        mainHandler.removeCallbacksAndMessages(null)
        stopRecognizer()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "JARVIS Voice Service",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Visible notification shown while JARVIS foreground microphone listening is active."
            }
            getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        }
    }

    private fun buildNotification(text: String): Notification {
        val openIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("JARVIS AI Voice Assistant")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentIntent(openIntent)
            .setOngoing(true)
            .build()
    }

    companion object {
        const val CHANNEL_ID = "jarvis_voice_channel"
        const val NOTIFICATION_ID = 1001
        const val ACTION_START_WAKE = "com.jarvis.operator.START_WAKE"
        const val ACTION_PAUSE_LISTENING = "com.jarvis.operator.PAUSE_LISTENING"
        const val ACTION_STOP_SERVICE = "com.jarvis.operator.STOP_SERVICE"

        var onTranscriptCallback: ((String) -> Unit)? = null

        private val _sessionMode = MutableStateFlow(VoiceSessionMode.ACTIVE_LISTENING)
        val sessionMode: StateFlow<VoiceSessionMode> = _sessionMode.asStateFlow()

        private val _audioRms = MutableStateFlow(0f)
        val audioRms: StateFlow<Float> = _audioRms.asStateFlow()

        private val _lastTranscript = MutableStateFlow("")
        val lastTranscript: StateFlow<String> = _lastTranscript.asStateFlow()

        fun updateMode(mode: VoiceSessionMode) {
            _sessionMode.value = mode
            if (mode != VoiceSessionMode.ACTIVE_LISTENING && mode != VoiceSessionMode.SPEAKING) {
                _audioRms.value = 0f
            }
        }

        fun updateAudioRms(rms: Float) {
            _audioRms.value = rms.coerceIn(0f, 1f)
        }

        fun classifyWakePhrase(transcript: String): Pair<WakeCommandResult, String> {
            val trimmed = transcript.trim()
            val normalized = trimmed.lowercase()
            return when {
                normalized.contains("jarvis ruko") ||
                    normalized.contains("jarvis ruk") ||
                    normalized == "ruko" ||
                    normalized.contains("stop speaking") ||
                    trimmed.contains("जार्विस रुको") ||
                    trimmed.contains("जार्विस रुक") ||
                    trimmed == "रुको" ->
                    WakeCommandResult.STOP_SPEAKING to ""

                normalized.contains("jarvis band ho jao") ||
                    normalized.contains("band ho jao") ||
                    trimmed.includesAny("जार्विस बंद हो जाओ", "बंद हो जाओ") ->
                    WakeCommandResult.END_SESSION to ""

                normalized.contains("jarvis so jao") ||
                    normalized.contains("so jao") ||
                    trimmed.includesAny("जार्विस सो जाओ", "सो जाओ") ->
                    WakeCommandResult.ENTER_STANDBY to ""

                normalized.startsWith("hey jarvis") ||
                    normalized.startsWith("jarvis suno") ||
                    normalized.contains("jarvis suno") ||
                    trimmed.startsWith("हे जार्विस") ||
                    trimmed.contains("जार्विस सुनो") -> {
                    val remainder = trimmed
                        .replace(Regex("^(hey\\s+jarvis|jarvis\\s+suno|हे\\s+जार्विस|जार्विस\\s+सुनो)[,.\\s]*", RegexOption.IGNORE_CASE), "")
                        .replace(Regex("(jarvis\\s+suno|जार्विस\\s+सुनो)[,.\\s]*", RegexOption.IGNORE_CASE), "")
                        .trim()
                    WakeCommandResult.ACTIVATE_LISTENING to remainder
                }

                Regex("^(jarvis|जार्विस)[\\s,]+", RegexOption.IGNORE_CASE).containsMatchIn(trimmed) -> {
                    val remainder = trimmed
                        .replace(Regex("^(jarvis|जार्विस)[\\s,]+", RegexOption.IGNORE_CASE), "")
                        .trim()
                    WakeCommandResult.ACTIVATE_LISTENING to remainder
                }

                else -> WakeCommandResult.NORMAL_UTTERANCE to trimmed
            }
        }

        private fun String.includesAny(vararg needles: String): Boolean =
            needles.any { this.contains(it) }
    }
}
