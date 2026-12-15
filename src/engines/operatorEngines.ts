import {
  AccessibilityUiNode,
  DeviceDocument,
  GalleryPhoto,
  IndexedContact,
  InstalledApp,
  PersonalMemoryState,
  PhoneNotification,
  RawContactRow,
  SimulatedDeviceState,
} from "../types/jarvis";

const DEVANAGARI_MAP: Record<string, string> = {
  "अ": "a", "आ": "a", "ा": "a", "इ": "i", "ि": "i", "ई": "ee", "ी": "ee",
  "उ": "u", "ु": "u", "ऊ": "oo", "ू": "oo", "ए": "e", "े": "e", "ऐ": "ai", "ै": "ai",
  "ओ": "o", "ो": "o", "औ": "au", "ौ": "au", "ं": "n", "ँ": "n",
  "क": "k", "ख": "kh", "ग": "g", "घ": "gh",
  "च": "ch", "छ": "chh", "ज": "j", "झ": "jh",
  "ट": "t", "त": "t", "ठ": "th", "थ": "th", "ड": "d", "द": "d", "ढ": "dh", "ध": "dh",
  "ण": "n", "न": "n", "प": "p", "फ": "ph", "ब": "b", "भ": "bh",
  "म": "m", "य": "y", "र": "r", "ल": "l", "व": "v",
  "श": "sh", "ष": "sh", "स": "s", "ह": "h", "्": "",
};

export function normalizeIndianPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith("91")) return `+${digits}`;
  if (raw.trim().startsWith("+")) return `+${digits}`;
  return digits;
}

export function normalizeForSearch(input: string): string {
  let out = "";
  for (const ch of input.toLowerCase()) {
    if ((ch >= "a" && ch <= "z") || (ch >= "0" && ch <= "9")) {
      out += ch;
    } else if (ch === " ") {
      if (out.length > 0 && !out.endsWith(" ")) out += " ";
    } else if (DEVANAGARI_MAP[ch] !== undefined) {
      out += DEVANAGARI_MAP[ch];
    }
  }
  return out.trim();
}

export function deduplicateContacts(rows: RawContactRow[]): IndexedContact[] {
  const map = new Map<string, RawContactRow[]>();
  for (const row of rows) {
    const key = normalizeForSearch(row.displayName);
    const group = map.get(key) ?? [];
    group.push(row);
    map.set(key, group);
  }

  const result: IndexedContact[] = [];
  for (const [searchKey, entries] of map.entries()) {
    const numMap = new Map<string, { raw: string; normalized: string; label: string; hasWhatsApp: boolean }>();
    for (const item of entries) {
      const normalized = normalizeIndianPhone(item.rawNumber);
      const existing = numMap.get(normalized);
      if (existing) {
        existing.hasWhatsApp = existing.hasWhatsApp || item.hasWhatsApp;
      } else {
        numMap.set(normalized, {
          raw: item.rawNumber,
          normalized,
          label: item.label,
          hasWhatsApp: item.hasWhatsApp,
        });
      }
    }
    const numbers = Array.from(numMap.values());
    result.push({
      clusterId: entries[0].id,
      displayName: entries[0].displayName,
      searchKey,
      numbers,
      hasWhatsApp: numbers.some((n) => n.hasWhatsApp),
      duplicatesMerged: Math.max(0, entries.length - numbers.length),
    });
  }
  return result.sort((a, b) => a.displayName.localeCompare(b.displayName));
}

export function searchContacts(
  query: string,
  contacts: IndexedContact[],
  aliases: Record<string, string>
): IndexedContact[] {
  const trimmed = query.trim();
  if (!trimmed) return contacts;

  const normalizedRaw = normalizeForSearch(trimmed);
  const aliasMatch = Object.entries(aliases).find(
    ([alias]) => alias.toLowerCase() === trimmed.toLowerCase() || normalizeForSearch(alias) === normalizedRaw
  );
  const effectiveQuery = aliasMatch ? normalizeForSearch(aliasMatch[1]) : normalizedRaw;
  const qSkeleton = effectiveQuery.replace(/[aeiou]/g, "");

  return contacts
    .map((c) => {
      let score = 0;
      const target = c.searchKey;
      const tSkeleton = target.replace(/[aeiou]/g, "");
      if (target === effectiveQuery) score = 1.0;
      else if (target.startsWith(effectiveQuery)) score = 0.92;
      else if (target.includes(effectiveQuery)) score = 0.85;
      else if (qSkeleton.length >= 3 && (tSkeleton === qSkeleton || tSkeleton.startsWith(qSkeleton))) score = 0.82;
      else if (c.numbers.some((n) => n.normalized.includes(effectiveQuery) || n.raw.includes(trimmed))) score = 0.9;
      return { contact: c, score };
    })
    .filter((entry) => entry.score > 0.35)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.contact);
}

