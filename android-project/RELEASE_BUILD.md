# JARVIS AI — Native Android 15 Build & Release Guide (OnePlus Nord 3 Lite / CPH2467)

## Target Specification
- Device: OnePlus Nord CE 3 Lite 5G (`CPH2467`)
- OS: Android 15 (API 35) · OxygenOS 15
- Architecture: `arm64-v8a`
- Primary AI Brain: Google Gemini (`gemini-4-hydrogen` with automatic `gemini-3.5-flash-lite` quota fallback) via HTTPS backend proxy (`/api/jarvis/plan`, `/api/jarvis/ocr`, `/health`)
- Neural Female Voice: Google Gemini TTS (`gemini-3.8-flash-tts`, fallback `gemini-3.8-flash-lite-tts`, `Zephyr` / `Kore`) with offline Android `TextToSpeech` (`hi-IN` / `en-IN`) fallback

## 1. Debug APK Build & USB Install
```bash
# 1. Run JVM unit tests
gradle testDebugUnitTest

# 2. Build ARM64 debug APK
gradle assembleDebug

# 3. Install onto connected CPH2467 over ADB
adb install -r app/build/outputs/apk/debug/app-debug.apk
```
*(If a Gradle wrapper `./gradlew` is present after opening in Android Studio, `./gradlew` may be used interchangeably.)*

## 2. Signed Release APK Build
1. Generate a release keystore (keep outside version control):
   ```bash
   keytool -genkey -v -keystore jarvis-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias jarvis
   ```
2. Configure `signingConfigs.release` in `app/build.gradle.kts` via environment variables (`KEYSTORE_PATH`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`).
3. Build shrunk & obfuscated ARM64 release APK:
   ```bash
   gradle assembleRelease
   ```
   Output: `app/build/outputs/apk/release/app-release.apk`

## 3. OnePlus OxygenOS 15 Setup Checklist
1. **Apply All Permissions**: Launch JARVIS AI and grant Microphone, Contacts, Phone, Camera, Media, and Bluetooth runtime permissions, then use **Permissions Dashboard -> Apply All Permissions** for Notification Listener, Battery Optimization, and Optional Accessibility.
2. **Default Assistant**: Settings -> Apps -> Default Apps -> Digital Assistant App -> Select **JARVIS AI**.
3. **Battery Optimization**: Settings -> Battery -> Battery Optimization -> JARVIS AI -> **Don't optimize** (required on OxygenOS 15 so `VoiceForegroundService` stays active during active sessions).
4. **Optional AccessibilityService**: Settings -> Accessibility -> Downloaded Apps -> **JARVIS Screen Operator** (enable only if screen automation is desired).
5. **Notification Access**: Settings -> Notifications -> Notification Access -> **JARVIS Notification Reader** (required for reading/replying to WhatsApp notifications by voice).
6. **Physical Device Voice Verification (`CPH2467`)**:
   - Confirm immediate mic launch without tapping the Orb, and accurate `"Always-On Listening"` state only when `SpeechRecognizer` is active.
   - Verify all 8 voice commands: `"Hey Jarvis"`, `"Jarvis suno"`, `"Jarvis ruko"`, `"Jarvis so jao"`, `"Jarvis dobara suno"`, `"Jarvis WhatsApp kholo"`, `"Jarvis phone kholo"`, `"Jarvis mujhe call lagao"`.
   - Verify outgoing calls to saved contacts prepare the dialer and ask voice/tap confirmation before dialing (`ACTION_CALL` / `ACTION_DIAL`).

