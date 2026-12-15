package com.jarvis.operator.voice

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.PlaybackParams
import android.media.audiofx.Visualizer
import android.os.Bundle
import android.os.SystemClock
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import android.util.Base64
import androidx.core.content.ContextCompat
import com.jarvis.operator.BuildConfig
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import okhttp3.Call
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.File
import java.util.Locale
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong
import kotlin.coroutines.resume
import kotlin.math.sqrt

enum class FemaleVoiceOption(val displayName: String, val apiVoice: String) {
    AUTO("Auto · Best Tested Hindi/Hinglish (Neural)", "auto"),
    GEMINI_ZEPHYR("Zephyr · Warm Natural Indian Female (Neural)", "Zephyr"),
    GEMINI_KORE("Kore · Clear Professional Female (Neural)", "Kore"),
    OFFLINE_DEVICE("Device Offline Female (hi-IN / en-IN)", "offline")
}

data class TtsEngineDiagnostics(
    val offlineTtsReady: Boolean = false,
    val availableIndianVoices: List<String> = emptyList(),
    val activeVoiceLabel: String = FemaleVoiceOption.AUTO.displayName
)

/**
 * Module 4: Natural Indian Female Neural Voice Engine (Zero Overlap, Sentence-Buffered, Real Output RMS)
 * - Primary: Google Gemini Neural TTS (gemini-3.8-flash-tts, auto fallback to flash-lite-tts)
 * - Offline Fallback: Android TextToSpeech with best available hi-IN / en-IN female voice
 * - Real-time Visualizer RMS capture on MediaPlayer audioSessionId so Orb waves match actual voice output
 * - Pre-fetches next sentence while playing current sentence; locks voice identity per turn
 * - Instant cancellation on "Jarvis ruko"
 */
class FemaleVoiceEngine(private val context: Context) : TextToSpeech.OnInitListener {

    private val httpClient = OkHttpClient.Builder()
        .connectTimeout(4, TimeUnit.SECONDS)
        .readTimeout(4, TimeUnit.SECONDS)
        .writeTimeout(4, TimeUnit.SECONDS)
        .build()

    private val scope = CoroutineScope(Dispatchers.Main + SupervisorJob())
    private var activeSpeakJob: Job? = null
    private val speechEpoch = AtomicLong(0)
    @Volatile
    private var neuralTtsCooldownUntilMs = 0L

    private var tts: TextToSpeech? = null
    private var offlineReady = false
    private var pendingOfflineText: String? = null
    private var pendingOfflineEpoch: Long = 0L
    private var mediaPlayer: MediaPlayer? = null
    private var visualizer: Visualizer? = null
    private var activeCall: Call? = null

    private var speechRate: Float = 1.0f
    private var speechPitch: Float = 1.02f
    private var voiceOption: FemaleVoiceOption = FemaleVoiceOption.AUTO

    private val _isSpeaking = MutableStateFlow(false)
    val isSpeaking: StateFlow<Boolean> = _isSpeaking.asStateFlow()

    private val _selectedVoiceLabel = MutableStateFlow(FemaleVoiceOption.AUTO.displayName)
    val selectedVoiceLabel: StateFlow<String> = _selectedVoiceLabel.asStateFlow()

    private val _diagnostics = MutableStateFlow(TtsEngineDiagnostics())
    val diagnostics: StateFlow<TtsEngineDiagnostics> = _diagnostics.asStateFlow()

    private var onSpeechFinishedCallback: (() -> Unit)? = null

    init {
        tts = TextToSpeech(context.applicationContext, this)
    }

    override fun onInit(status: Int) {
        if (status != TextToSpeech.SUCCESS) {
            offlineReady = false
            pendingOfflineText = null
            _isSpeaking.value = false
            onSpeechFinishedCallback?.invoke()
            return
        }
        offlineReady = true
        val engine = tts ?: return
        engine.setPitch(speechPitch)
        engine.setSpeechRate(speechRate)
        engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) {
                _isSpeaking.value = true
            }

            override fun onDone(utteranceId: String?) {
                _isSpeaking.value = false
                VoiceForegroundService.updateAudioRms(0f)
                onSpeechFinishedCallback?.invoke()
            }

