/**
 * Natural Indian Female Neural Voice Engine (Zero Overlap, Sentence-Buffered, Real RMS Metering)
 * - Primary: Google Gemini Neural TTS (/api/jarvis/tts -> gemini-3.8-flash-tts, fallback flash-lite-tts)
 * - Offline Fallback: Web SpeechSynthesis hi-IN / en-IN female voice
 * - Consistent voice identity across sentences, pre-fetching of next sentence,
 *   WAV Blob decoding, Web Audio AnalyserNode amplitude callbacks, and instant cancellation on "Jarvis ruko"
 */

export type VoiceOptionId = "auto" | "Zephyr" | "Kore" | "offline";

export const VOICE_OPTIONS: { id: VoiceOptionId; label: string }[] = [
  { id: "auto", label: "Auto · Best Tested for Hindi & Hinglish (Neural)" },
  { id: "Zephyr", label: "Zephyr · Warm Natural Indian Female (Neural)" },
  { id: "Kore", label: "Kore · Clear Professional Female (Neural)" },
  { id: "offline", label: "Device Offline Female (hi-IN / en-IN)" },
];

export interface VoiceProbeItem {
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
}

export interface VoiceProbeReport {
  recommendedAutoVoice: "Zephyr" | "Kore";
  probePhrase: string;
  results: VoiceProbeItem[];
}

let speechEpoch = 0;
let activeAudio: HTMLAudioElement | null = null;
let activeObjectUrl: string | null = null;
let activeAbort: AbortController | null = null;
let activeTtsRaf = 0;
let sharedTtsAudioCtx: AudioContext | null = null;
let activeMediaSource: MediaElementAudioSourceNode | null = null;
let neuralTtsCooldownUntil = 0;
let fallbackEndWatchdog: number | null = null;

function stopTtsMeterLoop(): void {
  if (activeTtsRaf) {
    cancelAnimationFrame(activeTtsRaf);
    activeTtsRaf = 0;
  }
  if (activeMediaSource) {
    try {
      activeMediaSource.disconnect();
    } catch {
      // ignore disconnect errors
    }
    activeMediaSource = null;
  }
}

