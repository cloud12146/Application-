import React from "react";
import { CheckCircle2, RefreshCw, ShieldCheck, Wrench, XCircle } from "lucide-react";
import { PhonePermissionItem } from "../types/jarvis";

interface PermissionDashboardProps {
  permissions: PhonePermissionItem[];
  offlineIndianVoices: { name: string; lang: string }[];
  speechRecognitionAvailable: boolean;
  onRefreshPermissions: () => void;
  onRequestBrowserPermission: (id: string) => void;
  onApplyAllPermissions: () => void;
  onRunSetupAgain: () => void;
}

export const PermissionDashboard: React.FC<PermissionDashboardProps> = ({
  permissions,
  offlineIndianVoices,
  speechRecognitionAvailable,
  onRefreshPermissions,
  onRequestBrowserPermission,
  onApplyAllPermissions,
  onRunSetupAgain,
}) => {
  const connectedCount = permissions.filter(
    (p) => p.status === "Granted" || p.status === "Enabled" || p.status === "Available"
  ).length;

  return (
    <div className="space-y-4 text-xs">
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-cyan-500" />
            Full Phone Permission &amp; Capability Dashboard
          </p>
          <p className="text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {connectedCount} of {permissions.length} checks active in current browser runtime · Full OS permissions guided in Android 15 APK
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onApplyAllPermissions}
            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium whitespace-nowrap"
          >
            Apply All Permissions
          </button>
          <button
            type="button"
            onClick={onRefreshPermissions}
            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Recheck
          </button>
          <button
            type="button"
            onClick={onRunSetupAgain}
            className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Wrench className="w-3.5 h-3.5" />
            Setup Guide
          </button>
        </div>
      </div>

      <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
        {permissions.map((item) => {
          const ok =
            item.status === "Granted" ||
            item.status === "Enabled" ||
            item.status === "Available";
          return (
            <div key={item.id} className="p-3.5 flex items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  {ok ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                  )}
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {item.label}
                  </span>
                </div>
                <p className="text-slate-500 dark:text-slate-400 pl-5">
                  {item.requiredFor} · {item.detail}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={`font-medium whitespace-nowrap ${
                    ok
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-amber-600 dark:text-amber-400"
                  }`}
                >
                  {item.status}
                </span>
                {item.canRequestInBrowser && (!ok || item.id === "media_files") && (
                  <button
                    type="button"
                    onClick={() => onRequestBrowserPermission(item.id)}
                    className="px-2.5 py-1 rounded-lg border border-blue-500/40 text-blue-600 dark:text-cyan-400 hover:bg-blue-500/10 whitespace-nowrap"
                  >
                    {item.id === "media_files" ? (ok ? "Add Photos" : "Choose Photos") : "Grant"}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
        <p className="font-semibold text-slate-900 dark:text-slate-100">
          Voice &amp; Speech Engine Scan
        </p>
        <p className="text-slate-600 dark:text-slate-300">
          Speech Recognition API: {speechRecognitionAvailable ? "Available" : "Unavailable in this browser"}
        </p>
        <p className="text-slate-600 dark:text-slate-300">
          Local Indian Offline Voices (hi-IN / en-IN): {offlineIndianVoices.length} detected
          {offlineIndianVoices.length > 0
            ? ` (${offlineIndianVoices.slice(0, 3).map((v) => v.name).join(", ")})`
            : ""}
        </p>
      </div>
    </div>
  );
};