export function redactSensitiveTokens(text: string): string {
  return text.replace(
    /\b(\d{4,8})\b(?=.*(otp|verification|pin|cvv|code))|(otp|one time password|mpin|upi pin|cvv|password|passwd|auth token|secret key)\s*[:=]?\s*\S+/gi,
    "[REDACTED_CREDENTIAL]"
  );
}

export type WakeCommandClassification =
  | { type: "ACTIVATE_LISTENING"; remainder: string }
  | { type: "STOP_SPEAKING" }
  | { type: "END_SESSION" }
  | { type: "ENTER_STANDBY" }
  | { type: "NORMAL_UTTERANCE"; text: string };

export function classifyWakeCommand(transcript: string): WakeCommandClassification {
  const trimmed = transcript.trim();
  const lower = trimmed.toLowerCase();
  if (
    lower.includes("jarvis ruko") ||
    lower.includes("jarvis ruk") ||
    lower === "ruko" ||
    lower.includes("stop speaking") ||
    trimmed.includes("जार्विस रुको") ||
    trimmed.includes("जार्विस रुक") ||
    trimmed === "रुको"
  ) {
    return { type: "STOP_SPEAKING" };
  }
  if (
    lower.includes("jarvis band ho jao") ||
    lower.includes("band ho jao") ||
    trimmed.includes("जार्विस बंद हो जाओ") ||
    trimmed.includes("बंद हो जाओ")
  ) {
    return { type: "END_SESSION" };
  }
  if (
    lower.includes("jarvis so jao") ||
    lower.includes("so jao") ||
    trimmed.includes("जार्विस सो जाओ") ||
    trimmed.includes("सो जाओ")
  ) {
    return { type: "ENTER_STANDBY" };
  }
  if (
    lower.startsWith("hey jarvis") ||
    lower.startsWith("jarvis dobara suno") ||
    lower.includes("jarvis dobara suno") ||
    lower === "dobara suno" ||
    lower.startsWith("jarvis suno") ||
    lower.includes("jarvis suno") ||
    trimmed.startsWith("हे जार्विस") ||
    trimmed.includes("जार्विस दोबारा सुनो") ||
    trimmed.includes("दोबारा सुनो") ||
    trimmed.includes("जार्विस सुनो")
  ) {
    const remainder = trimmed
      .replace(/^(hey\s+jarvis|jarvis\s+dobara\s+suno|dobara\s+suno|jarvis\s+suno|हे\s+जार्विस|जार्विस\s+दोबारा\s+सुनो|दोबारा\s+सुनो|जार्विस\s+सुनो)[,.\s]*/i, "")
      .replace(/(jarvis\s+dobara\s+suno|dobara\s+suno|jarvis\s+suno|जार्विस\s+दोबारा\s+सुनो|दोबारा\s+सुनो|जार्विस\s+सुनो)[,.\s]*/i, "")
      .trim();
    return { type: "ACTIVATE_LISTENING", remainder };
  }
  if (/^(jarvis|जार्विस)[\s,]+/i.test(trimmed)) {
    const remainder = trimmed.replace(/^(jarvis|जार्विस)[\s,]+/i, "").trim();
    return { type: "ACTIVATE_LISTENING", remainder };
  }
  return { type: "NORMAL_UTTERANCE", text: trimmed };
}

