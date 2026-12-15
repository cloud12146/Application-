package com.jarvis.operator.ui

import androidx.compose.animation.core.*
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.text.font.FontWeight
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
import kotlin.math.cos
import kotlin.math.sin

/**
 * Module 5, 10 & 11: Pure Apple Siri-Inspired Full-Screen Voice UI, Setup Wizard, Permission Dashboard & Settings
 * - ZERO text input fields, ZERO manual Orb/mic/talk buttons, ZERO demo command or TTS test buttons
 * - Purely hands-free states driven by REAL mic / TTS audio RMS levels
 * - Pitch-black Siri canvas, screen-perimeter aurora glow, fluid plasma ribbons, and open floating typography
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

    val bgColor = if (darkTheme) Color(0xFF000000) else Color(0xFFF5F7FB)
    val fgColor = if (darkTheme) Color(0xFFFFFFFF) else Color(0xFF0F172A)
    val mutedColor = if (darkTheme) Color(0x99FFFFFF) else Color(0xFF475569)
    val subtleButtonBg = if (darkTheme) Color(0x18FFFFFF) else Color(0x120F172A)

    val infiniteTransition = rememberInfiniteTransition(label = "siri_anim")
    val pulse by infiniteTransition.animateFloat(
        initialValue = 0.965f,
        targetValue = 1.04f,
        animationSpec = infiniteRepeatable(
            animation = tween(
                durationMillis = when (mode) {
                    VoiceSessionMode.ACTIVE_LISTENING -> 950
                    VoiceSessionMode.THINKING -> 1100
                    else -> 2600
                },
                easing = FastOutSlowInEasing
            ),
            repeatMode = RepeatMode.Reverse
        ),
        label = "pulse"
    )
    val phaseDeg by infiniteTransition.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = if (mode == VoiceSessionMode.THINKING) 5200 else 10500, easing = LinearEasing)
        ),
        label = "phaseDeg"
    )

    val isEdgeActive = mode == VoiceSessionMode.ACTIVE_LISTENING ||
        mode == VoiceSessionMode.THINKING ||
        mode == VoiceSessionMode.SPEAKING

    val edgeAlpha by animateFloatAsState(
        targetValue = when {
            isEdgeActive -> 1f
            mode == VoiceSessionMode.INTERRUPTED -> 0.8f
            else -> 0.22f
        },
        animationSpec = tween(durationMillis = 450),
        label = "edgeAlpha"
    )

    val stateLabel = when {
        !micPermissionGranted || mode == VoiceSessionMode.PERMISSION_REQUIRED ->
            "Microphone needed"
        mode == VoiceSessionMode.PAUSED ->
            "Say \"Jarvis suno\""
        mode == VoiceSessionMode.ACTIVE_LISTENING ->
            "Listening"
        mode == VoiceSessionMode.THINKING ->
            "Thinking"
        mode == VoiceSessionMode.SPEAKING ->
            "Speaking"
        else ->
            "Stopped"
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(bgColor)
    ) {
        // Apple Siri Screen-Perimeter Edge Glow
        Canvas(modifier = Modifier.fillMaxSize()) {
            val edgeBrush = if (mode == VoiceSessionMode.INTERRUPTED) {
                Brush.radialGradient(
                    colors = listOf(Color.Transparent, Color(0x48F43F5E).copy(alpha = 0.28f * edgeAlpha)),
                    center = Offset(size.width / 2f, size.height / 2f),
                    radius = size.maxDimension * 0.72f
                )
            } else {
                Brush.radialGradient(
                    colors = listOf(
                        Color.Transparent,
                        Color(0x4438BDF8).copy(alpha = 0.20f * edgeAlpha),
                        Color(0x448B5CF6).copy(alpha = 0.22f * edgeAlpha),
                        Color(0x33EC4899).copy(alpha = 0.16f * edgeAlpha)
                    ),
                    center = Offset(size.width / 2f, size.height / 2f),
                    radius = size.maxDimension * 0.72f
                )
            }
            drawRect(brush = edgeBrush)
        }

        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(horizontal = 24.dp, vertical = 16.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.SpaceBetween
        ) {
            // Quiet Top-Right Corner Controls ONLY (No clutter / No developer metrics)
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.End,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    IconButton(
                        onClick = { showPermissionsDashboard = true },
                        modifier = Modifier.size(44.dp).background(subtleButtonBg, CircleShape)
                    ) {
                        Icon(Icons.Default.VerifiedUser, contentDescription = "Permissions", tint = fgColor, modifier = Modifier.size(19.dp))
                    }
                    IconButton(
                        onClick = onPickImageForOcr,
                        modifier = Modifier.size(44.dp).background(subtleButtonBg, CircleShape)
                    ) {
                        Icon(Icons.Default.DocumentScanner, contentDescription = "Scan OCR", tint = fgColor, modifier = Modifier.size(19.dp))
                    }
                    IconButton(
                        onClick = onToggleTheme,
                        modifier = Modifier.size(44.dp).background(subtleButtonBg, CircleShape)
                    ) {
                        Icon(
                            if (darkTheme) Icons.Default.LightMode else Icons.Default.DarkMode,
                            contentDescription = "Theme",
                            tint = fgColor,
                            modifier = Modifier.size(19.dp)
                        )
                    }
                    IconButton(
                        onClick = { showSettings = true },
                        modifier = Modifier.size(44.dp).background(subtleButtonBg, CircleShape)
                    ) {
                        Icon(Icons.Default.Tune, contentDescription = "Settings", tint = fgColor, modifier = Modifier.size(19.dp))
                    }
                }
            }

            // Centerpiece Open Floating Siri Stage (Captions + Luminous Fluid Orb + Quiet State Whisper)
            Column(
                modifier = Modifier.fillMaxWidth().weight(1f),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center
            ) {
                Column(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    if (lastTranscript.isNotBlank()) {
                        Text(
                            text = "\"$lastTranscript\"",
                            style = MaterialTheme.typography.bodyLarge,
                            color = mutedColor,
                            textAlign = TextAlign.Center
                        )
                    }
                    if (lastSpokenReply.isNotBlank()) {
                        Text(
                            text = lastSpokenReply,
                            style = MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.Medium),
                            color = fgColor,
                            textAlign = TextAlign.Center
                        )
                    }
                }

                Spacer(modifier = Modifier.height(22.dp))

                // Authentic Multi-Ribbon Luminous Apple Siri Fluid Sphere
                Box(
                    modifier = Modifier.size(288.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Canvas(modifier = Modifier.fillMaxSize()) {
                        val center = Offset(size.width / 2f, size.height / 2f)
                        val reactivity = if (mode == VoiceSessionMode.ACTIVE_LISTENING || mode == VoiceSessionMode.SPEAKING) {
                            audioRms * 0.24f
                        } else if (mode == VoiceSessionMode.INTERRUPTED) {
                            -0.05f
                        } else 0f

                        val energy = when (mode) {
                            VoiceSessionMode.ACTIVE_LISTENING, VoiceSessionMode.SPEAKING -> 0.24f + audioRms * 0.95f
                            VoiceSessionMode.THINKING -> 0.44f
                            VoiceSessionMode.INTERRUPTED -> 0.16f
                            else -> 0.08f
                        }

                        val baseRadius = size.minDimension * 0.27f * pulse * (1f + reactivity)
                        val phaseRad = Math.toRadians(phaseDeg.toDouble())

                        // Soft feathered Siri aurora bloom
                        val haloColors = when (mode) {
                            VoiceSessionMode.INTERRUPTED -> listOf(Color(0x66F43F5E), Color(0x33A855F7), Color.Transparent)
                            VoiceSessionMode.PERMISSION_REQUIRED -> listOf(Color(0x55F59E0B), Color(0x22F59E0B), Color.Transparent)
                            VoiceSessionMode.PAUSED -> listOf(Color(0x3338BDF8), Color(0x228B5CF6), Color.Transparent)
                            else -> listOf(Color(0x6638BDF8), Color(0x448B5CF6), Color(0x28EC4899), Color.Transparent)
                        }
                        drawCircle(
                            brush = Brush.radialGradient(
                                colors = haloColors,
                                center = center,
                                radius = baseRadius * 2.0f
                            ),
                            radius = baseRadius * 2.0f,
                            center = center
                        )

                        // Smooth closed wave ribbons wrapping perimeter
                        if (mode != VoiceSessionMode.PERMISSION_REQUIRED) {
                            val ribbonSpecs = listOf(
                                Triple(if (mode == VoiceSessionMode.INTERRUPTED) Color(0x99F43F5E) else Color(0x8822D3EE), 3.0, 1.3),
                                Triple(Color(0x88A78BFA), 4.0, -1.1),
                                Triple(if (mode == VoiceSessionMode.SPEAKING) Color(0x88F472B6) else Color(0x7760A5FA), 2.0, 0.85)
                            )
                            ribbonSpecs.forEachIndexed { idx, (color, freq, spd) ->
                                val ribbonPath = Path()
                                val steps = 84
                                for (i in 0..steps) {
                                    val theta = (i.toDouble() / steps) * Math.PI * 2.0
                                    val wave = sin(theta * freq + phaseRad * spd + idx * 2.1) * (4.5 + energy * 10.5) +
                                        cos(theta * (freq + 1.0) - phaseRad * 0.7) * (energy * 3.8)
                                    val r = baseRadius * 1.04f + (wave * 0.45f).toFloat()
                                    val x = center.x + (r * cos(theta)).toFloat()
                                    val y = center.y + (r * sin(theta)).toFloat()
                                    if (i == 0) ribbonPath.moveTo(x, y) else ribbonPath.lineTo(x, y)
                                }
                                ribbonPath.close()
                                drawPath(
                                    path = ribbonPath,
                                    color = color,
                                    style = Stroke(width = 2.6f, cap = StrokeCap.Round),
                                    blendMode = if (darkTheme) BlendMode.Plus else BlendMode.SrcOver
                                )
                            }
                        }

                        // Clipped fluid plasma core (no sharp external border)
                        val spherePath = Path().apply {
                            addOval(
                                Rect(
                                    left = center.x - baseRadius,
                                    top = center.y - baseRadius,
                                    right = center.x + baseRadius,
                                    bottom = center.y + baseRadius
                                )
                            )
                        }
                        clipPath(spherePath) {
                            val backdropBrush = when {
                                mode == VoiceSessionMode.PERMISSION_REQUIRED -> Brush.radialGradient(
                                    listOf(Color(0xFFD97706), Color(0xFF92400E), Color(0xFF0F172A)),
                                    center = center,
                                    radius = baseRadius
                                )
                                mode == VoiceSessionMode.INTERRUPTED -> Brush.radialGradient(
                                    listOf(Color(0xFF9D174D), Color(0xFF5B21B6), Color(0xFF0F172A)),
                                    center = center,
                                    radius = baseRadius
                                )
                                else -> Brush.radialGradient(
                                    listOf(Color(0xFF0B1633), Color(0xFF12103A), Color(0xFF050714)),
                                    center = center,
                                    radius = baseRadius
                                )
                            }
                            drawCircle(brush = backdropBrush, radius = baseRadius, center = center)

                            val lobeColors = listOf(
                                Color(0xCC22D3EE),
                                Color(0xCC8B5CF6),
                                Color(0xB8EC4899),
                                Color(0xCC3B82F6),
                                Color(0xAA2DD4BF)
                            )
                            for (k in lobeColors.indices) {
                                val angle = phaseRad * (if (k % 2 == 0) 1.0 else -1.1) + k * 1.25
                                val dist = baseRadius * (0.24f + energy * 0.22f)
                                val lx = center.x + (dist * 0.72f * cos(angle)).toFloat()
                                val ly = center.y + (dist * 0.72f * sin(angle * 1.1)).toFloat()
                                drawCircle(
                                    brush = Brush.radialGradient(
                                        colors = listOf(lobeColors[k], Color.Transparent),
                                        center = Offset(lx, ly),
                                        radius = baseRadius * 0.72f
                                    ),
                                    radius = baseRadius * 0.72f,
                                    center = Offset(lx, ly),
                                    blendMode = BlendMode.Plus
                                )
                            }

                            // Central luminous Siri hotspot pinch
                            val pinchRadius = baseRadius * (0.44f + energy * 0.26f)
                            drawCircle(
                                brush = Brush.radialGradient(
                                    colors = listOf(
                                        if (mode == VoiceSessionMode.PAUSED) Color(0x66E0F2FE) else Color(0xCCFFFFFF),
                                        Color(0x44A5F3FC),
                                        Color.Transparent
                                    ),
                                    center = center,
                                    radius = pinchRadius
                                ),
                                radius = pinchRadius,
                                center = center,
                                blendMode = BlendMode.Plus
                            )
                        }
                    }
                }

                Spacer(modifier = Modifier.height(14.dp))

                Text(
                    text = stateLabel,
                    style = MaterialTheme.typography.labelLarge,
                    color = when {
                        !micPermissionGranted || mode == VoiceSessionMode.PERMISSION_REQUIRED -> Color(0xFFF59E0B)
                        mode == VoiceSessionMode.INTERRUPTED -> Color(0xFFF43F5E)
                        else -> mutedColor
                    },
                    textAlign = TextAlign.Center
                )

                if (!micPermissionGranted || mode == VoiceSessionMode.PERMISSION_REQUIRED) {
                    Spacer(modifier = Modifier.height(14.dp))
                    Text(
                        text = "Microphone access is currently denied. Allow Microphone on your OnePlus Nord 3 Lite to use hands-free Siri mode.",
                        style = MaterialTheme.typography.bodySmall,
                        color = mutedColor,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.padding(horizontal = 12.dp)
                    )
                    Spacer(modifier = Modifier.height(10.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(onClick = onApplyAllPermissions) {
                            Text("Allow Permissions")
                        }
                        OutlinedButton(onClick = onOpenAppSettings) {
                            Text("App Settings")
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(8.dp))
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
