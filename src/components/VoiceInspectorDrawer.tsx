import React from "react";
import { Download, RefreshCw, ScanText, X } from "lucide-react";
import {
  DrawerSection,
  HealthStatus,
  IndexedContact,
  InstalledApp,
  PersonalMemoryState,
  PhoneNotification,
  PhonePermissionItem,
  SimulatedDeviceState,
} from "../types/jarvis";
import { VOICE_OPTIONS, VoiceOptionId, VoiceProbeReport } from "../engines/femaleTts";
import { DeviceSimulator } from "./DeviceSimulator";
import { PermissionDashboard } from "./PermissionDashboard";
import { AndroidSourceModule } from "./AndroidSourceModule";

interface VoiceInspectorDrawerProps {
  section: DrawerSection;
  onChangeSection: (section: DrawerSection) => void;
  onClose: () => void;
  device: SimulatedDeviceState;
  notifications: PhoneNotification[];
  contacts: IndexedContact[];
  apps: InstalledApp[];
  memory: PersonalMemoryState;
  accessibilityEnabled: boolean;
  onToggleAccessibility: () => void;
  onConfirmWhatsAppSend: () => void;
  onConfirmSmsSend: () => void;
  onOpenAppFromHome: (pkg: string) => void;
  onGoHome: () => void;
  onWipeMemory: () => void;
  // Settings props
  healthStatus: HealthStatus;
  onRefreshHealth: () => void;
  voiceOption: VoiceOptionId;
  onChangeVoiceOption: (v: VoiceOptionId) => void;
  speechRate: number;
  onChangeSpeechRate: (rate: number) => void;
  speechPitch: number;
  onChangeSpeechPitch: (pitch: number) => void;
  languagePreference: string;
  onChangeLanguagePreference: (lang: string) => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  micPermissionState: string;
  permissions: PhonePermissionItem[];
  offlineIndianVoices: { name: string; lang: string }[];
  speechRecognitionAvailable: boolean;
  onRefreshPermissions: () => void;
  onRequestBrowserPermission: (id: string) => void;
  onApplyAllPermissions: () => void;
  onRunSetupAgain: () => void;
  voiceProbeReport: VoiceProbeReport | null;
  probingVoice: boolean;
  onRunVoiceProbe: () => void;
  lastLatency: { route: "local" | "gemini"; responseMs: number; firstAudioMs: number | null; model?: string } | null;
  onTriggerOcr?: () => void;
}

/**
 * Voice-Inspected Slide-Over Panel & Settings (ZERO text inputs / typing boxes)
 */
