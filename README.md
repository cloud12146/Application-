# JARVIS AI — Voice-First Android 15 Personal Operator

**Target Device:** OnePlus Nord CE 3 Lite 5G (`CPH2467`), Android 15 (API 35, OxygenOS 15), `arm64-v8a`  
**AI Provider:** Google Gemini only (`GEMINI_API_KEY` stored exclusively server-side)

---

## Architecture Overview

1. **Siri-Inspired Voice Interface**
   - Native Android: the Activity starts SpeechRecognizer automatically while the app is foregrounded after RECORD_AUDIO is granted; the UI has no manual talk button.
   - Browser preview: Web SpeechRecognition support and microphone permission depend on the browser/WebView. It is not a substitute for native Android speech recognition.
   - Full-screen glassmorphic AI Orb with fluid blue, violet, cyan, and magenta plasma waves, orbital particles, and glass specular reflections synchronized with real audio RMS (`listening`, `thinking`, `speaking`, `interrupted`, `paused`, `permission_required`).
   - Zero typing inputs, zero manual talk/wake buttons, zero demo phrases, and zero simulated microphone fallbacks (if permission is denied, clear browser/Android Settings enablement instructions are shown honestly).
   - Hands-free voice controls in Hindi (Devanagari & Romanized) and Hinglish: `"Jarvis so jao"` enters standby while retaining wake-phrase recognition; `"Jarvis suno"` / `"Hey Jarvis"` resumes normal commands; `"Jarvis band ho jao"` ends the session until the app is reopened.
   - Current limitation: the microphone is stopped during TTS playback to prevent feedback, so voice barge-in (saying `"Jarvis ruko"` while JARVIS is already speaking) is not supported yet.

2. **On-Device Fast-Path + Google Gemini Reasoning (`LocalFastRouter` + `/api/jarvis/plan`)**
   - Native Android routes supported device commands to Kotlin hardware/app operators. Actual success is determined by each operator result; unknown tool names must be reported as unsupported rather than treated as successful.
   - The browser app uses a simulated device state for preview only. Its phone actions do not control the connected Android handset.
   - Multi-turn dialogue, follow-up questions (`"Ab Rahul ko message bhejo"` -> `"Kal milte hain"` -> voice confirmation), pronoun coreference (`"useko kholo"`, `"ab call lagao"`), OCR, and Q&A route through the secure Express proxy to Google Gemini (`gemini-4-hydrogen` with automatic `gemini-3.5-flash-lite` quota fallback and cached HTTP client reuse).

3. **Natural Indian Female Neural Voice & Mic/TTS Conflict Prevention (`gemini-3.8-flash-tts` + Offline `hi-IN`/`en-IN` Fallback)**
   - Consistent voice identity across sentences (`Zephyr` / `Kore`), Hinglish-to-Devanagari phonetic normalization, next-sentence prefetching, WAV soft-limiting (`-1 dBFS`), and real-time output amplitude metering (`AnalyserNode` on Web, `Visualizer` on Android).
   - Active microphone/recognizer streams stop cleanly before TTS playback starts and automatically re-arm ~220–250ms after speech completes to prevent speaker-into-mic echo loops and Android audio focus conflicts.

4. **Android 15 Phone Operator & Honest Background Constraints (`/android-project/`)**
   - Guided Phone Setup Wizard + live Permission Dashboard (`PhoneSetupManager.kt`), local Room database (`JarvisRoomDatabase.kt`), local deduplicated Contact Intelligence (`ContactIntelligenceEngine.kt`), PackageManager `<queries>` App Registry (`AppIntelligenceEngine.kt`), optional user-enabled `JarvisAccessibilityService`, and `JarvisNotificationListenerService` with OTP/credential redaction.
   - **Android 15 Disclosure:** The current native Activity stops its recognizer on `ON_PAUSE` and resumes it on `ON_RESUME`. Therefore background/lock-screen microphone listening is not implemented in the current Activity flow. A foreground-service class is present in the source but is not wired into the Activity lifecycle; do not assume it provides background listening. The app cannot silently capture audio while closed.

---

## Web Preview vs Native Android

The browser app is a development preview. Its contacts, installed-app list, notifications, gallery, battery, volume, and device-screen state are seeded/simulated data. It can exercise the web voice/Gemini flow, but it cannot perform real Android calls, flashlight changes, app launches, SMS, WhatsApp sends, or notification access. Use the native Android project for real handset integration.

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

Download the ZIP from `/api/android-project/download` (or enter `android-project/`):

```bash
gradle testDebugUnitTest
gradle assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

See `android-project/RELEASE_BUILD.md` for signed release instructions and OnePlus OxygenOS 15 setup steps.

---

## Verification Scope

- A GitHub Actions workflow builds the native debug APK and runs Android unit tests on pushes and pull requests. The generated APK is published as a workflow artifact.
- A successful CI build verifies compilation only; it does not prove microphone capture, TTS audibility, permissions, OEM background behavior, or phone actions on a physical device.
- **Physical Device Verification Required:** Install the CI APK on OnePlus Nord CE 3 Lite (`CPH2467`) / Android 15 and test real Hindi/Hinglish speech, Gemini replies, spoken TTS, pause/resume, flashlight, volume, app launch, calls/messages with confirmation, and permission-denied behavior.
