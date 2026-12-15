export type OrbState =
  | "paused"
  | "listening"
  | "thinking"
  | "speaking"
  | "interrupted"
  | "permission_required";

export type DrawerSection =
  | "none"
  | "device"
  | "permissions"
  | "contacts"
  | "apps"
  | "memory"
  | "settings"
  | "source";

export interface HealthStatus {
  status: "checking" | "ok" | "degraded" | "error";
  provider: string;
  model: string;
  ttsModel: string;
  geminiAuthenticated: boolean;
  latencyMs?: number;
  error?: string;
}

export type PermissionCheckState =
  | "Granted"
  | "Not granted"
  | "Enabled"
  | "Disabled"
  | "Available"
  | "Unavailable"
  | "Android APK Only";

export interface PhonePermissionItem {
  id: string;
  label: string;
  status: PermissionCheckState;
  detail: string;
  requiredFor: string;
  canRequestInBrowser?: boolean;
}

export interface RawContactRow {
  id: string;
  displayName: string;
  rawNumber: string;
  label: "Mobile" | "Home" | "Work";
  hasWhatsApp: boolean;
}

export interface IndexedContact {
  clusterId: string;
  displayName: string;
  searchKey: string;
  numbers: {
    raw: string;
    normalized: string;
    label: string;
    hasWhatsApp: boolean;
  }[];
  hasWhatsApp: boolean;
  duplicatesMerged: number;
}

export type IntegrationTier =
  | "OFFICIAL_INTENT_AND_ACCESSIBILITY"
  | "OFFICIAL_INTENT_ONLY"
  | "LAUNCH_ONLY"
  | "RESTRICTED_SECURITY_BLOCKED";

export interface InstalledApp {
  appName: string;
  packageName: string;
  launchActivity: string;
  integrationTier: IntegrationTier;
  capabilities: string[];
  restrictionNote?: string;
}

export interface AccessibilityUiNode {
  id: string;
  className: string;
  text: string;
  contentDesc: string;
  clickable: boolean;
  editable: boolean;
  scrollable: boolean;
  isPassword: boolean;
}

export interface PhoneNotification {
  id: string;
  packageName: string;
  appName: string;
  sender: string;
  preview: string;
  timestamp: string;
  canDirectReply: boolean;
  containsSensitiveOtp?: boolean;
}

export interface GalleryPhoto {
  id: string;
  filename: string;
  dateBucket: "yesterday" | "today" | "older";
  takenAt: string;
  resolution: string;
  subject: string;
}

export interface DeviceDocument {
  id: string;
  name: string;
  format: "DOCX" | "TXT" | "IMAGE";
  pages: number;
  previewText: string;
}

export interface TaskLogEntry {
  id: string;
  command: string;
  toolName: string;
  status: "VERIFIED" | "AWAITING_TAP" | "BLOCKED" | "CANCELLED" | "ERROR";
  evidence: string;
  timestamp: string;
}

export interface ReminderItem {
  id: string;
  title: string;
  whenText: string;
}

export interface PersonalMemoryState {
  preferredStyle: string;
  aliases: Record<string, string>;
  appLaunchCounts: Record<string, number>;
  conversationHistory: { role: "user" | "jarvis"; text: string; time: string }[];
  taskHistory: TaskLogEntry[];
  reminders: ReminderItem[];
}

export type SimulatedScreenType =
  | "home"
  | "whatsapp_chat"
  | "sms_compose"
  | "youtube_search"
  | "dialer_call"
  | "clock_alarm"
  | "notifications"
  | "instagram"
  | "gallery"
  | "pdf_viewer"
  | "settings_screen"
  | "camera"
  | "ocr_viewer";

export interface SimulatedDeviceState {
  activeScreen: SimulatedScreenType;
  activePackage: string;
  flashlightOn: boolean;
  batteryPercent: number;
  batteryCharging: boolean;
  volumePercent: number;
  whatsappState?: {
    contactName: string;
    phone: string;
    draftMessage: string;
    sentMessages: { sender: "them" | "me"; text: string; time: string }[];
    awaitingUserTap: boolean;
  };
  smsState?: {
    contactName: string;
    phone: string;
    draftBody: string;
    sent: boolean;
  };
  settingsState?: {
    title: string;
    detail: string;
  };
  ocrState?: {
    sourceName: string;
    extractedText: string;
  };
  youtubeState?: {
    query: string;
    results: { title: string; channel: string; duration: string }[];
  };
  callState?: {
    contactName: string;
    phone: string;
    statusText: string;
  };
  alarmState?: {
    timeLabel: string;
    title: string;
    enabled: boolean;
  };
  instagramState?: {
    statusText: string;
  };
  galleryState?: {
    filterLabel: string;
    photos: GalleryPhoto[];
  };
  pdfState?: {
    fileName: string;
    sourceTitle: string;
    pages: number;
    previewLines: string[];
  };
}

export interface PendingConfirmation {
  id: string;
  command: string;
  riskType:
    | "financial"
    | "delete_file"
    | "publish_post"
    | "share_private"
    | "install_uninstall"
    | "security_settings"
    | "ambiguous_recipient"
    | "outgoing_call";
  reason: string;
  summary: string;
  candidates?: IndexedContact[];
  plannedCalls: { id: string; name: string; args: Record<string, unknown> }[];
}
