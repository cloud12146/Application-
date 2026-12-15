import React from "react";
import {
  BatteryCharging,
  Bell,
  Camera,
  Clock,
  FileText,
  Flashlight,
  Image as ImageIcon,
  MessageSquare,
  Phone,
  Play,
  ScanText,
  Send,
  Settings,
  Smartphone,
  Volume2,
} from "lucide-react";
import { InstalledApp, PhoneNotification, SimulatedDeviceState } from "../types/jarvis";

interface DeviceSimulatorProps {
  device: SimulatedDeviceState;
  notifications: PhoneNotification[];
  installedApps: InstalledApp[];
  onConfirmWhatsAppSend: () => void;
  onConfirmSmsSend: () => void;
  onOpenAppFromHome: (packageName: string) => void;
  onGoHome: () => void;
}

export const DeviceSimulator: React.FC<DeviceSimulatorProps> = ({
  device,
  notifications,
  installedApps,
  onConfirmWhatsAppSend,
  onConfirmSmsSend,
  onOpenAppFromHome,
  onGoHome,
}) => {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-xs">
        <div>
          <p className="font-semibold text-slate-900 dark:text-slate-100">
            OnePlus Nord 3 Lite (CPH2467)
          </p>
          <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            Android 15 · Torch {device.flashlightOn ? "ON" : "OFF"} · Vol {device.volumePercent}% · Bat {device.batteryPercent}%
          </p>
        </div>
        <button
          type="button"
          onClick={onGoHome}
          className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200"
        >
          Home
        </button>
      </div>

      <div className="mx-auto w-full max-w-[320px] rounded-[28px] border-2 border-slate-300 dark:border-slate-700 bg-slate-950 p-3 text-slate-100">
        <div className="flex items-center justify-between px-2 pb-2 text-[11px] font-mono tabular-nums text-slate-400 border-b border-slate-800">
          <span>11:06</span>
          <span className="flex items-center gap-1.5">
            {device.flashlightOn && <Flashlight className="w-3 h-3 text-amber-400" />}
            <Volume2 className="w-3 h-3 text-cyan-400" />
            <span>{device.volumePercent}%</span>
          </span>
          <span className="flex items-center gap-1">
            <BatteryCharging className="w-3 h-3 text-emerald-400" />
            {device.batteryPercent}%
          </span>
        </div>

        <div className="h-[380px] overflow-y-auto py-3 px-1">
          {device.activeScreen === "whatsapp_chat" && device.whatsappState ? (
            <div className="flex flex-col h-full justify-between">
              <div className="space-y-2">
                <div className="pb-2 border-b border-slate-800">
                  <p className="text-sm font-semibold">{device.whatsappState.contactName}</p>
                  <p className="text-[11px] font-mono text-slate-400">{device.whatsappState.phone}</p>
                </div>
                {device.whatsappState.sentMessages.map((m, idx) => (
                  <div
                    key={idx}
                    className={`p-2 rounded-xl text-xs max-w-[85%] ${
                      m.sender === "me" ? "ml-auto bg-emerald-900/60" : "bg-slate-800"
                    }`}
                  >
                    <p>{m.text}</p>
                    <p className="text-[10px] text-slate-400 mt-1 text-right font-mono">{m.time}</p>
                  </div>
                ))}
              </div>

              {device.whatsappState.draftMessage && (
                <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-700 space-y-2">
                  <p className="text-[11px] text-amber-300">
                    Voice-prepared WhatsApp message (Tap Confirm to send):
                  </p>
                  <p className="text-xs text-slate-100">{device.whatsappState.draftMessage}</p>
                  <button
                    type="button"
                    onClick={onConfirmWhatsAppSend}
                    className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white flex items-center justify-center gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Confirm &amp; Send
                  </button>
                </div>
              )}
            </div>
          ) : device.activeScreen === "sms_compose" && device.smsState ? (
            <div className="flex flex-col h-full justify-between">
              <div className="space-y-2">
                <div className="pb-2 border-b border-slate-800 flex items-center gap-2 text-blue-400">
                  <MessageSquare className="w-4 h-4" />
                  <div>
                    <p className="text-sm font-semibold text-slate-100">{device.smsState.contactName}</p>
                    <p className="text-[11px] font-mono text-slate-400">{device.smsState.phone}</p>
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 text-xs">
                  <p className="text-slate-400 mb-1">
                    {device.smsState.sent ? "SMS Sent:" : "Prefilled via ACTION_SENDTO smsto:"}
                  </p>
                  <p className="text-slate-100">{device.smsState.draftBody}</p>
                </div>
              </div>
              {!device.smsState.sent && (
                <button
                  type="button"
                  onClick={onConfirmSmsSend}
                  className="w-full py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white flex items-center justify-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  Send SMS
                </button>
              )}
            </div>
          ) : device.activeScreen === "settings_screen" && device.settingsState ? (
            <div className="p-4 space-y-3">
              <div className="flex items-center gap-2 text-blue-400">
                <Settings className="w-5 h-5" />
                <span className="text-sm font-semibold">{device.settingsState.title}</span>
              </div>
              <div className="p-3 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-300">
                {device.settingsState.detail}
              </div>
            </div>
          ) : device.activeScreen === "ocr_viewer" && device.ocrState ? (
            <div className="space-y-2">
              <p className="text-xs text-cyan-400 font-medium flex items-center gap-1.5">
                <ScanText className="w-3.5 h-3.5" />
                OCR: {device.ocrState.sourceName}
              </p>
              <div className="p-3 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-200 whitespace-pre-wrap">
                {device.ocrState.extractedText}
              </div>
            </div>
          ) : device.activeScreen === "camera" ? (
            <div className="h-full flex flex-col items-center justify-center text-center space-y-3">
              <Camera className="w-10 h-10 text-cyan-400" />
              <p className="text-sm font-semibold">OnePlus Camera Active</p>
              <p className="text-xs text-slate-400">Photo Mode · Ready</p>
            </div>
          ) : device.activeScreen === "dialer_call" && device.callState ? (
            <div className="h-full flex flex-col items-center justify-center text-center space-y-3">
              <Phone className="w-8 h-8 text-blue-400" />
              <p className="text-sm font-semibold">{device.callState.contactName}</p>
              <p className="text-xs font-mono text-slate-400">{device.callState.phone}</p>
              <p className="text-xs text-emerald-400">{device.callState.statusText}</p>
            </div>
          ) : device.activeScreen === "clock_alarm" && device.alarmState ? (
            <div className="h-full flex flex-col justify-center">
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-1.5">
                <span className="text-xs text-blue-400 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" />
                  Alarm Set
                </span>
                <p className="text-2xl font-semibold font-mono tabular-nums">
                  {device.alarmState.timeLabel}
                </p>
                <p className="text-xs text-slate-400">{device.alarmState.title}</p>
              </div>
            </div>
          ) : device.activeScreen === "youtube_search" && device.youtubeState ? (
            <div className="space-y-2">
              <p className="text-xs text-red-400 font-medium">YouTube: {device.youtubeState.query}</p>
              {device.youtubeState.results.map((v, i) => (
                <div key={i} className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 flex items-center gap-2 text-xs">
                  <Play className="w-4 h-4 text-red-400 shrink-0" />
                  <span className="truncate">{v.title}</span>
                </div>
              ))}
            </div>
          ) : device.activeScreen === "notifications" ? (
            <div className="space-y-2">
              <p className="text-xs font-medium text-blue-400 flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5" />
                Notifications
              </p>
              {notifications.map((n) => (
                <div key={n.id} className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 text-xs space-y-1">
                  <p className="font-medium">{n.appName} · {n.sender}</p>
                  <p className="text-slate-300">{n.preview}</p>
                </div>
              ))}
            </div>
          ) : device.activeScreen === "gallery" && device.galleryState ? (
            <div className="space-y-2">
              <p className="text-xs text-blue-400 flex items-center gap-1.5">
                <ImageIcon className="w-3.5 h-3.5" />
                {device.galleryState.filterLabel}
              </p>
              {device.galleryState.photos.map((p) => (
                <div key={p.id} className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 text-xs">
                  <p className="font-medium">{p.subject}</p>
                  <p className="font-mono text-[11px] text-slate-400">{p.filename}</p>
                </div>
              ))}
            </div>
          ) : device.activeScreen === "pdf_viewer" && device.pdfState ? (
            <div className="space-y-2">
              <p className="text-xs text-blue-400 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5" />
                {device.pdfState.fileName}
              </p>
              <div className="p-3 rounded-lg bg-slate-100 text-slate-900 text-xs space-y-1">
                <p className="font-semibold">{device.pdfState.sourceTitle}</p>
                {device.pdfState.previewLines.map((l, idx) => (
                  <p key={idx}>{l}</p>
                ))}
              </div>
            </div>
          ) : device.activeScreen === "instagram" ? (
            <div className="h-full flex flex-col items-center justify-center space-y-2">
              <Smartphone className="w-8 h-8 text-pink-400" />
              <p className="text-sm font-semibold">Instagram Opened</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {installedApps.slice(0, 6).map((app) => (
                <button
                  key={app.packageName}
                  type="button"
                  onClick={() => onOpenAppFromHome(app.packageName)}
                  className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 text-left text-xs hover:border-slate-600"
                >
                  <p className="font-medium truncate">{app.appName}</p>
                  <p className="font-mono text-[10px] text-slate-500 truncate">{app.packageName}</p>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
