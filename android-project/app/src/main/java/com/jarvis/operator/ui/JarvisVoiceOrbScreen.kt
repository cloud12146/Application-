package com.jarvis.operator.ui

import androidx.compose.animation.core.*
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.jarvis.operator.ai.HealthCheckStatus
import com.jarvis.operator.safety.SafetyAssessment
import com.jarvis.operator.setup.AndroidPermissionStatusItem
import com.jarvis.operator.setup.PhoneConnectionSnapshot
import com.jarvis.operator.setup.SetupActionType
import com.jarvis.operator.voice.FemaleVoiceOption
import com.jarvis.operator.voice.TtsEngineDiagnostics
import com.jarvis.operator.voice.VoiceSessionMode
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin

/**
 * Module 5, 10 & 11: Premium Siri-Inspired Glassmorphic Voice Orb, Setup Wizard, Permission Dashboard & Settings
 * - ZERO text input fields, ZERO manual Orb/mic/talk buttons, ZERO demo command or TTS test buttons
 * - Purely hands-free states driven by REAL mic / TTS audio RMS levels
 * - Fluid blue, violet, cyan & subtle magenta gradients + orbital particles + glass specular reflection
 */
@Composable
fun JarvisVoiceOrbScreen(
    mode: VoiceSessionMode,
    audioRms: Float,
    lastTranscript: String,
    lastSpokenReply: String,
    lastLatencySummary: String?,
    micPermissionGranted: Boolean,
    voiceOption: FemaleVoiceOption,
    speechRate: Float,
    speechPitch: Float,
    languagePreference: String,
    darkTheme: Boolean,
    healthStatus: HealthCheckStatus,
    connectionSnapshot: PhoneConnectionSnapshot,
    installedAppsCount: Int,
    contactsCount: Int,
    ttsDiagnostics: TtsEngineDiagnostics,
    showSetupWizard: Boolean,
    pendingSafety: SafetyAssessment?,
    onToggleTheme: () -> Unit,
    onOpenAppSettings: () -> Unit,
    onApplyAllPermissions: () -> Unit,
    onSelectVoice: (FemaleVoiceOption) -> Unit,
    onUpdateSpeed: (Float) -> Unit,
    onUpdatePitch: (Float) -> Unit,
    onCycleLanguage: () -> Unit,
    onCheckHealth: () -> Unit,
    onPickImageForOcr: () -> Unit,
    onRunPermissionAction: (AndroidPermissionStatusItem) -> Unit,
    onRefreshPermissions: () -> Unit,
    onOpenSetupWizard: () -> Unit,
    onCloseSetupWizard: () -> Unit,
    onClearMemory: () -> Unit,
    onConfirmSafety: () -> Unit,
    onCancelSafety: () -> Unit
) {
    var showSettings by remember { mutableStateOf(false) }
    var showPermissionsDashboard by remember { mutableStateOf(false) }

    val bgColor = if (darkTheme) Color(0xFF050812) else Color(0xFFF3F7FC)
    val fgColor = if (darkTheme) Color(0xFFF1F5F9) else Color(0xFF0F172A)
    val mutedColor = if (darkTheme) Color(0xFF94A3B8) else Color(0xFF475569)
    val cardColor = if (darkTheme) Color(0x660F172A) else Color(0xAAFFFFFF)
    val cardBorder = if (darkTheme) Color(0x22FFFFFF) else Color(0x3394A3B8)

    val infiniteTransition = rememberInfiniteTransition(label = "orb_anim")
    val pulse by infiniteTransition.animateFloat(
        initialValue = 0.96f,
        targetValue = 1.045f,
        animationSpec = infiniteRepeatable(
            animation = tween(
                durationMillis = when (mode) {
                    VoiceSessionMode.ACTIVE_LISTENING -> 900
                    VoiceSessionMode.THINKING -> 1100
                    else -> 2600
                },
                easing = FastOutSlowInEasing
            ),
            repeatMode = RepeatMode.Reverse
        ),
        label = "pulse"
    )
    val rotation by infiniteTransition.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = if (mode == VoiceSessionMode.THINKING) 5500 else 11000, easing = LinearEasing)
        ),
        label = "rotation"
    )

    val stateLabel = when {
        !micPermissionGranted || mode == VoiceSessionMode.PERMISSION_REQUIRED ->
            "Microphone Permission Required"
        mode == VoiceSessionMode.PAUSED ->
            "Listening Paused · Say \"Jarvis suno\" or \"Hey Jarvis\" to resume"
        mode == VoiceSessionMode.ACTIVE_LISTENING ->
            "Always-On Listening · Speak naturally in Hindi, Hinglish, or English"
        mode == VoiceSessionMode.THINKING ->
            "Thinking with Gemini..."
        mode == VoiceSessionMode.SPEAKING ->
            "Speaking · microphone pauses during playback to prevent echo"
        else ->
            "Interrupted · Resuming listening..."
    }

    val isConnected = healthStatus.status == "ok" && healthStatus.geminiAuthenticated

    Surface(
        modifier = Modifier.fillMaxSize().background(bgColor),
        color = bgColor
    ) {
        Column(
            modifier = Modifier.fillMaxSize().padding(horizontal = 24.dp, vertical = 20.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.SpaceBetween
        ) {
            // Minimal Glass Top Bar
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text("JARVIS AI", style = MaterialTheme.typography.titleMedium, color = fgColor)
                    Text(
                        text = if (isConnected) {
                            "Gemini Ready · ${connectionSnapshot.connectedFeaturesCount}/${connectionSnapshot.totalFeaturesCount} Links"
                        } else {
                            "Gemini: ${healthStatus.status}"
                        },
                        style = MaterialTheme.typography.labelSmall,
                        color = if (isConnected) Color(0xFF10B981) else Color(0xFFF59E0B)
                    )
                }

                Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                    IconButton(onClick = { showPermissionsDashboard = true }) {
                        Icon(Icons.Default.VerifiedUser, contentDescription = "Permissions Dashboard", tint = fgColor)
                    }
                    IconButton(onClick = onPickImageForOcr) {
                        Icon(Icons.Default.DocumentScanner, contentDescription = "Scan Image OCR", tint = fgColor)
                    }
                    IconButton(onClick = { showSettings = true }) {
                        Icon(Icons.Default.Settings, contentDescription = "Voice Settings", tint = fgColor)
                    }
                    IconButton(onClick = onToggleTheme) {
                        Icon(
                            if (darkTheme) Icons.Default.LightMode else Icons.Default.DarkMode,
                            contentDescription = "Toggle Light/Dark Mode",
                            tint = fgColor
                        )
                    }
                }
            }

            // Centerpiece Non-Interactive Glassmorphic Siri-Inspired AI Orb
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(20.dp)
            ) {
                Box(
                    modifier = Modifier.size(276.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Canvas(modifier = Modifier.fillMaxSize()) {
                        val center = Offset(size.width / 2f, size.height / 2f)
                        val reactivity = if (mode == VoiceSessionMode.ACTIVE_LISTENING || mode == VoiceSessionMode.SPEAKING) {
                            audioRms * 0.26f
                        } else if (mode == VoiceSessionMode.INTERRUPTED) {
                            -0.06f
                        } else 0f

                        val baseRadius = size.minDimension * 0.29f * pulse * (1f + reactivity)

                        // Volumetric multi-color outer bloom (cyan / violet / magenta)
                        val haloColors = if (mode == VoiceSessionMode.INTERRUPTED) {
                            listOf(Color(0x66F43F5E), Color(0x448B5CF6), Color.Transparent)
                        } else {
                            listOf(Color(0x6622D3EE), Color(0x447C3AED), Color(0x22DB2777), Color.Transparent)
                        }
                        drawCircle(
                            brush = Brush.radialGradient(
                                colors = haloColors,
                                center = center,
                                radius = baseRadius * 1.95f
                            ),
                            radius = baseRadius * 1.95f,
                            center = center
                        )

                        // Orbital micro-particles
                        val particleColors = listOf(
                            Color(0xCC38BDF8),
                            Color(0xCC8B5CF6),
                            Color(0xCC3B82F6),
                            Color(0xBBE879F9)
                        )
                        for (p in 0 until 14) {
                            val dir = if (p % 2 == 0) 1.0 else -1.0
                            val theta = Math.toRadians((p * 25.7) + rotation * dir)
                            val orbit = baseRadius * (1.12f + (p % 4) * 0.11f + audioRms * 0.14f)
                            drawCircle(
                                color = particleColors[p % particleColors.size],
                                radius = (2.2f + (p % 3) * 0.9f),
                                center = Offset(
                                    center.x + (orbit * cos(theta)).toFloat(),
                                    center.y + (orbit * sin(theta)).toFloat()
                                )
                            )
                        }

                        // Reactive real-audio sound-wave ring
                        if (mode == VoiceSessionMode.ACTIVE_LISTENING || mode == VoiceSessionMode.SPEAKING || mode == VoiceSessionMode.THINKING) {
                            val wavePoints = 48
                            for (i in 0 until wavePoints) {
                                val angleRad = Math.toRadians((i * (360.0 / wavePoints)) + rotation)
                                val amp = if (mode == VoiceSessionMode.THINKING) {
                                    6f + 12f * abs(sin(angleRad * 4.0)).toFloat()
                                } else {
                                    4f + (6f + audioRms * 34f) * abs(sin(angleRad * 3.0)).toFloat()
                                }
                                val r1 = baseRadius * 1.12f
                                val r2 = r1 + amp
                                drawLine(
                                    color = when (mode) {
                                        VoiceSessionMode.THINKING -> Color(0xCCA78BFA)
                                        VoiceSessionMode.SPEAKING -> Color(0xCCE879F9)
                                        else -> Color(0xCC22D3EE)
                                    },
                                    start = Offset(center.x + (r1 * cos(angleRad)).toFloat(), center.y + (r1 * sin(angleRad)).toFloat()),
                                    end = Offset(center.x + (r2 * cos(angleRad)).toFloat(), center.y + (r2 * sin(angleRad)).toFloat()),
                                    strokeWidth = 3.2f
                                )
                            }
                        }

                        // Clipped fluid sphere core + glass reflection
                        val spherePath = Path().apply {
                            addOval(
                                androidx.compose.ui.geometry.Rect(
                                    left = center.x - baseRadius,
                                    top = center.y - baseRadius,
                                    right = center.x + baseRadius,
                                    bottom = center.y + baseRadius
                                )
                            )
                        }
                        clipPath(spherePath) {
                            val sweepColors = if (mode == VoiceSessionMode.INTERRUPTED) {
                                listOf(Color(0xFF7C3AED), Color(0xFFDB2777), Color(0xFF2563EB), Color(0xFF7C3AED))
                            } else {
                                listOf(Color(0xFF1D4ED8), Color(0xFF6D28D9), Color(0xFF0891B2), Color(0xFFC026D3), Color(0xFF1D4ED8))
                            }
                            drawCircle(
                                brush = Brush.sweepGradient(colors = sweepColors, center = center),
                                radius = baseRadius,
                                center = center
                            )

                            // Rotating internal plasma highlights
                            val blobColors = listOf(Color(0x9922D3EE), Color(0x88A78BFA), Color(0x77F472B6))
                            for (k in 0..2) {
                                val a = Math.toRadians(rotation * (1 + k * 0.4) + k * 120.0)
                                val bx = center.x + (baseRadius * 0.34f * cos(a)).toFloat()
                                val by = center.y + (baseRadius * 0.28f * sin(a)).toFloat()
                                drawCircle(
                                    brush = Brush.radialGradient(
                                        colors = listOf(blobColors[k], Color.Transparent),
                                        center = Offset(bx, by),
                                        radius = baseRadius * 0.78f
                                    ),
                                    radius = baseRadius * 0.78f,
                                    center = Offset(bx, by)
                                )
                            }

                            // Top-left glass specular reflection
                            val specCenter = Offset(center.x - baseRadius * 0.30f, center.y - baseRadius * 0.34f)
                            drawCircle(
                                brush = Brush.radialGradient(
                                    colors = listOf(Color(0x88FFFFFF), Color(0x22E0F2FE), Color.Transparent),
                                    center = specCenter,
                                    radius = baseRadius * 0.65f
                                ),
                                radius = baseRadius * 0.65f,
                                center = specCenter
                            )
                        }

                        drawCircle(
                            color = if (darkTheme) Color(0x99E0F2FE) else Color(0xCCFFFFFF),
                            radius = baseRadius * 0.99f,
                            center = center,
                            style = Stroke(width = 2.4f)
                        )
                    }

                    Icon(
                        imageVector = when {
                            !micPermissionGranted || mode == VoiceSessionMode.PERMISSION_REQUIRED -> Icons.Default.MicOff
                            mode == VoiceSessionMode.SPEAKING -> Icons.Default.GraphicEq
                            mode == VoiceSessionMode.THINKING -> Icons.Default.AutoAwesome
                            mode == VoiceSessionMode.INTERRUPTED -> Icons.Default.Stop
                            mode == VoiceSessionMode.PAUSED -> Icons.Default.Pause
                            else -> Icons.Default.Mic
                        },
                        contentDescription = "JARVIS AI Voice Orb",
                        tint = Color.White,
                        modifier = Modifier.size(36.dp)
                    )
                }

                // Glassmorphic Voice Caption Card & Permission Guidance
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(cardColor, RoundedCornerShape(20.dp))
                        .border(1.dp, cardBorder, RoundedCornerShape(20.dp))
                        .padding(horizontal = 18.dp, vertical = 14.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text(
                        text = stateLabel,
                        style = MaterialTheme.typography.titleSmall,
                        color = if (!micPermissionGranted || mode == VoiceSessionMode.PERMISSION_REQUIRED) Color(0xFFF59E0B) else Color(0xFF38BDF8),
                        textAlign = TextAlign.Center
                    )

                    if (!micPermissionGranted || mode == VoiceSessionMode.PERMISSION_REQUIRED) {
                        Text(
                            text = "Microphone access is currently denied. On OnePlus Nord 3 Lite (Android 15), go to Settings -> Apps -> JARVIS AI -> Permissions -> Microphone -> Allow only while using the app. JARVIS never simulates microphone input.",
                            style = MaterialTheme.typography.bodySmall,
                            color = mutedColor,
                            textAlign = TextAlign.Center
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(onClick = onApplyAllPermissions) {
                                Text("Grant All Permissions")
                            }
                            OutlinedButton(onClick = onOpenAppSettings) {
                                Text("Open App Settings")
                            }
                        }
                    }

                    if (lastTranscript.isNotBlank()) {
                        Text(
                            text = "\"$lastTranscript\"",
                            style = MaterialTheme.typography.bodyMedium,
                            color = mutedColor,
                            textAlign = TextAlign.Center
                        )
                    }

                    if (lastSpokenReply.isNotBlank()) {
                        Text(
                            text = lastSpokenReply,
                            style = MaterialTheme.typography.bodyLarge,
                            color = fgColor,
                            textAlign = TextAlign.Center
                        )
                    }
                }
            }

            // Hands-Free Voice Status Footer (Zero Manual Click Controls)
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Text(
                    text = "Always-On Voice Conversation · Say \"Jarvis ruko\" to stop · \"Jarvis so jao\" to pause · \"Jarvis suno\" to resume",
                    style = MaterialTheme.typography.labelSmall,
                    color = Color(0xFF38BDF8),
                    textAlign = TextAlign.Center
                )
                Text(
                    text = "${voiceOption.displayName} · $languagePreference · Android 15 Foreground Mic Active While App Is Open",
                    style = MaterialTheme.typography.labelSmall,
                    color = mutedColor,
                    textAlign = TextAlign.Center
                )
            }
        }
    }

    // Automatic Guided Phone Setup Wizard Dialog
    if (showSetupWizard) {
        var wizardStep by remember { mutableIntStateOf(0) }
        val steps = connectionSnapshot.permissions
        val isSummary = wizardStep >= steps.size

        AlertDialog(
            onDismissRequest = onCloseSetupWizard,
            title = {
                Text(
                    if (isSummary) "Phone Connection Complete"
                    else "Setup Step ${wizardStep + 1}/${steps.size}: ${steps[wizardStep].label}"
                )
            },
            text = {
                Column(
                    modifier = Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    if (!isSummary) {
                        val step = steps[wizardStep]
                        Text(
                            text = "Status: ${step.statusText}",
                            style = MaterialTheme.typography.labelLarge,
                            color = if (step.granted) Color(0xFF10B981) else Color(0xFFF59E0B)
                        )
                        Text(step.explanation, style = MaterialTheme.typography.bodySmall)
                        if (!step.granted && step.actionType != SetupActionType.INFO_ONLY) {
                            Button(onClick = { onRunPermissionAction(step) }) {
                                Text("Allow / Open Android Setting")
                            }
                        }
                    } else {
                        Text(
                            "Connected Features: ${connectionSnapshot.connectedFeaturesCount} / ${connectionSnapshot.totalFeaturesCount}",
                            style = MaterialTheme.typography.labelLarge
                        )
                        Text(
                            "Local Apps Scanned: $installedAppsCount · Local Contacts Indexed: $contactsCount",
                            style = MaterialTheme.typography.bodySmall
                        )
                        Text(
                            "Indian Offline TTS Voices: ${ttsDiagnostics.availableIndianVoices.size}",
                            style = MaterialTheme.typography.bodySmall
                        )
                    }
                }
            },
            confirmButton = {
                if (!isSummary) {
                    Button(onClick = {
                        onRefreshPermissions()
                        wizardStep++
                    }) { Text("Continue") }
                } else {
                    Button(onClick = onCloseSetupWizard) { Text("Finish") }
                }
            },
            dismissButton = {
                if (!isSummary) {
                    TextButton(onClick = { wizardStep = steps.size }) { Text("Skip Wizard") }
                }
            }
        )
    }

    // Full Phone Permission Dashboard Dialog
    if (showPermissionsDashboard) {
        AlertDialog(
            onDismissRequest = { showPermissionsDashboard = false },
            title = { Text("Phone Permission Dashboard") },
            text = {
                Column(
                    modifier = Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text(
                        "Apps Scanned: $installedAppsCount · Local Contacts: $contactsCount · Offline Indian Voices: ${ttsDiagnostics.availableIndianVoices.size}",
                        style = MaterialTheme.typography.labelSmall
                    )
                    HorizontalDivider()
                    connectionSnapshot.permissions.forEach { item ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(item.label, style = MaterialTheme.typography.labelMedium)
                                Text(
                                    item.statusText,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = if (item.granted) Color(0xFF10B981) else Color(0xFFF59E0B)
                                )
                            }
                            if (!item.granted && item.actionType != SetupActionType.INFO_ONLY) {
                                OutlinedButton(onClick = { onRunPermissionAction(item) }) {
                                    Text("Enable")
                                }
                            }
                        }
                    }
                }
            },
            confirmButton = {
                Button(onClick = {
                    showPermissionsDashboard = false
                    onApplyAllPermissions()
                }) { Text("Apply All Permissions") }
            },
            dismissButton = {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    TextButton(onClick = {
                        showPermissionsDashboard = false
                        onOpenSetupWizard()
                    }) { Text("Wizard") }
                    TextButton(onClick = {
                        onRefreshPermissions()
                        showPermissionsDashboard = false
                    }) { Text("Close") }
                }
            }
        )
    }

    // Voice & Gemini Settings Dialog
    if (showSettings) {
        AlertDialog(
            onDismissRequest = { showSettings = false },
            title = { Text("JARVIS Voice & AI Settings") },
            text = {
                Column(
                    modifier = Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Text(
                        "Gemini Connection: ${healthStatus.status} (${healthStatus.model})",
                        style = MaterialTheme.typography.labelMedium
                    )
                    if (!lastLatencySummary.isNullOrBlank()) {
                        Text(lastLatencySummary, style = MaterialTheme.typography.bodySmall, color = Color(0xFF38BDF8))
                    }
                    if (!healthStatus.error.isNullOrBlank()) {
                        Text(healthStatus.error, style = MaterialTheme.typography.bodySmall, color = Color(0xFFEF4444))
                    }
                    OutlinedButton(onClick = onCheckHealth) { Text("Verify /health Connection") }

                    HorizontalDivider()
                    Text("Indian Female Neural Voice", style = MaterialTheme.typography.labelMedium)
                    FemaleVoiceOption.entries.forEach { opt ->
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.fillMaxWidth().clickable { onSelectVoice(opt) }
                        ) {
                            RadioButton(selected = voiceOption == opt, onClick = { onSelectVoice(opt) })
                            Text(opt.displayName, style = MaterialTheme.typography.bodySmall)
                        }
                    }

                    Text(
                        "Voice choice applies automatically to upcoming spoken replies.",
                        style = MaterialTheme.typography.labelSmall,
                        color = mutedColor
                    )

                    Text("Speed: ${String.format("%.2f", speechRate)}x", style = MaterialTheme.typography.labelSmall)
                    Slider(value = speechRate, onValueChange = onUpdateSpeed, valueRange = 0.8f..1.35f)

                    Text("Offline Pitch: ${String.format("%.2f", speechPitch)}x", style = MaterialTheme.typography.labelSmall)
                    Slider(value = speechPitch, onValueChange = onUpdatePitch, valueRange = 0.9f..1.18f)

                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = onCycleLanguage) { Text("Lang: $languagePreference") }
                        OutlinedButton(onClick = {
                            showSettings = false
                            showPermissionsDashboard = true
                        }) { Text("Permissions") }
                    }

                    Button(
                        onClick = onClearMemory,
                        colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error)
                    ) { Text("Clear Conversation Memory") }
                }
            },
            confirmButton = {
                TextButton(onClick = { showSettings = false }) { Text("Done") }
            }
        )
    }

    if (pendingSafety != null) {
        AlertDialog(
            onDismissRequest = onCancelSafety,
            title = { Text("Voice Authorization Required") },
            text = { Text(pendingSafety.confirmationPrompt ?: pendingSafety.reason) },
            confirmButton = { Button(onClick = onConfirmSafety) { Text("Confirm") } },
            dismissButton = { TextButton(onClick = onCancelSafety) { Text("Cancel") } }
        )
    }
}
