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

  // Direct open commands: "WhatsApp kholo", "Open Gallery", "Camera kholo", etc.
  const isOpenVerb =
    lower.includes("kholo") || lower.includes("open") || lower.includes("launch") || lower.includes("chalao") || lower.includes("खोलो");
  if (isOpenVerb) {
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
