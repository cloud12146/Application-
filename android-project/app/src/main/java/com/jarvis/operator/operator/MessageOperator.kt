package com.jarvis.operator.operator

import android.content.Context
import android.content.Intent
import android.net.Uri
import com.jarvis.operator.accessibility.JarvisAccessibilityService
import com.jarvis.operator.contact.ContactIntelligenceEngine
import com.jarvis.operator.contact.ContactPerson
import com.jarvis.operator.notifications.JarvisNotificationListenerService

enum class DeliveryEvidenceState {
    SENT_VERIFIED_BY_NOTIFICATION_REPLY,
    OPENED_PREFILLED_FOR_USER_CONFIRMATION,
    BLOCKED_OR_AMBIGUOUS,
    FAILED_WITH_REASON
}

data class MessageOperationResult(
    val state: DeliveryEvidenceState,
    val recipient: ContactPerson?,
    val preparedText: String,
    val evidence: String
)

/**
 * Module 4: Complete Message Operator
 * - Resolves contact + WhatsApp capability
 * - Uses official RemoteInput direct-reply when replying to an active notification
 * - Otherwise opens WhatsApp chat via official wa.me deep link with prefilled message
 * - Never claims delivery without verified API/UI evidence
 */
class MessageOperator(
    private val context: Context,
    private val contactEngine: ContactIntelligenceEngine
) {

    fun prepareAndSendWhatsApp(
        recipientQuery: String,
        messageText: String,
        aliases: Map<String, String>,
        preferNotificationReply: Boolean = false
    ): MessageOperationResult {
        val matches = contactEngine.search(recipientQuery, aliases)
        if (matches.isEmpty()) {
            return MessageOperationResult(
                state = DeliveryEvidenceState.FAILED_WITH_REASON,
                recipient = null,
                preparedText = messageText,
                evidence = "No saved contact matched '$recipientQuery'."
            )
        }
        if (matches.size > 1 && matches[0].displayName.lowercase() != recipientQuery.lowercase()) {
            return MessageOperationResult(
                state = DeliveryEvidenceState.BLOCKED_OR_AMBIGUOUS,
                recipient = null,
                preparedText = messageText,
                evidence = "Multiple contacts match '$recipientQuery': ${matches.take(3).joinToString { it.displayName }}. Confirmation required."
            )
        }

        val person = matches.first()
        val targetPhone = person.phoneNumbers.firstOrNull { it.hasWhatsApp } ?: person.phoneNumbers.firstOrNull()
        if (targetPhone == null) {
            return MessageOperationResult(
                state = DeliveryEvidenceState.FAILED_WITH_REASON,
                recipient = person,
                preparedText = messageText,
                evidence = "Contact '${person.displayName}' has no valid phone number."
            )
        }

        // 1. If replying to an active notification and RemoteInput is available, execute verified direct reply
        if (preferNotificationReply) {
            val listener = JarvisNotificationListenerService.instance
            if (listener != null) {
                val replyResult = listener.replyToSender(person.displayName, messageText)
                if (replyResult.isSuccess) {
                    return MessageOperationResult(
                        state = DeliveryEvidenceState.SENT_VERIFIED_BY_NOTIFICATION_REPLY,
                        recipient = person,
                        preparedText = messageText,
                        evidence = replyResult.getOrDefault("Reply dispatched via Android RemoteInput.")
                    )
                }
            }
        }

        // 2. Official Android Intent: open WhatsApp conversation prefilled for user tap/confirmation
        val digitsOnly = targetPhone.normalizedE164.filter { it.isDigit() }
        val encodedText = Uri.encode(messageText)
        val waUri = Uri.parse("https://wa.me/$digitsOnly?text=$encodedText")
        val waIntent = Intent(Intent.ACTION_VIEW, waUri).apply {
            setPackage("com.whatsapp")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }

        return runCatching {
            context.startActivity(waIntent)
            val a11yAvailable = JarvisAccessibilityService.instance != null
            MessageOperationResult(
                state = DeliveryEvidenceState.OPENED_PREFILLED_FOR_USER_CONFIRMATION,
                recipient = person,
                preparedText = messageText,
                evidence = if (a11yAvailable) {
                    "Opened WhatsApp chat for ${person.displayName} (${targetPhone.normalizedE164}) with prefilled message. Tap Send to confirm delivery."
                } else {
                    "Opened WhatsApp chat for ${person.displayName} (${targetPhone.normalizedE164}) via official Intent with prefilled message for user confirmation."
                }
            )
        }.getOrElse { err ->
            MessageOperationResult(
                state = DeliveryEvidenceState.FAILED_WITH_REASON,
                recipient = person,
                preparedText = messageText,
                evidence = "Could not open WhatsApp: ${err.localizedMessage}"
            )
        }
    }
}
