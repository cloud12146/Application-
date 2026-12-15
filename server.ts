import express from "express";
import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import JSZip from "jszip";
import { type FunctionDeclaration, GoogleGenAI, ThinkingLevel, Type } from "@google/genai";

dotenv.config();

const PORT = 3000;
const ANDROID_PROJECT_ROOT = path.resolve(process.cwd(), "android-project");
const GEMINI_MODEL = "gemini-3.5-flash-lite";
const GEMINI_LITE_MODEL = "gemini-4-hydrogen";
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

function isTransientFallbackError(err: unknown): boolean {
  if (isQuotaError(err)) return true;
  const msg = (err instanceof Error ? err.message : String(err ?? "")).toLowerCase();
  return (
    msg.includes("503") ||
    msg.includes("unavailable") ||
    msg.includes("high demand") ||
    msg.includes("overloaded") ||
    msg.includes("timeout")
  );
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timeout after ${ms}ms`)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function getActivePlannerModel(): string {
  return GEMINI_MODEL;
}

function getActiveTtsModel(): string {
  return Date.now() < ttsPrimaryCooldownUntil ? GEMINI_TTS_LITE_MODEL : GEMINI_TTS_MODEL;
}

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = getGeminiApiKey();
  if (!apiKey) return null;
  if (cachedAiKey !== apiKey) {
    cachedAiKey = apiKey;
    sharedGeminiClient = null;
    sharedGeminiTtsClient = null;
  }
  if (!sharedGeminiClient) {
    sharedGeminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return sharedGeminiClient;
}

function createGeminiTtsClient(): GoogleGenAI | null {
  const apiKey = getGeminiApiKey();
  if (!apiKey) return null;
  if (cachedAiKey !== apiKey) {
    cachedAiKey = apiKey;
    sharedGeminiClient = null;
    sharedGeminiTtsClient = null;
  }
  if (!sharedGeminiTtsClient) {
    sharedGeminiTtsClient = new GoogleGenAI({
      apiKey,
      apiVersion: "v1beta",
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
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

const WMO_HINDI: Record<number, string> = {
  0: "आसमान बिल्कुल साफ़",
  1: "मौसम ज़्यादातर साफ़",
  2: "हल्के बादल छाए हुए",
  3: "आसमान में बादल छाए हुए",
  45: "हल्का कोहरा",
  48: "घना कोहरा",
  51: "हल्की बूंदाबांदी",
  53: "बूंदाबांदी",
  55: "तेज़ बूंदाबांदी",
  61: "हल्की बारिश",
  63: "बारिश",
  65: "तेज़ बारिश",
  71: "हल्की बर्फ़बारी",
  80: "हल्की बारिश की बौछारें",
  81: "बारिश की बौछारें",
  95: "गरज के साथ बारिश",
};

function safeCalculateExpression(input: string): number | null {
  const normalized = input
    .toLowerCase()
    .replace(/\b(into|multiply|multiplied by|guna|x)\b/gi, "*")
    .replace(/\b(plus|jodo|add)\b/gi, "+")
    .replace(/\b(minus|ghatao|subtract)\b/gi, "-")
    .replace(/\b(divided by|divide by|bhag|batao)\b/gi, "/");

  const percentMatch = normalized.match(/(\d+(?:\.\d+)?)\s*(?:ka|of)\s*(\d+(?:\.\d+)?)\s*(?:percent|%|pratishat)/i);
  if (percentMatch) {
    const base = parseFloat(percentMatch[1]);
    const pct = parseFloat(percentMatch[2]);
    if (Number.isFinite(base) && Number.isFinite(pct)) {
      return Number(((base * pct) / 100).toFixed(2));
    }
  }

  const exprMatch = normalized.match(/(-?\d+(?:\.\d+)?)\s*([+\-*/])\s*(-?\d+(?:\.\d+)?)/);
  if (!exprMatch) return null;
  const a = parseFloat(exprMatch[1]);
  const op = exprMatch[2];
  const b = parseFloat(exprMatch[3]);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  if (op === "+") return Number((a + b).toFixed(4));
  if (op === "-") return Number((a - b).toFixed(4));
  if (op === "*") return Number((a * b).toFixed(4));
  if (op === "/") return b === 0 ? null : Number((a / b).toFixed(4));
  return null;
}

function extractWorldPlaceFromQuery(command: string): string | null {
  const cleaned = command
    .replace(/[?!.।,"']/g, " ")
    .replace(
      /\b(jarvis|hey jarvis|aaj|abhi|kal|today|now|live|currently|right now|weather|mausam|temperature|temp|taapman|barish|rain|forecast|climate|time|baje|clock|samay|kya|hua|huaa|chal|raha|rahi|whats|what's|mein|me|main|in|at|of|from|ke|ki|ka|kaisa|kaisi|kitna|kitni|hai|hoga|hogi|ho rahi|batao|bataiye|tell me|what is|the|please|world|yahan|here|mere|my|city|shehar)\b/gi,
      " "
    )
    .replace(/(आज|अभी|कल|मौसम|तापमान|बारिश|समय|कितने|बजे|में|का|की|के|कैसा|कैसी|कितना|क्या|हुआ|है|होगा|बताओ|बताइए|यहाँ|मेरे|शहर)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || cleaned.length < 2) return null;
  return cleaned;
}

async function fetchOpenMeteoWeather(
  command: string,
  userCoords?: { lat: number; lon: number } | null
): Promise<string | null> {
  try {
    const place = extractWorldPlaceFromQuery(command);
    let lat: number;
    let lon: number;
    let label: string;

    if (place) {
      const geoRes = await fetch(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(place)}&count=1&language=en&format=json`,
        { signal: AbortSignal.timeout(2500) }
      );
      if (!geoRes.ok) return null;
      const geoJson = (await geoRes.json()) as {
        results?: { latitude: number; longitude: number; name: string; country?: string }[];
      };
      const loc = geoJson.results?.[0];
      if (!loc) return null;
      lat = loc.latitude;
      lon = loc.longitude;
      label = loc.country ? `${loc.name}, ${loc.country}` : loc.name;
    } else if (userCoords && Number.isFinite(userCoords.lat) && Number.isFinite(userCoords.lon)) {
      lat = userCoords.lat;
      lon = userCoords.lon;
      label = "आपकी लोकेशन";
    } else {
      lat = 28.6139;
      lon = 77.209;
      label = "New Delhi, India";
    }

    const wxRes = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&timezone=auto`,
      { signal: AbortSignal.timeout(2500) }
    );
    if (!wxRes.ok) return null;
    const wxJson = (await wxRes.json()) as {
      current?: {
        temperature_2m?: number;
        relative_humidity_2m?: number;
        weather_code?: number;
        wind_speed_10m?: number;
      };
    };
    const temp = wxJson.current?.temperature_2m;
    const code = wxJson.current?.weather_code ?? 0;
    const wind = wxJson.current?.wind_speed_10m;
    if (typeof temp !== "number") return null;
    const desc = WMO_HINDI[code] ?? "सामान्य मौसम";
    const windStr = typeof wind === "number" ? ` और हवा ${Math.round(wind)} किलोमीटर प्रति घंटा है` : "";
    return `${label} में अभी तापमान ${Math.round(temp)} डिग्री सेल्सियस है, ${desc} है${windStr}।`;
  } catch {
    return null;
  }
}

async function fetchWorldCityTime(command: string): Promise<string | null> {
  const place = extractWorldPlaceFromQuery(command);
  if (!place) return null;
  try {
    const geoRes = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(place)}&count=1&language=en&format=json`,
      { signal: AbortSignal.timeout(2200) }
    );
    if (!geoRes.ok) return null;
    const geoJson = (await geoRes.json()) as {
      results?: { name: string; country?: string; timezone?: string }[];
    };
    const loc = geoJson.results?.[0];
    if (!loc?.timezone) return null;
    const timeStr = new Date().toLocaleTimeString("en-IN", {
      timeZone: loc.timezone,
      hour: "numeric",
      minute: "2-digit",
      weekday: "short",
    });
    const label = loc.country ? `${loc.name}, ${loc.country}` : loc.name;
    return `${label} में अभी ${timeStr} हो रहे हैं।`;
  } catch {
    return null;
  }
}

