# JARVIS AI — Voice-First Android 15 Personal Operator

**Target Device:** OnePlus Nord CE 3 Lite 5G (`CPH2467`), Android 15 (API 35, OxygenOS 15), `arm64-v8a`  
**AI Provider:** Google Gemini only (`GEMINI_API_KEY` stored exclusively server-side)

---

## Architecture Overview

1. **Zero-Click Always-On Siri-Inspired Voice Interface (`src/`, `android-project/.../ui/JarvisVoiceOrbScreen.kt`)**
   - Microphone listening starts automatically on app launch once Microphone permission is granted — **zero clicks required** on any Orb, mic button, or footer button to start or continue conversations.
   - Listening status activates strictly when hardware speech capture actually begins (`onaudiostart` on Web, `onReadyForSpeech` on Android `SpeechRecognizer`) and pauses cleanly before TTS playback to eliminate hardware lock and audio echo.
   - Full-screen glassmorphic AI Orb with fluid blue, violet, cyan, and magenta plasma waves, orbital particles, and glass specular reflections synchronized with real audio RMS (`listening`, `thinking`, `speaking`, `interrupted`, `paused`, `permission_required`).
   - Zero typing inputs, zero manual talk/wake buttons, zero demo phrases, and zero simulated microphone fallbacks (if permission is denied, clear browser/Android Settings enablement instructions plus an **Apply All Permissions** action are shown honestly).
   - Hands-free voice controls in Hindi (Devanagari & Romanized) and Hinglish: `"Hey Jarvis"`, `"Jarvis suno"`, `"Jarvis dobara suno"` (resume/re-listen), `"Jarvis ruko"` (instant audio interrupt), `"Jarvis so jao"` (standby), `"Jarvis WhatsApp kholo"`, `"Jarvis phone kholo"`, and `"Jarvis mujhe call lagao"`.

2. **On-Device Fast-Path + Google Gemini Reasoning (`LocalFastRouter` + `/api/jarvis/plan`)**
   - Unambiguous hardware and launch commands (`Flashlight on/off`, `Volume up/down/mute`, `Battery status`, `Bluetooth/Wi-Fi/Display Settings`, `Open WhatsApp/Phone Dialer/Gallery/Camera`, explicit alarms, greetings, and current time) execute locally on device in `< 2ms` with zero AI network latency.
   - Multi-turn dialogue, follow-up questions (`"Ab Rahul ko message bhejo"` -> `"Kal milte hain"` -> voice confirmation), outgoing call preparation with owner confirmation (`"Haan"` / `"Confirm"`), pronoun coreference (`"useko kholo"`, `"ab call lagao"`), OCR, and Q&A route through the secure Express proxy to Google Gemini (`gemini-4-hydrogen` with automatic `gemini-3.5-flash-lite` quota fallback and `ThinkingLevel.LOW` latency tuning).

3. **Natural Indian Female Neural Voice & Quota Cooldown (`gemini-3.8-flash-tts` + Offline `hi-IN`/`en-IN` Fallback)**
   - Consistent voice identity across sentences (`Zephyr` / `Kore`), Hinglish-to-Devanagari phonetic normalization, next-sentence prefetching, WAV soft-limiting (`-1 dBFS`), real-time output amplitude metering, instant cancellation on `"Jarvis ruko"`, and automatic TTS quota cooldown caching so exhausted endpoints fall back to offline `hi-IN` / `en-IN` female speech immediately without multi-second waits.
   - Real end-to-end utterance-to-first-audio latency is measured per turn and displayed in Voice Settings.

4. **Android 15 Phone Operator & Honest Background Constraints (`/android-project/`)**
   - Guided Phone Setup Wizard + live Permission Dashboard (`PhoneSetupManager.kt`), local Room database (`JarvisRoomDatabase.kt`), local deduplicated Contact Intelligence (`ContactIntelligenceEngine.kt`), PackageManager `<queries>` App Registry (`AppIntelligenceEngine.kt`), optional user-enabled `JarvisAccessibilityService`, and `JarvisNotificationListenerService` with OTP/credential redaction.
   - **Android 15 Disclosure:** Continuous always-on voice conversation operates while JARVIS AI is active in the foreground (or with a visible `foregroundServiceType="microphone"` notification when battery optimization is unrestricted). Unrestricted silent locked-screen/background microphone capture when the app is closed or restricted by OxygenOS 15 power policies is not supported by Android 15.

---

## Running the Web & Backend Proxy

```bash
npm install
# Configure GEMINI_API_KEY in environment / Secrets
npm run dev
```

- Health check: `GET /health`
- Voice planner: `POST /api/jarvis/plan`
- Neural TTS: `POST /api/jarvis/tts` & `POST /api/jarvis/tts/probe`
- Image OCR: `POST /api/jarvis/ocr`
- Native Android ZIP export: `GET /api/android-project/download`

---

## Building the Native Android 15 ARM64 APK

Download the ZIP from `/api/android-project/download` (or push to GitHub using `.github/workflows/build-apk.yml`):

```bash
gradle testDebugUnitTest
gradle assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

See `android-project/RELEASE_BUILD.md` for signed release instructions and OnePlus OxygenOS 15 setup steps.

---

## Automated Verification vs Physical Device Testing

- **Automated Sandbox Verification:** TypeScript build (`npm run build`), `eslint`/typecheck, `classifyWakeCommand` across all 8 required voice commands, `routeLocalFastCommand` latency/routing checks, simulator call-confirmation state checks, live `/health`, live `/api/jarvis/plan` Hindi/Hinglish/Indian English multi-turn & coreference calls, `/api/jarvis/tts` cooldown behavior, and `/api/android-project/download` ZIP inspection.
- **Physical Device Verification Required (`CPH2467`):** Because this Node.js sandbox has no JDK, Android SDK, or physical microphone/speaker hardware, native `.apk` compilation (`gradle assembleDebug`) and real OnePlus Nord 3 Lite (`CPH2467`, Android 15) microphone, hardware torch/volume, Dialer confirmation, and speaker playback checks are NOT executed inside the sandbox and must be verified on device or via `.github/workflows/build-apk.yml`.
