package com.jarvis.operator.notifications

import android.app.Notification
import android.app.RemoteInput
import android.content.Intent
import android.os.Bundle
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import com.jarvis.operator.safety.SafetyPolicyEngine
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

data class CapturedNotification(
    val key: String,
    val packageName: String,
    val appLabel: String,
    val sender: String,
    val messagePreview: String,
    val timestampMs: Long,
    val canDirectReply: Boolean
)

/**
 * Module 4 & 5: Notification Reader & Official RemoteInput Direct-Reply Operator
 * - Summarizes unread notifications while redacting OTPs/passwords
 * - Supports replying to supported messaging notifications via Android RemoteInput
 */
class JarvisNotificationListenerService : NotificationListenerService() {

    override fun onListenerConnected() {
        super.onListenerConnected()
        instance = this
        refreshNotifications()
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        super.onNotificationPosted(sbn)
        refreshNotifications()
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification?) {
        super.onNotificationRemoved(sbn)
        refreshNotifications()
    }

    override fun onListenerDisconnected() {
        super.onListenerDisconnected()
        instance = null
    }

    fun refreshNotifications() {
        val active = activeNotifications ?: return
        val items = active
            .filter { it.packageName != packageName && !it.isOngoing }
            .mapNotNull { sbn ->
                val extras = sbn.notification.extras
                val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
                val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString().orEmpty()
                if (title.isBlank() && text.isBlank()) return@mapNotNull null

                // Never surface OTP or banking authentication codes in summaries
                val safePreview = SafetyPolicyEngine.redactSensitiveTokens(text)
                val hasReply = findReplyAction(sbn.notification) != null
                CapturedNotification(
                    key = sbn.key,
                    packageName = sbn.packageName,
                    appLabel = sbn.packageName.substringAfterLast('.'),
                    sender = title,
                    messagePreview = safePreview,
                    timestampMs = sbn.postTime,
                    canDirectReply = hasReply
                )
            }
            .sortedByDescending { it.timestampMs }

        _unreadNotifications.value = items
    }

    fun replyToSender(senderQuery: String, replyText: String): Result<String> {
        val active = activeNotifications ?: return Result.failure(IllegalStateException("Notification access not active"))
        val match = active.firstOrNull { sbn ->
            val title = sbn.notification.extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
            title.contains(senderQuery, ignoreCase = true)
        } ?: return Result.failure(IllegalStateException("No active notification from $senderQuery"))

        val action = findReplyAction(match.notification)
            ?: return Result.failure(IllegalStateException("Notification from $senderQuery does not support direct reply"))

        val remoteInput = action.remoteInputs?.firstOrNull()
            ?: return Result.failure(IllegalStateException("Missing RemoteInput handle"))

        val intent = Intent()
        val bundle = Bundle().apply {
            putCharSequence(remoteInput.resultKey, replyText)
        }
        RemoteInput.addResultsToIntent(arrayOf(remoteInput), intent, bundle)
        action.actionIntent.send(this, 0, intent)
        return Result.success("Sent direct notification reply to $senderQuery via Android RemoteInput")
    }

    private fun findReplyAction(notification: Notification): Notification.Action? {
        return notification.actions?.firstOrNull { action ->
            action.remoteInputs?.isNotEmpty() == true
        }
    }

    companion object {
        @Volatile
        var instance: JarvisNotificationListenerService? = null
            private set

        private val _unreadNotifications = MutableStateFlow<List<CapturedNotification>>(emptyList())
        val unreadNotifications: StateFlow<List<CapturedNotification>> = _unreadNotifications.asStateFlow()
    }
}