async function fetchLiveCurrencyRate(command: string): Promise<string | null> {
  const lower = command.toLowerCase();
  const currencyMap: [RegExp, string, string][] = [
    [/\b(usd|dollar|dollars|अमेरिकी डॉलर|डॉलर)\b/i, "USD", "अमेरिकी डॉलर"],
    [/\b(eur|euro|euros|यूरो)\b/i, "EUR", "यूरो"],
    [/\b(gbp|pound|pounds|पाउंड)\b/i, "GBP", "ब्रिटिश पाउंड"],
    [/\b(jpy|yen|येन)\b/i, "JPY", "जापानी येन"],
    [/\b(aud|australian dollar)\b/i, "AUD", "ऑस्ट्रेलियाई डॉलर"],
    [/\b(cad|canadian dollar)\b/i, "CAD", "कैनेडियन डॉलर"],
  ];
  const matched = currencyMap.find(([re]) => re.test(lower));
  if (!matched) return null;
  const amountMatch = lower.match(/\b(\d+(?:\.\d+)?)\b/);
  const amount = amountMatch ? Math.max(1, parseFloat(amountMatch[1])) : 1;
  try {
    const r = await fetch(
      `https://api.frankfurter.app/latest?amount=${amount}&from=${matched[1]}&to=INR`,
      { signal: AbortSignal.timeout(2200) }
    );
    if (!r.ok) return null;
    const j = (await r.json()) as { rates?: { INR?: number } };
    const inr = j.rates?.INR;
    if (typeof inr !== "number") return null;
    return `${amount} ${matched[2]} अभी लगभग ${inr.toFixed(2)} भारतीय रुपये के बराबर है।`;
  } catch {
    return null;
  }
}

