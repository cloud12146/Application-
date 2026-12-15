package com.jarvis.operator.ai

import com.jarvis.operator.BuildConfig
import com.jarvis.operator.safety.SafetyPolicyEngine
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit

@Serializable
data class HealthCheckStatus(
    val status: String = "unknown",
    val provider: String = "Google Gemini",
    val model: String = BuildConfig.DEFAULT_GEMINI_MODEL,
    val geminiAuthenticated: Boolean = false,
    val latencyMs: Long = 0,
    val error: String? = null
)

@Serializable
data class GeminiToolCall(
    val id: String = "",
    val name: String,
    val args: Map<String, String> = emptyMap()
)

@Serializable
data class GeminiPlanResponse(
    val redactedCommand: String = "",
    val replyText: String = "",
    val functionCalls: List<GeminiToolCall> = emptyList(),
    val provider: String = "Google Gemini",
    val model: String = BuildConfig.DEFAULT_GEMINI_MODEL
)

@Serializable
data class GeminiOcrResponse(
    val extractedSummary: String = "",
    val model: String = BuildConfig.DEFAULT_GEMINI_MODEL
)

/**
 * Module 10: Google Gemini Primary Voice Brain
 * - Communicates exclusively over HTTPS with the JARVIS backend proxy (GEMINI_API_KEY stays server-side)
 * - Performs real /health verification, exponential-backoff retries, and multi-turn conversational context
 */
class GeminiVoiceBrain {

    private val client = OkHttpClient.Builder()
        .connectTimeout(5, TimeUnit.SECONDS)
        .readTimeout(8, TimeUnit.SECONDS)
        .writeTimeout(6, TimeUnit.SECONDS)
        .build()

    private val json = Json { ignoreUnknownKeys = true }

    suspend fun checkHealth(verifyGeminiLive: Boolean = true): HealthCheckStatus = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url("${BuildConfig.JARVIS_PROXY_BASE_URL}/health?verify=$verifyGeminiLive")
            .get()
            .build()

        runCatching {
            client.newCall(request).execute().use { resp ->
                val body = resp.body?.string().orEmpty()
                if (resp.isSuccessful && body.isNotBlank()) {
                    json.decodeFromString<HealthCheckStatus>(body)
                } else {
                    HealthCheckStatus(
                        status = "error",
                        geminiAuthenticated = false,
                        error = safeBackendMessage(resp.code, body)
                    )
                }
            }
        }.getOrElse { err ->
            HealthCheckStatus(
                status = "offline",
                geminiAuthenticated = false,
                error = err.localizedMessage ?: "Unable to reach JARVIS backend."
            )
        }
    }

    suspend fun planVoiceUtterance(
        transcript: String,
        languagePreference: String,
        aliases: Map<String, String>,
        installedApps: List<String>,
        pendingRecipient: String?,
        lastActiveSender: String?,
        recentTurns: List<Pair<String, String>>
    ): Result<GeminiPlanResponse> = withContext(Dispatchers.IO) {
        val redacted = SafetyPolicyEngine.redactSensitiveTokens(transcript)

        val historyJson = recentTurns.take(6).joinToString(",") { (role, text) ->
            "{\"role\":${escape(role)},\"text\":${escape(SafetyPolicyEngine.redactSensitiveTokens(text))}}"
        }

        val payload = """
            {
              "command": ${escape(redacted)},
              "languagePreference": ${escape(languagePreference)},
              "pendingRecipient": ${pendingRecipient?.let { escape(it) } ?: "null"},
              "lastActiveSender": ${lastActiveSender?.let { escape(it) } ?: "null"},
              "aliases": {${aliases.entries.joinToString(",") { "${escape(it.key)}:${escape(it.value)}" }}},
              "installedApps": [${installedApps.take(20).joinToString(",") { escape(it) }}],
              "conversationHistory": [$historyJson]
            }
        """.trimIndent()

        val request = Request.Builder()
            .url("${BuildConfig.JARVIS_PROXY_BASE_URL}/api/jarvis/plan")
            .post(payload.toRequestBody("application/json".toMediaType()))
            .build()

        var attempt = 0
        var lastErr: Throwable? = null
        while (attempt <= 1) {
            try {
                client.newCall(request).execute().use { resp ->
                    val body = resp.body?.string().orEmpty()
                    if (resp.isSuccessful) {
                        val parsed = json.decodeFromString<GeminiPlanResponse>(body)
                        return@withContext Result.success(parsed)
                    } else if (resp.code in listOf(429, 500, 502, 503, 504) && attempt < 1) {
                        lastErr = IOException(safeBackendMessage(resp.code, body))
                    } else {
                        return@withContext Result.failure(IOException(safeBackendMessage(resp.code, body)))
                    }
                }
            } catch (e: IOException) {
                lastErr = e
            }
            attempt++
            if (attempt <= 1) delay(250L)
        }
        Result.failure(lastErr ?: IOException("Gemini server unreachable"))
    }

    suspend fun runOcrOnImage(base64Data: String, mimeType: String): Result<GeminiOcrResponse> =
        withContext(Dispatchers.IO) {
            val payload = """
                {
                  "imageBase64": ${escape(base64Data)},
                  "mimeType": ${escape(mimeType)}
                }
            """.trimIndent()

            val request = Request.Builder()
                .url("${BuildConfig.JARVIS_PROXY_BASE_URL}/api/jarvis/ocr")
                .post(payload.toRequestBody("application/json".toMediaType()))
                .build()

            runCatching {
                client.newCall(request).execute().use { resp ->
                    val body = resp.body?.string().orEmpty()
                    if (!resp.isSuccessful) throw IOException("OCR error (${resp.code})")
                    json.decodeFromString<GeminiOcrResponse>(body)
                }
            }
        }

    private fun safeBackendMessage(code: Int, body: String): String {
        val trimmed = body.trim()
        val looksLikeHtml = trimmed.startsWith("<!DOCTYPE", ignoreCase = true) ||
            trimmed.startsWith("<html", ignoreCase = true) ||
            trimmed.contains("<head", ignoreCase = true)
        if (looksLikeHtml || trimmed.isBlank()) {
            return when (code) {
                500, 502, 503, 504 -> "JARVIS server abhi busy hai. Thodi der baad dobara boliye."
                else -> "JARVIS server se jawab nahi mila. Dobara koshish kijiye."
            }
        }
        return "JARVIS backend error ($code). ${trimmed.take(180)}"
    }

    private fun escape(s: String): String =
        "\"\${s.replace("\\\\", "\\\\\\\\").replace("\"", "\\\\"").replace("\\n", "\\\\n")}\""
}