function splitIntoSpeechSentences(raw: string): string[] {
  const cleaned = raw.replace(/\s+/g, " ").trim();
  if (!cleaned) return [];
  const parts = cleaned
    .split(/(?<=[।.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (parts.length <= 1) return [cleaned];

  const merged: string[] = [];
  for (const part of parts) {
    if (merged.length > 0 && part.length < 14) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${part}`;
    } else {
      merged.push(part);
    }
  }
  return merged;
}

function base64WavToObjectUrl(base64: string, mimeType: string): string {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType || "audio/wav" });
  return URL.createObjectURL(blob);
}

function scoreFemaleIndianVoice(voice: SpeechSynthesisVoice, preferHindi: boolean): number {
  const name = voice.name.toLowerCase();
  const lang = voice.lang.toLowerCase();
  let score = 0;

  if (preferHindi && lang.startsWith("hi")) score += 85;
  if (!preferHindi && lang === "en-in") score += 85;
  if (lang.endsWith("-in")) score += 30;

  const femaleHints = [
    "female", "swara", "lekha", "heera", "neerja", "aditi",
    "raveena", "kanya", "google हिन्दी", "veena", "samantha", "aria", "jenny",
  ];
  if (femaleHints.some((hint) => name.includes(hint))) score += 60;

  const maleHints = ["male", "prabhat", "madhur", "rishi", "daniel", "alex", "david"];
  if (maleHints.some((hint) => name.includes(hint))) score -= 70;

  return score;
}

export function pickBestOfflineFemaleVoice(preferHindi: boolean): SpeechSynthesisVoice | null {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (voices.length === 0) return null;
  return [...voices].sort(
    (a, b) => scoreFemaleIndianVoice(b, preferHindi) - scoreFemaleIndianVoice(a, preferHindi)
  )[0];
}

export function getAvailableOfflineIndianVoices(): { name: string; lang: string }[] {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return [];
  return window.speechSynthesis
    .getVoices()
    .filter((v) => v.lang.toLowerCase().startsWith("hi") || v.lang.toLowerCase().includes("-in"))
    .map((v) => ({ name: v.name, lang: v.lang }));
}

function speakOfflineFallback(
  text: string,
  rate: number,
  pitch: number,
  epoch: number,
  onStart: () => void,
  onEnd: () => void
): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window) || epoch !== speechEpoch) {
    onEnd();
    return;
  }
  if (fallbackEndWatchdog !== null) {
    window.clearTimeout(fallbackEndWatchdog);
    fallbackEndWatchdog = null;
  }

  let settled = false;
  const finishOnce = () => {
    if (settled) return;
    settled = true;
    if (fallbackEndWatchdog !== null) {
      window.clearTimeout(fallbackEndWatchdog);
      fallbackEndWatchdog = null;
    }
    if (epoch === speechEpoch) onEnd();
  };

  window.speechSynthesis.cancel();
  const hasDevanagari = /[\u0900-\u097F]/.test(text);
  const voice = pickBestOfflineFemaleVoice(hasDevanagari);
  const utterance = new SpeechSynthesisUtterance(text);
  if (voice) {
    utterance.voice = voice;
    utterance.lang = voice.lang;
  } else {
    utterance.lang = hasDevanagari ? "hi-IN" : "en-IN";
  }
  utterance.rate = Math.min(1.35, Math.max(0.8, rate));
  utterance.pitch = Math.min(1.18, Math.max(0.9, pitch));
  utterance.onstart = () => {
    if (epoch === speechEpoch) onStart();
  };
  utterance.onend = finishOnce;
  utterance.onerror = finishOnce;

  // Android Chromium drops speak() if called synchronously right after cancel() or stalls onend
  window.setTimeout(() => {
    if (epoch !== speechEpoch || settled) return;
    try {
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
      window.speechSynthesis.speak(utterance);
      onStart();
    } catch {
      finishOnce();
      return;
    }
    const maxDurationMs = Math.min(16000, Math.max(4200, text.length * 115));
    fallbackEndWatchdog = window.setTimeout(finishOnce, maxDurationMs);
  }, 55);
}

async function fetchNeuralSentenceAudio(
  sentence: string,
  voiceOption: Exclude<VoiceOptionId, "offline">,
  signal: AbortSignal
): Promise<{ objectUrl: string; resolvedVoice: string; serverLatencyMs?: number } | null> {
  if (Date.now() < neuralTtsCooldownUntil) {
    return null;
  }
  const timeoutController = new AbortController();
  const timer = window.setTimeout(() => timeoutController.abort(), 2200);
  const onParentAbort = () => timeoutController.abort();
  signal.addEventListener("abort", onParentAbort, { once: true });

  try {
    const resp = await fetch("/api/jarvis/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: timeoutController.signal,
      body: JSON.stringify({
        text: sentence,
        voiceName: voiceOption,
      }),
    });
    if (resp.status === 429 || resp.status === 503) {
      neuralTtsCooldownUntil = Date.now() + 10 * 60 * 1000;
      return null;
    }
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      audioBase64?: string;
      mimeType?: string;
      voiceName?: string;
      latencyMs?: number;
    };
    if (!data.audioBase64 || signal.aborted) return null;
    const objectUrl = base64WavToObjectUrl(data.audioBase64, data.mimeType ?? "audio/wav");
    return {
      objectUrl,
      resolvedVoice: data.voiceName ?? voiceOption,
      serverLatencyMs: data.latencyMs,
    };
  } catch {
    if (!signal.aborted) {
      neuralTtsCooldownUntil = Date.now() + 2 * 60 * 1000;
    }
    return null;
  } finally {
    window.clearTimeout(timer);
    signal.removeEventListener("abort", onParentAbort);
  }
}

function attachRealTtsAnalyser(
  audio: HTMLAudioElement,
  epoch: number,
  onAmplitude?: (rms: number) => void
): void {
  if (!onAmplitude || typeof window === "undefined") return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedTtsAudioCtx || sharedTtsAudioCtx.state === "closed") {
      sharedTtsAudioCtx = new AudioCtx();
    }
    if (sharedTtsAudioCtx.state === "suspended") {
      sharedTtsAudioCtx.resume().catch(() => {});
    }
    const source = sharedTtsAudioCtx.createMediaElementSource(audio);
    const analyser = sharedTtsAudioCtx.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);
    analyser.connect(sharedTtsAudioCtx.destination);
    activeMediaSource = source;

    const samples = new Uint8Array(analyser.fftSize);
    const tick = () => {
      if (epoch !== speechEpoch || activeAudio !== audio) {
        onAmplitude(0);
        return;
      }
      analyser.getByteTimeDomainData(samples);
      let sumSq = 0;
      for (let i = 0; i < samples.length; i++) {
        const centered = (samples[i] - 128) / 128;
        sumSq += centered * centered;
      }
      const rms = Math.sqrt(sumSq / samples.length);
      onAmplitude(Math.min(1, rms * 3.4));
      activeTtsRaf = requestAnimationFrame(tick);
    };
    activeTtsRaf = requestAnimationFrame(tick);
  } catch {
    onAmplitude(0);
  }
}

function playSingleObjectUrl(
  objectUrl: string,
  rate: number,
  epoch: number,
  onFirstPlay: () => void,
  onAmplitude?: (rms: number) => void
): Promise<boolean> {
  return new Promise((resolve) => {
    if (epoch !== speechEpoch) {
      URL.revokeObjectURL(objectUrl);
      resolve(false);
      return;
    }
    const audio = new Audio(objectUrl);
    audio.playbackRate = Math.min(1.35, Math.max(0.8, rate));
    activeAudio = audio;
    activeObjectUrl = objectUrl;

    attachRealTtsAnalyser(audio, epoch, onAmplitude);

    const cleanup = (ok: boolean) => {
      stopTtsMeterLoop();
      onAmplitude?.(0);
      if (activeAudio === audio) activeAudio = null;
      if (activeObjectUrl === objectUrl) {
        URL.revokeObjectURL(objectUrl);
        activeObjectUrl = null;
      }
      resolve(ok);
    };

    audio.onplay = onFirstPlay;
    audio.onended = () => cleanup(true);
    audio.onerror = () => cleanup(false);
    audio.play().catch(() => cleanup(false));
  });
}

export async function speakWithNeuralFemaleVoice(
  text: string,
  options: {
    voiceOption: VoiceOptionId;
    rate: number;
    pitch: number;
    onAmplitude?: (rms: number) => void;
    onFirstAudio?: (elapsedMs: number) => void;
  },
  onStart: () => void,
  onEnd: () => void
): Promise<void> {
  if (!text.trim()) {
    onEnd();
    return;
  }

  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  stopFemaleVoiceImmediately();
  const epoch = ++speechEpoch;

  if (options.voiceOption === "offline") {
    speakOfflineFallback(text, options.rate, options.pitch, epoch, () => {
      options.onFirstAudio?.(Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0));
      onStart();
    }, onEnd);
    return;
  }

  const sentences = splitIntoSpeechSentences(text);
  if (sentences.length === 0) {
    onEnd();
    return;
  }

  const controller = new AbortController();
  activeAbort = controller;
  let startedNotified = false;
  let lockedVoice: Exclude<VoiceOptionId, "offline"> = options.voiceOption;

  try {
    type NeuralClip = { objectUrl: string; resolvedVoice: string; serverLatencyMs?: number };
    let nextFetch: Promise<NeuralClip | null> | null =
      fetchNeuralSentenceAudio(sentences[0], lockedVoice, controller.signal);

    for (let i = 0; i < sentences.length; i++) {
      if (epoch !== speechEpoch || controller.signal.aborted) break;

      const currentClip: NeuralClip | null = nextFetch ? await nextFetch : null;
      if (epoch !== speechEpoch || controller.signal.aborted) {
        if (currentClip) URL.revokeObjectURL(currentClip.objectUrl);
        break;
      }

      if (!currentClip) {
        const remaining = sentences.slice(i).join(" ");
        speakOfflineFallback(
          remaining,
          options.rate,
          options.pitch,
          epoch,
          () => {
            if (!startedNotified) {
              startedNotified = true;
              options.onFirstAudio?.(Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0));
              onStart();
            }
          },
          onEnd
        );
        return;
      }

      if (currentClip.resolvedVoice === "Zephyr" || currentClip.resolvedVoice === "Kore") {
        lockedVoice = currentClip.resolvedVoice;
      }

      nextFetch =
        i + 1 < sentences.length
          ? fetchNeuralSentenceAudio(sentences[i + 1], lockedVoice, controller.signal)
          : null;

      const played = await playSingleObjectUrl(
        currentClip.objectUrl,
        options.rate,
        epoch,
        () => {
          if (!startedNotified && epoch === speechEpoch) {
            startedNotified = true;
            options.onFirstAudio?.(Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0));
            onStart();
          }
        },
        options.onAmplitude
      );

      if (!played && epoch === speechEpoch && !controller.signal.aborted) {
        const remaining = sentences.slice(i).join(" ");
        speakOfflineFallback(
          remaining,
          options.rate,
          options.pitch,
          epoch,
          () => {
            if (!startedNotified) {
              startedNotified = true;
              onStart();
            }
          },
          onEnd
        );
        return;
      }
    }
  } catch {
    if (epoch === speechEpoch && !controller.signal.aborted) {
      speakOfflineFallback(text, options.rate, options.pitch, epoch, onStart, onEnd);
      return;
    }
  }

  if (epoch === speechEpoch) {
    options.onAmplitude?.(0);
    onEnd();
  }
}

export async function runVoiceQualityProbe(): Promise<VoiceProbeReport> {
  const resp = await fetch("/api/jarvis/tts/probe", { method: "POST" });
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error(data.error || "Voice quality probe failed.");
  }
  return data as VoiceProbeReport;
}

export function stopFemaleVoiceImmediately(): void {
  speechEpoch++;
  stopTtsMeterLoop();
  if (fallbackEndWatchdog !== null && typeof window !== "undefined") {
    window.clearTimeout(fallbackEndWatchdog);
    fallbackEndWatchdog = null;
  }
  if (activeAbort) {
    activeAbort.abort();
    activeAbort = null;
  }
  if (activeAudio) {
    activeAudio.pause();
    activeAudio.currentTime = 0;
    activeAudio = null;
  }
  if (activeObjectUrl) {
    URL.revokeObjectURL(activeObjectUrl);
    activeObjectUrl = null;
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}