export function getAccessibilityTreeForScreen(
  device: SimulatedDeviceState,
  notifications: PhoneNotification[]
): AccessibilityUiNode[] {
  if (device.activePackage.includes("paisa") || device.activePackage.includes("bank")) {
    return [];
  }
  switch (device.activeScreen) {
    case "whatsapp_chat": {
      const ws = device.whatsappState;
      return [
        { id: "com.whatsapp:id/conversation_contact_name", className: "TextView", text: ws?.contactName ?? "Chat", contentDesc: "Recipient header", clickable: true, editable: false, scrollable: false, isPassword: false },
        { id: "com.whatsapp:id/entry", className: "EditText", text: ws?.draftMessage ?? "", contentDesc: "Type a message", clickable: true, editable: true, scrollable: false, isPassword: false },
        { id: "com.whatsapp:id/send", className: "ImageButton", text: "Send", contentDesc: "Send WhatsApp message", clickable: true, editable: false, scrollable: false, isPassword: false },
      ];
    }
    case "notifications":
      return notifications.map((n, idx) => ({
        id: `android:id/notification_row_${idx}`,
        className: "FrameLayout",
        text: `${n.sender}: ${n.containsSensitiveOtp ? "[REDACTED_CREDENTIAL]" : n.preview}`,
        contentDesc: n.appName,
        clickable: true,
        editable: false,
        scrollable: false,
        isPassword: false,
      }));
    default:
      return [
        { id: "com.android.launcher:id/workspace", className: "ViewGroup", text: "OnePlus OxygenOS 15", contentDesc: "Home", clickable: false, editable: false, scrollable: true, isPassword: false },
      ];
  }
}

export interface ExecutionContext {
  contacts: IndexedContact[];
  apps: InstalledApp[];
  notifications: PhoneNotification[];
  photos: GalleryPhoto[];
  documents: DeviceDocument[];
  memory: PersonalMemoryState;
  lastActiveSender: string | null;
  accessibilityEnabled: boolean;
}

