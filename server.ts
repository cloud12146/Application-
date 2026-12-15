import express from "express";
import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import JSZip from "jszip";
import { createServer as createViteServer } from "vite";
import { FunctionDeclaration, GoogleGenAI, ThinkingLevel, Type } from "@google/genai";

dotenv.config();

const PORT = Number.parseInt(process.env.PORT ?? "8080", 10);
const ANDROID_PROJECT_ROOT = path.resolve(process.cwd(), "android-project");
const GEMINI_MODEL = "gemini-4-hydrogen";
const GEMINI_LITE_MODEL = "gemini-3.5-flash-lite";
const GEMINI_TTS_MODEL = "gemini-3.8-flash-tts";
const GEMINI_TTS_LITE_MODEL = "gemini-3.8-flash-lite-tts";

function getGeminiApiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === "MY_GEMINI_API_KEY") return null;
  return key;
}

let cachedAiKey: string | null = null;
let sharedGeminiClient: GoogleGenAI | null = null;
let sharedGeminiTtsClient: GoogleGenAI | null = null;
let primaryModelCooldownUntil = 0;
let ttsPrimaryCooldownUntil = 0;
let ttsBothExhaustedUntil = 0;
const QUOTA_COOLDOWN_MS = 10 * 60 * 1000;

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED") || msg.toLowerCase().includes("quota");
}

function getActivePlannerModel(): string {
  return Date.now() < primaryModelCooldownUntil ? GEMINI_LITE_MODEL : GEMINI_MODEL;
}

function getActiveTtsModel(): string {
  return Date.now() < ttsPrimaryCooldownUntil ? GEMINI_TTS_LITE_MODEL : GEMINI_TTS_MODEL;
}

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = getGeminiApiKey();
  if (!apiKey) return null;
  if (!sharedGeminiClient || cachedAiKey !== apiKey) {
    cachedAiKey = apiKey;
    sharedGeminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
    sharedGeminiTtsClient = null;
  }
  return sharedGeminiClient;
}

function createGeminiTtsClient(): GoogleGenAI | null {
  const apiKey = getGeminiApiKey();
  if (!apiKey) return null;
  if (!sharedGeminiTtsClient || cachedAiKey !== apiKey) {
    cachedAiKey = apiKey;
    sharedGeminiTtsClient = new GoogleGenAI({
      apiKey,
      apiVersion: "v1beta",
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
    sharedGeminiClient = null;
  }
  return sharedGeminiTtsClient;
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message.toLowerCase() : "";
      const isDailyQuota = msg.includes("perday") || msg.includes("free_tier_requests");
      const isTransient =
        !isDailyQuota &&
        (msg.includes("429") ||
          msg.includes("503") ||
          msg.includes("timeout") ||
          msg.includes("econnreset") ||
          msg.includes("unavailable"));
      if (!isTransient || attempt === maxRetries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 450 * (attempt + 1)));
    }
  }
  throw lastError;
}

const otpOrCredentialPattern =
  /\b(\d{4,8})\b(?=.*(otp|verification|pin|cvv|code))|(otp|one time password|mpin|upi pin|cvv|password|passwd|auth token|secret key)\s*[:=]?\s*\S+/gi;

function redactSensitiveTokens(input: string): string {
  return input.replace(otpOrCredentialPattern, "[REDACTED_CREDENTIAL]");
}

type SpeechLang = "hindi" | "hinglish" | "en-in";

const HINGLISH_PHONETIC_MAP: Record<string, string> = {
  ji: "जी",
  bilkul: "बिल्कुल",
  abhi: "अभी",
  kar: "कर",
  rahi: "रही",
  hoon: "हूँ",
  hu: "हूँ",
  hai: "है",
  hain: "हैं",
  ho: "हो",
  gaya: "गया",
  gayi: "गयी",
  kholo: "खोलो",
  khol: "खोल",
  diya: "दिया",
  di: "दी",
  bhejo: "भेजो",
  bhej: "भेज",
  lagao: "लगाओ",
  laga: "लगा",
  padho: "पढ़ो",
  batao: "बताओ",
  suno: "सुनो",
  ruko: "रुको",
  chalu: "चालू",
  band: "बंद",
  main: "मैं",
  mein: "में",
  ko: "को",
  ka: "का",
  ki: "की",
  ke: "के",
  se: "से",
  par: "पर",
  kya: "क्या",
  kitni: "कितनी",
  kitna: "कितना",
  kal: "कल",
  aaj: "आज",
  subah: "सुबह",
  baje: "बजे",
  kripya: "कृपया",
  kijiye: "कीजिए",
  boliye: "बोलिए",
  samasya: "समस्या",
  sampark: "संपर्क",
  theek: "ठीक",
  thik: "ठीक",
  nahi: "नहीं",
  nahin: "नहीं",
  pahunch: "पहुँच",
  chaliye: "चलिए",
  dekho: "देखो",
  aayi: "आयी",
  badhao: "बढ़ाओ",
  kam: "कम",
  karo: "करो",
  yaad: "याद",
  dilana: "दिलाना",
  mujhe: "मुझे",
  aapki: "आपकी",
  aapka: "आपका",
  madad: "मदद",
  namaste: "नमस्ते",
  chhota: "छोटा",
  suvichar: "सुविचार",
  sunao: "सुनाओ",
  jao: "जाओ",
  so: "सो",
  ja: "जा",
  ruk: "रुक",
};