            @Deprecated("Deprecated in Java")
            override fun onError(utteranceId: String?) {
                _isSpeaking.value = false
                VoiceForegroundService.updateAudioRms(0f)
                onSpeechFinishedCallback?.invoke()
            }

            override fun onStop(utteranceId: String?, interrupted: Boolean) {
                _isSpeaking.value = false
                VoiceForegroundService.updateAudioRms(0f)
            }
        })
        selectOfflineIndianFemaleVoice(preferHindi = true)
        refreshDiagnostics()

        val queuedText = pendingOfflineText
        val queuedEpoch = pendingOfflineEpoch
        pendingOfflineText = null
        if (queuedText != null && queuedEpoch == speechEpoch.get()) {
            speakOfflineFallback(queuedText, queuedEpoch)
        }
    }

    fun refreshDiagnostics(): TtsEngineDiagnostics {
        val indianVoices = tts?.voices
            ?.filter { it.locale.language == "hi" || it.locale.country == "IN" }
            ?.map { "${it.name} (${it.locale.toLanguageTag()})" }
            .orEmpty()
        val diag = TtsEngineDiagnostics(
            offlineTtsReady = offlineReady,
            availableIndianVoices = indianVoices,
            activeVoiceLabel = voiceOption.displayName
        )
        _diagnostics.value = diag
        return diag
    }

    fun setVoiceOption(option: FemaleVoiceOption) {
        voiceOption = option
        _selectedVoiceLabel.value = option.displayName
        refreshDiagnostics()
    }

    fun setSpeedAndPitch(rate: Float, pitch: Float) {
        speechRate = rate.coerceIn(0.80f, 1.35f)
        speechPitch = pitch.coerceIn(0.90f, 1.18f)
        tts?.setSpeechRate(speechRate)
        tts?.setPitch(speechPitch)
    }

    fun speak(
        text: String,
        onFirstAudioMs: ((Long) -> Unit)? = null,
        onFinished: (() -> Unit)? = null
    ) {
        if (text.isBlank()) {
            onFinished?.invoke()
            return
        }
        val t0 = SystemClock.elapsedRealtime()
        stopImmediately()
        val epoch = speechEpoch.incrementAndGet()
        onSpeechFinishedCallback = onFinished

        if (voiceOption == FemaleVoiceOption.OFFLINE_DEVICE) {
            onFirstAudioMs?.invoke(SystemClock.elapsedRealtime() - t0)
            speakOfflineFallback(text, epoch)
            return
        }

        val sentences = splitIntoSentences(text)
        activeSpeakJob = scope.launch {
            var lockedVoice = voiceOption.apiVoice
            var firstAudioReported = false
            var nextPrefetch = async { fetchGeminiNeuralWav(sentences[0], lockedVoice) }

            for (i in sentences.indices) {
                if (epoch != speechEpoch.get()) break

                val pair = nextPrefetch.await()
                if (epoch != speechEpoch.get()) {
                    pair?.first?.delete()
                    break
                }

                if (pair == null) {
                    val remaining = sentences.drop(i).joinToString(" ")
                    if (!firstAudioReported) {
                        firstAudioReported = true
                        onFirstAudioMs?.invoke(SystemClock.elapsedRealtime() - t0)
                    }
                    speakOfflineFallback(remaining, epoch)
                    return@launch
                }

                val (wavFile, resolvedVoice) = pair
                if (resolvedVoice == "Zephyr" || resolvedVoice == "Kore") {
                    lockedVoice = resolvedVoice
                }

                nextPrefetch = if (i + 1 < sentences.size) {
                    async { fetchGeminiNeuralWav(sentences[i + 1], lockedVoice) }
                } else {
                    async { null }
                }

                val playedOk = playWavFileSuspend(wavFile, epoch) {
                    if (!firstAudioReported) {
                        firstAudioReported = true
                        onFirstAudioMs?.invoke(SystemClock.elapsedRealtime() - t0)
                    }
                }
                if (!playedOk && epoch == speechEpoch.get()) {
                    val remaining = sentences.drop(i).joinToString(" ")
                    speakOfflineFallback(remaining)
                    return@launch
                }
            }

            if (epoch == speechEpoch.get()) {
                _isSpeaking.value = false
                VoiceForegroundService.updateAudioRms(0f)
                onSpeechFinishedCallback?.invoke()
            }
        }
    }

    private fun splitIntoSentences(raw: String): List<String> {
        val cleaned = raw.replace(Regex("\\s+"), " ").trim()
        if (cleaned.isEmpty()) return emptyList()
        val parts = cleaned.split(Regex("(?<=[।.!?])\\s+")).map { it.trim() }.filter { it.isNotEmpty() }
        if (parts.size <= 1) return listOf(cleaned)
        val merged = mutableListOf<String>()
        for (part in parts) {
            if (merged.isNotEmpty() && part.length < 14) {
                merged[merged.lastIndex] = "${merged.last()} $part"
            } else {
                merged.add(part)
            }
        }
        return merged
    }

    private suspend fun fetchGeminiNeuralWav(text: String, voiceName: String): Pair<File, String>? =
        withContext(Dispatchers.IO) {
            if (SystemClock.elapsedRealtime() < neuralTtsCooldownUntilMs) {
                return@withContext null
            }
            val bodyJson = JSONObject().apply {
                put("text", text)
                put("voiceName", voiceName)
            }.toString()

            val request = Request.Builder()
                .url("${BuildConfig.JARVIS_PROXY_BASE_URL}/api/jarvis/tts")
                .post(bodyJson.toRequestBody("application/json".toMediaType()))
                .build()

            runCatching {
                val call = httpClient.newCall(request)
                activeCall = call
                call.execute().use { resp ->
                    if (resp.code == 429 || resp.code == 503) {
                        neuralTtsCooldownUntilMs = SystemClock.elapsedRealtime() + 10 * 60 * 1000L
                        return@runCatching null
                    }
                    if (!resp.isSuccessful) return@runCatching null
                    val raw = resp.body?.string() ?: return@runCatching null
                    val json = JSONObject(raw)
                    val base64Audio = json.optString("audioBase64", "")
                    val resolved = json.optString("voiceName", voiceName)
                    if (base64Audio.isBlank()) return@runCatching null
                    val bytes = Base64.decode(base64Audio, Base64.DEFAULT)
                    val out = File(context.cacheDir, "jarvis_tts_${System.currentTimeMillis()}.wav")
                    out.writeBytes(bytes)
                    out to resolved
                }
            }.onFailure {
                neuralTtsCooldownUntilMs = SystemClock.elapsedRealtime() + 2 * 60 * 1000L
            }.getOrNull()
        }

    private fun attachVisualizer(audioSessionId: Int) {
        releaseVisualizer()
        val hasAudioPerm = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
        if (!hasAudioPerm || audioSessionId == 0) return

        runCatching {
            val captureSize = Visualizer.getCaptureSizeRange().firstOrNull() ?: return
            val viz = Visualizer(audioSessionId).apply {
                this.captureSize = captureSize
                setDataCaptureListener(object : Visualizer.OnDataCaptureListener {
                    override fun onWaveFormDataCapture(
                        visualizer: Visualizer?,
                        waveform: ByteArray?,
                        samplingRate: Int
                    ) {
                        if (waveform == null || waveform.isEmpty()) return
                        var sumSq = 0.0
                        for (b in waveform) {
                            val sample = ((b.toInt() and 0xFF) - 128) / 128.0
                            sumSq += sample * sample
                        }
                        val rms = sqrt(sumSq / waveform.size).toFloat()
                        VoiceForegroundService.updateAudioRms((rms * 3.2f).coerceIn(0f, 1f))
                    }

                    override fun onFftDataCapture(
                        visualizer: Visualizer?,
                        fft: ByteArray?,
                        samplingRate: Int
                    ) = Unit
                }, Visualizer.getMaxCaptureRate() / 2, true, false)
                enabled = true
            }
            visualizer = viz
        }
    }

    private fun releaseVisualizer() {
        runCatching {
            visualizer?.enabled = false
            visualizer?.release()
        }
        visualizer = null
        VoiceForegroundService.updateAudioRms(0f)
    }

    private suspend fun playWavFileSuspend(
        file: File,
        epoch: Long,
        onStarted: () -> Unit
    ): Boolean =
        suspendCancellableCoroutine { cont ->
            if (epoch != speechEpoch.get()) {
                file.delete()
                if (cont.isActive) cont.resume(false)
                return@suspendCancellableCoroutine
            }
            runCatching {
                val player = MediaPlayer().apply {
                    setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_ASSISTANT)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build()
                    )
                    setDataSource(file.absolutePath)
                    setOnPreparedListener { mp ->
                        if (epoch != speechEpoch.get()) {
                            mp.release()
                            file.delete()
                            if (cont.isActive) cont.resume(false)
                            return@setOnPreparedListener
                        }
                        runCatching {
                            mp.playbackParams = PlaybackParams().apply {
                                speed = speechRate
                                pitch = 1.0f
                            }
                        }
                        _isSpeaking.value = true
                        attachVisualizer(mp.audioSessionId)
                        onStarted()
                        mp.start()
                    }
                    setOnCompletionListener { mp ->
                        releaseVisualizer()
                        mp.release()
                        file.delete()
                        if (mediaPlayer === mp) mediaPlayer = null
                        if (cont.isActive) cont.resume(true)
                    }
                    setOnErrorListener { mp, _, _ ->
                        releaseVisualizer()
                        mp.release()
                        file.delete()
                        if (mediaPlayer === mp) mediaPlayer = null
                        if (cont.isActive) cont.resume(false)
                        true
                    }
                    prepareAsync()
                }
                mediaPlayer = player
                cont.invokeOnCancellation {
                    releaseVisualizer()
                    runCatching {
                        player.stop()
                        player.release()
                    }
                    file.delete()
                }
            }.onFailure {
                releaseVisualizer()
                file.delete()
                if (cont.isActive) cont.resume(false)
            }
        }

    private fun speakOfflineFallback(text: String, epoch: Long = speechEpoch.get()) {
        if (epoch != speechEpoch.get()) return
        if (!offlineReady) {
            // TextToSpeech initialization is asynchronous. Queue the fallback instead of
            // silently dropping the first reply when Gemini TTS is unavailable or quota-limited.
            pendingOfflineText = text
            pendingOfflineEpoch = epoch
            return
        }
        val hasDevanagari = text.any { it in '\u0900'..'\u097F' }
        selectOfflineIndianFemaleVoice(preferHindi = hasDevanagari)
        val result = tts?.speak(
            text,
            TextToSpeech.QUEUE_FLUSH,
            Bundle(),
            "jarvis_${System.currentTimeMillis()}"
        ) ?: TextToSpeech.ERROR
        if (result == TextToSpeech.ERROR) {
            _isSpeaking.value = false
            onSpeechFinishedCallback?.invoke()
        }
    }

    private fun selectOfflineIndianFemaleVoice(preferHindi: Boolean) {
        val engine = tts ?: return
        val voices = engine.voices?.toList().orEmpty()
        val targetLocale = if (preferHindi) Locale("hi", "IN") else Locale("en", "IN")
        val bestFemaleVoice: Voice? = voices
            .filter { v -> v.locale.language == targetLocale.language && (v.locale.country == "IN" || v.locale.country.isEmpty()) }
            .sortedByDescending { v ->
                var s = 0
                val n = v.name.lowercase()
                if (listOf("female", "hie", "hia", "ena", "end", "swara", "lekha", "heera", "aditi", "neerja").any { n.contains(it) }) s += 50
                if (listOf("male", "hid", "hib", "enc", "prabhat", "madhur").any { n.contains(it) }) s -= 40
                if (!v.isNetworkConnectionRequired) s += 20
                s
            }
            .firstOrNull()

        if (bestFemaleVoice != null) {
            engine.voice = bestFemaleVoice
        } else {
            engine.language = targetLocale
        }
    }

    fun stopImmediately() {
        speechEpoch.incrementAndGet()
        pendingOfflineText = null
        activeSpeakJob?.cancel()
        activeSpeakJob = null
        activeCall?.cancel()
        activeCall = null
        releaseVisualizer()
        runCatching {
            mediaPlayer?.stop()
            mediaPlayer?.release()
        }
        mediaPlayer = null
        tts?.stop()
        _isSpeaking.value = false
    }

    fun shutdown() {
        stopImmediately()
        tts?.shutdown()
        tts = null
    }
}
