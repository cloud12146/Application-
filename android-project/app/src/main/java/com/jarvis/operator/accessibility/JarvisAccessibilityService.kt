package com.jarvis.operator.accessibility

import android.accessibilityservice.AccessibilityService
import android.os.Bundle
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import com.jarvis.operator.safety.SafetyPolicyEngine
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

data class UiNodeSummary(
    val className: String,
    val text: String,
    val contentDescription: String,
    val viewId: String,
    val clickable: Boolean,
    val editable: Boolean,
    val scrollable: Boolean,
    val isPassword: Boolean
)

/**
 * Module 3: Screen Understanding & Authorized Accessibility Operator
 * - Explicitly opt-in via Android Settings > Accessibility
 * - Reads UI tree only on active user-authorized commands
 * - Blocks reading/typing inside password fields or restricted banking packages
 * - Supports clicking buttons, entering text, scrolling, and verifying success/error messages
 */
class JarvisAccessibilityService : AccessibilityService() {

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
        _isConnected.value = true
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null) return
        val pkg = event.packageName?.toString().orEmpty()
        if (isSensitivePackage(pkg)) {
            _currentScreenPackage.value = pkg
            _visibleNodes.value = emptyList()
            return
        }
        _currentScreenPackage.value = pkg
        if (operatorArmed) {
            captureCurrentUiTree()
        }
    }

    override fun onInterrupt() {
        operatorArmed = false
    }

    override fun onDestroy() {
        super.onDestroy()
        instance = null
        _isConnected.value = false
    }

    fun captureCurrentUiTree(): List<UiNodeSummary> {
        val root = rootInActiveWindow ?: return emptyList()
        val pkg = root.packageName?.toString().orEmpty()
        if (isSensitivePackage(pkg)) return emptyList()

        val collected = mutableListOf<UiNodeSummary>()
        traverseNode(root, collected)
        _visibleNodes.value = collected
        return collected
    }

    private fun traverseNode(node: AccessibilityNodeInfo?, out: MutableList<UiNodeSummary>) {
        if (node == null || out.size >= 80) return
        // Hard privacy guard: never read password / OTP protected inputs
        if (!node.isPassword) {
            val rawText = node.text?.toString().orEmpty()
            val safeText = SafetyPolicyEngine.redactSensitiveTokens(rawText)
            val desc = node.contentDescription?.toString().orEmpty()
            if (safeText.isNotBlank() || desc.isNotBlank() || node.isClickable || node.isEditable) {
                out.add(
                    UiNodeSummary(
                        className = node.className?.toString()?.substringAfterLast('.') ?: "View",
                        text = safeText,
                        contentDescription = desc,
                        viewId = node.viewIdResourceName ?: "",
                        clickable = node.isClickable,
                        editable = node.isEditable,
                        scrollable = node.isScrollable,
                        isPassword = false
                    )
                )
            }
        }
        for (i in 0 until node.childCount) {
            traverseNode(node.getChild(i), out)
        }
    }

    fun findAndClickByLabelOrId(labelOrId: String): Boolean {
        val root = rootInActiveWindow ?: return false
        if (isSensitivePackage(root.packageName?.toString().orEmpty())) return false
        val target = findNodeRecursive(root) { node ->
            !node.isPassword && (
                node.text?.toString()?.contains(labelOrId, ignoreCase = true) == true ||
                    node.contentDescription?.toString()?.contains(labelOrId, ignoreCase = true) == true ||
                    node.viewIdResourceName?.contains(labelOrId, ignoreCase = true) == true
                )
        } ?: return false

        var clickableNode: AccessibilityNodeInfo? = target
        while (clickableNode != null && !clickableNode.isClickable) {
            clickableNode = clickableNode.parent
        }
        return clickableNode?.performAction(AccessibilityNodeInfo.ACTION_CLICK) ?: false
    }

    fun enterTextInFocusedOrFirstEditable(text: String): Boolean {
        val root = rootInActiveWindow ?: return false
        if (isSensitivePackage(root.packageName?.toString().orEmpty())) return false
        val editable = findNodeRecursive(root) { it.isEditable && !it.isPassword } ?: return false
        val args = Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
        }
        return editable.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
    }

    fun scrollForward(): Boolean {
        val root = rootInActiveWindow ?: return false
        val scrollable = findNodeRecursive(root) { it.isScrollable } ?: return false
        return scrollable.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD)
    }

    fun scrollBackward(): Boolean {
        val root = rootInActiveWindow ?: return false
        val scrollable = findNodeRecursive(root) { it.isScrollable } ?: return false
        return scrollable.performAction(AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD)
    }

    fun performSystemNavigation(actionType: String): Boolean {
        val code = when (actionType.lowercase()) {
            "home" -> GLOBAL_ACTION_HOME
            "back" -> GLOBAL_ACTION_BACK
            "recents" -> GLOBAL_ACTION_RECENTS
            "notifications" -> GLOBAL_ACTION_NOTIFICATIONS
            "quick_settings" -> GLOBAL_ACTION_QUICK_SETTINGS
            "power_dialog" -> GLOBAL_ACTION_POWER_DIALOG
            "lock_screen" -> if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.P) {
                GLOBAL_ACTION_LOCK_SCREEN
            } else {
                return false
            }
            "screenshot" -> if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.P) {
                GLOBAL_ACTION_TAKE_SCREENSHOT
            } else {
                return false
            }
            else -> return false
        }
        return performGlobalAction(code)
    }

    private fun findNodeRecursive(
        node: AccessibilityNodeInfo?,
        predicate: (AccessibilityNodeInfo) -> Boolean
    ): AccessibilityNodeInfo? {
        if (node == null) return null
        if (predicate(node)) return node
        for (i in 0 until node.childCount) {
            val found = findNodeRecursive(node.getChild(i), predicate)
            if (found != null) return found
        }
        return null
    }

    private fun isSensitivePackage(pkg: String): Boolean {
        val lower = pkg.lowercase()
        return listOf("upi", "gpay", "nbu.paisa", "paytm", "phonepe", "bank", "settings", "packageinstaller")
            .any { lower.contains(it) }
    }

    companion object {
        @Volatile
        var instance: JarvisAccessibilityService? = null
            private set

        @Volatile
        var operatorArmed: Boolean = false

        private val _isConnected = MutableStateFlow(false)
        val isConnected: StateFlow<Boolean> = _isConnected.asStateFlow()

        private val _currentScreenPackage = MutableStateFlow("")
        val currentScreenPackage: StateFlow<String> = _currentScreenPackage.asStateFlow()

        private val _visibleNodes = MutableStateFlow<List<UiNodeSummary>>(emptyList())
        val visibleNodes: StateFlow<List<UiNodeSummary>> = _visibleNodes.asStateFlow()
    }
}
