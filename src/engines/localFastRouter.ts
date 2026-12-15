import { InstalledApp } from "../types/jarvis";

export interface LocalPlannedCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

/**
 * Deterministic On-Device Fast-Path Router (< 2ms, ZERO Gemini network roundtrip)
 * Routes unambiguous hardware/app/settings/alarm commands directly on device.
 * Any multi-turn messaging, contact resolution, coreference ('useko', 'ab call lagao'),
 * or conversational question returns null so Google Gemini handles it cleanly.
 */
export function routeLocalFastCommand(
  rawTranscript: string,
  installedApps: InstalledApp[],
  hasPendingRecipient: boolean
): { calls: LocalPlannedCall[]; replyText: string } | null {
  if (hasPendingRecipient) return null;

  const trimmed = rawTranscript.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();

  // Instant greetings & conversational acknowledgments (< 2ms)
  if (/^(hello|hi|hey|namaste|नमस्ते|kaise ho|kya haal|how are you|good morning|good evening|thanks|thank you|shukriya|धन्यवाद)[!.\s]*$/i.test(trimmed)) {
    const reply =
      lower.includes("thanks") || lower.includes("thank") || lower.includes("shukriya") || lower.includes("धन्यवाद")
        ? "आपका स्वागत है! बताइए, अब क्या करना है?"
        : lower.includes("kaise ho") || lower.includes("kya haal") || lower.includes("how are you")
          ? "मैं बिल्कुल ठीक हूँ! बताइए, मैं आपकी क्या मदद करूँ?"
          : "नमस्ते! जी बोलिए, मैं सुन रही हूँ।";
    return {
      calls: [{ id: `loc_hi_${Date.now()}`, name: "local_instant_reply", args: { reply } }],
      replyText: reply,
    };
  }

  // Instant current time
  if (
    lower.includes("time kya") ||
    lower.includes("kitne baje") ||
    lower.includes("what time") ||
    lower.includes("कितने बजे") ||
    lower.includes("क्या समय")
  ) {
    const timeStr = new Date().toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
    const reply = `अभी ${timeStr} हो रहे हैं।`;
    return {
      calls: [{ id: `loc_time_${Date.now()}`, name: "local_instant_reply", args: { reply } }],
      replyText: reply,
    };
  }

  // Instant bare self-call / open dialer prompt: "mujhe call lagao", "call lagao", "मुझे कॉल लगाओ"
  if (/^(mujhe|me|myself)?\s*(call\s*(lagao|karo|kijiye)|कॉल\s*(लगाओ|करो|कीजिए))[!.\s]*$/i.test(trimmed)) {
    return {
      calls: [{ id: `loc_dial_${Date.now()}`, name: "place_phone_call", args: { recipientQuery: "mujhe" } }],
      replyText: "",
    };
  }

  // Instant bare self-call / open dialer prompt: "mujhe call lagao", "call lagao", "मुझे कॉल लगाओ"
  if (/^(mujhe|me|myself)?\s*(call\s*(lagao|karo|kijiye)|कॉल\s*(लगाओ|करो|कीजिए))[!.\s]*$/i.test(trimmed)) {
    return {
      calls: [{ id: `loc_dial_${Date.now()}`, name: "place_phone_call", args: { recipientQuery: "mujhe" } }],
      replyText: "",
    };
  }

  // Defer ambiguous pronouns / multi-step / messaging / calling / OCR / reminder phrases to Gemini
  const deferCues = [
    "message", "msg", "whatsapp par", "sms", "call", "padho", "read",
    "useko", "usko", "use", "pehle", "kya", "kyu", "kaise", "kaun", "summarize",
    "notification", "ocr", "scan", "remember", "yaad", "alias", "delete", "pay", "upi",
    "search", "youtube par", "bata", "meaning", "explain",
  ];
  // Allow "battery kitni" / "battery kya" explicitly below before general Q&A check
  const isBatteryAsk =
    (lower.includes("battery") || lower.includes("बैटरी")) &&
    (lower.includes("kitni") || lower.includes("percent") || lower.includes("status") || lower.includes("charge") || lower.includes("kya") || lower.includes("कितनी"));
  if (isBatteryAsk) {
    return {
      calls: [{ id: `loc_bat_${Date.now()}`, name: "get_battery_status", args: { detailLevel: "short" } }],
      replyText: "",
    };
  }

  // Flashlight ON / OFF
  if (lower.includes("flashlight") || lower.includes("torch") || lower.includes("टॉर्च") || lower.includes("फ्लैशलाइट")) {
    const turnOff =
      lower.includes("off") || lower.includes("band") || lower.includes("बंद") || lower.includes("disable");
    const turnOn =
      lower.includes("on") || lower.includes("chalu") || lower.includes("jalao") || lower.includes("चालू") || lower.includes("जलाओ");
    if (turnOff || turnOn) {
      return {
        calls: [{ id: `loc_flash_${Date.now()}`, name: "toggle_flashlight", args: { enabled: !turnOff } }],
        replyText: "",
      };
    }
  }

  // Volume controls
  if (lower.includes("volume") || lower.includes("awaz") || lower.includes("aawaz") || lower.includes("वॉल्यूम") || lower.includes("आवाज़") || lower === "mute karo") {
    if (lower.includes("mute") || lower.includes("silent") || lower.includes("म्यूट")) {
      return {
        calls: [{ id: `loc_vol_${Date.now()}`, name: "control_volume", args: { direction: "mute", stream: "media" } }],
        replyText: "",
      };
    }
    if (lower.includes("full") || lower.includes("max") || lower.includes("zyada") || lower.includes("100")) {
      return {
        calls: [{ id: `loc_vol_${Date.now()}`, name: "control_volume", args: { direction: "max", stream: "media" } }],
        replyText: "",
      };
    }
    if (lower.includes("badhao") || lower.includes("up") || lower.includes("increase") || lower.includes("tez") || lower.includes("बढ़ाओ")) {
      return {
        calls: [{ id: `loc_vol_${Date.now()}`, name: "control_volume", args: { direction: "up", stream: "media" } }],
        replyText: "",
      };
    }
    if (lower.includes("kam") || lower.includes("down") || lower.includes("decrease") || lower.includes("slow") || lower.includes("कम")) {
      return {
        calls: [{ id: `loc_vol_${Date.now()}`, name: "control_volume", args: { direction: "down", stream: "media" } }],
        replyText: "",
      };
    }
  }

  // Phone Administrator & System Navigation Controls
  if (
    lower.includes("administrator") ||
    lower.includes("device admin") ||
    lower.includes("एडमिनिस्ट्रेटर") ||
    (lower.includes("admin") && (lower.includes("banao") || lower.includes("bana") || lower.includes("ban") || lower.includes("activate")))
  ) {
    return {
      calls: [{ id: `loc_admin_${Date.now()}`, name: "open_device_admin_setup", args: {} }],
      replyText: "",
    };
  }
  if ((lower.includes("lock") || lower.includes("लॉक")) && (lower.includes("phone") || lower.includes("screen") || lower.includes("फ़ोन") || lower.includes("फोन") || lower === "lock karo")) {
    return {
      calls: [{ id: `loc_lock_${Date.now()}`, name: "system_global_action", args: { actionType: "lock_screen" } }],
      replyText: "",
    };
  }
  if (lower.includes("screenshot") || lower.includes("स्क्रीनशॉट")) {
    return {
      calls: [{ id: `loc_ss_${Date.now()}`, name: "system_global_action", args: { actionType: "screenshot" } }],
      replyText: "",
    };
  }
  if (lower.includes("brightness") || lower.includes("ब्राइटनेस")) {
    const dir = lower.includes("kam") || lower.includes("down") ? "down" : lower.includes("full") ? "full" : "up";
    return {
      calls: [{ id: `loc_br_${Date.now()}`, name: "control_brightness", args: { direction: dir } }],
      replyText: "",
    };
  }
  if (lower === "back karo" || lower === "go back" || lower.includes("peeche jao") || lower.includes("वापस जाओ") || lower.includes("बैक करो")) {
    return {
      calls: [{ id: `loc_back_${Date.now()}`, name: "system_global_action", args: { actionType: "back" } }],
      replyText: "",
    };
  }
  if (lower.includes("home screen") || lower === "go home" || lower === "home jao" || lower.includes("होम स्क्रीन")) {
    return {
      calls: [{ id: `loc_home_${Date.now()}`, name: "system_global_action", args: { actionType: "home" } }],
      replyText: "",
    };
  }
  if (lower.includes("scroll") || lower.includes("स्क्रॉल")) {
    const dir = lower.includes("up") || lower.includes("upar") || lower.includes("ऊपर") ? "up" : "down";
    return {
      calls: [{ id: `loc_scr_${Date.now()}`, name: "device_scroll", args: { direction: dir } }],
      replyText: "",
    };
  }

  // Defer complex utterances after checking hardware shortcuts
  if (deferCues.some((cue) => lower.includes(cue))) {
    return null;
  }

  // Settings screens
  if (lower.includes("settings") || lower.includes("सेटिंग")) {
    const settingType = lower.includes("bluetooth")
      ? "bluetooth"
      : lower.includes("wifi") || lower.includes("wi-fi")
        ? "wifi"
        : lower.includes("sound")
          ? "sound"
          : lower.includes("display") || lower.includes("brightness")
            ? "display"
            : "main";
    return {
      calls: [{ id: `loc_set_${Date.now()}`, name: "open_settings_screen", args: { settingType } }],
      replyText: "",
    };
  }

  // Set explicit alarm: e.g., "6 baje ka alarm lagao" or "set alarm for 7:30 am"
  if (lower.includes("alarm") || lower.includes("अलार्म")) {
    const timeMatch = lower.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|baje|बजे)?\b/i);
    if (timeMatch) {
      let hour = parseInt(timeMatch[1], 10);
      const minute = timeMatch[2] ? parseInt(timeMatch[2], 10) : 0;
      const meridiem = (timeMatch[3] || "").toLowerCase();
      if (meridiem === "pm" && hour < 12) hour += 12;
      if (meridiem === "am" && hour === 12) hour = 0;
      if ((lower.includes("sham") || lower.includes("shaam") || lower.includes("raat")) && hour < 12) {
        hour += 12;
      }
      if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
        return {
          calls: [{ id: `loc_alm_${Date.now()}`, name: "set_alarm", args: { hour24: hour, minute, label: "JARVIS Alarm" } }],
          replyText: "",
        };
      }
    }
  }

  // Direct open commands: "WhatsApp kholo", "Phone kholo", "Open Gallery", "Camera kholo", etc.
  const isOpenVerb =
    lower.includes("kholo") || lower.includes("open") || lower.includes("launch") || lower.includes("chalao") || lower.includes("खोलो");
  if (isOpenVerb) {
    if (lower.includes("phone") || lower.includes("dialer") || lower.includes("फ़ोन") || lower.includes("फोन")) {
      return {
        calls: [{ id: `loc_phone_${Date.now()}`, name: "open_phone_dialer", args: {} }],
        replyText: "",
      };
    }
    if (lower.includes("gallery") || lower.includes("photos") || lower.includes("गैलरी") || lower.includes("फोटो")) {
      return {
        calls: [{ id: `loc_gal_${Date.now()}`, name: "open_gallery", args: { filter: "all" } }],
        replyText: "",
      };
    }
    if (lower.includes("camera") || lower.includes("कैमरा")) {
      return {
        calls: [{ id: `loc_cam_${Date.now()}`, name: "open_camera", args: { mode: "photo" } }],
        replyText: "",
      };
    }
    const matchedApp = installedApps.find((app) => {
      const firstWord = app.appName.toLowerCase().split(/[\s(]/)[0];
      return (
        lower.includes(app.appName.toLowerCase()) ||
        (firstWord.length >= 3 && lower.includes(firstWord))
      );
    });
    if (matchedApp) {
      return {
        calls: [{ id: `loc_app_${Date.now()}`, name: "open_application", args: { appQuery: matchedApp.appName } }],
        replyText: "",
      };
    }
  }

  return null;
}

