import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Moon,
  ShieldAlert,
  SlidersHorizontal,
  Sun,
} from "lucide-react";
import {
  INITIAL_DOCUMENTS,
  INITIAL_GALLERY_PHOTOS,
  INITIAL_INSTALLED_APPS,
  INITIAL_MEMORY_STATE,
  INITIAL_NOTIFICATIONS,
  INITIAL_RAW_CONTACTS,
} from "./data/deviceSeed";
import {
  classifyWakeCommand,
  deduplicateContacts,
  executeToolCallOnSimulator,
  redactSensitiveTokens,
  searchContacts,
} from "./engines/operatorEngines";
import {
  classifyVoiceConfirmation,
  routeLocalFastCommand,
  runClientOpenSourceFallback,
} from "./engines/localFastRouter";
import {
  getAvailableOfflineIndianVoices,
  runVoiceQualityProbe,
  speakWithNeuralFemaleVoice,
  stopFemaleVoiceImmediately,
  VOICE_OPTIONS,
  VoiceOptionId,
  VoiceProbeReport,
} from "./engines/femaleTts";
import {
  DrawerSection,
  HealthStatus,
  OrbState,
  PendingConfirmation,
  PersonalMemoryState,
  PhonePermissionItem,
  SimulatedDeviceState,
  TaskLogEntry,
} from "./types/jarvis";
import { SiriVoiceOrb } from "./components/SiriVoiceOrb";
import { VoiceInspectorDrawer } from "./components/VoiceInspectorDrawer";
import { PhoneSetupWizard } from "./components/PhoneSetupWizard";

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onaudiostart?: (() => void) | null;
  onsoundstart?: (() => void) | null;
  onspeechstart?: (() => void) | null;
  onspeechend?: (() => void) | null;
  onsoundend?: (() => void) | null;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

const MEMORY_STORAGE_KEY = "jarvis_voice_memory_v3";

