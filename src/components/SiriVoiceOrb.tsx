import React, { useEffect, useRef } from "react";
import { OrbState } from "../types/jarvis";

interface SiriVoiceOrbProps {
  orbState: OrbState;
  audioLevel: number;
  darkMode: boolean;
}

interface Particle {
  angle: number;
  orbit: number;
  speed: number;
  radius: number;
  hueIndex: number;
}

const PARTICLES: Particle[] = Array.from({ length: 18 }, (_, i) => ({
  angle: (i / 18) * Math.PI * 2,
  orbit: 1.06 + (i % 4) * 0.11,
  speed: (i % 2 === 0 ? 1 : -1) * (0.005 + (i % 5) * 0.0022),
  radius: 1.3 + (i % 3) * 0.65,
  hueIndex: i % 4,
}));

const PARTICLE_COLORS = [
  "rgba(56, 189, 248, 0.78)", // cyan
  "rgba(139, 92, 246, 0.75)", // violet
  "rgba(59, 130, 246, 0.78)", // blue
  "rgba(232, 121, 249, 0.68)", // subtle magenta
];

/**
 * Siri-Inspired Glassmorphic AI Voice Orb (Purely Hands-Free, Non-Interactive Visual)
 * - Synchronized with real microphone RMS (listening) and real TTS output RMS (speaking)
 * - Distinct animations for listening, thinking, speaking, interrupted, paused, and permission_required
 */
