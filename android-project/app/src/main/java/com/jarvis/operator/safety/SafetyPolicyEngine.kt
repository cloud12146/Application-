package com.jarvis.operator.safety

enum class RiskCategory {
    SAFE_READ_OR_LAUNCH,
    NEEDS_CONFIRMATION_MESSAGE_AMBIGUOUS,
    NEEDS_CONFIRMATION_OUTGOING_CALL,
    NEEDS_CONFIRMATION_FINANCIAL,
    NEEDS_CONFIRMATION_DELETE_FILE,
    NEEDS_CONFIRMATION_PUBLISH_POST,
    NEEDS_CONFIRMATION_SHARE_PRIVATE,
    NEEDS_CONFIRMATION_APP_INSTALL_UNINSTALL,
    NEEDS_CONFIRMATION_SECURITY_SETTINGS
}

data class SafetyAssessment(
    val allowedToProceedDirectly: Boolean,
    val requiresUserConfirmation: Boolean,
    val blockedOutright: Boolean = false,
    val riskCategory: RiskCategory,
    val reason: String,
    val confirmationPrompt: String? = null
)

/**
 * Module 8: Safety & User Control Policy Engine
 * - Enforces owner confirmation for sensitive actions
 * - Blocks collection or forwarding of passwords, OTPs, and auth tokens
 */
object SafetyPolicyEngine {

    private val otpOrSecretPatterns = listOf(
        Regex("\\b\\d{4,8}\\b(?=.*(otp|verification|pin|cvv|code))", RegexOption.IGNORE_CASE),
        Regex("(otp|one time password|mpin|upi pin|cvv|password|passwd|secret token|bearer)\\s*[:=]?\\s*\\S+", RegexOption.IGNORE_CASE)
    )

    fun redactSensitiveTokens(text: String): String {
        var sanitized = text
        for (pattern in otpOrSecretPatterns) {
            sanitized = pattern.replace(sanitized, "[REDACTED_CREDENTIAL]")
        }
        return sanitized
    }

    fun containsCredentialOrOtp(text: String): Boolean {
        val lower = text.lowercase()
        val keywords = listOf("otp", "mpin", "upi pin", "cvv", "password", "auth token", "secret key")
        return keywords.any { lower.contains(it) }
    }

    fun evaluateCommand(
        rawCommand: String,
        toolName: String,
        recipientAmbiguous: Boolean = false
    ): SafetyAssessment {
        val lower = rawCommand.lowercase()

        if (containsCredentialOrOtp(lower) && (lower.contains("read") || lower.contains("padho") || lower.contains("save") || lower.contains("bhejo"))) {
            return SafetyAssessment(
                allowedToProceedDirectly = false,
                requiresUserConfirmation = false,
                blockedOutright = true,
                riskCategory = RiskCategory.NEEDS_CONFIRMATION_SECURITY_SETTINGS,
                reason = "JARVIS never reads, stores, or transmits passwords, OTPs, PINs, or authentication tokens."
            )
        }

        if (listOf("pay", "gpay", "upi", "rupaye", "rupees", "transfer", "paise", "bhim", "phonepe", "paytm").any { lower.contains(it) }) {
            return SafetyAssessment(
                allowedToProceedDirectly = false,
                requiresUserConfirmation = true,
                riskCategory = RiskCategory.NEEDS_CONFIRMATION_FINANCIAL,
                reason = "Financial transactions and UPI payments require explicit manual confirmation.",
                confirmationPrompt = "Confirm financial action? JARVIS will never execute payments automatically without your tap."
            )
        }

        if (listOf("delete", "hatao", "mita", "remove file", "trash").any { lower.contains(it) }) {
            return SafetyAssessment(
                allowedToProceedDirectly = false,
                requiresUserConfirmation = true,
                riskCategory = RiskCategory.NEEDS_CONFIRMATION_DELETE_FILE,
                reason = "Deleting files is irreversible and requires owner approval.",
                confirmationPrompt = "Allow JARVIS to proceed with file deletion confirmation?"
            )
        }

        if (listOf("post", "publish", "story", "reel upload", "tweet").any { lower.contains(it) }) {
            return SafetyAssessment(
                allowedToProceedDirectly = false,
                requiresUserConfirmation = true,
                riskCategory = RiskCategory.NEEDS_CONFIRMATION_PUBLISH_POST,
                reason = "Publishing public social posts requires explicit confirmation.",
                confirmationPrompt = "Confirm publishing content before JARVIS opens the composer?"
            )
        }

        if (listOf("uninstall", "install apk", "install app").any { lower.contains(it) }) {
            return SafetyAssessment(
                allowedToProceedDirectly = false,
                requiresUserConfirmation = true,
                riskCategory = RiskCategory.NEEDS_CONFIRMATION_APP_INSTALL_UNINSTALL,
                reason = "Installing or uninstalling applications requires owner confirmation.",
                confirmationPrompt = "Confirm app package installation/removal?"
            )
        }

        if (listOf("security setting", "lock screen", "fingerprint", "biometric", "admin", "permission setting").any { lower.contains(it) }) {
            return SafetyAssessment(
                allowedToProceedDirectly = false,
                requiresUserConfirmation = true,
                riskCategory = RiskCategory.NEEDS_CONFIRMATION_SECURITY_SETTINGS,
                reason = "Changing Android security settings requires owner confirmation.",
                confirmationPrompt = "Open security settings for your manual review?"
            )
        }

        val isBareSelfCallPrompt = lower.contains("mujhe call") || lower.contains("call me") || lower.contains("call myself") || lower.contains("मुझे कॉल")
        if (toolName == "place_phone_call" && !isBareSelfCallPrompt) {
            return SafetyAssessment(
                allowedToProceedDirectly = false,
                requiresUserConfirmation = true,
                riskCategory = RiskCategory.NEEDS_CONFIRMATION_OUTGOING_CALL,
                reason = "Outgoing phone calls must be confirmed by the owner before dialing.",
                confirmationPrompt = "Confirm outgoing call before dialing?"
            )
        }

        if (recipientAmbiguous || toolName == "send_whatsapp_message") {
            return SafetyAssessment(
                allowedToProceedDirectly = false,
                requiresUserConfirmation = true,
                riskCategory = RiskCategory.NEEDS_CONFIRMATION_MESSAGE_AMBIGUOUS,
                reason = if (recipientAmbiguous) {
                    "Multiple matching contacts found. Please select and confirm the exact recipient."
                } else {
                    "Verify recipient and drafted message before sending."
                },
                confirmationPrompt = "Confirm recipient and message text before opening WhatsApp."
            )
        }

        return SafetyAssessment(
            allowedToProceedDirectly = true,
            requiresUserConfirmation = false,
            riskCategory = RiskCategory.SAFE_READ_OR_LAUNCH,
            reason = "Authorized low-risk device action."
        )
    }
}
