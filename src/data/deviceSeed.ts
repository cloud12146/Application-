import {
  DeviceDocument,
  GalleryPhoto,
  InstalledApp,
  PersonalMemoryState,
  PhoneNotification,
  RawContactRow,
} from "../types/jarvis";

export const INITIAL_RAW_CONTACTS: RawContactRow[] = [
  { id: "c1", displayName: "Sonam Verma", rawNumber: "9876543210", label: "Mobile", hasWhatsApp: true },
  { id: "c2", displayName: "Sonam Verma", rawNumber: "+91 98765 43210", label: "Mobile", hasWhatsApp: true },
  { id: "c3", displayName: "Rahul Sharma", rawNumber: "9811223344", label: "Mobile", hasWhatsApp: true },
  { id: "c4", displayName: "Rahul Sharma", rawNumber: "011-26543210", label: "Work", hasWhatsApp: false },
  { id: "c5", displayName: "Rahul Office", rawNumber: "9910099100", label: "Work", hasWhatsApp: true },
  { id: "c6", displayName: "Sunita Sharma (Maa)", rawNumber: "+91 98201 11223", label: "Mobile", hasWhatsApp: true },
  { id: "c7", displayName: "Rajesh Sharma (Papa)", rawNumber: "+91 98201 44556", label: "Mobile", hasWhatsApp: true },
  { id: "c8", displayName: "Amit Patel", rawNumber: "9765432109", label: "Mobile", hasWhatsApp: true },
];

export const INITIAL_INSTALLED_APPS: InstalledApp[] = [
  {
    appName: "WhatsApp",
    packageName: "com.whatsapp",
    launchActivity: "com.whatsapp.Main",
    integrationTier: "OFFICIAL_INTENT_AND_ACCESSIBILITY",
    capabilities: ["Voice Message Prep", "Prefilled wa.me Intent", "Notification RemoteInput Direct-Reply"],
    restrictionNote: "Requires tap confirmation or RemoteInput reply.",
  },
  {
    appName: "Messages (SMS)",
    packageName: "com.google.android.apps.messaging",
    launchActivity: "com.google.android.apps.messaging.ui.ConversationListActivity",
    integrationTier: "OFFICIAL_INTENT_ONLY",
    capabilities: ["ACTION_SENDTO smsto: SMS Prep"],
  },
  {
    appName: "YouTube",
    packageName: "com.google.android.youtube",
    launchActivity: "com.google.android.youtube.HomeActivity",
    integrationTier: "OFFICIAL_INTENT_AND_ACCESSIBILITY",
    capabilities: ["Voice Launch", "Deep-Link Search"],
  },
  {
    appName: "Phone Dialer",
    packageName: "com.google.android.dialer",
    launchActivity: "com.google.android.dialer.extensions.GoogleDialtactsActivity",
    integrationTier: "OFFICIAL_INTENT_ONLY",
    capabilities: ["Voice Call (ACTION_CALL / ACTION_DIAL)"],
  },
  {
    appName: "OnePlus Clock",
    packageName: "com.oneplus.deskclock",
    launchActivity: "com.oneplus.deskclock.DeskClock",
    integrationTier: "OFFICIAL_INTENT_ONLY",
    capabilities: ["Voice Alarm (AlarmClock.ACTION_SET_ALARM)"],
  },
  {
    appName: "Instagram",
    packageName: "com.instagram.android",
    launchActivity: "com.instagram.mainactivity.InstagramMainActivity",
    integrationTier: "OFFICIAL_INTENT_ONLY",
    capabilities: ["Voice Launch"],
    restrictionNote: "Publishing posts requires explicit owner confirmation.",
  },
  {
    appName: "OnePlus Camera",
    packageName: "com.oneplus.camera",
    launchActivity: "com.oneplus.camera.OPCameraActivity",
    integrationTier: "OFFICIAL_INTENT_ONLY",
    capabilities: ["Voice Camera Launch", "Torch / Flashlight Control"],
  },
  {
    appName: "OnePlus Photos",
    packageName: "com.oneplus.gallery",
    launchActivity: "com.oneplus.gallery.GalleryActivity",
    integrationTier: "OFFICIAL_INTENT_ONLY",
    capabilities: ["MediaStore Date Search", "OCR Image Picker"],
  },
  {
    appName: "Google Pay (GPay)",
    packageName: "com.google.android.apps.nbu.paisa.user",
    launchActivity: "com.google.nbu.paisa.user.launcher.MainActivity",
    integrationTier: "RESTRICTED_SECURITY_BLOCKED",
    capabilities: ["Protected Financial Sandbox"],
    restrictionNote: "Automated UPI payments and PIN entry blocked by JARVIS Safety Policy.",
  },
];

export const INITIAL_NOTIFICATIONS: PhoneNotification[] = [
  {
    id: "n1",
    packageName: "com.whatsapp",
    appName: "WhatsApp",
    sender: "Sunita Sharma (Maa)",
    preview: "Beta dinner ke liye kitne baje ghar aaoge?",
    timestamp: "10:28 AM",
    canDirectReply: true,
  },
  {
    id: "n2",
    packageName: "com.whatsapp",
    appName: "WhatsApp",
    sender: "Rahul Sharma",
    preview: "Office gate par pahunch ke call karna.",
    timestamp: "10:15 AM",
    canDirectReply: true,
  },
  {
    id: "n3",
    packageName: "com.google.android.apps.messaging",
    appName: "Messages",
    sender: "HDFC-BANK",
    preview: "Your OTP for txn is [REDACTED_CREDENTIAL].",
    timestamp: "09:52 AM",
    canDirectReply: false,
    containsSensitiveOtp: true,
  },
];

export const INITIAL_GALLERY_PHOTOS: GalleryPhoto[] = [
  {
    id: "p1",
    filename: "IMG_20261213_184210.jpg",
    dateBucket: "yesterday",
    takenAt: "Yesterday, 6:42 PM",
    resolution: "4096 × 3072",
    subject: "India Gate Evening Walk",
  },
  {
    id: "p2",
    filename: "IMG_20261213_201504.jpg",
    dateBucket: "yesterday",
    takenAt: "Yesterday, 8:15 PM",
    resolution: "4096 × 3072",
    subject: "Family Dinner Table",
  },
];

export const INITIAL_DOCUMENTS: DeviceDocument[] = [
  {
    id: "doc1",
    name: "Rental_Agreement_Notes.docx",
    format: "DOCX",
    pages: 2,
    previewText: "OnePlus Nord 3 Lite Local Document\nMonthly Maintenance Summary & Receipts",
  },
];

export const INITIAL_MEMORY_STATE: PersonalMemoryState = {
  preferredStyle: "Hinglish",
  aliases: {
    mummy: "Sunita Sharma (Maa)",
    maa: "Sunita Sharma (Maa)",
    papa: "Rajesh Sharma (Papa)",
  },
  appLaunchCounts: {
    "com.whatsapp": 14,
    "com.google.android.youtube": 9,
  },
  conversationHistory: [],
  taskHistory: [],
  reminders: [
    { id: "r1", title: "Call Maa after reaching office", whenText: "Today, 11:30 AM" },
  ],
};