export const SiriVoiceOrb: React.FC<SiriVoiceOrbProps> = ({
  orbState,
  audioLevel,
  darkMode,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({ orbState, audioLevel, darkMode });
  stateRef.current = { orbState, audioLevel, darkMode };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let rafId = 0;
    let phase = 0;
    let smoothedLevel = 0;

    const render = () => {
      const dpr = window.devicePixelRatio || 1;
      const size = 300;
      if (canvas.width !== size * dpr) {
        canvas.width = size * dpr;
        canvas.height = size * dpr;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, size, size);

      const { orbState: current, audioLevel: rawLevel, darkMode: isDark } = stateRef.current;
      smoothedLevel += (rawLevel - smoothedLevel) * 0.28;

      if (!prefersReduced) {
        const speed =
          current === "thinking"
            ? 0.078
            : current === "listening" || current === "speaking"
              ? 0.048
              : current === "interrupted"
                ? 0.11
                : 0.014;
        phase += speed;
      }

      const cx = size / 2;
      const cy = size / 2;

      const reactivity =
        current === "listening" || current === "speaking"
          ? smoothedLevel * 0.28
          : current === "thinking"
            ? 0.05
            : current === "interrupted"
              ? -0.06
              : 0;

      const breath = prefersReduced ? 0 : Math.sin(phase) * (current === "paused" ? 0.018 : 0.032);
      const baseRadius = 78 * (1 + breath + reactivity);

      const halo = ctx.createRadialGradient(cx, cy, baseRadius * 0.35, cx, cy, baseRadius * 1.92);
      if (current === "interrupted") {
        halo.addColorStop(0, "rgba(244, 63, 94, 0.38)");
        halo.addColorStop(0.5, "rgba(139, 92, 246, 0.22)");
        halo.addColorStop(1, "rgba(37, 99, 235, 0)");
      } else if (current === "permission_required") {
        halo.addColorStop(0, "rgba(245, 158, 11, 0.35)");
        halo.addColorStop(0.6, "rgba(245, 158, 11, 0.12)");
        halo.addColorStop(1, "rgba(245, 158, 11, 0)");
      } else if (current === "paused") {
        halo.addColorStop(0, "rgba(59, 130, 246, 0.22)");
        halo.addColorStop(0.55, "rgba(124, 58, 237, 0.14)");
        halo.addColorStop(1, "rgba(37, 99, 235, 0)");
      } else {
        halo.addColorStop(0, isDark ? "rgba(34, 211, 238, 0.44)" : "rgba(59, 130, 246, 0.32)");
        halo.addColorStop(0.42, isDark ? "rgba(124, 58, 237, 0.28)" : "rgba(139, 92, 246, 0.22)");
        halo.addColorStop(0.72, "rgba(219, 39, 119, 0.12)");
        halo.addColorStop(1, "rgba(37, 99, 235, 0)");
      }
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius * 1.92, 0, Math.PI * 2);
      ctx.fill();

      // Dynamic orbital particles around the Orb
      if (!prefersReduced && current !== "permission_required") {
        const speedBoost =
          current === "thinking" ? 2.8 : current === "listening" || current === "speaking" ? 1.8 : 0.45;
        for (const p of PARTICLES) {
          const theta = p.angle + phase * p.speed * 18 * speedBoost;
          const dist = baseRadius * (p.orbit + smoothedLevel * 0.18);
          const px = cx + Math.cos(theta) * dist;
          const py = cy + Math.sin(theta) * dist;
          ctx.fillStyle = PARTICLE_COLORS[p.hueIndex];
          ctx.beginPath();
          ctx.arc(px, py, p.radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Reactive sound-wave ring (driven by real mic RMS or real TTS audio RMS)
      if (current === "listening" || current === "speaking" || current === "thinking") {
        const barCount = 56;
        for (let i = 0; i < barCount; i++) {
          const angle = (i / barCount) * Math.PI * 2 + phase * 0.42;
          const ripple =
            current === "thinking"
              ? 4 + 8 * Math.abs(Math.sin(angle * 4 - phase * 2.4))
              : 3 + (4 + smoothedLevel * 28) * Math.abs(Math.sin(angle * 3 + phase * 1.8));
          const r1 = baseRadius + 9;
          const r2 = r1 + ripple;
          ctx.strokeStyle =
            current === "thinking"
              ? "rgba(167, 139, 250, 0.78)"
              : current === "speaking"
                ? "rgba(232, 121, 249, 0.75)"
                : "rgba(34, 211, 238, 0.78)";
          ctx.lineWidth = 2.1;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
          ctx.lineTo(cx + Math.cos(angle) * r2, cy + Math.sin(angle) * r2);
          ctx.stroke();
        }
      }

      // Clipped Glass Sphere Core
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius, 0, Math.PI * 2);
      ctx.clip();

      const coreGrad = ctx.createLinearGradient(
        cx - baseRadius,
        cy - baseRadius,
        cx + baseRadius,
        cy + baseRadius
      );
      if (current === "interrupted") {
        coreGrad.addColorStop(0, "#7C3AED");
        coreGrad.addColorStop(0.55, "#DB2777");
        coreGrad.addColorStop(1, "#2563EB");
      } else if (current === "permission_required") {
        coreGrad.addColorStop(0, "#B45309");
        coreGrad.addColorStop(0.55, "#D97706");
        coreGrad.addColorStop(1, "#1E293B");
      } else {
        coreGrad.addColorStop(0, "#1D4ED8");
        coreGrad.addColorStop(0.36, "#6D28D9");
        coreGrad.addColorStop(0.72, "#0891B2");
        coreGrad.addColorStop(1, "#C026D3");
      }
      ctx.fillStyle = coreGrad;
      ctx.fillRect(cx - baseRadius, cy - baseRadius, baseRadius * 2, baseRadius * 2);

      const waveConfigs = [
        { color: "rgba(34, 211, 238, 0.62)", scale: 0.78, speedMult: 1.0, offset: 0 },
        { color: "rgba(167, 139, 250, 0.58)", scale: 0.74, speedMult: -1.35, offset: 2.1 },
        { color: "rgba(244, 114, 182, 0.44)", scale: 0.68, speedMult: 1.7, offset: 4.2 },
        { color: "rgba(96, 165, 250, 0.55)", scale: 0.72, speedMult: -0.9, offset: 1.1 },
      ];
      for (const w of waveConfigs) {
        const a = phase * w.speedMult + w.offset;
        const dist = baseRadius * (0.3 + smoothedLevel * 0.16);
        const bx = cx + Math.cos(a) * dist;
        const by = cy + Math.sin(a * 1.15) * dist * 0.85;
        const blob = ctx.createRadialGradient(bx, by, 4, bx, by, baseRadius * w.scale);
        blob.addColorStop(0, w.color);
        blob.addColorStop(1, "rgba(15, 23, 42, 0)");
        ctx.fillStyle = blob;
        ctx.beginPath();
        ctx.arc(bx, by, baseRadius * w.scale, 0, Math.PI * 2);
        ctx.fill();
      }

      const spec = ctx.createRadialGradient(
        cx - baseRadius * 0.34,
        cy - baseRadius * 0.38,
        2,
        cx - baseRadius * 0.32,
        cy - baseRadius * 0.35,
        baseRadius * 0.68
      );
      spec.addColorStop(0, "rgba(255, 255, 255, 0.58)");
      spec.addColorStop(0.45, "rgba(224, 242, 254, 0.18)");
      spec.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = spec;
      ctx.beginPath();
      ctx.arc(cx - baseRadius * 0.25, cy - baseRadius * 0.28, baseRadius * 0.7, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();

      ctx.strokeStyle = isDark ? "rgba(224, 242, 254, 0.62)" : "rgba(255, 255, 255, 0.85)";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <div
      role="img"
      aria-label={`JARVIS Voice Orb: ${orbState}`}
      className="relative w-[300px] h-[300px] rounded-full flex items-center justify-center select-none pointer-events-none"
    >
      <canvas ref={canvasRef} className="w-[300px] h-[300px]" />
    </div>
  );
};