export default function App() {
  const [darkMode, setDarkMode] = useState(true);
  const [orbState, setOrbState] = useState<OrbState>("paused");
  const [audioLevel, setAudioLevel] = useState(0);

  const [voiceOption, setVoiceOption] = useState<VoiceOptionId>("auto");
  const [speechRate, setSpeechRate] = useState(1.0);
  const [speechPitch, setSpeechPitch] = useState(1.0);
  const [languagePreference, setLanguagePreference] = useState("Hinglish");
  const [micPermissionState, setMicPermissionState] = useState("prompt");
  const [cameraPermissionState, setCameraPermissionState] = useState("prompt");
  const [notificationPermState, setNotificationPermState] = useState("default");
  const [locationPermissionState, setLocationPermissionState] = useState("prompt");
  const [speechRecAvailable, setSpeechRecAvailable] = useState(false);
  const [offlineIndianVoices, setOfflineIndianVoices] = useState<{ name: string; lang: string }[]>([]);
  const [setupWizardOpen, setSetupWizardOpen] = useState(false);
  const [voiceProbeReport, setVoiceProbeReport] = useState<VoiceProbeReport | null>(null);
  const [probingVoice, setProbingVoice] = useState(false);
  const [healthStatus, setHealthStatus] = useState<HealthStatus>({
    status: "checking",
    provider: "Google Gemini",
    model: "gemini-3.5-flash-lite",
    ttsModel: "gemini-3.8-flash-tts",
    geminiAuthenticated: false,
  });
  const [lastLatency, setLastLatency] = useState<{
    route: "local" | "gemini";
    responseMs: number;
    firstAudioMs: number | null;
    model?: string;
  } | null>(null);

  const [drawerSection, setDrawerSection] = useState<DrawerSection>("none");
  const [accessibilityEnabled, setAccessibilityEnabled] = useState(false);

  const [lastHeardText, setLastHeardText] = useState("");
  const [lastSpokenReply, setLastSpokenReply] = useState("जी, मैं सुन रही हूँ।");
  const [pendingRecipient, setPendingRecipient] = useState<string | null>(null);
  const [pendingChannel, setPendingChannel] = useState<"whatsapp" | "sms">("whatsapp");
  const [lastActiveSender, setLastActiveSender] = useState<string | null>(null);
  const [pendingConfirmation, setPendingConfirmation] = useState<PendingConfirmation | null>(null);
  const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(null);
  const [micWarning, setMicWarning] = useState<string | null>(null);

  const [rawContacts] = useState(INITIAL_RAW_CONTACTS);
  const [apps] = useState(INITIAL_INSTALLED_APPS);
  const [notifications] = useState(INITIAL_NOTIFICATIONS);
  const [photos, setPhotos] = useState(INITIAL_GALLERY_PHOTOS);
  const [userPhotosCount, setUserPhotosCount] = useState(0);
  const [showPhotoGrantCard, setShowPhotoGrantCard] = useState(false);
  const [documents] = useState(INITIAL_DOCUMENTS);

  const [memory, setMemory] = useState<PersonalMemoryState>(() => {
    try {
      const saved = localStorage.getItem(MEMORY_STORAGE_KEY);
      if (saved) return JSON.parse(saved) as PersonalMemoryState;
    } catch {
      // ignore storage errors
    }
    return INITIAL_MEMORY_STATE;
  });

  const [device, setDevice] = useState<SimulatedDeviceState>({
    activeScreen: "home",
    activePackage: "com.android.launcher",
    flashlightOn: false,
    batteryPercent: 86,
    batteryCharging: false,
    volumePercent: 60,
  });

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const ocrFileInputRef = useRef<HTMLInputElement | null>(null);
  const galleryFileInputRef = useRef<HTMLInputElement | null>(null);
  const userCoordsRef = useRef<{ lat: number; lon: number } | null>(null);
  const planAbortRef = useRef<AbortController | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const interruptTimerRef = useRef<number | null>(null);
  const speechPulseTimerRef = useRef<number | null>(null);

  // Conflict prevention & hands-free session guards
  const isPausedByVoiceRef = useRef<boolean>(false);
  const isSpeakingRef = useRef<boolean>(false);
  const isThinkingRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);
  const activeTurnStartRef = useRef<number>(0);
  const lastSpokenReplyRef = useRef<string>("");
  const lastSpokenAtRef = useRef<number>(0);
  const languagePrefRef = useRef<string>(languagePreference);
  languagePrefRef.current = languagePreference;

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
  }, [darkMode]);

  useEffect(() => {
    try {
      localStorage.setItem(MEMORY_STORAGE_KEY, JSON.stringify(memory));
    } catch {
      // ignore
    }
  }, [memory]);

  const checkBackendHealth = async () => {
    setHealthStatus((prev) => ({ ...prev, status: "checking", error: undefined }));
    try {
      const res = await fetch("/health?verify=true");
      const data = (await res.json()) as HealthStatus;
      setHealthStatus(data);
    } catch (err) {
      setHealthStatus({
        status: "error",
        provider: "Google Gemini",
        model: "gemini-3.5-flash-lite",
        ttsModel: "gemini-3.8-flash-lite-tts",
        geminiAuthenticated: false,
        error: err instanceof Error ? err.message : "Backend /health unreachable.",
      });
    }
  };

  const stopSpeechActivityPulse = useCallback(() => {
    if (speechPulseTimerRef.current !== null) {
      window.clearInterval(speechPulseTimerRef.current);
      speechPulseTimerRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const startSpeechActivityPulse = useCallback((peak = 0.72) => {
    if (speechPulseTimerRef.current !== null) return;
    let phase = 0;
    speechPulseTimerRef.current = window.setInterval(() => {
      if (!mountedRef.current || isSpeakingRef.current || isThinkingRef.current || isPausedByVoiceRef.current) {
        stopSpeechActivityPulse();
        return;
      }
      phase += 0.55;
      setAudioLevel(Math.max(0.18, Math.min(1, peak * (0.65 + 0.35 * Math.sin(phase)))));
    }, 65);
  }, [stopSpeechActivityPulse]);

  const stopMicAndRecognition = useCallback(() => {
    if (restartTimerRef.current) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (recognitionRef.current) {
      const rec = recognitionRef.current;
      recognitionRef.current = null;
      rec.onaudiostart = null;
      rec.onsoundstart = null;
      rec.onspeechstart = null;
      rec.onspeechend = null;
      rec.onsoundend = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.stop();
      } catch {
        // ignore stop errors
      }
    }
    stopSpeechActivityPulse();
  }, [stopSpeechActivityPulse]);

  const processRef = useRef<(transcript: string) => void>(() => {});

  const startAlwaysOnListening = useCallback(() => {
    if (!mountedRef.current || isSpeakingRef.current || isThinkingRef.current) return;

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRec) {
      setSpeechRecAvailable(false);
      setOrbState("permission_required");
      setMicWarning(
        "Automatic SpeechRecognition is unavailable in this browser webview. Open in Chrome with Microphone allowed, or install the native Android 15 APK on OnePlus Nord 3 Lite (CPH2467)."
      );
      return;
    }

    setSpeechRecAvailable(true);
    stopMicAndRecognition();

    // Exclusive SpeechRecognition mic access (no parallel getUserMedia lock on Android Chrome!)
    const rec = new SpeechRec();
    rec.lang = languagePrefRef.current === "Indian English" ? "en-IN" : "hi-IN";
    rec.continuous = false;
    rec.interimResults = false;
    rec.maxAlternatives = 1;

    rec.onaudiostart = () => {
      if (!mountedRef.current || isSpeakingRef.current || isThinkingRef.current) return;
      setOrbState(isPausedByVoiceRef.current ? "paused" : "listening");
      if (!isPausedByVoiceRef.current) setAudioLevel(0.14);
    };
    rec.onsoundstart = () => {
      if (!isPausedByVoiceRef.current) startSpeechActivityPulse(0.5);
    };
    rec.onspeechstart = () => {
      if (!isPausedByVoiceRef.current) startSpeechActivityPulse(0.85);
    };
    rec.onspeechend = () => stopSpeechActivityPulse();
    rec.onsoundend = () => stopSpeechActivityPulse();

    rec.onresult = (event) => {
      stopSpeechActivityPulse();
      const idx = event.results.length - 1;
      const transcript = event.results[idx]?.[0]?.transcript?.trim();
      if (transcript) {
        processRef.current(transcript);
      }
    };

    rec.onerror = (event) => {
      stopSpeechActivityPulse();
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        stopMicAndRecognition();
        setMicPermissionState("denied");
        setOrbState("permission_required");
        setMicWarning(
          "Microphone permission is blocked. Allow Microphone access in Chrome Site Settings or Android App Permissions to enable automatic hands-free listening."
        );
        return;
      }
      if (event.error === "audio-capture") {
        setOrbState("paused");
      }
    };

    rec.onend = () => {
      recognitionRef.current = null;
      stopSpeechActivityPulse();
      if (
        mountedRef.current &&
        !isSpeakingRef.current &&
        !isThinkingRef.current
      ) {
        if (restartTimerRef.current) window.clearTimeout(restartTimerRef.current);
        restartTimerRef.current = window.setTimeout(() => {
          startAlwaysOnListening();
        }, 90);
      }
    };

    recognitionRef.current = rec;
    if (isPausedByVoiceRef.current) {
      setOrbState("paused");
    }
    try {
      rec.start();
    } catch {
      setOrbState("paused");
      restartTimerRef.current = window.setTimeout(() => {
        startAlwaysOnListening();
      }, 280);
    }
  }, [startSpeechActivityPulse, stopMicAndRecognition, stopSpeechActivityPulse]);

  const refreshPhonePermissions = useCallback(() => {
    const win = window as unknown as {
      SpeechRecognition?: unknown;
      webkitSpeechRecognition?: unknown;
    };
    setSpeechRecAvailable(Boolean(win.SpeechRecognition || win.webkitSpeechRecognition));
    setOfflineIndianVoices(getAvailableOfflineIndianVoices());
    if ("Notification" in window) {
      setNotificationPermState(Notification.permission);
    }
    navigator.permissions
      ?.query({ name: "microphone" as PermissionName })
      .then((res) => {
        setMicPermissionState(res.state);
        res.onchange = () => {
          setMicPermissionState(res.state);
          if (res.state === "granted") {
            setMicWarning(null);
            startAlwaysOnListening();
          } else if (res.state === "denied") {
            stopMicAndRecognition();
            setOrbState("permission_required");
            setMicWarning(
              "Microphone permission denied. Enable Microphone in browser Site Settings or Android App Permissions."
            );
          }
        };
      })
      .catch(() => {});
    navigator.permissions
      ?.query({ name: "camera" as PermissionName })
      .then((res) => setCameraPermissionState(res.state))
      .catch(() => {});
    navigator.permissions
      ?.query({ name: "geolocation" as PermissionName })
      .then((res) => {
        setLocationPermissionState(res.state);
        if (res.state === "granted" && "geolocation" in navigator) {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              userCoordsRef.current = { lat: pos.coords.latitude, lon: pos.coords.longitude };
            },
            () => {},
            { timeout: 4000, maximumAge: 300000 }
          );
        }
      })
      .catch(() => {});
  }, [startAlwaysOnListening, stopMicAndRecognition]);

  // Auto-activate microphone and start listening immediately on app launch
  useEffect(() => {
    mountedRef.current = true;
    checkBackendHealth();
    refreshPhonePermissions();

    if ("speechSynthesis" in window) {
      window.speechSynthesis.onvoiceschanged = () => {
        setOfflineIndianVoices(getAvailableOfflineIndianVoices());
      };
    }

    const bootstrapVoiceOnLaunch = async () => {
      // If microphone permission is already granted, jump straight into exclusive SpeechRecognition (0ms delay)
      try {
        const perm = await navigator.permissions?.query({ name: "microphone" as PermissionName });
        if (perm?.state === "granted") {
          setMicPermissionState("granted");
          setMicWarning(null);
          startAlwaysOnListening();
          return;
        }
      } catch {
        // fallback to getUserMedia probe below
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        setOrbState("permission_required");
        setMicWarning(
          "Microphone hardware API is unavailable in this browser context."
        );
        return;
      }
      try {
        const probeStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        probeStream.getTracks().forEach((t) => t.stop());
        if (!mountedRef.current) return;
        setMicPermissionState("granted");
        setMicWarning(null);
        // Allow Android audio HAL 150ms to fully release before SpeechRecognition opens the mic
        window.setTimeout(() => {
          if (mountedRef.current) startAlwaysOnListening();
        }, 150);
      } catch (err) {
        if (!mountedRef.current) return;
        const errName = err instanceof DOMException ? err.name : "";
        if (errName === "NotAllowedError" || errName === "PermissionDeniedError") {
          setMicPermissionState("denied");
          setOrbState("permission_required");
          setMicWarning(
            "Microphone access is denied. Enable Microphone in Chrome Site Settings (address bar -> Permissions -> Microphone -> Allow) or Android Settings -> Apps -> Permissions."
          );
        } else {
          setOrbState("permission_required");
          setMicWarning("Unable to access microphone hardware right now.");
        }
      }
    };

    bootstrapVoiceOnLaunch();

    return () => {
      mountedRef.current = false;
      if (interruptTimerRef.current) window.clearTimeout(interruptTimerRef.current);
      if (restartTimerRef.current) window.clearTimeout(restartTimerRef.current);
      planAbortRef.current?.abort();
      stopFemaleVoiceImmediately();
      stopMicAndRecognition();
    };
  }, [refreshPhonePermissions, startAlwaysOnListening, stopMicAndRecognition]);

  const phonePermissions: PhonePermissionItem[] = useMemo(
    () => [
      {
        id: "device_admin",
        label: "Phone Administrator (Device Admin)",
        status: "Android APK Only",
        requiredFor: "Voice screen lock & system-wide Android phone control",
        detail: "Browser cannot become Android Device Admin. Install the Android 15 APK from Android Source tab to activate DevicePolicyManager & Accessibility.",
      },
      {
        id: "microphone",
        label: "Microphone (Always-On Foreground)",
        status: micPermissionState === "granted" ? "Granted" : "Not granted",
        requiredFor: "Automatic hands-free Hindi, Hinglish & Indian English conversation",
        detail: "Activates automatically on app launch and pauses during TTS playback to avoid audio conflicts.",
        canRequestInBrowser: true,
      },
      {
        id: "speech_rec",
        label: "Speech Recognition",
        status: speechRecAvailable ? "Available" : "Unavailable",
        requiredFor: "Continuous voice-to-text recognition",
        detail: speechRecAvailable
          ? "Browser SpeechRecognition detected; Android APK uses native hi-IN SpeechRecognizer."
          : "Unavailable in this browser view; native Android APK includes SpeechRecognizer.",
      },
      {
        id: "contacts",
        label: "Contacts",
        status: "Android APK Only",
        requiredFor: "Local name, Hindi alias & duplicate contact index",
        detail: "READ_CONTACTS stays 100% local on Android 15 (CPH2467).",
      },
      {
        id: "phone",
        label: "Phone & Calls",
        status: "Android APK Only",
        requiredFor: "Placing calls via ACTION_CALL / ACTION_DIAL",
        detail: "CALL_PHONE guided via official Android permission dialog.",
      },
      {
        id: "sms",
        label: "SMS Messages",
        status: "Android APK Only",
        requiredFor: "Preparing SMS messages via official SMS intent",
        detail: "Uses ACTION_SENDTO smsto: with owner confirmation.",
      },
      {
        id: "notifications",
        label: "Notifications",
        status: notificationPermState === "granted" ? "Enabled" : "Disabled",
        requiredFor: "Foreground voice alert & Notification Listener",
        detail: "Browser notification permission + Android NotificationListenerService.",
        canRequestInBrowser: true,
      },
      {
        id: "accessibility",
        label: "Accessibility Service",
        status: accessibilityEnabled ? "Enabled" : "Disabled",
        requiredFor: "Explicitly authorized screen reading & UI interaction",
        detail: "Must be turned on manually by owner in Android Settings.",
      },
      {
        id: "camera",
        label: "Camera",
        status: cameraPermissionState === "granted" ? "Granted" : "Not granted",
        requiredFor: "Camera launch & hardware flashlight control",
        detail: "Uses Camera2 torch API and Camera intent.",
        canRequestInBrowser: true,
      },
      {
        id: "media_files",
        label: "Photos, Video & Gallery",
        status: userPhotosCount > 0 ? "Granted" : "Not granted",
        requiredFor: "Phone gallery access, photo reading & OCR",
        detail:
          userPhotosCount > 0
            ? `${userPhotosCount} phone photo(s) connected in this browser; READ_MEDIA_IMAGES guided in Android 15 APK.`
            : "Tap Choose Photos in browser to grant photo access, or install Android 15 APK for direct Gallery permission.",
        canRequestInBrowser: true,
      },
      {
        id: "bluetooth",
        label: "Bluetooth",
        status: "Android APK Only",
        requiredFor: "Bluetooth settings & headset voice routing",
        detail: "BLUETOOTH_CONNECT requested on Android 15 when needed.",
      },
      {
        id: "location",
        label: "Location (Live Weather & Maps)",
        status: locationPermissionState === "granted" ? "Granted" : "Not granted",
        requiredFor: "Local weather for your city & location queries",
        detail: "Browser Geolocation + Android ACCESS_COARSE_LOCATION.",
        canRequestInBrowser: true,
      },
      {
        id: "battery_opt",
        label: "Battery Optimization & Foreground Mic",
        status: "Android APK Only",
        requiredFor: "Reliable OxygenOS 15 foreground service",
        detail: "Requires foregroundServiceType=microphone while app is active; OS stops mic if restricted.",
      },
    ],
    [micPermissionState, speechRecAvailable, notificationPermState, accessibilityEnabled, cameraPermissionState, locationPermissionState, userPhotosCount]
  );

  const requestBrowserPermission = async (id: string) => {
    try {
      if (id === "media_files") {
        galleryFileInputRef.current?.click();
        return;
      } else if (id === "microphone" && navigator.mediaDevices?.getUserMedia) {
        stopMicAndRecognition();
        const s = await navigator.mediaDevices.getUserMedia({ audio: true });
        s.getTracks().forEach((t) => t.stop());
        setMicPermissionState("granted");
        setMicWarning(null);
        window.setTimeout(() => startAlwaysOnListening(), 140);
      } else if (id === "camera" && navigator.mediaDevices?.getUserMedia) {
        const s = await navigator.mediaDevices.getUserMedia({ video: true });
        s.getTracks().forEach((t) => t.stop());
        setCameraPermissionState("granted");
      } else if (id === "notifications" && "Notification" in window) {
        const res = await Notification.requestPermission();
        setNotificationPermState(res);
      } else if (id === "location" && "geolocation" in navigator) {
        await new Promise<void>((resolve) => {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              userCoordsRef.current = { lat: pos.coords.latitude, lon: pos.coords.longitude };
              setLocationPermissionState("granted");
              resolve();
            },
            () => resolve(),
            { timeout: 6000 }
          );
        });
      }
    } catch {
      // Reality reflected on recheck
    } finally {
      refreshPhonePermissions();
    }
  };

  const applyAllBrowserPermissions = async () => {
    stopMicAndRecognition();
    try {
      if (navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true }).catch(async () => {
          return navigator.mediaDevices.getUserMedia({ audio: true });
        });
        stream.getTracks().forEach((t) => t.stop());
      }
    } catch {
      // ignore denial, reflected below
    }
    if ("Notification" in window && Notification.permission === "default") {
      try {
        await Notification.requestPermission();
      } catch {
        // ignore
      }
    }
    if ("geolocation" in navigator && locationPermissionState !== "granted") {
      await new Promise<void>((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            userCoordsRef.current = { lat: pos.coords.latitude, lon: pos.coords.longitude };
            resolve();
          },
          () => resolve(),
          { timeout: 5000 }
        );
      });
    }
    refreshPhonePermissions();
    window.setTimeout(() => {
      if (mountedRef.current) startAlwaysOnListening();
    }, 150);
  };

  const handleRunVoiceProbe = async () => {
    setProbingVoice(true);
    try {
      const report = await runVoiceQualityProbe();
      setVoiceProbeReport(report);
    } catch (err) {
      setMicWarning(err instanceof Error ? err.message : "Voice diagnostic error");
    } finally {
      setProbingVoice(false);
    }
  };

  const indexedContacts = useMemo(() => deduplicateContacts(rawContacts), [rawContacts]);

  const appendConversation = (role: "user" | "jarvis", text: string) => {
    setMemory((prev) => ({
      ...prev,
      conversationHistory: [
        {
          role,
          text: redactSensitiveTokens(text),
          time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
        ...prev.conversationHistory,
      ].slice(0, 20),
    }));
  };

  const appendTaskLog = (entry: Omit<TaskLogEntry, "id" | "timestamp">) => {
    const newEntry: TaskLogEntry = {
      ...entry,
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };
    setMemory((prev) => ({
      ...prev,
      taskHistory: [newEntry, ...prev.taskHistory].slice(0, 40),
    }));
  };

  // Conflict-free TTS output: stops mic cleanly before speaking, then auto-restarts listening
  const speakAndAutoResumeListening = useCallback(
    (text: string) => {
      isThinkingRef.current = false;
      isSpeakingRef.current = true;
      stopMicAndRecognition();

      setLastSpokenReply(text);
      lastSpokenReplyRef.current = text.trim().toLowerCase();
      lastSpokenAtRef.current = Date.now();
      appendConversation("jarvis", text);

      speakWithNeuralFemaleVoice(
        text,
        {
          voiceOption,
          rate: speechRate,
          pitch: speechPitch,
          onAmplitude: setAudioLevel,
          onFirstAudio: (ttsPrepMs) => {
            const totalFirstAudioMs =
              activeTurnStartRef.current > 0
                ? Math.max(1, Math.round(performance.now() - activeTurnStartRef.current))
                : ttsPrepMs;
            setLastLatency((prev) => (prev ? { ...prev, firstAudioMs: totalFirstAudioMs } : prev));
          },
        },
        () => setOrbState("speaking"),
        () => {
          setAudioLevel(0);
          isSpeakingRef.current = false;
          if (!mountedRef.current) return;
          if (restartTimerRef.current) window.clearTimeout(restartTimerRef.current);
          restartTimerRef.current = window.setTimeout(() => {
            startAlwaysOnListening();
          }, 260);
        }
      );
    },
    [speechPitch, speechRate, startAlwaysOnListening, stopMicAndRecognition, voiceOption]
  );

  const triggerInstantStopAndListen = useCallback(() => {
    planAbortRef.current?.abort();
    isThinkingRef.current = false;
    isSpeakingRef.current = false;
    isPausedByVoiceRef.current = false;
    stopFemaleVoiceImmediately();
    stopMicAndRecognition();
    setAudioLevel(0);
    setOrbState("interrupted");
    setLastSpokenReply("जी, रुक गयी हूँ।");
    if (interruptTimerRef.current) window.clearTimeout(interruptTimerRef.current);
    interruptTimerRef.current = window.setTimeout(() => {
      startAlwaysOnListening();
    }, 250);
  }, [startAlwaysOnListening, stopMicAndRecognition]);

  const confirmWhatsAppSend = () => {
    if (!device.whatsappState) return;
    const text = device.whatsappState.draftMessage;
    const contact = device.whatsappState.contactName;
    setDevice((prev) =>
      prev.whatsappState
        ? {
            ...prev,
            whatsappState: {
              ...prev.whatsappState,
              draftMessage: "",
              awaitingUserTap: false,
              sentMessages: [
                ...prev.whatsappState.sentMessages,
                { sender: "me", text, time: "Delivered" },
              ],
            },
          }
        : prev
    );
    appendTaskLog({
      command: `Confirm WhatsApp send to ${contact}`,
      toolName: "whatsapp_confirm",
      status: "VERIFIED",
      evidence: `Sent "${text}" to ${contact}.`,
    });
    speakAndAutoResumeListening(`हो गया, ${contact} को WhatsApp मैसेज भेज दिया है।`);
  };

  const confirmSmsSend = () => {
    if (!device.smsState) return;
    const contact = device.smsState.contactName;
    setDevice((prev) =>
      prev.smsState ? { ...prev, smsState: { ...prev.smsState, sent: true } } : prev
    );
    appendTaskLog({
      command: `Confirm SMS send to ${contact}`,
      toolName: "sms_confirm",
      status: "VERIFIED",
      evidence: `Sent SMS to ${contact}.`,
    });
    speakAndAutoResumeListening(`हो गया, ${contact} को SMS भेज दिया है।`);
  };

  const executeCalls = (
    spokenCommand: string,
    calls: { id: string; name: string; args: Record<string, unknown> }[],
    aiSpokenReply: string,
    overrideRecipient?: string
  ) => {
    let workingDevice = device;
    let workingSender = lastActiveSender;
    let finalVoiceText = aiSpokenReply;

    for (const call of calls) {
      if (call.name === "ask_follow_up_message") {
        const target = String(call.args.recipientQuery ?? "");
        const channel = call.args.channel === "sms" ? "sms" : "whatsapp";
        const prompt = String(call.args.spokenPrompt ?? `जी, ${target} को क्या मैसेज भेजना है?`);
        setPendingRecipient(target);
        setPendingChannel(channel);
        speakAndAutoResumeListening(prompt);
        return;
      }

      if (call.name === "place_phone_call" && call.args._confirmed !== true) {
        const target = String(call.args.recipientQuery ?? "").trim();
        const lowerTarget = target.toLowerCase();
        const isSelfOrBlank =
          !target || lowerTarget === "me" || lowerTarget === "myself" || lowerTarget === "mujhe" || lowerTarget === "self";
        if (!isSelfOrBlank) {
          const matches = searchContacts(target, indexedContacts, memory.aliases);
          if (matches.length > 0) {
            const person = matches[0];
            const phone = person.numbers[0]?.normalized ?? "";
            const prepRes = executeToolCallOnSimulator(
              { ...call, args: { ...call.args, _confirmed: false } },
              {
                contacts: indexedContacts,
                apps,
                notifications,
                photos,
                documents,
                memory,
                lastActiveSender: workingSender,
                accessibilityEnabled,
              },
              workingDevice
            );
            setDevice(prepRes.nextDevice);
            setPendingConfirmation({
              id: `conf_${Date.now()}`,
              command: spokenCommand,
              riskType: "outgoing_call",
              reason: "Outgoing phone calls require owner confirmation before dialing.",
              summary: `Prepared call to ${person.displayName} (${phone}) via Phone Dialer.`,
              candidates: matches.length > 1 ? matches : undefined,
              plannedCalls: [{ ...call, args: { ...call.args, recipientQuery: person.displayName, _confirmed: true } }],
            });
            if (matches.length > 1) setSelectedCandidateId(matches[0].clusterId);
            appendTaskLog({
              command: spokenCommand,
              toolName: call.name,
              status: "AWAITING_TAP",
              evidence: prepRes.evidence,
            });
            speakAndAutoResumeListening(prepRes.spokenResponse);
            return;
          }
        }
      }

      const patchedArgs =
        overrideRecipient && call.name === "resolve_and_send_whatsapp"
          ? { ...call.args, recipientQuery: overrideRecipient }
          : overrideRecipient && call.name === "place_phone_call"
            ? { ...call.args, recipientQuery: overrideRecipient, _confirmed: true }
            : call.args;

      const result = executeToolCallOnSimulator(
        { ...call, args: patchedArgs },
        {
          contacts: indexedContacts,
          apps,
          notifications,
          photos,
          documents,
          memory,
          lastActiveSender: workingSender,
          accessibilityEnabled,
        },
        workingDevice
      );

      workingDevice = result.nextDevice;
      if (result.newLastSender) workingSender = result.newLastSender;
      if (result.memoryPatch) {
        setMemory((prev) => ({ ...prev, ...result.memoryPatch }));
      }
      if (result.spokenResponse) {
        finalVoiceText = result.spokenResponse;
      }
      if (result.requestOcrPicker) {
        ocrFileInputRef.current?.click();
      }
      if (call.name === "open_device_admin_setup") {
        setDrawerSection("permissions");
      }

      appendTaskLog({
        command: spokenCommand,
        toolName: call.name,
        status: result.status,
        evidence: result.evidence,
      });
    }

    setDevice(workingDevice);
    setPendingRecipient(null);
    if (workingSender !== lastActiveSender) setLastActiveSender(workingSender);
    speakAndAutoResumeListening(finalVoiceText || "हो गया।");
  };

  const processSpokenUtterance = async (rawTranscript: string) => {
    const trimmed = rawTranscript.trim();
    if (!trimmed) return;
    if (
      Date.now() - lastSpokenAtRef.current < 4000 &&
      lastSpokenReplyRef.current &&
      trimmed.toLowerCase() === lastSpokenReplyRef.current
    ) {
      return;
    }

    const turnStart = performance.now();
    activeTurnStartRef.current = turnStart;
    const wakeAction = classifyWakeCommand(trimmed);

    // 1. Always process "Jarvis ruko" instantly
    if (wakeAction.type === "STOP_SPEAKING") {
      setLastHeardText(trimmed);
      triggerInstantStopAndListen();
      return;
    }

    // 2. "Jarvis so jao" / "Jarvis band ho jao" pauses active conversation
    if (wakeAction.type === "ENTER_STANDBY" || wakeAction.type === "END_SESSION") {
      setLastHeardText(trimmed);
      isPausedByVoiceRef.current = true;
      planAbortRef.current?.abort();
      isThinkingRef.current = false;
      speakAndAutoResumeListening("ठीक है, मैं आराम कर रही हूँ। दोबारा शुरू करने के लिए 'Jarvis suno' बोलें।");
      return;
    }

    // 3. When paused by "Jarvis so jao", ignore normal utterances until "Jarvis suno" / "Hey Jarvis"
    if (isPausedByVoiceRef.current) {
      if (wakeAction.type !== "ACTIVATE_LISTENING") {
        return;
      }
      isPausedByVoiceRef.current = false;
      setLastHeardText(trimmed);
      if (!wakeAction.remainder) {
        speakAndAutoResumeListening("जी, बोलिए।");
        return;
      }
    } else if (wakeAction.type === "ACTIVATE_LISTENING" && !wakeAction.remainder) {
      setLastHeardText(trimmed);
      speakAndAutoResumeListening("जी, बोलिए।");
      return;
    }

    setLastHeardText(trimmed);

    const effectiveCommand =
      wakeAction.type === "ACTIVATE_LISTENING" ? wakeAction.remainder : trimmed;
    const safeCmd = redactSensitiveTokens(effectiveCommand);

    // Voice confirmations while awaiting approval
    if (pendingConfirmation) {
      const decision = classifyVoiceConfirmation(safeCmd);
      if (decision === "confirm") {
        const conf = pendingConfirmation;
        setPendingConfirmation(null);
        const chosen = conf.candidates?.find((c) => c.clusterId === selectedCandidateId) ?? conf.candidates?.[0];
        executeCalls(conf.command, conf.plannedCalls, "हो गया।", chosen?.displayName);
        return;
      }
      if (decision === "cancel") {
        setPendingConfirmation(null);
        speakAndAutoResumeListening("ठीक है, मैंने कैंसल कर दिया है।");
        return;
      }
    }

    if (device.activeScreen === "whatsapp_chat" && device.whatsappState?.awaitingUserTap) {
      const decision = classifyVoiceConfirmation(safeCmd);
      if (decision === "confirm") {
        confirmWhatsAppSend();
        return;
      }
      if (decision === "cancel") {
        setDevice((prev) =>
          prev.whatsappState
            ? { ...prev, whatsappState: { ...prev.whatsappState, draftMessage: "", awaitingUserTap: false } }
            : prev
        );
        speakAndAutoResumeListening("ठीक है, मैसेज नहीं भेजा।");
        return;
      }
    }

    if (device.activeScreen === "sms_compose" && device.smsState && !device.smsState.sent) {
      const decision = classifyVoiceConfirmation(safeCmd);
      if (decision === "confirm") {
        confirmSmsSend();
        return;
      }
      if (decision === "cancel") {
        setDevice((prev) => ({ ...prev, activeScreen: "home", smsState: undefined }));
        speakAndAutoResumeListening("ठीक है, SMS कैंसल कर दिया है।");
        return;
      }
    }

    // Photo / Gallery access request handler (browser requires one user tap to open Android photo picker)
    if (
      /(photo|photos|gallery|tasveer|फोटो|गैलरी).*(access|permission|permisson|kese|kaise|dena|do|chahiye|select|choose|jodo|jodne|grant)|((access|permission).*(photo|photos|gallery|फोटो|गैलरी))/i.test(
        safeCmd
      )
    ) {
      appendConversation("user", safeCmd);
      setShowPhotoGrantCard(true);
      try {
        galleryFileInputRef.current?.click();
      } catch {
        // Chrome blocks programmatic file picker without user tap; card below handles tap cleanly
      }
      speakAndAutoResumeListening(
        "फ़ोन के फोटो देने के लिए नीचे 'Choose Photos' बटन पर टैप करें, या ऊपर सेटिंग्स में Photos के आगे Grant दबाएँ।"
      );
      return;
    }

    // On-device Fast-Path (< 2ms)
    const fastMatch = routeLocalFastCommand(safeCmd, apps, Boolean(pendingRecipient));
    if (fastMatch) {
      appendConversation("user", safeCmd);
      const elapsed = Math.max(1, Math.round(performance.now() - turnStart));
      setLastLatency({ route: "local", responseMs: elapsed, firstAudioMs: null });
      executeCalls(safeCmd, fastMatch.calls, fastMatch.replyText);
      return;
    }

    // Google Gemini Multi-Turn Reasoning Path (pause mic during thinking/TTS)
    isThinkingRef.current = true;
    stopMicAndRecognition();
    setOrbState("thinking");
    appendConversation("user", safeCmd);
    planAbortRef.current?.abort();
    const controller = new AbortController();
    planAbortRef.current = controller;
    let planTimedOut = false;
    const planTimeoutId = window.setTimeout(() => {
      planTimedOut = true;
      controller.abort();
    }, 15000);

    try {
      const response = await fetch("/api/jarvis/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          command: safeCmd,
          languagePreference,
          aliases: memory.aliases,
          installedApps: apps.slice(0, 20).map((a) => ({ appName: a.appName, packageName: a.packageName })),
          lastActiveSender,
          pendingRecipient,
          pendingChannel,
          conversationHistory: memory.conversationHistory.slice(0, 6),
          userCoords: userCoordsRef.current,
        }),
      });
      window.clearTimeout(planTimeoutId);

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Gemini server request failed.");
      }

      setLastLatency({
        route: "gemini",
        responseMs: Math.round(performance.now() - turnStart),
        firstAudioMs: null,
        model: data.model,
      });

      const calls: { id: string; name: string; args: Record<string, unknown> }[] =
        data.functionCalls ?? [];

      const safetyCall = calls.find((c) => c.name === "request_safety_confirmation");
      if (safetyCall) {
        const riskType = String(safetyCall.args.actionType ?? "financial") as PendingConfirmation["riskType"];
        const summary = String(safetyCall.args.summary ?? safeCmd);
        setPendingConfirmation({
          id: `conf_${Date.now()}`,
          command: safeCmd,
          riskType,
          reason: "Owner authorization required before proceeding.",
          summary,
          plannedCalls: calls.filter((c) => c.name !== "request_safety_confirmation"),
        });
        speakAndAutoResumeListening(`सुरक्षा के लिए कृपया कन्फर्म करें: ${summary}`);
        return;
      }

      const waCall = calls.find((c) => c.name === "resolve_and_send_whatsapp");
      if (waCall) {
        const recipientQuery = String(waCall.args.recipientQuery ?? lastActiveSender ?? "");
        const matches = searchContacts(recipientQuery, indexedContacts, memory.aliases);
        if (matches.length > 1) {
          setSelectedCandidateId(matches[0].clusterId);
          setPendingConfirmation({
            id: `conf_${Date.now()}`,
            command: safeCmd,
            riskType: "ambiguous_recipient",
            reason: `Multiple contacts matched "${recipientQuery}". Choose the right contact.`,
            summary: `Message: "${String(waCall.args.messageText ?? "")}"`,
            candidates: matches,
            plannedCalls: calls,
          });
          speakAndAutoResumeListening(`${recipientQuery} नाम के एक से ज़्यादा कॉन्टैक्ट्स मिले हैं। कृपया सही कॉन्टैक्ट चुनें।`);
          return;
        }
      }

      if (calls.length === 0) {
        speakAndAutoResumeListening(data.replyText || "जी, मैं सुन रही हूँ।");
        return;
      }

      executeCalls(safeCmd, calls, data.replyText || "");
    } catch (err) {
      window.clearTimeout(planTimeoutId);
      isThinkingRef.current = false;
      if (err instanceof DOMException && err.name === "AbortError" && !planTimedOut) {
        return;
      }
      const fallback = await runClientOpenSourceFallback(
        safeCmd,
        apps,
        pendingRecipient,
        pendingChannel
      );
      setLastLatency({
        route: "local",
        responseMs: Math.round(performance.now() - turnStart),
        firstAudioMs: null,
        model: fallback.model,
      });
      if (fallback.calls.length > 0) {
        executeCalls(safeCmd, fallback.calls, fallback.replyText);
      } else {
        speakAndAutoResumeListening(fallback.replyText);
      }
    }
  };

  processRef.current = processSpokenUtterance;

  const handleOcrFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    isThinkingRef.current = true;
    stopMicAndRecognition();
    setOrbState("thinking");
    try {
      const reader = new FileReader();
      reader.onload = async () => {
        const resultStr = String(reader.result ?? "");
        const base64 = resultStr.includes(",") ? resultStr.split(",")[1] : resultStr;
        const resp = await fetch("/api/jarvis/ocr", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ imageBase64: base64, mimeType: file.type || "image/jpeg" }),
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error || "OCR failed");
        const summary = data.extractedSummary || "Image में कोई टेक्स्ट नहीं मिला।";
        setDevice((prev) => ({
          ...prev,
          activeScreen: "ocr_viewer",
          activePackage: "com.jarvis.operator",
          ocrState: { sourceName: file.name, extractedText: summary },
        }));
        speakAndAutoResumeListening(summary);
      };
      reader.readAsDataURL(file);
    } catch {
      isThinkingRef.current = false;
      speakAndAutoResumeListening("Image पढ़ने में समस्या आयी।");
    }
  };

  const handleGalleryPhotosSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    e.target.value = "";
    setShowPhotoGrantCard(false);

    const newItems = files.map((file, idx) => ({
      id: `user_photo_${Date.now()}_${idx}`,
      filename: file.name,
      dateBucket: "today" as const,
      takenAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      resolution: `${Math.max(1, Math.round(file.size / 1024))} KB`,
      subject: `Phone Photo (${file.name})`,
    }));

    setPhotos((prev) => [...newItems, ...prev]);
    setUserPhotosCount((c) => c + files.length);

    const first = files[0];
    isThinkingRef.current = true;
    stopMicAndRecognition();
    setOrbState("thinking");
    try {
      const reader = new FileReader();
      reader.onload = async () => {
        const resultStr = String(reader.result ?? "");
        const base64 = resultStr.includes(",") ? resultStr.split(",")[1] : resultStr;
        const resp = await fetch("/api/jarvis/ocr", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ imageBase64: base64, mimeType: first.type || "image/jpeg" }),
        });
        const data = await resp.json();
        const summary = resp.ok && data.extractedSummary
          ? data.extractedSummary
          : `${first.name} लोड हो गया है।`;
        setDevice((prev) => ({
          ...prev,
          activeScreen: "ocr_viewer",
          activePackage: "com.jarvis.operator",
          ocrState: { sourceName: first.name, extractedText: summary },
        }));
        appendTaskLog({
          command: `Grant phone photo access (${files.length})`,
          toolName: "gallery_photo_access",
          status: "VERIFIED",
          evidence: `Indexed ${files.length} phone photo(s); analyzed ${first.name}.`,
        });
        speakAndAutoResumeListening(
          files.length === 1
            ? `फोटो जुड़ गया है। इसमें है: ${summary}`
            : `${files.length} फोटो जुड़ गए हैं। पहले फोटो में: ${summary}`
        );
      };
      reader.readAsDataURL(first);
    } catch {
      isThinkingRef.current = false;
      speakAndAutoResumeListening(`${files.length} फोटो गैलरी में जुड़ गए हैं।`);
    }
  };

  const statusHeadline =
    orbState === "listening"
      ? "Listening"
      : orbState === "paused"
        ? 'Say "Jarvis suno"'
        : orbState === "thinking"
          ? "Thinking"
          : orbState === "speaking"
            ? "Speaking"
            : orbState === "interrupted"
              ? "Stopped"
              : "Microphone needed";

  const isEdgeActive =
    orbState === "listening" || orbState === "thinking" || orbState === "speaking";

  return (
    <div
      className={`min-h-[100dvh] flex flex-col transition-colors relative overflow-hidden ${
        darkMode
          ? "bg-[#000000] text-white"
          : "bg-[#F5F7FB] text-slate-900"
      }`}
    >
      {/* Apple Siri Screen-Perimeter Edge Glow */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 transition-opacity duration-500 ${
          isEdgeActive ? "opacity-100 animate-siri-edge" : orbState === "interrupted" ? "opacity-80" : "opacity-25"
        }`}
      >
        <div
          className={`absolute inset-0 ${
            orbState === "interrupted"
              ? "shadow-[inset_0_0_90px_18px_rgba(244,63,94,0.28)]"
              : darkMode
                ? "shadow-[inset_0_0_95px_18px_rgba(56,189,248,0.22),inset_0_0_160px_28px_rgba(139,92,246,0.18)]"
                : "shadow-[inset_0_0_85px_16px_rgba(59,130,246,0.16),inset_0_0_140px_24px_rgba(139,92,246,0.12)]"
          }`}
        />
        <div
          className={`absolute -bottom-24 left-1/2 -translate-x-1/2 w-[min(92vw,680px)] h-64 rounded-full blur-[110px] transition-opacity duration-700 ${
            orbState === "interrupted"
              ? "bg-gradient-to-r from-rose-500/35 via-fuchsia-500/25 to-violet-500/35"
              : darkMode
                ? "bg-gradient-to-r from-cyan-500/28 via-violet-500/28 to-fuchsia-500/25"
                : "bg-gradient-to-r from-cyan-400/20 via-violet-400/18 to-fuchsia-400/18"
          }`}
        />
      </div>

      <input
        ref={ocrFileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleOcrFileSelected}
      />
      <input
        ref={galleryFileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={handleGalleryPhotosSelected}
      />

      {/* Quiet Top-Right Corner Controls */}
      <div className="relative z-20 flex items-center justify-end gap-2 px-5 pt-4">
        <button
          type="button"
          onClick={() => setDarkMode((d) => !d)}
          aria-label="Toggle Light and Dark Mode"
          className={`w-11 h-11 rounded-full backdrop-blur-xl inline-flex items-center justify-center transition-colors ${
            darkMode
              ? "bg-white/8 hover:bg-white/14 text-white/80"
              : "bg-slate-900/6 hover:bg-slate-900/12 text-slate-700"
          }`}
        >
          {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={() => setDrawerSection("settings")}
          aria-label="Open Controls and Phone Settings"
          className={`w-11 h-11 rounded-full backdrop-blur-xl inline-flex items-center justify-center transition-colors ${
            darkMode
              ? "bg-white/8 hover:bg-white/14 text-white/80"
              : "bg-slate-900/6 hover:bg-slate-900/12 text-slate-700"
          }`}
        >
          <SlidersHorizontal className="w-4 h-4" />
        </button>
      </div>

      {/* Pure Full-Screen Hands-Free Apple Siri Stage (ZERO manual talk buttons / ZERO boxes) */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-6 pb-10 max-w-3xl w-full mx-auto text-center">
        <div className="flex flex-col items-center space-y-6 w-full">
          {/* Open Floating Siri Transcript & Reply directly on canvas */}
          <div className="min-h-[108px] flex flex-col items-center justify-end space-y-3 max-w-xl px-2">
            {lastHeardText && (
              <p
                className={`text-base sm:text-lg font-normal leading-snug text-balance ${
                  darkMode ? "text-white/55" : "text-slate-500"
                }`}
              >
                “{lastHeardText}”
              </p>
            )}
            <h1
              className={`text-2xl sm:text-3xl font-medium tracking-tight leading-snug text-balance ${
                darkMode ? "text-white" : "text-slate-900"
              }`}
            >
              {lastSpokenReply}
            </h1>
          </div>

          <SiriVoiceOrb orbState={orbState} audioLevel={audioLevel} darkMode={darkMode} />

          <p
            className={`text-xs font-medium tracking-wide ${
              orbState === "permission_required"
                ? "text-amber-500"
                : orbState === "interrupted"
                  ? "text-rose-400"
                  : darkMode
                    ? "text-white/50"
                    : "text-slate-500"
            }`}
          >
            {statusHeadline}
          </p>

          {showPhotoGrantCard && (
            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => galleryFileInputRef.current?.click()}
                className="px-5 min-h-[44px] rounded-full bg-white text-slate-950 font-semibold text-sm shadow-lg hover:bg-white/90 transition-colors"
              >
                Choose Photos from Phone
              </button>
              <button
                type="button"
                onClick={() => setShowPhotoGrantCard(false)}
                className="px-4 min-h-[44px] rounded-full bg-white/10 hover:bg-white/16 text-white/80 text-xs font-medium transition-colors"
              >
                Close
              </button>
            </div>
          )}

          {micWarning && (
            <div className="max-w-md p-4 rounded-2xl border border-amber-500/35 bg-amber-500/10 backdrop-blur-xl text-xs text-amber-700 dark:text-amber-200 leading-relaxed space-y-3">
              <p>{micWarning}</p>
              <button
                type="button"
                onClick={applyAllBrowserPermissions}
                className="px-4 min-h-[44px] rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold transition-colors"
              >
                Allow Microphone &amp; Permissions
              </button>
            </div>
          )}
        </div>
      </main>

      <VoiceInspectorDrawer
        section={drawerSection}
        onChangeSection={setDrawerSection}
        onClose={() => setDrawerSection("none")}
        device={device}
        notifications={notifications}
        contacts={indexedContacts}
        apps={apps}
        memory={memory}
        accessibilityEnabled={accessibilityEnabled}
        onToggleAccessibility={() => setAccessibilityEnabled((a) => !a)}
        onConfirmWhatsAppSend={confirmWhatsAppSend}
        onConfirmSmsSend={confirmSmsSend}
        onOpenAppFromHome={(pkg) => {
          const found = apps.find((a) => a.packageName === pkg);
          if (found) processSpokenUtterance(`${found.appName} kholo`);
        }}
        onGoHome={() =>
          setDevice((d) => ({ ...d, activeScreen: "home", activePackage: "com.android.launcher" }))
        }
        onWipeMemory={() => {
          setMemory({
            preferredStyle: languagePreference,
            aliases: {},
            appLaunchCounts: {},
            conversationHistory: [],
            taskHistory: [],
            reminders: [],
          });
          speakAndAutoResumeListening("मैंने आपकी कन्वर्सेशन मेमोरी साफ़ कर दी है।");
        }}
        healthStatus={healthStatus}
        onRefreshHealth={checkBackendHealth}
        voiceOption={voiceOption}
        onChangeVoiceOption={setVoiceOption}
        speechRate={speechRate}
        onChangeSpeechRate={setSpeechRate}
        speechPitch={speechPitch}
        onChangeSpeechPitch={setSpeechPitch}
        languagePreference={languagePreference}
        onChangeLanguagePreference={setLanguagePreference}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        micPermissionState={micPermissionState}
        permissions={phonePermissions}
        offlineIndianVoices={offlineIndianVoices}
        speechRecognitionAvailable={speechRecAvailable}
        onRefreshPermissions={refreshPhonePermissions}
        onRequestBrowserPermission={(id) => requestBrowserPermission(id)}
        onApplyAllPermissions={applyAllBrowserPermissions}
        onRunSetupAgain={() => {
          setDrawerSection("none");
          setSetupWizardOpen(true);
        }}
        voiceProbeReport={voiceProbeReport}
        probingVoice={probingVoice}
        onRunVoiceProbe={handleRunVoiceProbe}
        lastLatency={lastLatency}
        onTriggerOcr={() => {
          setDrawerSection("none");
          ocrFileInputRef.current?.click();
        }}
      />

      <PhoneSetupWizard
        open={setupWizardOpen}
        permissions={phonePermissions}
        onRequestBrowserPermission={requestBrowserPermission}
        onRefreshPermissions={refreshPhonePermissions}
        onClose={() => setSetupWizardOpen(false)}
      />

      {pendingConfirmation && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-2xl bg-white dark:bg-[#111827] border border-amber-500/40 p-5 space-y-4">
            <div className="flex items-center gap-2 text-amber-500">
              <ShieldAlert className="w-5 h-5 shrink-0" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Owner Confirmation Required
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {pendingConfirmation.reason}
            </p>
            <div className="p-3 rounded-lg bg-slate-100 dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-200">
              {pendingConfirmation.summary}
            </div>

            {pendingConfirmation.candidates && (
              <div className="space-y-2">
                {pendingConfirmation.candidates.map((c) => (
                  <label
                    key={c.clusterId}
                    className="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="voice_candidate"
                        checked={selectedCandidateId === c.clusterId}
                        onChange={() => setSelectedCandidateId(c.clusterId)}
                      />
                      <span className="font-medium">{c.displayName}</span>
                    </div>
                    <span className="font-mono text-slate-500">{c.numbers[0]?.normalized}</span>
                  </label>
                ))}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setPendingConfirmation(null);
                  speakAndAutoResumeListening("ठीक है, मैंने कैंसल कर दिया है।");
                }}
                className="px-4 min-h-[44px] text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const conf = pendingConfirmation;
                  setPendingConfirmation(null);
                  const chosen = conf.candidates?.find((c) => c.clusterId === selectedCandidateId);
                  executeCalls(conf.command, conf.plannedCalls, "हो गया।", chosen?.displayName);
                }}
                className="px-4 min-h-[44px] text-xs font-medium rounded-lg bg-blue-600 text-white"
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