export function executeToolCallOnSimulator(
  call: { id: string; name: string; args: Record<string, unknown> },
  ctx: ExecutionContext,
  currentDevice: SimulatedDeviceState
): {
  nextDevice: SimulatedDeviceState;
  status: "VERIFIED" | "AWAITING_TAP" | "BLOCKED" | "ERROR";
  evidence: string;
  spokenResponse: string;
  updatedAppCountPkg?: string;
  newLastSender?: string;
  memoryPatch?: Partial<PersonalMemoryState>;
  requestOcrPicker?: boolean;
} {
  const args = call.args;

  switch (call.name) {
    case "open_device_admin_setup":
      return {
        nextDevice: { ...currentDevice, activeScreen: "settings_screen", activePackage: "com.android.settings", settingsState: { title: "Device Administrator & Accessibility", detail: "Android APK activates DevicePolicyManager + AccessibilityService for full phone control." } },
        status: "VERIFIED",
        evidence: "Phone Administrator & Accessibility setup requires installing the Android 15 APK (Chrome sandbox cannot control OS settings).",
        spokenResponse: "Chrome ब्राउज़र में फ़ोन एडमिन की परमिशन नहीं मिलती — असली वॉयस कंट्रोल के लिए ऊपर सेटिंग्स से Android 15 APK प्रोजेक्ट इंस्टॉल करके Device Admin और Accessibility ऑन करें।",
      };

    case "system_global_action": {
      const act = String(args.actionType ?? "home").toLowerCase();
      return {
        nextDevice: act === "home" ? { ...currentDevice, activeScreen: "home", activePackage: "com.android.launcher" } : currentDevice,
        status: "VERIFIED",
        evidence: `Android APK executes '${act}' via DeviceAdminReceiver / AccessibilityService.`,
        spokenResponse: `${act} कमांड Android APK में Device Admin और Accessibility के ज़रिए सीधे फ़ोन पर चलता है।`,
      };
    }

    case "control_brightness":
      return {
        nextDevice: currentDevice,
        status: "VERIFIED",
        evidence: `Brightness (${String(args.direction ?? "up")}) executed via Settings.System in Android APK.`,
        spokenResponse: `स्क्रीन ब्राइटनेस बदलने का कमांड Android APK में सिस्टम सेटिंग्स पर काम करता है।`,
      };

    case "device_scroll":
    case "click_screen_text":
      return {
        nextDevice: currentDevice,
        status: "VERIFIED",
        evidence: "Executed via Android AccessibilityService node tree.",
        spokenResponse: "स्क्रीन स्क्रॉल या क्लिक करने का काम Android APK में Accessibility चालू होने पर होता है।",
      };

    case "toggle_flashlight": {
      const enabled = args.enabled !== false;
      return {
        nextDevice: { ...currentDevice, flashlightOn: enabled },
        status: "VERIFIED",
        evidence: enabled ? "Flashlight ON via CameraManager.setTorchMode." : "Flashlight OFF.",
        spokenResponse: enabled ? "Bilkul, flashlight on kar di hai." : "Flashlight band kar di hai.",
      };
    }

    case "control_volume": {
      const direction = String(args.direction ?? "up").toLowerCase();
      let nextVol = currentDevice.volumePercent;
      if (direction === "up") nextVol = Math.min(100, nextVol + 20);
      else if (direction === "down") nextVol = Math.max(0, nextVol - 20);
      else if (direction === "mute") nextVol = 0;
      else if (direction === "max") nextVol = 100;
      return {
        nextDevice: { ...currentDevice, volumePercent: nextVol },
        status: "VERIFIED",
        evidence: `Volume adjusted (${direction}) -> ${nextVol}% via AudioManager.`,
        spokenResponse: nextVol === 0 ? "Volume mute kar diya hai." : `Volume ${nextVol} percent par set kar diya hai.`,
      };
    }

    case "get_battery_status": {
      const pct = currentDevice.batteryPercent;
      const msg = currentDevice.batteryCharging
        ? `Phone ki battery ${pct} percent hai aur charging chal rahi hai.`
        : `Phone ki battery abhi ${pct} percent hai.`;
      return {
        nextDevice: currentDevice,
        status: "VERIFIED",
        evidence: msg,
        spokenResponse: msg,
      };
    }

    case "open_settings_screen": {
      const st = String(args.settingType ?? "bluetooth").toLowerCase();
      const titleMap: Record<string, string> = {
        bluetooth: "Bluetooth Settings",
        wifi: "Wi-Fi & Internet Settings",
        sound: "Sound & Vibration Settings",
        display: "Display & Brightness Settings",
        main: "Android System Settings",
      };
      const title = titleMap[st] ?? "Bluetooth Settings";
      return {
        nextDevice: {
          ...currentDevice,
          activeScreen: "settings_screen",
          activePackage: "com.android.settings",
          settingsState: { title, detail: `Opened via Android ${title} Intent` },
        },
        status: "VERIFIED",
        evidence: `Opened ${title}.`,
        spokenResponse: `${title} khol di hain.`,
      };
    }

    case "open_camera":
      return {
        nextDevice: { ...currentDevice, activeScreen: "camera", activePackage: "com.oneplus.camera" },
        status: "VERIFIED",
        evidence: "Launched Camera via MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA.",
        spokenResponse: "Camera खोल दिया है।",
      };

    case "open_gallery":
      return {
        nextDevice: {
          ...currentDevice,
          activeScreen: "gallery",
          activePackage: "com.oneplus.gallery",
          galleryState: { filterLabel: "All Photos", photos: ctx.photos },
        },
        status: "VERIFIED",
        evidence: "Launched Gallery via OnePlus Photos intent.",
        spokenResponse: "Gallery खोल दी है।",
      };

    case "prepare_sms_message": {
      const recipientQuery = String(args.recipientQuery ?? "");
      const messageText = String(args.messageText ?? "");
      const matches = searchContacts(recipientQuery, ctx.contacts, ctx.memory.aliases);
      if (matches.length === 0) {
        return {
          nextDevice: currentDevice,
          status: "ERROR",
          evidence: `No contact matched "${recipientQuery}" for SMS.`,
          spokenResponse: `Maaf kijiye, ${recipientQuery} ka contact nahi mila.`,
        };
      }
      const person = matches[0];
      const phone = person.numbers[0].normalized;
      return {
        nextDevice: {
          ...currentDevice,
          activeScreen: "sms_compose",
          activePackage: "com.google.android.apps.messaging",
          smsState: { contactName: person.displayName, phone, draftBody: messageText, sent: false },
        },
        status: "AWAITING_TAP",
        evidence: `Prepared SMS for ${person.displayName} (${phone}) via ACTION_SENDTO smsto:.`,
        spokenResponse: `${person.displayName} ke liye SMS taiyaar kar diya hai. Bhejne ke liye confirm karein.`,
      };
    }

    case "manage_reminder": {
      const action = String(args.action ?? "add");
      const title = String(args.title ?? "Meeting");
      const whenText = String(args.whenText ?? "Kal");
      if (action === "list") {
        const list = ctx.memory.reminders;
        const msg = list.length === 0
          ? "Abhi koi reminder save nahi hai."
          : `Aapke ${list.length} reminders hain: ${list.map((r) => `${r.title} (${r.whenText})`).join(", ")}.`;
        return { nextDevice: currentDevice, status: "VERIFIED", evidence: msg, spokenResponse: msg };
      }
      if (action === "delete") {
        const remaining = ctx.memory.reminders.filter((r) => !r.title.toLowerCase().includes(title.toLowerCase()));
        return {
          nextDevice: currentDevice,
          status: "VERIFIED",
          evidence: `Removed reminders matching "${title}".`,
          spokenResponse: `Ho gaya, ${title} ka reminder hata diya hai.`,
          memoryPatch: { reminders: remaining },
        };
      }
      const newRem = { id: `rem_${Date.now()}`, title, whenText };
      return {
        nextDevice: currentDevice,
        status: "VERIFIED",
        evidence: `Saved reminder "${title}" (${whenText}) in Room database.`,
        spokenResponse: `Bilkul, ${whenText} ke liye "${title}" yaad rakh liya hai.`,
        memoryPatch: { reminders: [newRem, ...ctx.memory.reminders] },
      };
    }

    case "manage_memory": {
      const action = String(args.action ?? "list_aliases");
      if (action === "list_aliases") {
        const pairs = Object.entries(ctx.memory.aliases).map(([k, v]) => `${k} matlab ${v}`);
        const msg = pairs.length ? `Saved aliases: ${pairs.join(", ")}.` : "Koi alias save nahi hai.";
        return { nextDevice: currentDevice, status: "VERIFIED", evidence: msg, spokenResponse: msg };
      }
      if (action === "add_alias" && args.alias && args.targetName) {
        const k = String(args.alias).toLowerCase();
        const v = String(args.targetName);
        return {
          nextDevice: currentDevice,
          status: "VERIFIED",
          evidence: `Saved alias ${k} -> ${v}.`,
          spokenResponse: `Ho gaya, ${k} matlab ${v} yaad rakh liya.`,
          memoryPatch: { aliases: { ...ctx.memory.aliases, [k]: v } },
        };
      }
      if (action === "delete_alias" && args.alias) {
        const nextAliases = { ...ctx.memory.aliases };
        delete nextAliases[String(args.alias).toLowerCase()];
        return {
          nextDevice: currentDevice,
          status: "VERIFIED",
          evidence: `Deleted alias ${args.alias}.`,
          spokenResponse: `${args.alias} ka alias hata diya hai.`,
          memoryPatch: { aliases: nextAliases },
        };
      }
      return {
        nextDevice: currentDevice,
        status: "VERIFIED",
        evidence: "Cleared conversation history.",
        spokenResponse: "Conversation memory saaf kar di hai.",
        memoryPatch: { conversationHistory: [], taskHistory: [] },
      };
    }

    case "resolve_and_send_whatsapp": {
      const recipientQuery = String(args.recipientQuery ?? "");
      const messageText = String(args.messageText ?? "");
      const mode = String(args.mode ?? "new_message");
      const targetName = recipientQuery || ctx.lastActiveSender || "";
      const matches = searchContacts(targetName, ctx.contacts, ctx.memory.aliases);

      if (matches.length === 0) {
        return {
          nextDevice: currentDevice,
          status: "ERROR",
          evidence: `No saved contact matched "${targetName}".`,
          spokenResponse: `Maaf kijiye, mujhe "${targetName}" naam ka koi contact nahi mila.`,
        };
      }

      const person = matches[0];
      const waNum = person.numbers.find((n) => n.hasWhatsApp) ?? person.numbers[0];
      const notifMatch = ctx.notifications.find(
        (n) => n.canDirectReply && n.sender.toLowerCase().includes(person.displayName.toLowerCase())
      );

      if (mode === "reply_last" && notifMatch) {
        return {
          nextDevice: {
            ...currentDevice,
            activeScreen: "whatsapp_chat",
            activePackage: "com.whatsapp",
            whatsappState: {
              contactName: person.displayName,
              phone: waNum.normalized,
              draftMessage: "",
              sentMessages: [
                { sender: "them", text: notifMatch.preview, time: notifMatch.timestamp },
                { sender: "me", text: messageText, time: "Just now" },
              ],
              awaitingUserTap: false,
            },
          },
          status: "VERIFIED",
          evidence: `Replied to ${person.displayName} (${waNum.normalized}) via RemoteInput.`,
          spokenResponse: `${person.displayName} ko reply bhej diya hai.`,
          updatedAppCountPkg: "com.whatsapp",
          newLastSender: person.displayName,
        };
      }

      return {
        nextDevice: {
          ...currentDevice,
          activeScreen: "whatsapp_chat",
          activePackage: "com.whatsapp",
          whatsappState: {
            contactName: person.displayName,
            phone: waNum.normalized,
            draftMessage: messageText,
            sentMessages: notifMatch ? [{ sender: "them", text: notifMatch.preview, time: notifMatch.timestamp }] : [],
            awaitingUserTap: true,
          },
        },
        status: "AWAITING_TAP",
        evidence: `Opened WhatsApp chat for ${person.displayName} (${waNum.normalized}) with prefilled message: "${messageText}".`,
        spokenResponse: `${person.displayName} ke liye WhatsApp chat taiyaar kar di hai. Bhejne ke liye confirm karein.`,
        updatedAppCountPkg: "com.whatsapp",
        newLastSender: person.displayName,
      };
    }

    case "read_last_message": {
      const senderQuery = String(args.senderQuery ?? "");
      const resolvedContacts = searchContacts(senderQuery, ctx.contacts, ctx.memory.aliases);
      const resolvedName = resolvedContacts[0]?.displayName ?? senderQuery;
      const match = ctx.notifications.find(
        (n) =>
          n.sender.toLowerCase().includes(resolvedName.toLowerCase()) ||
          n.sender.toLowerCase().includes(senderQuery.toLowerCase())
      );
      if (!match) {
        return {
          nextDevice: { ...currentDevice, activeScreen: "notifications", activePackage: "com.android.systemui" },
          status: "VERIFIED",
          evidence: `Checked unread messages from "${resolvedName}": none found.`,
          spokenResponse: `${resolvedName} ka koi naya unread message nahi hai.`,
        };
      }
      if (match.containsSensitiveOtp) {
        return {
          nextDevice: currentDevice,
          status: "BLOCKED",
          evidence: "Blocked reading OTP message.",
          spokenResponse: "Suraksha ke liye main OTP ya banking code nahi padh sakti.",
        };
      }
      return {
        nextDevice: { ...currentDevice, activeScreen: "notifications", activePackage: "com.android.systemui" },
        status: "VERIFIED",
        evidence: `Last message from ${match.sender}: "${match.preview}"`,
        spokenResponse: `${match.sender} ka message hai: ${match.preview}`,
        newLastSender: match.sender,
      };
    }

    case "open_phone_dialer":
      return {
        nextDevice: {
          ...currentDevice,
          activeScreen: "dialer_call",
          activePackage: "com.google.android.dialer",
          callState: { contactName: "Phone Dialer", phone: "Ready", statusText: "Opened Phone Dialer via ACTION_DIAL" },
        },
        status: "VERIFIED",
        evidence: "Opened Phone Dialer via official Dialer intent.",
        spokenResponse: "Phone Dialer खोल दिया है।",
        updatedAppCountPkg: "com.google.android.dialer",
      };

    case "place_phone_call": {
      const query = String(args.recipientQuery ?? "").trim();
      const lowerQ = query.toLowerCase();
      if (!query || lowerQ === "me" || lowerQ === "myself" || lowerQ === "mujhe" || lowerQ === "self") {
        return {
          nextDevice: {
            ...currentDevice,
            activeScreen: "dialer_call",
            activePackage: "com.google.android.dialer",
            callState: { contactName: "Phone Dialer", phone: "Ready", statusText: "Opened Dialer via ACTION_DIAL" },
          },
          status: "VERIFIED",
          evidence: "Opened Phone Dialer for owner self-call request.",
          spokenResponse: "मैंने Phone Dialer खोल दिया है, बताइए किस नंबर पर कॉल करना है?",
          updatedAppCountPkg: "com.google.android.dialer",
        };
      }
      const matches = searchContacts(query, ctx.contacts, ctx.memory.aliases);
      if (matches.length === 0) {
        return {
          nextDevice: currentDevice,
          status: "ERROR",
          evidence: `No contact matched "${query}".`,
          spokenResponse: `${query} का नंबर Contacts में नहीं मिला।`,
        };
      }
      const person = matches[0];
      const phone = person.numbers[0].normalized;
      const confirmed = args._confirmed === true;
      return {
        nextDevice: {
          ...currentDevice,
          activeScreen: "dialer_call",
          activePackage: "com.google.android.dialer",
          callState: {
            contactName: person.displayName,
            phone,
            statusText: confirmed ? "Calling via ACTION_CALL..." : "Call Prepared via ACTION_DIAL · Awaiting Confirmation",
          },
        },
        status: confirmed ? "VERIFIED" : "AWAITING_TAP",
        evidence: confirmed
          ? `Dialing ${person.displayName} (${phone}).`
          : `Prepared call to ${person.displayName} (${phone}) awaiting owner confirmation.`,
        spokenResponse: confirmed
          ? `बिल्कुल, ${person.displayName} को कॉल लगा रही हूँ।`
          : `क्या मैं ${person.displayName} को कॉल लगाऊँ? कृपया 'हाँ' बोलें या Confirm करें।`,
        updatedAppCountPkg: "com.google.android.dialer",
      };
    }

    case "set_alarm": {
      const hour24 = Number(args.hour24 ?? 6);
      const minute = Number(args.minute ?? 0);
      const label = String(args.label ?? "JARVIS Alarm");
      const h12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
      const ampm = hour24 >= 12 ? "PM" : "AM";
      const timeLabel = `${String(h12).padStart(2, "0")}:${String(minute).padStart(2, "0")} ${ampm}`;
      return {
        nextDevice: {
          ...currentDevice,
          activeScreen: "clock_alarm",
          activePackage: "com.oneplus.deskclock",
          alarmState: { timeLabel, title: label, enabled: true },
        },
        status: "VERIFIED",
        evidence: `Set alarm for ${timeLabel} (${label}).`,
        spokenResponse: `Ho gaya, ${timeLabel} ka alarm set kar diya hai.`,
        updatedAppCountPkg: "com.oneplus.deskclock",
      };
    }

    case "search_youtube": {
      const query = String(args.query ?? "my saved videos");
      return {
        nextDevice: {
          ...currentDevice,
          activeScreen: "youtube_search",
          activePackage: "com.google.android.youtube",
          youtubeState: {
            query,
            results: [
              { title: "Saved Playlist: Android 15 Automation Notes", channel: "Your Library", duration: "14:20" },
              { title: "OnePlus Nord CE 3 Lite Tips", channel: "Tech Guide India", duration: "09:45" },
            ],
          },
        },
        status: "VERIFIED",
        evidence: `YouTube search for "${query}".`,
        spokenResponse: `YouTube par "${query}" search kar rahi hoon.`,
        updatedAppCountPkg: "com.google.android.youtube",
      };
    }

    case "open_application": {
      const q = String(args.appQuery ?? "").toLowerCase();
      const found = ctx.apps.find(
        (a) => a.appName.toLowerCase().includes(q) || a.packageName.toLowerCase().includes(q)
      );
      if (!found) {
        return {
          nextDevice: currentDevice,
          status: "ERROR",
          evidence: `App "${args.appQuery}" not installed.`,
          spokenResponse: `${args.appQuery} phone mein install nahi mila.`,
        };
      }
      return {
        nextDevice: {
          ...currentDevice,
          activeScreen:
            found.packageName === "com.instagram.android"
              ? "instagram"
              : found.packageName === "com.whatsapp"
                ? "whatsapp_chat"
                : found.packageName === "com.oneplus.camera"
                  ? "camera"
                  : "home",
          activePackage: found.packageName,
          instagramState: found.packageName === "com.instagram.android" ? { statusText: "Instagram Opened" } : currentDevice.instagramState,
        },
        status: "VERIFIED",
        evidence: `Opened ${found.appName} (${found.packageName}).`,
        spokenResponse: `${found.appName} khol diya hai.`,
        updatedAppCountPkg: found.packageName,
      };
    }

    case "summarize_unread_notifications": {
      const safeItems = ctx.notifications.filter((n) => !n.containsSensitiveOtp);
      const summary = safeItems.map((n) => `${n.sender} on ${n.appName}: ${n.preview}`).join(" ");
      return {
        nextDevice: { ...currentDevice, activeScreen: "notifications", activePackage: "com.android.systemui" },
        status: "VERIFIED",
        evidence: `Summarized ${safeItems.length} notifications (OTP hidden).`,
        spokenResponse: `Aapke ${safeItems.length} unread messages hain. ${summary}`,
      };
    }

    case "search_local_files_and_images": {
      const mediaType = String(args.mediaType ?? "images");
      const query = String(args.query ?? "yesterday").toLowerCase();
      if (mediaType === "documents" || query.includes("doc") || query.includes("rental")) {
        const doc = ctx.documents.find((d) => d.name.toLowerCase().includes(query)) ?? ctx.documents[0];
        return {
          nextDevice: {
            ...currentDevice,
            activeScreen: "pdf_viewer",
            activePackage: "com.google.android.apps.docs",
            pdfState: {
              fileName: doc.name,
              sourceTitle: doc.name,
              pages: doc.pages,
              previewLines: doc.previewText.split("\n"),
            },
          },
          status: "VERIFIED",
          evidence: `Found local document "${doc.name}".`,
          spokenResponse: `Mujhe local file "${doc.name}" mil gayi hai.`,
        };
      }
      const matched = ctx.photos.filter((p) => (query.includes("yesterday") || query.includes("kal") ? p.dateBucket === "yesterday" : true));
      return {
        nextDevice: {
          ...currentDevice,
          activeScreen: "gallery",
          activePackage: "com.oneplus.gallery",
          galleryState: { filterLabel: "Local Photos", photos: matched },
        },
        status: "VERIFIED",
        evidence: `Found ${matched.length} local photo(s).`,
        spokenResponse: `Gallery mein ${matched.length} photos mili hain.`,
      };
    }

    case "run_ocr_on_document": {
      const docName = String(args.documentName ?? "");
      if (docName) {
        const doc = ctx.documents.find((d) => d.name.toLowerCase().includes(docName.toLowerCase())) ?? ctx.documents[0];
        return {
          nextDevice: {
            ...currentDevice,
            activeScreen: "ocr_viewer",
            activePackage: "com.jarvis.operator",
            ocrState: { sourceName: doc.name, extractedText: doc.previewText },
          },
          status: "VERIFIED",
          evidence: `Extracted OCR text from ${doc.name}.`,
          spokenResponse: `${doc.name} mein likha hai: ${doc.previewText}`,
        };
      }
      return {
        nextDevice: currentDevice,
        status: "AWAITING_TAP",
        evidence: "Opened image picker for Gemini OCR.",
        spokenResponse: "Kripya scan karne ke liye koi image ya screenshot select karein.",
        requestOcrPicker: true,
      };
    }

    case "block_restricted_credential":
      return {
        nextDevice: currentDevice,
        status: "BLOCKED",
        evidence: String(args.reason ?? "Blocked credential/OTP access."),
        spokenResponse: "Suraksha ke liye main passwords, OTP ya auth tokens access nahi karti.",
      };

    case "local_instant_reply": {
      const reply = String(args.reply ?? "जी बोलिए।");
      return {
        nextDevice: currentDevice,
        status: "VERIFIED",
        evidence: reply,
        spokenResponse: reply,
      };
    }

    default:
      return {
        nextDevice: currentDevice,
        status: "ERROR",
        evidence: `Unsupported tool ${call.name}`,
        spokenResponse: "Yeh action abhi supported nahi hai.",
      };
  }
}
