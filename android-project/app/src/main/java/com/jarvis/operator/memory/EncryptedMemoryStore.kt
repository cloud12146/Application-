package com.jarvis.operator.memory

import android.content.Context
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.jarvis.operator.safety.SafetyPolicyEngine
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

@Serializable
data class TaskHistoryEntry(
    val id: String,
    val command: String,
    val toolUsed: String,
    val status: String,
    val evidence: String,
    val timestampMs: Long
)

@Serializable
data class ReminderEntry(
    val id: String,
    val title: String,
    val triggerAtText: String,
    val createdAtMs: Long
)

@Serializable
data class JarvisPersonalMemory(
    val preferredLanguageStyle: String = "Hinglish (Natural)",
    val contactAliases: Map<String, String> = mapOf("mummy" to "Maa", "papa" to "Dad"),
    val appUsageCounts: Map<String, Int> = emptyMap(),
    val conversationHistory: List<String> = emptyList(),
    val taskHistory: List<TaskHistoryEntry> = emptyList(),
    val reminders: List<ReminderEntry> = emptyList()
)

/**
 * Module 7: Personal Memory & Identity
 * - Uses Jetpack Security MasterKey (AES256_GCM) + EncryptedSharedPreferences
 * - Stores aliases, preferences, frequent apps, conversation/task history, reminders
 * - Provides full user-controlled inspection, selective delete, and total wipe
 */
class EncryptedMemoryStore(context: Context) {

    private val json = Json { ignoreUnknownKeys = true; prettyPrint = false }

    private val masterKey = MasterKey.Builder(context)
        .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
        .build()

    private val prefs = EncryptedSharedPreferences.create(
        context,
        "jarvis_encrypted_memory_v1",
        masterKey,
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
    )

    fun load(): JarvisPersonalMemory {
        val raw = prefs.getString(KEY_MEMORY_JSON, null) ?: return JarvisPersonalMemory()
        return runCatching { json.decodeFromString<JarvisPersonalMemory>(raw) }
            .getOrDefault(JarvisPersonalMemory())
    }

    private fun save(memory: JarvisPersonalMemory) {
        prefs.edit().putString(KEY_MEMORY_JSON, json.encodeToString(memory)).apply()
    }

    fun setAlias(alias: String, contactDisplayName: String) {
        val current = load()
        val updated = current.copy(
            contactAliases = current.contactAliases + (alias.trim().lowercase() to contactDisplayName.trim())
        )
        save(updated)
    }

    fun removeAlias(alias: String) {
        val current = load()
        save(current.copy(contactAliases = current.contactAliases - alias.trim().lowercase()))
    }

    fun recordAppLaunch(packageName: String) {
        val current = load()
        val prev = current.appUsageCounts[packageName] ?: 0
        save(current.copy(appUsageCounts = current.appUsageCounts + (packageName to prev + 1)))
    }

    fun recordTask(command: String, toolUsed: String, status: String, evidence: String) {
        val safeCommand = SafetyPolicyEngine.redactSensitiveTokens(command)
        val safeEvidence = SafetyPolicyEngine.redactSensitiveTokens(evidence)
        val current = load()
        val entry = TaskHistoryEntry(
            id = "task_${System.currentTimeMillis()}",
            command = safeCommand,
            toolUsed = toolUsed,
            status = status,
            evidence = safeEvidence,
            timestampMs = System.currentTimeMillis()
        )
        val updatedTasks = (listOf(entry) + current.taskHistory).take(50)
        val updatedConv = (listOf("You: $safeCommand", "JARVIS: $safeEvidence") + current.conversationHistory).take(40)
        save(current.copy(taskHistory = updatedTasks, conversationHistory = updatedConv))
    }

    fun addReminder(title: String, triggerAtText: String) {
        val current = load()
        val reminder = ReminderEntry(
            id = "rem_${System.currentTimeMillis()}",
            title = title,
            triggerAtText = triggerAtText,
            createdAtMs = System.currentTimeMillis()
        )
        save(current.copy(reminders = listOf(reminder) + current.reminders))
    }

    fun clearAllMemory() {
        prefs.edit().clear().apply()
    }

    companion object {
        private const val KEY_MEMORY_JSON = "memory_payload"
    }
}
