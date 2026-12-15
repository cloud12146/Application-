import React, { useEffect, useState } from "react";
import { Download, FileCode2, FolderTree, Terminal } from "lucide-react";

interface SourceFileMeta {
  path: string;
  size: number;
}

export const AndroidSourceModule: React.FC = () => {
  const [files, setFiles] = useState<SourceFileMeta[]>([]);
  const [selectedPath, setSelectedPath] = useState<string>("");
  const [fileContent, setFileContent] = useState<string>("");
  const [loadingList, setLoadingList] = useState(true);
  const [loadingFile, setLoadingFile] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/android-project/files")
      .then((res) => res.json())
      .then((data) => {
        if (data.files && data.files.length > 0) {
          setFiles(data.files);
          const defaultFile =
            data.files.find((f: SourceFileMeta) => f.path.endsWith("JarvisVoiceOrbScreen.kt")) ??
            data.files[0];
          setSelectedPath(defaultFile.path);
        }
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load source tree"))
      .finally(() => setLoadingList(false));
  }, []);

  useEffect(() => {
    if (!selectedPath) return;
    setLoadingFile(true);
    fetch(`/api/android-project/file?path=${encodeURIComponent(selectedPath)}`)
      .then((res) => res.json())
      .then((data) => {
        setFileContent(data.content ?? "");
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load file"))
      .finally(() => setLoadingFile(false));
  }, [selectedPath]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Native Android 15 (Kotlin + Compose + Room + Google Gemini)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            OnePlus Nord CE 3 Lite 5G (CPH2467) · Android 15 (API 35) · ARM64 (`arm64-v8a`)
          </p>
        </div>
        <a
          href="/api/android-project/download"
          download="jarvis-ai-android15-cph2467.zip"
          className="px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
        >
          <Download className="w-3.5 h-3.5" />
          Download Android Project (.zip)
        </a>
      </div>

      <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
          <Terminal className="w-4 h-4 text-blue-500" />
          Debug &amp; Release APK Compilation (See RELEASE_BUILD.md inside ZIP)
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          This web studio container runs Node.js without JDK/Android SDK, so compile the ARM64 APK locally in Android Studio or via the included GitHub Actions CI workflow (`.github/workflows/build-apk.yml`).
        </p>
        <div className="p-2.5 rounded-lg bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto">
          unzip jarvis-ai-android15-cph2467.zip &amp;&amp; cd JarvisAI &amp;&amp; ./gradlew testDebugUnitTest assembleDebug &amp;&amp; adb install -r app/build/outputs/apk/debug/app-debug.apk
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <div className="lg:col-span-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-2.5 space-y-1 max-h-[460px] overflow-y-auto">
          <div className="flex items-center justify-between pb-2 mb-1 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
            <span className="flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
              <FolderTree className="w-3.5 h-3.5 text-blue-500" />
              android-project/
            </span>
            <span className="font-mono tabular-nums">{files.length} files</span>
          </div>
          {loadingList ? (
            <p className="text-xs text-slate-400 p-2">Loading...</p>
          ) : (
            files.map((f) => (
              <button
                key={f.path}
                type="button"
                onClick={() => setSelectedPath(f.path)}
                className={`w-full text-left px-2.5 py-1.5 rounded-lg text-[11px] transition-colors flex items-center justify-between gap-2 ${
                  selectedPath === f.path
                    ? "bg-blue-600/15 border border-blue-500/40 text-blue-700 dark:text-blue-300"
                    : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900"
                }`}
              >
                <span className="font-mono truncate">{f.path}</span>
                <span className="font-mono text-[10px] text-slate-400 tabular-nums shrink-0">
                  {(f.size / 1024).toFixed(1)}KB
                </span>
              </button>
            ))
          )}
        </div>

        <div className="lg:col-span-7 rounded-xl bg-slate-950 border border-slate-800 overflow-hidden flex flex-col max-h-[460px]">
          <div className="px-3.5 py-2 border-b border-slate-800 text-xs font-mono text-slate-300 flex items-center gap-2 truncate">
            <FileCode2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            {selectedPath || "Select a file"}
          </div>
          <pre className="p-3.5 overflow-auto text-[11px] font-mono text-slate-200 leading-relaxed flex-1">
            {loadingFile ? "Loading file..." : fileContent}
          </pre>
        </div>
      </div>
    </div>
  );
};
