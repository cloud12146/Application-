import React, { useState } from "react";
import { CheckCircle2, ChevronRight, ShieldCheck, X } from "lucide-react";
import { PhonePermissionItem } from "../types/jarvis";

interface PhoneSetupWizardProps {
  open: boolean;
  permissions: PhonePermissionItem[];
  onRequestBrowserPermission: (id: string) => Promise<void>;
  onRefreshPermissions: () => void;
  onClose: () => void;
}

export const PhoneSetupWizard: React.FC<PhoneSetupWizardProps> = ({
  open,
  permissions,
  onRequestBrowserPermission,
  onRefreshPermissions,
  onClose,
}) => {
  const [stepIndex, setStepIndex] = useState(0);
  const [checking, setChecking] = useState(false);

  if (!open) return null;

  const totalSteps = permissions.length + 1;
  const isFinalStep = stepIndex >= permissions.length;
  const currentPerm = !isFinalStep ? permissions[stepIndex] : null;

  const handleActionAndAdvance = async () => {
    if (!currentPerm) {
      onClose();
      return;
    }
    if (currentPerm.canRequestInBrowser) {
      setChecking(true);
      try {
        await onRequestBrowserPermission(currentPerm.id);
        onRefreshPermissions();
      } finally {
        setChecking(false);
      }
    }
    setStepIndex((i) => Math.min(totalSteps - 1, i + 1));
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="max-w-lg w-full rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-blue-600 dark:text-cyan-400">
              Permission Guide · Step {stepIndex + 1} of {totalSteps}
            </p>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-1">
              {isFinalStep ? "Phone Connection Summary" : currentPerm?.label}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Setup Guide"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
          <div
            className="h-full bg-blue-600 transition-all duration-300"
            style={{ width: `${Math.round(((stepIndex + 1) / totalSteps) * 100)}%` }}
          />
        </div>

        {!isFinalStep && currentPerm ? (
          <div className="space-y-4 text-xs">
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  Current Status
                </span>
                <span
                  className={
                    currentPerm.status === "Granted" ||
                    currentPerm.status === "Enabled" ||
                    currentPerm.status === "Available"
                      ? "text-emerald-600 dark:text-emerald-400 font-semibold"
                      : "text-amber-600 dark:text-amber-400 font-semibold"
                  }
                >
                  {currentPerm.status}
                </span>
              </div>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                Why needed: {currentPerm.requiredFor}
              </p>
              <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
                {currentPerm.detail}
              </p>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                disabled={stepIndex === 0}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 disabled:opacity-40"
              >
                Back
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStepIndex((i) => Math.min(totalSteps - 1, i + 1))}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                >
                  Skip for now
                </button>
                <button
                  type="button"
                  onClick={handleActionAndAdvance}
                  disabled={checking}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium inline-flex items-center gap-1.5"
                >
                  {checking
                    ? "Checking..."
                    : currentPerm.canRequestInBrowser
                      ? "Allow & Continue"
                      : "Acknowledge & Continue"}
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4 text-xs">
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
              <p className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
                Permission Scan Summary
              </p>
              <div className="grid grid-cols-2 gap-2">
                {permissions.slice(0, 6).map((p) => (
                  <div key={p.id} className="flex items-center gap-1.5 text-[11px]">
                    <CheckCircle2
                      className={`w-3.5 h-3.5 shrink-0 ${
                        p.status === "Granted" || p.status === "Enabled" || p.status === "Available"
                          ? "text-emerald-500"
                          : "text-slate-400"
                      }`}
                    />
                    <span className="truncate text-slate-700 dark:text-slate-300">
                      {p.label}: {p.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