export const VoiceInspectorDrawer: React.FC<VoiceInspectorDrawerProps> = ({
  section,
  onChangeSection,
  onClose,
  device,
  notifications,
  contacts,
  apps,
  memory,
  accessibilityEnabled,
  onToggleAccessibility,
  onConfirmWhatsAppSend,
  onConfirmSmsSend,
  onOpenAppFromHome,
  onGoHome,
  onWipeMemory,
  healthStatus,
  onRefreshHealth,
  voiceOption,
  onChangeVoiceOption,
  speechRate,
  onChangeSpeechRate,
  speechPitch,
  onChangeSpeechPitch,
  languagePreference,
  onChangeLanguagePreference,
  darkMode,
  onToggleDarkMode,
  micPermissionState,
  permissions,
  offlineIndianVoices,
  speechRecognitionAvailable,
  onRefreshPermissions,
  onRequestBrowserPermission,
  onApplyAllPermissions,
  onRunSetupAgain,
  voiceProbeReport,
  probingVoice,
  onRunVoiceProbe,
  lastLatency,
  onTriggerOcr,
}) => {
  if (section === "none") return null;

  const tabs: { id: Exclude<DrawerSection, "none">; label: string }[] = [
    { id: "device", label: "Phone State" },
    { id: "permissions", label: "Permissions" },
    { id: "settings", label: "Settings" },
    { id: "contacts", label: "Contacts" },
    { id: "apps", label: "Apps" },
    { id: "memory", label: "Memory" },
    { id: "source", label: "Android Source" },
  ];

  return (
    <div className="fixed inset-0 z-40 bg-black/50 flex justify-end">
      <div className="w-full max-w-3xl h-full bg-white dark:bg-[#0B0F17] border-l border-slate-200 dark:border-slate-800 flex flex-col">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-1 overflow-x-auto">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onChangeSection(t.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                  section === t.id
                    ? "bg-blue-600 text-white"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onTriggerOcr && (
              <button
                type="button"
                onClick={onTriggerOcr}
                className="px-2.5 min-h-[36px] text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <ScanText className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Scan OCR</span>
              </button>
            )}
            <a
              href="/api/android-project/download"
              download="jarvis-ai-android15-cph2467.zip"
              className="px-2.5 min-h-[36px] text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-500 text-white inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Android ZIP</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Inspector"
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {section === "device" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                <span className="text-xs text-slate-700 dark:text-slate-300">
                  Optional AccessibilityService (Screen Automation)
                </span>
                <button
                  type="button"
                  onClick={onToggleAccessibility}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                >
                  {accessibilityEnabled ? "Enabled" : "Off"}
                </button>
              </div>
              <DeviceSimulator
                device={device}
                notifications={notifications}
                installedApps={apps}
                onConfirmWhatsAppSend={onConfirmWhatsAppSend}
                onConfirmSmsSend={onConfirmSmsSend}
                onOpenAppFromHome={onOpenAppFromHome}
                onGoHome={onGoHome}
              />
            </div>
          )}

          {section === "permissions" && (
            <PermissionDashboard
              permissions={permissions}
              offlineIndianVoices={offlineIndianVoices}
              speechRecognitionAvailable={speechRecognitionAvailable}
              onRefreshPermissions={onRefreshPermissions}
              onRequestBrowserPermission={onRequestBrowserPermission}
              onApplyAllPermissions={onApplyAllPermissions}
              onRunSetupAgain={onRunSetupAgain}
            />
          )}

          {section === "settings" && (
            <div className="space-y-5 text-xs">
              {/* Gemini Connection Status */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      Google Gemini Connection (/health)
                    </p>
                    <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                      {healthStatus.provider} · {healthStatus.model} · TTS: {healthStatus.ttsModel}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onRefreshHealth}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Test Connection
                  </button>
                </div>
                <p
                  className={
                    healthStatus.status === "ok" && healthStatus.geminiAuthenticated
                      ? "text-emerald-600 dark:text-emerald-400 font-medium"
                      : "text-amber-600 dark:text-amber-400 font-medium"
                  }
                >
                  {healthStatus.status === "ok" && healthStatus.geminiAuthenticated
                    ? `Verified Online (${healthStatus.latencyMs ?? 0}ms)`
                    : healthStatus.error || `Status: ${healthStatus.status}`}
                </p>
                {lastLatency && (
                  <p className="text-[11px] font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                    Last Turn ({lastLatency.route === "local" ? "On-device Fast-Path" : lastLatency.model || "Gemini"}): {lastLatency.responseMs}ms response
                    {lastLatency.firstAudioMs !== null ? ` · ${lastLatency.firstAudioMs}ms first audio` : ""}
                  </p>
                )}
              </div>

              {/* Neural Female Voice Selection */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  Siri-Style Natural Female Voice
                </p>
                <div className="space-y-2">
                  {VOICE_OPTIONS.map((opt) => (
                    <label
                      key={opt.id}
                      className="flex items-center gap-2.5 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer"
                    >
                      <input
                        type="radio"
                        name="voice_option"
                        checked={voiceOption === opt.id}
                        onChange={() => onChangeVoiceOption(opt.id)}
                      />
                      <span className="text-slate-800 dark:text-slate-200">{opt.label}</span>
                    </label>
                  ))}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                  <div>
                    <p className="text-slate-600 dark:text-slate-300 mb-1.5 font-mono tabular-nums">
                      Speaking Speed: {speechRate.toFixed(2)}x
                    </p>
                    <input
                      type="range"
                      min="0.80"
                      max="1.35"
                      step="0.05"
                      value={speechRate}
                      onChange={(e) => onChangeSpeechRate(parseFloat(e.target.value))}
                      className="w-full"
                    />
                  </div>
                  <div>
                    <p className="text-slate-600 dark:text-slate-300 mb-1.5 font-mono tabular-nums">
                      Voice Pitch (Fallback): {speechPitch.toFixed(2)}x
                    </p>
                    <input
                      type="range"
                      min="0.90"
                      max="1.18"
                      step="0.02"
                      value={speechPitch}
                      onChange={(e) => onChangeSpeechPitch(parseFloat(e.target.value))}
                      className="w-full"
                    />
                  </div>
                </div>

                {/* Live Neural Voice Quality Diagnostics */}
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      Neural Voice Diagnostics (Kore vs Zephyr)
                    </span>
                    <button
                      type="button"
                      onClick={onRunVoiceProbe}
                      disabled={probingVoice}
                      className="px-3 py-1 rounded-lg border border-slate-300 dark:border-slate-700 whitespace-nowrap"
                    >
                      {probingVoice ? "Checking..." : "Run Diagnostic"}
                    </button>
                  </div>

                  {voiceProbeReport && (
                    <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
                      <p className="font-medium text-emerald-600 dark:text-emerald-400">
                        Recommended Auto Voice: {voiceProbeReport.recommendedAutoVoice}
                      </p>
                      {voiceProbeReport.results.map((r) => (
                        <p key={r.voice} className="text-[11px] font-mono text-slate-600 dark:text-slate-300">
                          {r.voice}: {r.ok ? `OK (${r.latencyMs}ms · ${r.sampleRate}Hz · ${r.durationSec}s · clip:${r.clippedSamples})` : `ERR (${r.error})`}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Language, Voice Commands & Theme */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  Language, Voice Control &amp; Appearance
                </p>
                <div className="flex flex-wrap gap-2">
                  {["Hinglish", "Hindi", "Indian English"].map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => onChangeLanguagePreference(lang)}
                      className={`px-3 py-1.5 rounded-lg border whitespace-nowrap ${
                        languagePreference === lang
                          ? "bg-blue-600 border-blue-500 text-white"
                          : "border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                      }`}
                    >
                      {lang}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <span className="text-slate-600 dark:text-slate-300">
                    Always-On Mic Status
                  </span>
                  <span className="font-mono text-slate-800 dark:text-slate-200">
                    {micPermissionState}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-slate-600 dark:text-slate-300">
                    Theme Appearance
                  </span>
                  <button
                    type="button"
                    onClick={onToggleDarkMode}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-medium"
                  >
                    {darkMode ? "Dark Mode" : "Light Mode"}
                  </button>
                </div>

                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed pt-1">
                  Hands-free voice commands: &quot;Jarvis ruko&quot; stops audio immediately, &quot;Jarvis so jao&quot; pauses active conversation, and &quot;Jarvis suno&quot; resumes listening while the app is active. On Android 15 (OxygenOS 15), continuous background capture requires an active microphone foreground service and cannot bypass OS background shutdown restrictions.
                </p>
              </div>
            </div>
          )}

          {section === "contacts" && (
            <div className="space-y-3">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Indexed locally on device · {contacts.length} unique contacts · Voice-resolvable via Hindi &amp; English aliases
              </p>
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
                {contacts.map((c) => (
                  <div key={c.clusterId} className="p-3 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-medium text-slate-900 dark:text-slate-100">{c.displayName}</p>
                      <p className="font-mono text-slate-500 dark:text-slate-400">
                        {c.numbers.map((n) => n.normalized).join(" · ")}
                      </p>
                    </div>
                    <span className={c.hasWhatsApp ? "text-emerald-600 dark:text-emerald-400 font-medium" : "text-slate-400"}>
                      {c.hasWhatsApp ? "WhatsApp" : "Phone"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {section === "apps" && (
            <div className="space-y-3">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Android 15 &lt;queries&gt; PackageManager Registry · Voice-launchable
              </p>
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
                {apps.map((app) => (
                  <div key={app.packageName} className="p-3 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-medium text-slate-900 dark:text-slate-100">{app.appName}</p>
                      <p className="font-mono text-slate-500 dark:text-slate-400">{app.packageName}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenAppFromHome(app.packageName)}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
                    >
                      Launch
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {section === "memory" && (
            <div className="space-y-4 text-xs">
              <div className="flex items-center justify-between">
                <p className="text-slate-500 dark:text-slate-400">
                  Local Room DB + Encrypted Memory · Review or delete anytime by voice
                </p>
                <button
                  type="button"
                  onClick={onWipeMemory}
                  className="px-3 py-1.5 rounded-lg bg-red-600/15 text-red-600 dark:text-red-400 font-medium"
                >
                  Wipe Memory
                </button>
              </div>
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                <p className="font-semibold text-slate-900 dark:text-slate-100">Saved Aliases</p>
                {Object.entries(memory.aliases).map(([k, v]) => (
                  <p key={k} className="text-slate-600 dark:text-slate-300">
                    <span className="font-mono text-blue-600 dark:text-cyan-400">{k}</span> → {v}
                  </p>
                ))}
              </div>
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                <p className="font-semibold text-slate-900 dark:text-slate-100">Reminders ({memory.reminders.length})</p>
                {memory.reminders.map((r) => (
                  <p key={r.id} className="text-slate-600 dark:text-slate-300">
                    {r.title} · <span className="text-slate-400">{r.whenText}</span>
                  </p>
                ))}
              </div>
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                <p className="font-semibold text-slate-900 dark:text-slate-100">Recent Verified Actions</p>
                {memory.taskHistory.length === 0 ? (
                  <p className="text-slate-400">Speak a command to record actions.</p>
                ) : (
                  memory.taskHistory.slice(0, 10).map((t) => (
                    <div key={t.id} className="pb-2 border-b border-slate-200 dark:border-slate-800 last:border-b-0">
                      <p className="font-medium text-slate-800 dark:text-slate-200">{t.command}</p>
                      <p className="text-slate-500 dark:text-slate-400">{t.evidence}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {section === "source" && <AndroidSourceModule />}
        </div>
      </div>
    </div>
  );
};