function cleanTopicQuery(raw: string): string {
  return raw
    .replace(/[?!.।,"']/g, " ")
    .replace(
      /\b(what is|who is|tell me about|explain|meaning of|define|kya hai|kaun hai|kaun the|kisne|kahan hai|kab|kaise|batao|bataiye|ke bare mein|ke baare me|jarvis|hey jarvis)\b/gi,
      " "
    )
    .replace(/(क्या है|कौन है|कौन थे|बताओ|बताइए|के बारे में)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchWikipediaSummary(topic: string): Promise<string | null> {
  if (!topic || topic.length < 2) return null;
  const tryWiki = async (lang: "hi" | "en"): Promise<string | null> => {
    try {
      const searchUrl = `https://${lang}.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(topic)}&limit=1&namespace=0&format=json`;
      const sRes = await fetch(searchUrl, { signal: AbortSignal.timeout(1800) });
      if (!sRes.ok) return null;
      const sJson = (await sRes.json()) as [string, string[]];
      const bestTitle = sJson?.[1]?.[0];
      if (!bestTitle) return null;

      const sumUrl = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(bestTitle)}`;
      const sumRes = await fetch(sumUrl, { signal: AbortSignal.timeout(1800) });
      if (!sumRes.ok) return null;
      const sumJson = (await sumRes.json()) as { extract?: string; title?: string };
      const titleLower = (sumJson.title ?? bestTitle).toLowerCase();
      const topicWords = topic.toLowerCase().split(/\s+/).filter((w) => w.length >= 3);
      if (topicWords.length > 0 && !topicWords.some((w) => titleLower.includes(w))) {
        return null;
      }
      const extract = (sumJson.extract ?? "").trim();
      if (!extract) return null;
      const firstSentence = extract.split(/(?<=[.।])\s+/)[0]?.trim() || extract;
      return firstSentence.slice(0, 220);
    } catch {
      return null;
    }
  };

  const hasDevanagari = /[\u0900-\u097F]/.test(topic);
  if (hasDevanagari) {
    return (await tryWiki("hi")) ?? (await tryWiki("en"));
  }
  return (await tryWiki("en")) ?? (await tryWiki("hi"));
}

async function fetchDuckDuckGoSummary(topic: string): Promise<string | null> {
  if (!topic || topic.length < 2) return null;
  try {
    const res = await fetch(
      `https://api.duckduckgo.com/?q=${encodeURIComponent(topic)}&format=json&no_html=1&skip_disambig=1`,
      { signal: AbortSignal.timeout(1800) }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as { AbstractText?: string; Answer?: string; Definition?: string };
    const text = (json.Answer || json.AbstractText || json.Definition || "").trim();
    if (!text) return null;
    return text.split(/(?<=[.।])\s+/)[0]?.slice(0, 220) || null;
  } catch {
    return null;
  }
}

async function runOpenSourceFallbackPlan(params: {
  command: string;
  languagePreference?: string;
  installedApps?: string[];
  pendingRecipient?: string | null;
  pendingChannel?: string;
  lastActiveSender?: string | null;
  userCoords?: { lat: number; lon: number } | null;
}) {
  const t0 = Date.now();
  const safeCommand = redactSensitiveTokens(params.command.trim());
  const lower = safeCommand.toLowerCase();
  const makeId = (prefix: string) => `${prefix}_${Date.now().toString(36)}`;

  const finish = (
    replyText: string,
    functionCalls: { id: string; name: string; args: Record<string, unknown> }[] = [],
    model = "open-source-hybrid"
  ) => ({
    redactedCommand: safeCommand,
    replyText,
    functionCalls,
    provider: "Open-Source Engine (Wikipedia · Open-Meteo · Local NLU)",
    model,
    latencyMs: Date.now() - t0,
  });

  if (/\b(otp|pin|cvv|password|passcode|atm pin|upi pin|bank balance)\b/i.test(lower)) {
    return finish("सुरक्षा कारणों से मैं OTP, PIN या पासवर्ड एक्सेस नहीं कर सकती।", [
      { id: makeId("os_sec"), name: "block_restricted_credential", args: { reason: "sensitive credential protection" } },
    ]);
  }

  if (params.pendingRecipient) {
    if (params.pendingChannel === "sms") {
      return finish(`${params.pendingRecipient} को SMS तैयार है।`, [
        {
          id: makeId("os_sms"),
          name: "prepare_sms_message",
          args: { recipientQuery: params.pendingRecipient, messageText: safeCommand },
        },
      ]);
    }
    return finish(`${params.pendingRecipient} को WhatsApp मैसेज तैयार है।`, [
      {
        id: makeId("os_wa"),
        name: "resolve_and_send_whatsapp",
        args: { recipientQuery: params.pendingRecipient, messageText: safeCommand },
      },
    ]);
  }

  if (
    lower.includes("weather") ||
    lower.includes("mausam") ||
    lower.includes("मौसम") ||
    lower.includes("temperature") ||
    lower.includes("barish") ||
    lower.includes("बारिश") ||
    lower.includes("taapman") ||
    lower.includes("तापमान")
  ) {
    const wxReply = await fetchOpenMeteoWeather(safeCommand, params.userCoords);
    if (wxReply) return finish(wxReply, [], "open-meteo");
  }

  if (lower.includes("time") || lower.includes("baje") || lower.includes("समय") || lower.includes("बजे")) {
    const worldTime = await fetchWorldCityTime(safeCommand);
    if (worldTime) return finish(worldTime, [], "open-meteo-timezone");
  }

  if (/\b(usd|dollar|eur|euro|gbp|pound|jpy|yen|aud|cad|rate|rupaye|rupee|डॉलर|यूरो|पाउंड)\b/i.test(lower)) {
    const rate = await fetchLiveCurrencyRate(safeCommand);
    if (rate) return finish(rate, [], "frankfurter-fx");
  }

  const calc = safeCalculateExpression(safeCommand);
  if (calc !== null) {
    return finish(`इसका उत्तर ${calc} है।`, [], "local-math");
  }

  if (
    lower.includes("date") ||
    lower.includes("tarikh") ||
    lower.includes("tareekh") ||
    lower.includes("तारीख") ||
    lower.includes("kaun sa din") ||
    lower.includes("which day") ||
    lower.includes("aaj kya din")
  ) {
    const now = new Date();
    const formatted = now.toLocaleDateString("hi-IN", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "Asia/Kolkata",
    });
    return finish(`आज ${formatted} है।`, [], "local-clock");
  }

  if (
    lower.includes("administrator") ||
    lower.includes("device admin") ||
    lower.includes("एडमिनिस्ट्रेटर") ||
    (lower.includes("admin") && (lower.includes("banao") || lower.includes("bana") || lower.includes("ban") || lower.includes("control")))
  ) {
    return finish(
      "JARVIS को असली फ़ोन एडमिनिस्ट्रेटर बनाने के लिए Android 15 APK इंस्टॉल करके Device Administrator और Accessibility ऑन करें; इसके बाद यह बोलने से ही फ़ोन लॉक, स्क्रॉल, बैक, ब्राइटनेस और ऐप्स कंट्रोल करेगा।",
      [{ id: makeId("os_admin"), name: "open_device_admin_setup", args: { reason: "owner_request" } }],
      "local-admin"
    );
  }

  const callMatch =
    safeCommand.match(/^(.+?)\s+(?:ko|to)\s+call\s*(?:lagao|karo|kijiye)?/i) ||
    safeCommand.match(/call\s+([a-zA-Z\u0900-\u097F\s]{2,25})/i);
  if ((lower.includes("call") || lower.includes("कॉल")) && callMatch?.[1]) {
    const target = callMatch[1].replace(/\b(jarvis|please|plz|ek|ab|useko|usko)\b/gi, "").trim();
    const resolvedTarget = target || params.lastActiveSender || "mujhe";
    return finish(`${resolvedTarget} को कॉल लगा रही हूँ।`, [
      { id: makeId("os_call"), name: "place_phone_call", args: { recipientQuery: resolvedTarget } },
    ]);
  }

  if (lower.includes("whatsapp") || lower.includes("व्हाट्सएप")) {
    const waTextMatch = safeCommand.match(/(.+?)\s+(?:ko|par)\s+whatsapp.*?(?:bhejo|message|msg|likho)\s*(.*)$/i);
    if (waTextMatch?.[1]) {
      const recipient = waTextMatch[1].replace(/\b(jarvis|please)\b/gi, "").trim();
      const msg = (waTextMatch[2] ?? "").replace(/^(ki|ke)\s+/i, "").trim();
      if (msg) {
        return finish(`${recipient} को WhatsApp मैसेज तैयार है।`, [
          {
            id: makeId("os_wa"),
            name: "resolve_and_send_whatsapp",
            args: { recipientQuery: recipient, messageText: msg },
          },
        ]);
      }
      return finish(`${recipient} को WhatsApp पर क्या मैसेज भेजना है?`, [
        {
          id: makeId("os_ask"),
          name: "ask_follow_up_message",
          args: { recipientQuery: recipient, channel: "whatsapp" },
        },
      ]);
    }
  }

  if (lower.includes("youtube") && (lower.includes("search") || lower.includes("chalao") || lower.includes("play") || lower.includes("dekho"))) {
    const q = safeCommand.replace(/\b(jarvis|youtube|par|pe|search|karo|chalao|play|dekho)\b/gi, "").trim();
    if (q) {
      return finish(`YouTube पर ${q} चला रही हूँ।`, [
        { id: makeId("os_yt"), name: "search_web_or_youtube", args: { platform: "youtube", query: q } },
      ]);
    }
  }

  if (lower.includes("google") && (lower.includes("search") || lower.includes("dhundo") || lower.includes("batao"))) {
    const q = safeCommand.replace(/\b(jarvis|google|par|pe|search|karo|dhundo|batao)\b/gi, "").trim();
    if (q) {
      return finish(`Google पर ${q} सर्च कर रही हूँ।`, [
        { id: makeId("os_g"), name: "search_web_or_youtube", args: { platform: "google", query: q } },
      ]);
    }
  }

  if (lower.includes("yaad dila") || lower.includes("reminder")) {
    return finish("ठीक है, मैंने रिमाइंडर सेव कर लिया है।", [
      { id: makeId("os_rem"), name: "save_reminder", args: { title: safeCommand, whenText: "जल्द" } },
    ]);
  }

  if (lower.includes("notification") || lower.includes("नोटिफिकेशन")) {
    return finish("अभी आपके हाल के नोटिफिकेशन पढ़ रही हूँ।", [
      { id: makeId("os_not"), name: "read_notifications", args: {} },
    ]);
  }

  if (Array.isArray(params.installedApps) && (lower.includes("open") || lower.includes("kholo") || lower.includes("खोलो"))) {
    const foundApp = params.installedApps.find((name) => lower.includes(name.toLowerCase()));
    if (foundApp) {
      return finish(`${foundApp} खोल रही हूँ।`, [
        { id: makeId("os_app"), name: "open_application", args: { appQuery: foundApp } },
      ]);
    }
  }

  if (lower.includes("tum kaun") || lower.includes("who are you") || lower.includes("apna naam") || lower.includes("your name")) {
    return finish("मैं JARVIS हूँ, आपकी वॉयस असिस्टेंट। आप मुझे कॉल, मैसेज, ऐप या किसी भी सवाल के लिए बोल सकते हैं।");
  }
  if (lower.includes("kya kar sakt") || lower.includes("what can you do") || lower.includes("help")) {
    return finish("मैं आपके लिए कॉल लगा सकती हूँ, WhatsApp मैसेज तैयार कर सकती हूँ, ऐप्स खोल सकती हूँ, मौसम और जानकारी बता सकती हूँ।");
  }
  if (lower.includes("joke") || lower.includes("chutkula") || lower.includes("चुटकुला")) {
    return finish("टीचर ने पूछा: सबसे तेज़ क्या चलता है? छात्र बोला: जब मम्मी कहें फ़ोन रख दो, तो उंगलियां रॉकेट से भी तेज़ चलती हैं!");
  }

  const topic = cleanTopicQuery(safeCommand);
  if (topic.length >= 2) {
    const [wikiSummary, ddgSummary] = await Promise.all([
      fetchWikipediaSummary(topic),
      fetchDuckDuckGoSummary(topic),
    ]);
    const answer = wikiSummary || ddgSummary;
    if (answer) {
      return finish(answer, [], wikiSummary ? "wikipedia-open-source" : "duckduckgo-open-source");
    }
  }

  return finish("जी बोलिए, मैं सुन रही हूँ। आप किस ऐप, कॉल, मौसम या सवाल के बारे में जानना चाहते हैं?");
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
let recommendedAutoVoice: "Zephyr" | "Kore" = "Kore";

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
  {
    name: "system_global_action",
    description:
      "Execute Android system navigation or hardware action via Device Admin / AccessibilityService (home, back, recents, notifications, quick_settings, lock_screen, screenshot).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        actionType: {
          type: Type.STRING,
          description: "home, back, recents, notifications, quick_settings, lock_screen, screenshot",
        },
      },
      required: ["actionType"],
    },
  },
  {
    name: "control_brightness",
    description: "Adjust screen brightness up, down, full, or low.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        direction: { type: Type.STRING, description: "up, down, full, or low" },
      },
      required: ["direction"],
    },
  },
  {
    name: "device_scroll",
    description: "Scroll the active screen up or down via AccessibilityService.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        direction: { type: Type.STRING, description: "up or down" },
      },
      required: ["direction"],
    },
  },
  {
    name: "click_screen_text",
    description: "Click a visible button or text label on the current screen via AccessibilityService.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        labelQuery: { type: Type.STRING, description: "Visible button text or label" },
      },
      required: ["labelQuery"],
    },
  },
  {
    name: "open_device_admin_setup",
    description: "Open Android Device Administrator activation & accessibility setup for full voice control.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        reason: { type: Type.STRING, description: "Setup reason" },
      },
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
        userCoords = null,
      } = req.body ?? {};

      if (!command || typeof command !== "string") {
        res.status(400).json({ error: "Voice transcript is required." });
        return;
      }

      const safeCommand = redactSensitiveTokens(command.trim());
      const compactApps = Array.isArray(installedApps)
        ? installedApps.slice(0, 20).map((a: unknown) => (typeof a === "string" ? a : (a as { appName?: string })?.appName ?? "")).filter(Boolean)
        : [];

      const lowerCmd = safeCommand.toLowerCase();
      const isWeatherAsk =
        lowerCmd.includes("weather") ||
        lowerCmd.includes("mausam") ||
        lowerCmd.includes("मौसम") ||
        lowerCmd.includes("temperature") ||
        lowerCmd.includes("barish") ||
        lowerCmd.includes("बारिश") ||
        lowerCmd.includes("taapman") ||
        lowerCmd.includes("तापमान");

      if (isWeatherAsk && !lowerCmd.includes("open") && !lowerCmd.includes("kholo")) {
        const liveWeather = await fetchOpenMeteoWeather(safeCommand, userCoords);
        if (liveWeather) {
          res.json({
            redactedCommand: safeCommand,
            replyText: liveWeather,
            functionCalls: [],
            provider: "Open-Meteo Worldwide Weather",
            model: "open-meteo-global",
            latencyMs: Date.now() - tStart,
          });
          return;
        }
      }

      if ((lowerCmd.includes("time") || lowerCmd.includes("baje") || lowerCmd.includes("समय") || lowerCmd.includes("बजे")) && extractWorldPlaceFromQuery(safeCommand)) {
        const worldTime = await fetchWorldCityTime(safeCommand);
        if (worldTime) {
          res.json({
            redactedCommand: safeCommand,
            replyText: worldTime,
            functionCalls: [],
            provider: "Open-Meteo World Time",
            model: "open-meteo-timezone",
            latencyMs: Date.now() - tStart,
          });
          return;
        }
      }

      if (/\b(usd|dollar|eur|euro|gbp|pound|jpy|yen|aud|cad|rate|rupaye|rupee|डॉलर|यूरो|पाउंड)\b/i.test(lowerCmd)) {
        const fxReply = await fetchLiveCurrencyRate(safeCommand);
        if (fxReply) {
          res.json({
            redactedCommand: safeCommand,
            replyText: fxReply,
            functionCalls: [],
            provider: "Frankfurter Live FX",
            model: "frankfurter-fx",
            latencyMs: Date.now() - tStart,
          });
          return;
        }
      }

      const ai = createGeminiClient();
      if (!ai) {
        const osPlan = await runOpenSourceFallbackPlan({
          command: safeCommand,
          languagePreference,
          installedApps: compactApps,
          pendingRecipient,
          pendingChannel,
          lastActiveSender,
          userCoords,
        });
        res.json({ ...osPlan, latencyMs: Date.now() - tStart });
        return;
      }

      const historyText = Array.isArray(conversationHistory)
        ? conversationHistory
            .slice(0, 8)
            .reverse()
            .map((h: { role?: string; text?: string }) => `${h.role === "user" ? "User" : "JARVIS"}: ${h.text ?? ""}`)
            .join("\n")
        : "";

      const systemInstruction = [
        "You are JARVIS, a smart, poised, Siri-style personal voice assistant with worldwide general knowledge.",
        `Language: ${languagePreference}. Answer in clear Devanagari Hindi or smooth Hinglish/English matching the user's question. Max 1-2 short natural spoken sentences, zero markdown.`,
        "ACCURACY RULES: Answer ANY worldwide question (science, history, geography, countries, capitals, tech, coding, math, global facts) accurately and concisely. Do NOT invent answers. ONLY invoke a device tool when the user explicitly requests a phone/app action (open app, call, WhatsApp, SMS, alarm, reminder, settings, battery, torch, volume, brightness, lock screen, back/home/recents/screenshot, scroll, tap button, device admin, YouTube/Google search). NEVER call open_application for general questions.",
        "STATE RULES: If PENDING RECIPIENT is active, treat utterance as message text -> call resolve_and_send_whatsapp (or prepare_sms_message). If recipient named without message -> call ask_follow_up_message. Resolve pronouns ('useko', 'ab call lagao') from recent turns. Never access OTPs/PINs (call block_restricted_credential). For UPI/delete/publish -> call request_safety_confirmation.",
        Object.keys(aliases ?? {}).length ? `Aliases: ${JSON.stringify(aliases)}` : "",
        compactApps.length ? `Apps: ${JSON.stringify(compactApps)}` : "",
        pendingRecipient ? `PENDING RECIPIENT (${pendingChannel}): ${pendingRecipient}` : "",
        lastActiveSender ? `Recent contact: ${lastActiveSender}` : "",
        historyText ? `Recent:\n${historyText}` : "",
      ]
        .filter(Boolean)
        .join("\n");

      const activeModel = getActivePlannerModel();
      let response;
      try {
        response = await withTimeout(
          ai.models.generateContent({
            model: activeModel,
            contents: safeCommand,
            config: {
              systemInstruction,
              tools: [{ functionDeclarations: geminiToolDeclarations }],
              temperature: 0.15,
              maxOutputTokens: 220,
            },
          }),
          10500,
          activeModel
        );
      } catch {
        const osPlan = await runOpenSourceFallbackPlan({
          command: safeCommand,
          languagePreference,
          installedApps: compactApps,
          pendingRecipient,
          pendingChannel,
          lastActiveSender,
          userCoords,
        });
        res.json({ ...osPlan, latencyMs: Date.now() - tStart });
        return;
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
      try {
        const commandText = typeof req.body?.command === "string" ? req.body.command : "";
        const osPlan = await runOpenSourceFallbackPlan({
          command: commandText,
          languagePreference: req.body?.languagePreference ?? "Hinglish",
        });
        res.json({ ...osPlan, latencyMs: Date.now() - tStart });
      } catch {
        const message = error instanceof Error ? error.message : "Voice planning failed.";
        res.status(500).json({ error: message, latencyMs: Date.now() - tStart });
      }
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
          ? "Poised, crystal-clear, warm Siri-style young Indian female voice speaking smooth, natural Hindi with balanced studio diction and zero robotic cadence"
          : lang === "hinglish"
            ? "Poised, crystal-clear, warm Siri-style young Indian female voice speaking fluent Hindi and English smoothly like Apple Siri without artificial pauses"
            : "Poised, crystal-clear, warm Siri-style young female voice with crisp studio diction and natural conversational inflection";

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
    const { createServer: createViteServer } = await import("vite");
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
