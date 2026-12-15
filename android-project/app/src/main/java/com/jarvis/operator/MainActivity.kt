package com.jarvis.operator

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.os.SystemClock
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.util.Base64
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.*
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.lifecycleScope
import com.jarvis.operator.ai.GeminiVoiceBrain
import com.jarvis.operator.ai.HealthCheckStatus
import com.jarvis.operator.apps.AppIntelligenceEngine
import com.jarvis.operator.contact.ContactIntelligenceEngine
import com.jarvis.operator.memory.ContactAliasEntity
import com.jarvis.operator.memory.JarvisRoomDatabase
import com.jarvis.operator.memory.ReminderEntity
import com.jarvis.operator.memory.TaskLogEntity
import com.jarvis.operator.operator.AutomationStepResult
import com.jarvis.operator.operator.CrossAppAutomationEngine
import com.jarvis.operator.operator.DeviceHardwareOperator
import com.jarvis.operator.operator.LocalFastCommandRouter
import com.jarvis.operator.operator.MessageOperator
import com.jarvis.operator.operator.VoiceConfirmDecision
import com.jarvis.operator.safety.SafetyAssessment
import com.jarvis.operator.safety.SafetyPolicyEngine
import com.jarvis.operator.setup.AndroidPermissionStatusItem
import com.jarvis.operator.setup.PhoneSetupManager
import com.jarvis.operator.setup.SetupActionType
import com.jarvis.operator.ui.JarvisVoiceOrbScreen
import com.jarvis.operator.voice.FemaleVoiceEngine
import com.jarvis.operator.voice.FemaleVoiceOption
import com.jarvis.operator.voice.VoiceForegroundService
import com.jarvis.operator.voice.VoiceSessionMode
import com.jarvis.operator.voice.WakeCommandResult
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {

    private lateinit var contactEngine: ContactIntelligenceEngine
    private lateinit var appEngine: AppIntelligenceEngine
    private lateinit var roomDb: JarvisRoomDatabase
    private lateinit var messageOperator: MessageOperator
    private lateinit var automationEngine: CrossAppAutomationEngine
    private lateinit var hardwareOperator: DeviceHardwareOperator
    private lateinit var femaleVoice: FemaleVoiceEngine
    private lateinit var setupManager: PhoneSetupManager
    private val geminiBrain = GeminiVoiceBrain()

    private var activeSpeechRecognizer: SpeechRecognizer? = null
    private var activeVoiceJob: Job? = null
    private var micRestartJob: Job? = null
    private var isActivityForeground = false

    private var onSpeechCaptured: ((String) -> Unit)? = null
    private var onOcrImagePicked: ((Uri) -> Unit)? = null
    private var onPermissionsUpdated: (() -> Unit)? = null

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) {
        lifecycleScope.launch {
            contactEngine.scanAndIndex()
            appEngine.scanInstalledApps()
        }
        onPermissionsUpdated?.invoke()
    }

    private val settingsResultLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) {
        onPermissionsUpdated?.invoke()
    }

    private val ocrPickerLauncher = registerForActivityResult(
        ActivityResultContracts.PickVisualMedia()
    ) { uri ->
        if (uri != null) onOcrImagePicked?.invoke(uri)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        contactEngine = ContactIntelligenceEngine(applicationContext)
        appEngine = AppIntelligenceEngine(applicationContext)
        roomDb = JarvisRoomDatabase.getInstance(applicationContext)
        messageOperator = MessageOperator(applicationContext, contactEngine)
        automationEngine = CrossAppAutomationEngine(applicationContext, contactEngine, appEngine, messageOperator)
        hardwareOperator = DeviceHardwareOperator(applicationContext, contactEngine)
        femaleVoice = FemaleVoiceEngine(applicationContext)
        setupManager = PhoneSetupManager(applicationContext)

        contactEngine.registerChangeObserver {
            lifecycleScope.launch { contactEngine.scanAndIndex() }
        }
        appEngine.registerPackageChangeReceiver {
            lifecycleScope.launch { appEngine.scanInstalledApps() }
        }

        val prefs = getSharedPreferences("jarvis_setup_prefs", MODE_PRIVATE)

        setContent {
            var darkTheme by remember { mutableStateOf(true) }
            val mode by VoiceForegroundService.sessionMode.collectAsState()
            val audioRms by VoiceForegroundService.audioRms.collectAsState()
            val apps by appEngine.apps.collectAsState()
            val contacts by contactEngine.contacts.collectAsState()
            val ttsDiag by femaleVoice.diagnostics.collectAsState()

            var voiceOption by remember { mutableStateOf(FemaleVoiceOption.AUTO) }
            var speechRate by remember { mutableFloatStateOf(1.0f) }
            var speechPitch by remember { mutableFloatStateOf(1.0f) }
            var languagePref by remember { mutableStateOf("Hinglish") }
            var healthStatus by remember { mutableStateOf(HealthCheckStatus(status = "checking...")) }
            var connectionSnapshot by remember { mutableStateOf(setupManager.scanAllPermissionsAndCapabilities()) }
            var showSetupWizard by remember { mutableStateOf(false) }
            var micPermissionGranted by remember {
                mutableStateOf(
                    ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
                )
            }
            var initialPermissionsPrompted by remember { mutableStateOf(false) }
            var isPausedByVoice by remember { mutableStateOf(false) }
            var pendingSpecialQueue by remember { mutableStateOf<List<AndroidPermissionStatusItem>>(emptyList()) }
            var lastLatencySummary by remember { mutableStateOf<String?>(null) }

            var lastTranscript by remember { mutableStateOf("") }
            var lastReply by remember { mutableStateOf("नमस्ते, मैं जार्विस हूँ। मैं अपने-आप सुन रही हूँ — सीधे बोलें।") }
            var pendingRecipient by remember { mutableStateOf<String?>(null) }
            var lastActiveSender by remember { mutableStateOf<String?>(null) }
            var pendingSafety by remember { mutableStateOf<SafetyAssessment?>(null) }
            var pendingUtterance by remember { mutableStateOf<String?>(null) }
            val recentTurns = remember { mutableStateListOf<Pair<String, String>>() }

            fun stopInActivityRecognizer() {
                micRestartJob?.cancel()
                micRestartJob = null
                runCatching {
                    activeSpeechRecognizer?.stopListening()
                    activeSpeechRecognizer?.destroy()
                }
                activeSpeechRecognizer = null
                VoiceForegroundService.updateAudioRms(0f)
            }

            fun openAndroidAppDetails() {
                val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                    data = Uri.parse("package:$packageName")
                }
                settingsResultLauncher.launch(intent)
            }

            fun launchVoiceMic() {
                if (!isActivityForeground) return
                val currentMode = VoiceForegroundService.sessionMode.value
                if (currentMode == VoiceSessionMode.SPEAKING || currentMode == VoiceSessionMode.THINKING) {
                    return
                }

                val hasMicPerm = ContextCompat.checkSelfPermission(
                    this,
                    Manifest.permission.RECORD_AUDIO
                ) == PackageManager.PERMISSION_GRANTED
                micPermissionGranted = hasMicPerm

                if (!hasMicPerm) {
                    stopInActivityRecognizer()
                    VoiceForegroundService.updateMode(VoiceSessionMode.PERMISSION_REQUIRED)
                    return
                }

                if (!SpeechRecognizer.isRecognitionAvailable(this)) {
                    stopInActivityRecognizer()
                    lastReply = "इस डिवाइस पर Android Speech Recognition सेवा उपलब्ध नहीं है।"
                    VoiceForegroundService.updateMode(VoiceSessionMode.PERMISSION_REQUIRED)
                    return
                }

                femaleVoice.stopImmediately()
                stopInActivityRecognizer()
                VoiceForegroundService.updateMode(VoiceSessionMode.PAUSED)

                val rec = SpeechRecognizer.createSpeechRecognizer(this)
                rec.setRecognitionListener(object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) {
                        if (isActivityForeground &&
                            VoiceForegroundService.sessionMode.value != VoiceSessionMode.SPEAKING &&
                            VoiceForegroundService.sessionMode.value != VoiceSessionMode.THINKING
                        ) {
                            VoiceForegroundService.updateMode(
                                if (isPausedByVoice) VoiceSessionMode.PAUSED else VoiceSessionMode.ACTIVE_LISTENING
                            )
                        }
                    }
                    override fun onBeginningOfSpeech() {}
                    override fun onRmsChanged(rmsdB: Float) {
                        if (!isPausedByVoice && VoiceForegroundService.sessionMode.value == VoiceSessionMode.ACTIVE_LISTENING) {
                            VoiceForegroundService.updateAudioRms((rmsdB + 2f) / 12f)
                        }
                    }
                    override fun onBufferReceived(buffer: ByteArray?) {}
                    override fun onEndOfSpeech() {
                        VoiceForegroundService.updateAudioRms(0f)
                    }
                    override fun onError(error: Int) {
                        VoiceForegroundService.updateAudioRms(0f)
                        if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
                            micPermissionGranted = false
                            stopInActivityRecognizer()
                            VoiceForegroundService.updateMode(VoiceSessionMode.PERMISSION_REQUIRED)
                            return
                        }
                        if (isActivityForeground &&
                            VoiceForegroundService.sessionMode.value != VoiceSessionMode.SPEAKING &&
                            VoiceForegroundService.sessionMode.value != VoiceSessionMode.THINKING
                        ) {
                            VoiceForegroundService.updateMode(VoiceSessionMode.PAUSED)
                            micRestartJob?.cancel()
                            micRestartJob = lifecycleScope.launch {
                                delay(if (error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY) 550L else 320L)
                                launchVoiceMic()
                            }
                        }
                    }
                    override fun onResults(results: Bundle?) {
                        VoiceForegroundService.updateAudioRms(0f)
                        val spoken = results
                            ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            ?.firstOrNull()
                            ?.trim()
                            .orEmpty()
                        if (spoken.isNotEmpty()) {
                            onSpeechCaptured?.invoke(spoken)
                        } else if (isActivityForeground) {
                            micRestartJob?.cancel()
                            micRestartJob = lifecycleScope.launch {
                                delay(220L)
                                launchVoiceMic()
                            }
                        }
                    }
                    override fun onPartialResults(partialResults: Bundle?) {}
                    override fun onEvent(eventType: Int, params: Bundle?) {}
                })

                val langTag = if (languagePref == "Indian English") "en-IN" else "hi-IN"
                val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE, langTag)
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, langTag)
                    putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                    putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 700L)
                    putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 500L)
                    putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 280L)
                }
                activeSpeechRecognizer = rec
                runCatching {
                    rec.startListening(intent)
                }.onFailure {
                    stopInActivityRecognizer()
                    VoiceForegroundService.updateMode(VoiceSessionMode.PAUSED)
                    micRestartJob?.cancel()
                    micRestartJob = lifecycleScope.launch {
                        delay(350L)
                        launchVoiceMic()
                    }
                }
            }

            fun scheduleAutoListeningRestart(delayMs: Long = 120L) {
                micRestartJob?.cancel()
                micRestartJob = lifecycleScope.launch {
                    delay(delayMs)
                    if (isActivityForeground) {
                        launchVoiceMic()
                    }
                }
            }

            fun launchNextSpecialPermissionIfQueued() {
                if (pendingSpecialQueue.isEmpty()) return
                val nextItem = pendingSpecialQueue.first()
                pendingSpecialQueue = pendingSpecialQueue.drop(1)
                val intent = setupManager.buildSettingsIntent(nextItem.actionType)
                if (intent != null) {
                    settingsResultLauncher.launch(intent)
                }
            }

            fun applyAllPhonePermissions(includeSpecialSettings: Boolean) {
                val missingRuntime = setupManager.getAllMissingRuntimePermissions()
                if (includeSpecialSettings) {
                    pendingSpecialQueue = setupManager.getPendingSpecialSettingsOrder()
                }
                if (missingRuntime.isNotEmpty()) {
                    permissionLauncher.launch(missingRuntime)
                } else if (includeSpecialSettings) {
                    launchNextSpecialPermissionIfQueued()
                }
            }

            fun refreshAllDeviceConnections() {
                val hasMic = ContextCompat.checkSelfPermission(
                    this,
                    Manifest.permission.RECORD_AUDIO
                ) == PackageManager.PERMISSION_GRANTED
                micPermissionGranted = hasMic
                connectionSnapshot = setupManager.scanAllPermissionsAndCapabilities()
                femaleVoice.refreshDiagnostics()
                lifecycleScope.launch {
                    contactEngine.scanAndIndex()
                    appEngine.scanInstalledApps()
                }
                if (hasMic) {
                    if (VoiceForegroundService.sessionMode.value == VoiceSessionMode.PERMISSION_REQUIRED) {
                        VoiceForegroundService.updateMode(VoiceSessionMode.PAUSED)
                    }
                    if (isActivityForeground && activeSpeechRecognizer == null &&
                        VoiceForegroundService.sessionMode.value != VoiceSessionMode.SPEAKING &&
                        VoiceForegroundService.sessionMode.value != VoiceSessionMode.THINKING
                    ) {
                        scheduleAutoListeningRestart(180L)
                    }
                } else {
                    stopInActivityRecognizer()
                    VoiceForegroundService.updateMode(VoiceSessionMode.PERMISSION_REQUIRED)
                }
                if (pendingSpecialQueue.isNotEmpty()) {
                    launchNextSpecialPermissionIfQueued()
                }
            }

            onPermissionsUpdated = { refreshAllDeviceConnections() }

            DisposableEffect(Unit) {
                val observer = LifecycleEventObserver { _, event ->
                    when (event) {
                        Lifecycle.Event.ON_RESUME -> {
                            isActivityForeground = true
                            refreshAllDeviceConnections()
                        }
                        Lifecycle.Event.ON_PAUSE -> {
                            isActivityForeground = false
                            stopInActivityRecognizer()
                        }
                        else -> Unit
                    }
                }
                this@MainActivity.lifecycle.addObserver(observer)
                onDispose { this@MainActivity.lifecycle.removeObserver(observer) }
            }

            LaunchedEffect(Unit) {
                isActivityForeground = true
                refreshAllDeviceConnections()
                if (!initialPermissionsPrompted) {
                    initialPermissionsPrompted = true
                    applyAllPhonePermissions(includeSpecialSettings = false)
                }
                healthStatus = geminiBrain.checkHealth(verifyGeminiLive = true)
            }

            fun runPermissionStepAction(item: AndroidPermissionStatusItem) {
                when (item.actionType) {
                    SetupActionType.RUNTIME_PERMISSION -> {
                        if (item.runtimePermissions.isNotEmpty()) {
                            permissionLauncher.launch(item.runtimePermissions)
                        }
                    }
                    SetupActionType.INFO_ONLY -> Unit
                    else -> {
                        val intent = setupManager.buildSettingsIntent(item.actionType)
                        if (intent != null) settingsResultLauncher.launch(intent)
                    }
                }
            }

            fun speakAndContinue(
                text: String,
                routeTag: String = "",
                turnStartMs: Long = 0L,
                responseMs: Long = 0L
            ) {
                lastReply = text
                recentTurns.add("assistant" to text)
                // Always close active SpeechRecognizer cleanly BEFORE TTS starts to prevent mic/TTS audio conflict
                stopInActivityRecognizer()
                VoiceForegroundService.updateMode(VoiceSessionMode.SPEAKING)
                femaleVoice.speak(
                    text = text,
                    onFirstAudioMs = { firstAudioMs ->
                        if (routeTag.isNotEmpty()) {
                            val totalMicToAudio = if (turnStartMs > 0L) {
                                (SystemClock.elapsedRealtime() - turnStartMs).coerceAtLeast(1L)
                            } else {
                                firstAudioMs
                            }
                            lastLatencySummary = "$routeTag: ${responseMs}ms logic · ${totalMicToAudio}ms mic-to-audio"
                        }
                    },
                    onFinished = {
                        runOnUiThread {
                            VoiceForegroundService.updateMode(VoiceSessionMode.PAUSED)
                            scheduleAutoListeningRestart(120L)
                        }
                    }
                )
            }

            fun dispatchToolCall(
                toolName: String,
                args: Map<String, String>,
                aliases: Map<String, String>,
                utterance: String,
                dao: com.jarvis.operator.memory.JarvisMemoryDao,
                isCallConfirmed: Boolean = false
            ): AutomationStepResult {
                return when (toolName) {
                    "toggle_flashlight" -> hardwareOperator.setFlashlight(args["enabled"] != "false")
                    "control_volume" -> hardwareOperator.controlVolume(args["direction"] ?: "up", args["stream"] ?: "media")
                    "get_battery_status" -> hardwareOperator.getBatteryStatus()
                    "open_settings_screen" -> hardwareOperator.openSettingsScreen(args["settingType"] ?: "bluetooth")
                    "open_camera" -> hardwareOperator.openCamera()
                    "open_gallery" -> automationEngine.openGallery()
                    "open_phone_dialer" -> automationEngine.openPhoneDialer()
                    "prepare_sms_message" -> hardwareOperator.prepareSms(
                        args["recipientQuery"] ?: "",
                        args["messageText"] ?: "",
                        aliases
                    )
                    "set_alarm" -> automationEngine.setAlarm(
                        args["hour24"]?.toIntOrNull() ?: 6,
                        args["minute"]?.toIntOrNull() ?: 0,
                        args["label"] ?: "JARVIS Alarm"
                    )
                    "place_phone_call" -> automationEngine.placeCall(args["recipientQuery"] ?: "", aliases, isCallConfirmed)
                    "search_youtube" -> automationEngine.searchYouTube(args["query"] ?: "")
                    "summarize_unread_notifications" -> automationEngine.summarizeUnreadNotifications()
                    "search_local_files_and_images" -> automationEngine.findYesterdayGalleryPhotos()
                    "run_ocr_on_document" -> {
                        runOnUiThread {
                            ocrPickerLauncher.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                        }
                        AutomationStepResult("OCR", true, "Photo picker खोल दिया है, कृपया image select करें।")
                    }
                    "resolve_and_send_whatsapp" -> {
                        val target = args["recipientQuery"] ?: pendingRecipient ?: ""
                        val msgRes = messageOperator.prepareAndSendWhatsApp(
                            recipientQuery = target,
                            messageText = args["messageText"] ?: "",
                            aliases = aliases
                        )
                        pendingRecipient = null
                        lastActiveSender = msgRes.recipient?.displayName
                        AutomationStepResult("WhatsApp", true, msgRes.evidence)
                    }
                    "open_application" -> {
                        val target = appEngine.searchApps(args["appQuery"] ?: "").firstOrNull()
                        if (target != null) {
                            val res = appEngine.launchApp(target.packageName)
                            AutomationStepResult(target.appName, res.isSuccess, res.getOrElse { "Failed" })
                        } else {
                            AutomationStepResult("Open App", false, "App not found")
                        }
                    }
                    "local_instant_reply" -> {
                        AutomationStepResult("Instant", true, args["reply"] ?: "जी बोलिए।")
                    }
                    "open_device_admin_setup" -> {
                        val intent = com.jarvis.operator.admin.JarvisDeviceAdminReceiver.createActivationIntent(this@MainActivity)
                        runOnUiThread { settingsResultLauncher.launch(intent) }
                        AutomationStepResult(
                            "Phone Administrator",
                            true,
                            "Android Device Administrator सेटअप स्क्रीन खोल दी है। कृपया Activate पर टैप करें।"
                        )
                    }
                    "system_global_action" -> {
                        hardwareOperator.performSystemAction(args["actionType"] ?: "home")
                    }
                    "control_brightness" -> {
                        hardwareOperator.controlBrightness(args["direction"] ?: "up")
                    }
                    "device_scroll" -> {
                        hardwareOperator.scrollScreen(args["direction"] ?: "down")
                    }
                    "click_screen_text" -> {
                        hardwareOperator.clickScreenLabel(args["labelQuery"] ?: "")
                    }
                    else -> AutomationStepResult(toolName, true, "हो गया।")
                }
            }

            fun executeVoiceCommand(utterance: String) {
                activeVoiceJob?.cancel()
                activeVoiceJob = lifecycleScope.launch {
                    val turnStart = SystemClock.elapsedRealtime()
                    val dao = roomDb.memoryDao()
                    val aliases = dao.getAllAliases().associate { it.aliasLower to it.contactDisplayName }

                    // Confirmed outgoing phone call shortcut
                    if (utterance.startsWith("__CONFIRMED_CALL__:")) {
                        val confirmedTarget = utterance.removePrefix("__CONFIRMED_CALL__:").trim()
                        val callRes = automationEngine.placeCall(confirmedTarget, aliases, confirmedByOwner = true)
                        val responseMs = SystemClock.elapsedRealtime() - turnStart
                        dao.insertTaskLog(
                            TaskLogEntity(
                                id = "log_${System.currentTimeMillis()}",
                                spokenCommand = "Confirmed call to $confirmedTarget",
                                toolUsed = "place_phone_call",
                                status = if (callRes.success) "VERIFIED" else "FAILED",
                                evidence = callRes.evidence
                            )
                        )
                        speakAndContinue(callRes.evidence, "Confirmed Call", turnStart, responseMs)
                        return@launch
                    }

                    recentTurns.add("user" to utterance)

                    // 1. Deterministic On-Device Fast-Path (< 2ms, zero Gemini call)
                    val localMatch = LocalFastCommandRouter.route(utterance, apps, pendingRecipient != null)
                    if (localMatch != null) {
                        val stepResult = dispatchToolCall(localMatch.toolName, localMatch.args, aliases, utterance, dao)
                        val responseMs = SystemClock.elapsedRealtime() - turnStart
                        dao.insertTaskLog(
                            TaskLogEntity(
                                id = "log_${System.currentTimeMillis()}",
                                spokenCommand = SafetyPolicyEngine.redactSensitiveTokens(utterance),
                                toolUsed = localMatch.toolName,
                                status = if (stepResult.success) "VERIFIED" else "FAILED",
                                evidence = stepResult.evidence
                            )
                        )
                        speakAndContinue(stepResult.evidence.ifBlank { "हो गया।" }, "On-Device Fast-Path", turnStart, responseMs)
                        return@launch
                    }

                    // 2. Google Gemini Multi-Turn Path
                    VoiceForegroundService.updateMode(VoiceSessionMode.THINKING)
                    val planResult = geminiBrain.planVoiceUtterance(
                        transcript = utterance,
                        languagePreference = languagePref,
                        aliases = aliases,
                        installedApps = apps.map { it.packageName },
                        pendingRecipient = pendingRecipient,
                        lastActiveSender = lastActiveSender,
                        recentTurns = recentTurns
                    )

                    planResult.onFailure { err ->
                        speakAndContinue(
                            "Gemini सर्वर से संपर्क अभी नहीं हो पा रहा है: ${err.localizedMessage ?: "Network error"}"
                        )
                        return@launch
                    }

                    val plan = planResult.getOrThrow()
                    val responseMs = SystemClock.elapsedRealtime() - turnStart
                    var spokenReply = plan.replyText

                    for (call in plan.functionCalls) {
                        if (call.name == "ask_follow_up_message") {
                            pendingRecipient = call.args["recipientQuery"]
                            spokenReply = call.args["spokenPrompt"] ?: "जी, क्या मैसेज भेजना है?"
                            break
                        }

                        if (call.name == "place_phone_call") {
                            val q = call.args["recipientQuery"]?.trim().orEmpty()
                            val target = automationEngine.resolveCallTarget(q, aliases)
                            if (target != null) {
                                // Prepare call on dialer & require confirmation before placing outgoing call
                                automationEngine.placeCall(q, aliases, confirmedByOwner = false)
                                val prompt = "क्या मैं ${target.displayName} (${target.phoneNumber}) को कॉल लगाऊँ? कृपया 'हाँ' बोलें या Confirm करें।"
                                pendingUtterance = "__CONFIRMED_CALL__:${target.displayName}"
                                pendingSafety = SafetyPolicyEngine.evaluateCommand(utterance, "place_phone_call")
                                    .copy(confirmationPrompt = prompt)
                                dao.insertTaskLog(
                                    TaskLogEntity(
                                        id = "log_${System.currentTimeMillis()}",
                                        spokenCommand = SafetyPolicyEngine.redactSensitiveTokens(utterance),
                                        toolUsed = "place_phone_call",
                                        status = "AWAITING_CONFIRMATION",
                                        evidence = "Prepared call to ${target.displayName} (${target.phoneNumber})."
                                    )
                                )
                                speakAndContinue(prompt, "Call Confirmation", turnStart, responseMs)
                                return@launch
                            }
                        }

                        val stepResult = when (call.name) {
                            "manage_reminder" -> {
                                dao.insertReminder(
                                    ReminderEntity(
                                        id = "rem_${System.currentTimeMillis()}",
                                        title = call.args["title"] ?: utterance,
                                        whenText = call.args["whenText"] ?: "Kal"
                                    )
                                )
                                AutomationStepResult("Reminder", true, "बिल्कुल, रिमाइंडर सेव कर लिया है।")
                            }
                            "manage_memory" -> {
                                val act = call.args["action"] ?: "list_aliases"
                                if (act == "clear_history") {
                                    dao.clearTaskLogs()
                                    recentTurns.clear()
                                    AutomationStepResult("Memory", true, "Conversation memory साफ़ कर दी है।")
                                } else {
                                    dao.upsertAlias(ContactAliasEntity(call.args["alias"]?.lowercase() ?: "", call.args["targetName"] ?: ""))
                                    AutomationStepResult("Memory", true, "Memory अपडेट हो गयी है।")
                                }
                            }
                            else -> dispatchToolCall(call.name, call.args, aliases, utterance, dao)
                        }

                        if (spokenReply.isBlank()) spokenReply = stepResult.evidence
                        dao.insertTaskLog(
                            TaskLogEntity(
                                id = "log_${System.currentTimeMillis()}",
                                spokenCommand = SafetyPolicyEngine.redactSensitiveTokens(utterance),
                                toolUsed = call.name,
                                status = if (stepResult.success) "VERIFIED" else "FAILED",
                                evidence = stepResult.evidence
                            )
                        )
                    }

                    speakAndContinue(spokenReply.ifBlank { "हो गया।" }, "Gemini (${plan.model})", turnStart, responseMs)
                }
            }

            fun interruptAndRelisten() {
                activeVoiceJob?.cancel()
                femaleVoice.stopImmediately()
                stopInActivityRecognizer()
                isPausedByVoice = false
                VoiceForegroundService.updateMode(VoiceSessionMode.INTERRUPTED)
                lastReply = "जी, रुक गयी हूँ — बोलिए।"
                scheduleAutoListeningRestart(250L)
            }

            onOcrImagePicked = { uri ->
                lifecycleScope.launch {
                    stopInActivityRecognizer()
                    VoiceForegroundService.updateMode(VoiceSessionMode.THINKING)
                    val bytes = contentResolver.openInputStream(uri)?.use { it.readBytes() }
                    if (bytes != null) {
                        val b64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
                        val res = geminiBrain.runOcrOnImage(b64, contentResolver.getType(uri) ?: "image/jpeg")
                        val summary = res.getOrNull()?.extractedSummary ?: "Image पढ़ी नहीं जा सकी।"
                        speakAndContinue(summary)
                    } else {
                        speakAndContinue("Image खोली नहीं जा सकी।")
                    }
                }
            }

            fun handleIncomingSpeech(rawTranscript: String) {
                lastTranscript = rawTranscript
                val (wakeAction, remainder) = VoiceForegroundService.classifyWakePhrase(rawTranscript)
                when (wakeAction) {
                    WakeCommandResult.STOP_SPEAKING -> {
                        interruptAndRelisten()
                        return
                    }
                    WakeCommandResult.END_SESSION, WakeCommandResult.ENTER_STANDBY -> {
                        isPausedByVoice = true
                        activeVoiceJob?.cancel()
                        femaleVoice.stopImmediately()
                        stopInActivityRecognizer()
                        speakAndContinue("ठीक है, मैं सुनना रोक रही हूँ। वापस शुरू करने के लिए 'Jarvis suno' बोलें।")
                        return
                    }
                    WakeCommandResult.ACTIVATE_LISTENING -> {
                        isPausedByVoice = false
                        if (remainder.isBlank()) {
                            speakAndContinue("जी, बोलिए।")
                            return
                        }
                    }
                    WakeCommandResult.NORMAL_UTTERANCE -> {
                        if (isPausedByVoice) {
                            scheduleAutoListeningRestart(200L)
                            return
                        }
                    }
                }

                val commandToRun = remainder.ifBlank { rawTranscript }

                // Voice confirmation for pending safety dialog
                if (pendingSafety != null && pendingUtterance != null) {
                    when (LocalFastCommandRouter.classifyConfirmation(commandToRun)) {
                        VoiceConfirmDecision.CONFIRM -> {
                            val cmd = pendingUtterance!!
                            pendingSafety = null
                            pendingUtterance = null
                            executeVoiceCommand(cmd)
                            return
                        }
                        VoiceConfirmDecision.CANCEL -> {
                            pendingSafety = null
                            pendingUtterance = null
                            speakAndContinue("ठीक है, मैंने रद्द कर दिया है।")
                            return
                        }
                        null -> Unit
                    }
                }

                val safety = SafetyPolicyEngine.evaluateCommand(commandToRun, "voice")
                if (safety.blockedOutright) {
                    speakAndContinue(safety.reason)
                    return
                }
                if (safety.requiresUserConfirmation) {
                    pendingUtterance = commandToRun
                    pendingSafety = safety
                    speakAndContinue(safety.confirmationPrompt ?: safety.reason)
                    return
                }
                executeVoiceCommand(commandToRun)
            }

            onSpeechCaptured = { spoken -> handleIncomingSpeech(spoken) }
            VoiceForegroundService.onTranscriptCallback = { spoken -> runOnUiThread { handleIncomingSpeech(spoken) } }

            MaterialTheme(colorScheme = if (darkTheme) darkColorScheme() else lightColorScheme()) {
                JarvisVoiceOrbScreen(
                    mode = mode,
                    audioRms = audioRms,
                    lastTranscript = lastTranscript,
                    lastSpokenReply = lastReply,
                    lastLatencySummary = lastLatencySummary,
                    micPermissionGranted = micPermissionGranted,
                    voiceOption = voiceOption,
                    speechRate = speechRate,
                    speechPitch = speechPitch,
                    languagePreference = languagePref,
                    darkTheme = darkTheme,
                    healthStatus = healthStatus,
                    connectionSnapshot = connectionSnapshot,
                    installedAppsCount = apps.size,
                    contactsCount = contacts.size,
                    ttsDiagnostics = ttsDiag,
                    showSetupWizard = showSetupWizard,
                    pendingSafety = pendingSafety,
                    onToggleTheme = { darkTheme = !darkTheme },
                    onOpenAppSettings = { openAndroidAppDetails() },
                    onApplyAllPermissions = { applyAllPhonePermissions(includeSpecialSettings = true) },
                    onSelectVoice = {
                        voiceOption = it
                        femaleVoice.setVoiceOption(it)
                    },
                    onUpdateSpeed = {
                        speechRate = it
                        femaleVoice.setSpeedAndPitch(speechRate, speechPitch)
                    },
                    onUpdatePitch = {
                        speechPitch = it
                        femaleVoice.setSpeedAndPitch(speechRate, speechPitch)
                    },
                    onCycleLanguage = {
                        languagePref = when (languagePref) {
                            "Hinglish" -> "Hindi"
                            "Hindi" -> "Indian English"
                            else -> "Hinglish"
                        }
                    },
                    onCheckHealth = {
                        lifecycleScope.launch {
                            healthStatus = geminiBrain.checkHealth(verifyGeminiLive = true)
                        }
                    },
                    onPickImageForOcr = {
                        ocrPickerLauncher.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                    },
                    onRunPermissionAction = { runPermissionStepAction(it) },
                    onRefreshPermissions = { refreshAllDeviceConnections() },
                    onOpenSetupWizard = { showSetupWizard = true },
                    onCloseSetupWizard = {
                        showSetupWizard = false
                        prefs.edit().putBoolean("wizard_done", true).apply()
                        refreshAllDeviceConnections()
                    },
                    onClearMemory = {
                        lifecycleScope.launch {
                            roomDb.memoryDao().clearTaskLogs()
                            recentTurns.clear()
                            speakAndContinue("Conversation memory साफ़ कर दी है।")
                        }
                    },
                    onConfirmSafety = {
                        val cmd = pendingUtterance
                        pendingSafety = null
                        pendingUtterance = null
                        if (cmd != null) executeVoiceCommand(cmd)
                    },
                    onCancelSafety = {
                        pendingSafety = null
                        pendingUtterance = null
                        speakAndContinue("ठीक है, मैंने रद्द कर दिया है।")
                    }
                )
            }
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        micRestartJob?.cancel()
        activeSpeechRecognizer?.destroy()
        femaleVoice.shutdown()
        contactEngine.unregisterObserver()
        appEngine.unregisterReceiver()
    }
}