export function classifyVoiceConfirmation(transcript: string): "confirm" | "cancel" | null {
  const lower = transcript.trim().toLowerCase();
  if (!lower) return null;
  if (
    /^(haan|han|ha|yes|confirm|ok|okay|bhej do|send|kar do|thik hai|theek hai|जी|हाँ|हां|भेज दो|कर दो)\b/i.test(lower) ||
    lower.includes("bhej do") ||
    lower.includes("confirm karo")
  ) {
    return "confirm";
  }
  if (
    /^(nahi|nahin|no|cancel|mat bhejo|stop|ruk|band|नहीं|मत भेजो|कैंसल)\b/i.test(lower) ||
    lower.includes("mat bhejo")
  ) {
    return "cancel";
  }
  return null;
}

const CLIENT_WMO_HINDI: Record<number, string> = {
  0: "आसमान साफ़",
  1: "मौसम ज़्यादातर साफ़",
  2: "हल्के बादल",
  3: "बादल छाए हुए",
  45: "कोहरा",
  51: "हल्की बूंदाबांदी",
  61: "हल्की बारिश",
  63: "बारिश",
  65: "तेज़ बारिश",
  95: "गरज के साथ बारिश",
};

function extractClientWorldPlace(command: string): string | null {
  const cleaned = command
    .replace(/[?!.।,"']/g, " ")
    .replace(
      /\b(jarvis|hey jarvis|aaj|abhi|kal|today|now|live|currently|right now|weather|mausam|temperature|temp|taapman|barish|rain|forecast|climate|time|baje|clock|samay|kya|hua|whats|what's|mein|me|main|in|at|of|from|ke|ki|ka|kaisa|kaisi|kitna|kitni|hai|hoga|hogi|ho rahi|batao|bataiye|tell me|what is|the|please|world|yahan|here|mere|my|city|shehar)\b/gi,
      " "
    )
    .replace(/(आज|अभी|कल|मौसम|तापमान|बारिश|समय|कितने|बजे|में|का|की|के|कैसा|कैसी|कितना|क्या|हुआ|है|होगा|बताओ|बताइए|यहाँ|मेरे|शहर)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length >= 2 ? cleaned : null;
}

export async function runClientOpenSourceFallback(
  rawTranscript: string,
  installedApps: InstalledApp[],
  pendingRecipient: string | null,
  pendingChannel: "whatsapp" | "sms"
): Promise<{ replyText: string; calls: LocalPlannedCall[]; model: string }> {
  const safe = rawTranscript.trim();
  const lower = safe.toLowerCase();

  if (pendingRecipient) {
    return {
      replyText: `${pendingRecipient} को मैसेज तैयार है।`,
      calls: [
        {
          id: `os_c_msg_${Date.now()}`,
          name: pendingChannel === "sms" ? "prepare_sms_message" : "resolve_and_send_whatsapp",
          args: { recipientQuery: pendingRecipient, messageText: safe },
        },
      ],
      model: "open-source-local",
    };
  }

  // Safe arithmetic fallback
  const norm = lower
    .replace(/\b(into|multiply|guna|x)\b/gi, "*")
    .replace(/\b(plus|jodo)\b/gi, "+")
    .replace(/\b(minus|ghatao)\b/gi, "-")
    .replace(/\b(divide|bhag)\b/gi, "/");
  const mathMatch = norm.match(/(-?\d+(?:\.\d+)?)\s*([+\-*/])\s*(-?\d+(?:\.\d+)?)/);
  if (mathMatch) {
    const a = parseFloat(mathMatch[1]);
    const op = mathMatch[2];
    const b = parseFloat(mathMatch[3]);
    const res =
      op === "+" ? a + b : op === "-" ? a - b : op === "*" ? a * b : b !== 0 ? a / b : null;
    if (res !== null && Number.isFinite(res)) {
      return { replyText: `इसका उत्तर ${Number(res.toFixed(4))} है।`, calls: [], model: "open-source-math" };
    }
  }

  // Worldwide Weather via Open-Meteo (CORS-enabled open-source API)
  if (
    lower.includes("weather") ||
    lower.includes("mausam") ||
    lower.includes("मौसम") ||
    lower.includes("temperature") ||
    lower.includes("barish") ||
    lower.includes("taapman")
  ) {
    try {
      const place = extractClientWorldPlace(safe) ?? "New Delhi";
      const geoRes = await fetch(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(place)}&count=1&language=en&format=json`,
        { signal: AbortSignal.timeout(2500) }
      );
      const geo = (await geoRes.json()) as {
        results?: { latitude: number; longitude: number; name: string; country?: string }[];
      };
      const loc = geo.results?.[0];
      if (loc) {
        const wxRes = await fetch(
          `https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}&current=temperature_2m,weather_code&timezone=auto`,
          { signal: AbortSignal.timeout(2500) }
        );
        const wx = (await wxRes.json()) as { current?: { temperature_2m?: number; weather_code?: number } };
        if (typeof wx.current?.temperature_2m === "number") {
          const desc = CLIENT_WMO_HINDI[wx.current.weather_code ?? 0] ?? "सामान्य मौसम";
          const label = loc.country ? `${loc.name}, ${loc.country}` : loc.name;
          return {
            replyText: `${label} में अभी तापमान ${Math.round(wx.current.temperature_2m)} डिग्री सेल्सियस है और ${desc} है।`,
            calls: [],
            model: "open-meteo",
          };
        }
      }
    } catch {
      // Fall through cleanly
    }
  }

  // Worldwide city local time via Open-Meteo geocoding timezone
  if (lower.includes("time") || lower.includes("baje") || lower.includes("समय") || lower.includes("बजे")) {
    const place = extractClientWorldPlace(safe);
    if (place) {
      try {
        const geoRes = await fetch(
          `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(place)}&count=1&language=en&format=json`,
          { signal: AbortSignal.timeout(2200) }
        );
        const geo = (await geoRes.json()) as {
          results?: { name: string; country?: string; timezone?: string }[];
        };
        const loc = geo.results?.[0];
        if (loc?.timezone) {
          const tStr = new Date().toLocaleTimeString("en-IN", {
            timeZone: loc.timezone,
            hour: "numeric",
            minute: "2-digit",
            weekday: "short",
          });
          const label = loc.country ? `${loc.name}, ${loc.country}` : loc.name;
          return {
            replyText: `${label} में अभी ${tStr} हो रहे हैं।`,
            calls: [],
            model: "open-meteo-timezone",
          };
        }
      } catch {
        // Fall through
      }
    }
  }

  // Live currency conversion via Frankfurter open-source ECB rates
  if (/\b(usd|dollar|eur|euro|gbp|pound|jpy|yen|aud|cad|inr)\b/i.test(lower)) {
    const codeMatch = lower.match(/\b(usd|dollar|eur|euro|gbp|pound|jpy|yen|aud|cad)\b/i);
    if (codeMatch) {
      const token = codeMatch[1].toLowerCase();
      const iso =
        token === "dollar" ? "USD" : token === "euro" ? "EUR" : token === "pound" ? "GBP" : token === "yen" ? "JPY" : token.toUpperCase();
      const amountMatch = lower.match(/\b(\d+(?:\.\d+)?)\b/);
      const amount = amountMatch ? Math.max(1, parseFloat(amountMatch[1])) : 1;
      try {
        const fxRes = await fetch(
          `https://api.frankfurter.app/latest?amount=${amount}&from=${iso}&to=INR`,
          { signal: AbortSignal.timeout(2200) }
        );
        if (fxRes.ok) {
          const fx = (await fxRes.json()) as { rates?: { INR?: number } };
          if (typeof fx.rates?.INR === "number") {
            return {
              replyText: `${amount} ${iso} अभी लगभग ${fx.rates.INR.toFixed(2)} भारतीय रुपये के बराबर है।`,
              calls: [],
              model: "frankfurter-fx",
            };
          }
        }
      } catch {
        // Fall through
      }
    }
  }

  // Date / Day
  if (lower.includes("date") || lower.includes("tarikh") || lower.includes("तारीख") || lower.includes("din")) {
    const formatted = new Date().toLocaleDateString("hi-IN", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    });
    return { replyText: `आज ${formatted} है।`, calls: [], model: "open-source-clock" };
  }

  // App open fallback
  const foundApp = installedApps.find((a) => lower.includes(a.appName.toLowerCase()));
  if (foundApp && (lower.includes("open") || lower.includes("kholo") || lower.includes("खोलो"))) {
    return {
      replyText: `${foundApp.appName} खोल रही हूँ।`,
      calls: [{ id: `os_c_app_${Date.now()}`, name: "open_application", args: { appQuery: foundApp.appName } }],
      model: "open-source-nlu",
    };
  }

  // Wikipedia REST Open-Source lookup (CORS origin=*)
  const topic = safe
    .replace(/[?!.।,"']/g, " ")
    .replace(/\b(what is|who is|tell me about|kya hai|kaun hai|batao|jarvis)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (topic.length >= 2) {
    const lang = /[\u0900-\u097F]/.test(topic) ? "hi" : "en";
    try {
      const sRes = await fetch(
        `https://${lang}.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(topic)}&limit=1&namespace=0&format=json&origin=*`,
        { signal: AbortSignal.timeout(2200) }
      );
      if (sRes.ok) {
        const sJson = (await sRes.json()) as [string, string[]];
        const title = sJson?.[1]?.[0];
        if (title) {
          const sumRes = await fetch(
            `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`,
            { signal: AbortSignal.timeout(2200) }
          );
          if (sumRes.ok) {
            const sumJson = (await sumRes.json()) as { extract?: string };
            const first = sumJson.extract?.split(/(?<=[.।])\s+/)[0]?.trim();
            if (first) {
              return { replyText: first.slice(0, 220), calls: [], model: "wikipedia-open-source" };
            }
          }
        }
      }
    } catch {
      // Fall through
    }
  }

  return {
    replyText: "जी बोलिए, मैं सुन रही हूँ। आप कॉल, मैसेज, ऐप खोलने या किसी सवाल के बारे में पूछ सकते हैं।",
    calls: [],
    model: "open-source-local",
  };
}