function detectSpeechLanguage(text: string): SpeechLang {
  const devanagariMatches = text.match(/[\u0900-\u097F]/g) ?? [];
  const latinMatches = text.match(/[a-zA-Z]/g) ?? [];
  if (devanagariMatches.length > 0 && latinMatches.length === 0) return "hindi";
  if (devanagariMatches.length > 0) return "hinglish";
  const words = text.toLowerCase().split(/\W+/);
  const hindiCueCount = words.filter((w) => Object.prototype.hasOwnProperty.call(HINGLISH_PHONETIC_MAP, w)).length;
  return hindiCueCount >= 1 ? "hinglish" : "en-in";
}

function normalizeTextForIndianTts(raw: string): { normalized: string; lang: SpeechLang } {
  let cleaned = raw
    .replace(/[*_`~#|•·—]/g, " ")
    .replace(/\.{2,}/g, "। ")
    .replace(/\bWi-?Fi\b/gi, "वाई फाई")
    .replace(/\bSMS\b/g, "एस एम एस")
    .replace(/\bOTP\b/g, "ओ टी पी")
    .replace(/\bOCR\b/g, "ओ सी आर")
    .replace(/\bPDF\b/g, "पी डी एफ")
    .replace(/\bUPI\b/g, "यू पी आई")
    .replace(/\bA11y\b/gi, "Accessibility")
    .replace(/(\d+)\s*%/g, "$1 percent")
    .replace(/(\d{1,2}):(\d{2})\b/g, (_, h, m) => (m === "00" ? `${Number(h)} baje` : `${Number(h)} ${m}`))
    .replace(/\s+/g, " ")
    .trim();

  const lang = detectSpeechLanguage(cleaned);

  // Convert Romanized Hindi words inside Hinglish to Devanagari so neural TTS preserves authentic Indian pronunciation
  if (lang === "hinglish") {
    cleaned = cleaned.replace(/\b([a-zA-Z]+)\b/g, (word) => {
      const lower = word.toLowerCase();
      return HINGLISH_PHONETIC_MAP[lower] ?? word;
    });
  }

  return { normalized: cleaned, lang };
}

function analyzeAndNormalizeWav(base64Audio: string): {
  base64Audio: string;
  sampleRate: number;
  durationSec: number;
  peakAmp: number;
  rms: number;
  clippedSamples: number;
} {
  const buf = Buffer.from(base64Audio, "base64");
  if (buf.length <= 44 || buf.slice(0, 4).toString("ascii") !== "RIFF") {
    return { base64Audio, sampleRate: 24000, durationSec: 0, peakAmp: 0, rms: 0, clippedSamples: 0 };
  }
  const sampleRate = buf.readUInt32LE(24) || 24000;
  const dataBytes = buf.length - 44;
  const totalSamples = Math.floor(dataBytes / 2);
  let peakAmp = 0;
  let clippedSamples = 0;
  let rmsSum = 0;

  for (let i = 44; i + 1 < buf.length; i += 2) {
    const s = buf.readInt16LE(i);
    const abs = Math.abs(s);
    if (abs > peakAmp) peakAmp = abs;
    if (abs >= 32760) clippedSamples++;
    rmsSum += s * s;
  }

  // Soft-limit at ~-1 dBFS (29200) when samples approach 16-bit full scale to prevent metallic distortion
  let outBuf = buf;
  if (peakAmp > 29500) {
    const scale = 29200 / peakAmp;
    outBuf = Buffer.from(buf);
    for (let i = 44; i + 1 < outBuf.length; i += 2) {
      const scaled = Math.round(outBuf.readInt16LE(i) * scale);
      outBuf.writeInt16LE(Math.max(-32767, Math.min(32767, scaled)), i);
    }
    peakAmp = 29200;
  }

  return {
    base64Audio: outBuf.toString("base64"),
    sampleRate,
    durationSec: Number((totalSamples / sampleRate).toFixed(2)),
    peakAmp,
    rms: Math.round(Math.sqrt(rmsSum / Math.max(1, totalSamples))),
    clippedSamples,
  };
}

interface CachedTtsClip {
  audioBase64: string;
  voiceName: string;
  model: string;
  lang: SpeechLang;
  durationSec: number;
}

const ttsAudioCache = new Map<string, CachedTtsClip>();
let recommendedAutoVoice: "Zephyr" | "Kore" = "Zephyr";

const geminiToolDeclarations: FunctionDeclaration[] = [
  {
    name: "ask_follow_up_message",
    description:
      "Ask the user by voice what message to send when they name a recipient without specifying the message body (e.g., 'Sonam ko message bhejo' -> 'जी, Sonam को क्या मैसेज भेजना है?').",
    parameters: {
      type: Type.OBJECT,
      properties: {
        recipientQuery: { type: Type.STRING, description: "Contact name or alias." },
        spokenPrompt: { type: Type.STRING, description: "Polite Hindi/Hinglish question asking for message content." },
        channel: { type: Type.STRING, description: "whatsapp or sms" },
      },
      required: ["recipientQuery", "spokenPrompt"],
    },
  },
  {
    name: "resolve_and_send_whatsapp",
    description:
      "Open WhatsApp conversation and prepare message for a contact when both recipient and message text are known.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        recipientQuery: { type: Type.STRING, description: "Contact name or alias." },
        messageText: { type: Type.STRING, description: "Exact message content to prepare." },
        mode: { type: Type.STRING, description: "'new_message' or 'reply_last'" },
      },
      required: ["recipientQuery", "messageText", "mode"],
    },
  },
  {
    name: "prepare_sms_message",
    description: "Prepare an SMS message via official Android SMS intent for a saved contact.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        recipientQuery: { type: Type.STRING, description: "Contact name or alias." },
        messageText: { type: Type.STRING, description: "SMS text content." },
      },
      required: ["recipientQuery", "messageText"],
    },
  },
  {
    name: "read_last_message",
    description: "Read the last unread notification or message from a sender (e.g., mummy ka last message padho).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        senderQuery: { type: Type.STRING, description: "Sender name or alias." },
      },
      required: ["senderQuery"],
    },
  },
  {
    name: "place_phone_call",
    description: "Make a phone call to a saved contact or alias.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        recipientQuery: { type: Type.STRING, description: "Contact name or alias." },
      },
      required: ["recipientQuery"],
    },
  },
  {
    name: "toggle_flashlight",
    description: "Turn device flashlight ON or OFF.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        enabled: { type: Type.BOOLEAN, description: "True for ON, false for OFF." },
      },
      required: ["enabled"],
    },
  },
  {
    name: "control_volume",
    description: "Adjust or mute Android media/ring volume (e.g., volume badhao, volume kam karo, mute karo).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        direction: { type: Type.STRING, description: "'up', 'down', 'mute', or 'max'" },
        stream: { type: Type.STRING, description: "'media', 'ring', or 'alarm'" },
      },
      required: ["direction"],
    },
  },
  {
    name: "get_battery_status",
    description: "Check device battery percentage and charging state.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        detailLevel: { type: Type.STRING, description: "short or detailed" },
      },
      required: ["detailLevel"],
    },
  },
  {
    name: "open_settings_screen",
    description: "Open Android Settings screen such as Bluetooth, Wi-Fi, Display, or Main Settings.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        settingType: { type: Type.STRING, description: "'bluetooth', 'wifi', 'sound', 'display', or 'main'" },
      },
      required: ["settingType"],
    },
  },
  {
    name: "open_camera",
    description: "Open the device Camera app.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        mode: { type: Type.STRING, description: "photo or video" },
      },
      required: ["mode"],
    },
  },
  {
    name: "open_gallery",
    description: "Open the device Gallery or Photos app.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        filter: { type: Type.STRING, description: "all, recent, or camera" },
      },
      required: ["filter"],
    },
  },
  {
    name: "set_alarm",
    description: "Set an alarm on the Clock app.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        hour24: { type: Type.INTEGER, description: "Hour 0-23" },
        minute: { type: Type.INTEGER, description: "Minute 0-59" },
        label: { type: Type.STRING, description: "Alarm label" },
      },
      required: ["hour24", "minute", "label"],
    },
  },
  {
    name: "search_youtube",
    description: "Open YouTube and search videos.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: "Search query" },
      },
      required: ["query"],
    },
  },
  {
    name: "open_application",
    description: "Open an installed app by voice (WhatsApp, YouTube, Instagram, Gallery, etc.).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        appQuery: { type: Type.STRING, description: "Application name" },
      },
      required: ["appQuery"],
    },
  },
  {
    name: "summarize_unread_notifications",
    description: "Summarize unread notifications safely excluding OTPs/passwords.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        filterApp: { type: Type.STRING, description: "App filter or 'all'" },
      },
      required: ["filterApp"],
    },
  },
  {
    name: "search_local_files_and_images",
    description: "Search local device images or documents by timeframe or keyword (e.g., kal ki photo, rental document).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        mediaType: { type: Type.STRING, description: "'images', 'documents', or 'all'" },
        query: { type: Type.STRING, description: "Keyword or timeframe like 'yesterday' or 'rental'" },
      },
      required: ["mediaType", "query"],
    },
  },
  {
    name: "run_ocr_on_document",
    description: "Extract and read text (OCR) from a selected local document or image.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        documentName: { type: Type.STRING, description: "File or image name" },
      },
      required: ["documentName"],
    },
  },
  {
    name: "manage_reminder",
    description: "Add, list, or delete personal voice reminders.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: "add, list, or delete" },
        title: { type: Type.STRING, description: "Reminder title or keyword" },
        whenText: { type: Type.STRING, description: "Time description such as Kal" },
      },
      required: ["action", "title"],
    },
  },
  {
    name: "manage_memory",
    description: "Review, update, or delete stored contact aliases or conversation memory by voice.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: "list_aliases, add_alias, delete_alias, or clear_history" },
        alias: { type: Type.STRING, description: "Nickname or alias" },
        targetName: { type: Type.STRING, description: "Contact full name" },
      },
      required: ["action"],
    },
  },
  {
    name: "request_safety_confirmation",
    description:
      "Trigger mandatory confirmation for financial/UPI payments, deleting files, publishing posts, app install/uninstall, or security settings.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        actionType: { type: Type.STRING, description: "financial, delete_file, publish_post, install_uninstall, security_settings" },
        summary: { type: Type.STRING, description: "Action summary" },
      },
      required: ["actionType", "summary"],
    },
  },
  {
    name: "block_restricted_credential",
    description: "Block requests asking to read or send passwords, OTPs, PINs, or auth tokens.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        reason: { type: Type.STRING, description: "Explanation" },
      },
      required: ["reason"],
    },
  },
];

function collectAndroidFiles(dir: string, baseDir: string = dir): { path: string; size: number }[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results: { path: string; size: number }[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectAndroidFiles(full, baseDir));
    } else {
      const stat = fs.statSync(full);
      results.push({
        path: path.relative(baseDir, full).replace(/\\/g, "/"),
        size: stat.size,
      });
    }
  }
  return results.sort((a, b) => a.path.localeCompare(b.path));
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "6mb" }));

  // CORS for Android clients and preview origins
  app.use((req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });

  // Real Backend + Gemini Health Check Endpoint
  app.get("/health", async (req, res) => {
    const start = Date.now();
    const apiKeyPresent = Boolean(getGeminiApiKey());
    const activeModel = getActivePlannerModel();
    if (!apiKeyPresent) {
      res.status(503).json({
        status: "degraded",
        provider: "Google Gemini",
        model: activeModel,
        ttsModel: GEMINI_TTS_MODEL,
        geminiAuthenticated: false,
        error: "GEMINI_API_KEY secret is missing or not configured.",
        latencyMs: Date.now() - start,
      });
      return;
    }

    const shouldVerifyLive = req.query.verify !== "false";
    if (!shouldVerifyLive) {
      res.json({
        status: "ok",
        provider: "Google Gemini",
        model: activeModel,
        ttsModel: GEMINI_TTS_MODEL,
        geminiAuthenticated: true,
        latencyMs: Date.now() - start,
      });
      return;
    }

    try {
      const ai = createGeminiClient()!;
      const modelInfo = await withRetry(
        () => ai.models.get({ model: activeModel }),
        1
      );
      res.json({
        status: "ok",
        provider: "Google Gemini",
        model: activeModel,
        ttsModel: GEMINI_TTS_MODEL,
        geminiAuthenticated: true,
        probeResponse: modelInfo.name ?? activeModel,
        latencyMs: Date.now() - start,
      });
    } catch (err) {
      if (isQuotaError(err) && activeModel === GEMINI_MODEL) {
        primaryModelCooldownUntil = Date.now() + QUOTA_COOLDOWN_MS;
        try {
          const ai = createGeminiClient()!;
          const liteInfo = await withRetry(() => ai.models.get({ model: GEMINI_LITE_MODEL }), 1);
          res.json({
            status: "ok",
            provider: "Google Gemini",
            model: GEMINI_LITE_MODEL,
            ttsModel: GEMINI_TTS_MODEL,
            geminiAuthenticated: true,
            probeResponse: liteInfo.name ?? GEMINI_LITE_MODEL,
            latencyMs: Date.now() - start,
          });
          return;
        } catch {
          // Fall through to error reporting below
        }
      }
      const message = err instanceof Error ? err.message : "Gemini connectivity check failed.";
      const statusCode = message.includes("429") ? 429 : 502;
      res.status(statusCode).json({
        status: "error",
        provider: "Google Gemini",
        model: activeModel,
        ttsModel: GEMINI_TTS_MODEL,
        geminiAuthenticated: false,
        error: message,
        latencyMs: Date.now() - start,
      });
    }
  });

  // Gemini Voice Planning & Multi-Turn Conversation Endpoint
  app.post("/api/jarvis/plan", async (req, res) => {
    const tStart = Date.now();
    try {
      const {
        command,
        languagePreference = "Hinglish",
        aliases = {},
        installedApps = [],
        lastActiveSender = null,
        pendingRecipient = null,
        pendingChannel = "whatsapp",
        conversationHistory = [],
      } = req.body ?? {};

      if (!command || typeof command !== "string") {
        res.status(400).json({ error: "Voice transcript is required." });
        return;
      }

      const safeCommand = redactSensitiveTokens(command.trim());
      const ai = createGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: "GEMINI_API_KEY is not configured in Settings > Secrets.",
        });
        return;
      }

      const historyText = Array.isArray(conversationHistory)
        ? conversationHistory
            .slice(0, 8)
            .reverse()
            .map((h: { role?: string; text?: string }) => `${h.role === "user" ? "User" : "JARVIS"}: ${h.text ?? ""}`)
            .join("\n")
        : "";

      const compactApps = Array.isArray(installedApps)
        ? installedApps.slice(0, 20).map((a: unknown) => (typeof a === "string" ? a : (a as { appName?: string })?.appName ?? "")).filter(Boolean)
        : [];

      const systemInstruction = [
        "You are JARVIS, a fast Indian female personal voice assistant (OnePlus Nord 3 Lite, Android 15).",
        `Language: ${languagePreference}. Use Devanagari for Hindi words + English app names (e.g. 'जी बोलिए।', 'सोनम को WhatsApp मैसेज तैयार है।'). Max 1 short natural sentence, zero markdown.`,
        "RULES: If PENDING RECIPIENT is active, treat utterance as message text -> call resolve_and_send_whatsapp (or prepare_sms_message). If recipient named without message -> call ask_follow_up_message. Resolve pronouns ('useko', 'ab call lagao') from recent turns. Never access OTPs/PINs (call block_restricted_credential). For UPI/delete/publish -> call request_safety_confirmation.",
        Object.keys(aliases ?? {}).length ? `Aliases: ${JSON.stringify(aliases)}` : "",
        compactApps.length ? `Apps: ${JSON.stringify(compactApps)}` : "",
        pendingRecipient ? `PENDING RECIPIENT (${pendingChannel}): ${pendingRecipient}` : "",
        lastActiveSender ? `Recent contact: ${lastActiveSender}` : "",
        historyText ? `Recent:\n${historyText}` : "",
      ]
        .filter(Boolean)
        .join("\n");

      let activeModel = getActivePlannerModel();
      let response;
      if (activeModel === GEMINI_MODEL) {
        try {
          response = await ai.models.generateContent({
            model: GEMINI_MODEL,
            contents: safeCommand,
            config: {
              systemInstruction,
              tools: [{ functionDeclarations: geminiToolDeclarations }],
              // Gemini 4 does not accept MINIMAL thinking or temperature overrides.
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              maxOutputTokens: 160,
            },
          });
        } catch (primaryErr) {
          if (isQuotaError(primaryErr)) {
            primaryModelCooldownUntil = Date.now() + QUOTA_COOLDOWN_MS;
            activeModel = GEMINI_LITE_MODEL;
            response = await withRetry(
              () =>
                ai.models.generateContent({
                  model: GEMINI_LITE_MODEL,
                  contents: safeCommand,
                  config: {
                    systemInstruction,
                    tools: [{ functionDeclarations: geminiToolDeclarations }],
                    temperature: 0.25,
                    maxOutputTokens: 160,
                  },
                }),
              1
            );
          } else {
            throw primaryErr;
          }
        }
      } else {
        response = await withRetry(
          () =>
            ai.models.generateContent({
              model: GEMINI_LITE_MODEL,
              contents: safeCommand,
              config: {
                systemInstruction,
                tools: [{ functionDeclarations: geminiToolDeclarations }],
                temperature: 0.25,
                maxOutputTokens: 160,
              },
            }),
          1
        );
      }

      const functionCalls = (response.functionCalls ?? []).map((fc) => ({
        id: fc.id ?? `gem_${Math.random().toString(36).slice(2, 8)}`,
        name: fc.name ?? "",
        args: (fc.args ?? {}) as Record<string, unknown>,
      }));

      res.json({
        redactedCommand: safeCommand,
        replyText: response.text?.trim() ?? "",
        functionCalls,
        provider: "Google Gemini",
        model: activeModel,
        latencyMs: Date.now() - tStart,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Gemini voice planning failed.";
      const status = isQuotaError(error) ? 429 : 500;
      res.status(status).json({ error: message, latencyMs: Date.now() - tStart });
    }
  });

  // Natural Indian Female Neural TTS (Primary: gemini-3.8-flash-tts, Fallback: gemini-3.8-flash-lite-tts)
  app.post("/api/jarvis/tts", async (req, res) => {
    const tStart = Date.now();
    try {
      const { text, voiceName = "auto", styleHint } = req.body ?? {};
      if (!text || typeof text !== "string" || !text.trim()) {
        res.status(400).json({ error: "Text for speech synthesis is required." });
        return;
      }

      const ttsAi = createGeminiTtsClient();
      if (!ttsAi) {
        res.status(503).json({ error: "GEMINI_API_KEY is not configured." });
        return;
      }

      const { normalized, lang } = normalizeTextForIndianTts(text);
      if (!normalized) {
        res.status(400).json({ error: "Normalized speech text is empty." });
        return;
      }

      const resolvedVoice: "Kore" | "Zephyr" =
        voiceName === "Kore"
          ? "Kore"
          : voiceName === "Zephyr"
            ? "Zephyr"
            : recommendedAutoVoice;

      const cacheKey = `${resolvedVoice}::${normalized}`;
      const cached = ttsAudioCache.get(cacheKey);
      if (cached) {
        res.json({
          ...cached,
          mimeType: "audio/wav",
          normalizedText: normalized,
          cached: true,
          latencyMs: Date.now() - tStart,
        });
        return;
      }

      const defaultStyle =
        lang === "hindi"
          ? "Warm, calm, natural Indian female voice speaking clear, fluent Hindi with smooth conversational pacing"
          : lang === "hinglish"
            ? "Warm, natural Indian female voice speaking fluent Hindi and Indian English smoothly without artificial pauses"
            : "Warm, natural Indian English female assistant speaking clearly with smooth conversational rhythm";

      const style =
        typeof styleHint === "string" && styleHint.trim()
          ? styleHint.trim()
          : defaultStyle;

      if (Date.now() < ttsBothExhaustedUntil) {
        res.status(429).json({
          error: "Gemini neural TTS free-tier daily quota cooldown active; using instant device hi-IN/en-IN fallback.",
          latencyMs: Date.now() - tStart,
        });
        return;
      }

      let activeTtsModel = getActiveTtsModel();
      const callTtsModel = (modelName: string) =>
        ttsAi.models.generateContent({
          model: modelName,
          contents: [
            {
              role: "user",
              parts: [{ text: normalized, speechMetadata: { style } }],
            },
          ],
          config: {
            responseModalities: ["AUDIO"],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: resolvedVoice },
              },
            },
          },
        });

      let response;
      if (activeTtsModel === GEMINI_TTS_MODEL) {
        try {
          response = await callTtsModel(GEMINI_TTS_MODEL);
        } catch (primaryTtsErr) {
          if (isQuotaError(primaryTtsErr) || String(primaryTtsErr).includes("503")) {
            ttsPrimaryCooldownUntil = Date.now() + QUOTA_COOLDOWN_MS;
            activeTtsModel = GEMINI_TTS_LITE_MODEL;
            try {
              response = await callTtsModel(GEMINI_TTS_LITE_MODEL);
            } catch (liteErr) {
              if (isQuotaError(liteErr)) {
                ttsBothExhaustedUntil = Date.now() + QUOTA_COOLDOWN_MS;
              }
              throw liteErr;
            }
          } else {
            throw primaryTtsErr;
          }
        }
      } else {
        try {
          response = await callTtsModel(GEMINI_TTS_LITE_MODEL);
        } catch (liteErr) {
          if (isQuotaError(liteErr)) {
            ttsBothExhaustedUntil = Date.now() + QUOTA_COOLDOWN_MS;
          }
          throw liteErr;
        }
      }

      const rawBase64 =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

      if (!rawBase64) {
        res.status(502).json({ error: "Gemini TTS returned no audio payload." });
        return;
      }

      const analyzed = analyzeAndNormalizeWav(rawBase64);
      const clip: CachedTtsClip = {
        audioBase64: analyzed.base64Audio,
        voiceName: resolvedVoice,
        model: activeTtsModel,
        lang,
        durationSec: analyzed.durationSec,
      };
      if (ttsAudioCache.size >= 60) {
        const firstKey = ttsAudioCache.keys().next().value;
        if (firstKey) ttsAudioCache.delete(firstKey);
      }
      ttsAudioCache.set(cacheKey, clip);

      res.json({
        ...clip,
        mimeType: "audio/wav",
        normalizedText: normalized,
        sampleRate: analyzed.sampleRate,
        peakAmp: analyzed.peakAmp,
        rms: analyzed.rms,
        cached: false,
        latencyMs: Date.now() - tStart,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Gemini Neural TTS failed.";
      const status = message.includes("429") || message.includes("RESOURCE_EXHAUSTED") ? 429 : 500;
      res.status(status).json({ error: message, latencyMs: Date.now() - tStart });
    }
  });

  // Live Voice Quality Probe: tests Kore & Zephyr WAV clarity/latency for Hindi/Hinglish and updates auto choice
  app.post("/api/jarvis/tts/probe", async (_req, res) => {
    try {
      const ttsAi = createGeminiTtsClient();
      if (!ttsAi) {
        res.status(503).json({ error: "GEMINI_API_KEY is not configured." });
        return;
      }
      const probePhrase = "जी बिल्कुल, अभी सोनम को WhatsApp मैसेज तैयार कर रही हूँ।";
      const results: Array<{
        voice: "Kore" | "Zephyr";
        ok: boolean;
        model: string;
        latencyMs: number;
        sampleRate?: number;
        durationSec?: number;
        peakAmp?: number;
        rms?: number;
        clippedSamples?: number;
        error?: string;
      }> = [];

      for (const voice of ["Zephyr", "Kore"] as const) {
        const t0 = Date.now();
        let probeModel = getActiveTtsModel();
        try {
          const invokeProbe = (m: string) =>
            ttsAi.models.generateContent({
              model: m,
              contents: [
                {
                  role: "user",
                  parts: [
                    {
                      text: probePhrase,
                      speechMetadata: {
                        style: "Warm, natural Indian female voice speaking fluent Hindi and Indian English smoothly",
                      },
                    },
                  ],
                },
              ],
              config: {
                responseModalities: ["AUDIO"],
                speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
              },
            });

          let r;
          if (probeModel === GEMINI_TTS_MODEL) {
            try {
              r = await invokeProbe(GEMINI_TTS_MODEL);
            } catch (e) {
              if (isQuotaError(e)) {
                ttsPrimaryCooldownUntil = Date.now() + QUOTA_COOLDOWN_MS;
                probeModel = GEMINI_TTS_LITE_MODEL;
                r = await invokeProbe(GEMINI_TTS_LITE_MODEL);
              } else {
                throw e;
              }
            }
          } else {
            r = await invokeProbe(GEMINI_TTS_LITE_MODEL);
          }

          const b64 = r.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
          if (!b64) throw new Error("Empty audio");
          const stats = analyzeAndNormalizeWav(b64);
          results.push({
            voice,
            ok: true,
            model: probeModel,
            latencyMs: Date.now() - t0,
            sampleRate: stats.sampleRate,
            durationSec: stats.durationSec,
            peakAmp: stats.peakAmp,
            rms: stats.rms,
            clippedSamples: stats.clippedSamples,
          });
        } catch (err) {
          results.push({
            voice,
            ok: false,
            model: probeModel,
            latencyMs: Date.now() - t0,
            error: err instanceof Error ? err.message : "Probe error",
          });
        }
      }

      const passing = results.filter((r) => r.ok);
      if (passing.length > 0) {
        passing.sort((a, b) => (a.clippedSamples ?? 0) - (b.clippedSamples ?? 0) || a.latencyMs - b.latencyMs);
        recommendedAutoVoice = passing[0].voice;
      }

      res.json({
        recommendedAutoVoice,
        probePhrase,
        results,
      });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : "Probe failed" });
    }
  });

  // Multimodal OCR & Visual Screen/Document Reader via Gemini
  app.post("/api/jarvis/ocr", async (req, res) => {
    const tStart = Date.now();
    try {
      const { imageBase64, mimeType = "image/jpeg", prompt = "Read and summarize the text in this image or document concisely in Hinglish." } =
        req.body ?? {};

      if (!imageBase64 || typeof imageBase64 !== "string") {
        res.status(400).json({ error: "Image payload is required for OCR." });
        return;
      }

      const ai = createGeminiClient();
      if (!ai) {
        res.status(503).json({ error: "GEMINI_API_KEY is not configured." });
        return;
      }

      let activeOcrModel = getActivePlannerModel();
      let response;
      if (activeOcrModel === GEMINI_MODEL) {
        try {
          response = await withRetry(() =>
            ai.models.generateContent({
              model: GEMINI_MODEL,
              contents: {
                parts: [
                  { inlineData: { mimeType, data: imageBase64 } },
                  { text: `${prompt} Never read aloud or output any passwords, OTPs, CVVs, or secret PINs.` },
                ],
              },
              config: { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } },
            })
          );
        } catch (primaryErr) {
          if (isQuotaError(primaryErr)) {
            primaryModelCooldownUntil = Date.now() + QUOTA_COOLDOWN_MS;
            activeOcrModel = GEMINI_LITE_MODEL;
            response = await withRetry(() =>
              ai.models.generateContent({
                model: GEMINI_LITE_MODEL,
                contents: {
                  parts: [
                    { inlineData: { mimeType, data: imageBase64 } },
                    { text: `${prompt} Never read aloud or output any passwords, OTPs, CVVs, or secret PINs.` },
                  ],
                },
              })
            );
          } else {
            throw primaryErr;
          }
        }
      } else {
        response = await withRetry(() =>
          ai.models.generateContent({
            model: GEMINI_LITE_MODEL,
            contents: {
              parts: [
                { inlineData: { mimeType, data: imageBase64 } },
                { text: `${prompt} Never read aloud or output any passwords, OTPs, CVVs, or secret PINs.` },
              ],
            },
          })
        );
      }

      res.json({
        extractedSummary: redactSensitiveTokens((response.text ?? "").trim()),
        model: activeOcrModel,
        latencyMs: Date.now() - tStart,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Gemini OCR request failed.";
      const status = isQuotaError(error) ? 429 : 500;
      res.status(status).json({ error: message, latencyMs: Date.now() - tStart });
    }
  });

  app.get("/api/android-project/files", (_req, res) => {
    try {
      const files = collectAndroidFiles(ANDROID_PROJECT_ROOT);
      res.json({
        targetDevice: "OnePlus Nord CE 3 Lite 5G (CPH2467)",
        androidApi: 35,
        abi: "arm64-v8a",
        files,
      });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : "Failed to list Android source files" });
    }
  });

  app.get("/api/android-project/file", (req, res) => {
    try {
      const relPath = String(req.query.path ?? "");
      if (!relPath || relPath.includes("..")) {
        res.status(400).json({ error: "Invalid file path" });
        return;
      }
      const target = path.resolve(ANDROID_PROJECT_ROOT, relPath);
      if (!target.startsWith(ANDROID_PROJECT_ROOT) || !fs.existsSync(target)) {
        res.status(404).json({ error: "File not found" });
        return;
      }
      const content = fs.readFileSync(target, "utf8");
      res.json({ path: relPath, content });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : "Failed to read file" });
    }
  });

  app.get("/api/android-project/download", async (_req, res) => {
    try {
      const zip = new JSZip();
      const files = collectAndroidFiles(ANDROID_PROJECT_ROOT);
      for (const f of files) {
        const fullPath = path.join(ANDROID_PROJECT_ROOT, f.path);
        zip.file(`JarvisAI/${f.path}`, fs.readFileSync(fullPath));
      }
      const buffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", 'attachment; filename="jarvis-ai-android15-cph2467.zip"');
      res.send(buffer);
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : "Failed to build zip archive" });
    }
  });

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`JARVIS AI Gemini Voice Server running on http://localhost:${PORT}`);
  });
}

startServer();
