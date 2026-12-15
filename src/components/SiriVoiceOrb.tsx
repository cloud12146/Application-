import React, { useEffect, useRef } from "react";
import { OrbState } from "../types/jarvis";

interface SiriVoiceOrbProps {
  orbState: OrbState;
  audioLevel: number;
  darkMode: boolean;
}

/**
 * Apple Siri-Inspired Luminous Multi-Ribbon Plasma Sphere (Purely Hands-Free Visual)
 * - Soft feathered outer aura with zero harsh borders
 * - Overlapping additive iridescent ribbons & organic wave rings synchronized with real audio RMS
 * - Reacts fluidly across listening, thinking, speaking, interrupted, paused, and permission_required states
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
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const size = 320;
      if (canvas.width !== size * dpr) {
        canvas.width = size * dpr;
        canvas.height = size * dpr;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, size, size);

      const { orbState: current, audioLevel: rawLevel, darkMode: isDark } = stateRef.current;
      smoothedLevel += (rawLevel - smoothedLevel) * 0.24;

      if (!prefersReduced) {
        const speed =
          current === "thinking"
            ? 0.068
            : current === "listening" || current === "speaking"
              ? 0.052
              : current === "interrupted"
                ? 0.1
                : 0.015;
        phase += speed;
      }

      const cx = size / 2;
      const cy = size / 2;

      const energy =
        current === "listening" || current === "speaking"
          ? 0.22 + smoothedLevel * 0.95
          : current === "thinking"
            ? 0.42
            : current === "interrupted"
              ? 0.16
              : 0.08;

      const breath = prefersReduced ? 0 : Math.sin(phase * 0.9) * (current === "paused" ? 0.02 : 0.036);
      const baseRadius = 74 * (1 + breath + (current === "listening" || current === "speaking" ? smoothedLevel * 0.22 : 0));

      // 1. Wide diffused outer Siri aurora (soft feathering into obsidian/pearlescent canvas)
      const outerHalo = ctx.createRadialGradient(cx, cy, baseRadius * 0.2, cx, cy, baseRadius * 2.05);
      if (current === "interrupted") {
        outerHalo.addColorStop(0, "rgba(244, 63, 94, 0.36)");
        outerHalo.addColorStop(0.45, "rgba(168, 85, 247, 0.18)");
        outerHalo.addColorStop(1, "rgba(0, 0, 0, 0)");
      } else if (current === "permission_required") {
        outerHalo.addColorStop(0, "rgba(245, 158, 11, 0.32)");
        outerHalo.addColorStop(0.5, "rgba(245, 158, 11, 0.10)");
        outerHalo.addColorStop(1, "rgba(0, 0, 0, 0)");
      } else if (current === "paused") {
        outerHalo.addColorStop(0, isDark ? "rgba(56, 189, 248, 0.22)" : "rgba(59, 130, 246, 0.18)");
        outerHalo.addColorStop(0.5, isDark ? "rgba(139, 92, 246, 0.12)" : "rgba(139, 92, 246, 0.09)");
        outerHalo.addColorStop(1, "rgba(0, 0, 0, 0)");
      } else {
        outerHalo.addColorStop(0, isDark ? "rgba(56, 189, 248, 0.45)" : "rgba(56, 189, 248, 0.32)");
        outerHalo.addColorStop(0.38, isDark ? "rgba(139, 92, 246, 0.30)" : "rgba(139, 92, 246, 0.22)");
        outerHalo.addColorStop(0.68, isDark ? "rgba(236, 72, 153, 0.16)" : "rgba(236, 72, 153, 0.10)");
        outerHalo.addColorStop(1, "rgba(0, 0, 0, 0)");
      }
      ctx.fillStyle = outerHalo;
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius * 2.05, 0, Math.PI * 2);
      ctx.fill();

      // 2. Smooth organic closed Siri wave ribbons wrapping the sphere perimeter
      if (current !== "permission_required") {
        const ribbonConfigs = [
          {
            color: current === "interrupted" ? "rgba(244, 63, 94, 0.55)" : "rgba(34, 211, 238, 0.52)",
            freq: 3,
            speed: 1.3,
            phaseOffset: 0,
            ampBase: 4.5,
            width: 2.2,
          },
          {
            color: "rgba(167, 139, 250, 0.50)",
            freq: 4,
            speed: -1.1,
            phaseOffset: 2.1,
            ampBase: 4.0,
            width: 2.0,
          },
          {
            color: current === "speaking" ? "rgba(244, 114, 182, 0.56)" : "rgba(96, 165, 250, 0.44)",
            freq: 2,
            speed: 0.85,
            phaseOffset: 4.2,
            ampBase: 5.0,
            width: 1.8,
          },
        ];

        ctx.save();
        if (isDark) {
          ctx.globalCompositeOperation = "lighter";
        }
        for (const r of ribbonConfigs) {
          const steps = 96;
          ctx.beginPath();
          for (let i = 0; i <= steps; i++) {
            const theta = (i / steps) * Math.PI * 2;
            const wave =
              Math.sin(theta * r.freq + phase * r.speed + r.phaseOffset) *
              (r.ampBase + energy * 11) +
              Math.cos(theta * (r.freq + 1) - phase * 0.7) * (energy * 4);
            const radius = baseRadius * 1.03 + wave * 0.45;
            const x = cx + Math.cos(theta) * radius;
            const y = cy + Math.sin(theta) * radius;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.closePath();
          ctx.strokeStyle = r.color;
          ctx.lineWidth = r.width;
          ctx.stroke();
        }
        ctx.restore();
      }

      // 3. Clipped Siri Plasma Core (layered translucent iridescent overlapping energy petals)
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius, 0, Math.PI * 2);
      ctx.clip();

      // Deep luminous backing
      const baseSphere = ctx.createRadialGradient(
        cx - baseRadius * 0.25,
        cy - baseRadius * 0.25,
        baseRadius * 0.1,
        cx,
        cy,
        baseRadius
      );
      if (current === "permission_required") {
        baseSphere.addColorStop(0, "#D97706");
        baseSphere.addColorStop(0.65, "#92400E");
        baseSphere.addColorStop(1, "#0F172A");
      } else if (current === "interrupted") {
        baseSphere.addColorStop(0, "#9D174D");
        baseSphere.addColorStop(0.65, "#5B21B6");
        baseSphere.addColorStop(1, "#0F172A");
      } else {
        baseSphere.addColorStop(0, isDark ? "#0B1633" : "#1E3A8A");
        baseSphere.addColorStop(0.55, isDark ? "#12103A" : "#312E81");
        baseSphere.addColorStop(1, isDark ? "#050714" : "#1E1B4B");
      }
      ctx.fillStyle = baseSphere;
      ctx.fillRect(cx - baseRadius, cy - baseRadius, baseRadius * 2, baseRadius * 2);

      // Additive multi-ribbon plasma lobes swirling organically inside sphere
      ctx.save();
      ctx.globalCompositeOperation = "lighter";

      const lobes = [
        { c1: "rgba(34, 211, 238, 0.85)", c2: "rgba(34, 211, 238, 0)", rx: 0.72, ry: 0.44, speed: 1.0, offset: 0 },
        { c1: "rgba(139, 92, 246, 0.82)", c2: "rgba(139, 92, 246, 0)", rx: 0.68, ry: 0.42, speed: -1.15, offset: 1.4 },
        { c1: "rgba(236, 72, 153, 0.72)", c2: "rgba(236, 72, 153, 0)", rx: 0.64, ry: 0.40, speed: 0.8, offset: 2.8 },
        { c1: "rgba(59, 130, 246, 0.80)", c2: "rgba(59, 130, 246, 0)", rx: 0.75, ry: 0.48, speed: -0.7, offset: 4.1 },
        { c1: "rgba(45, 212, 191, 0.66)", c2: "rgba(45, 212, 191, 0)", rx: 0.60, ry: 0.36, speed: 1.4, offset: 5.2 },
      ];

      for (const lobe of lobes) {
        const angle = phase * lobe.speed + lobe.offset;
        const shift = baseRadius * (0.24 + energy * 0.22);
        const lx = cx + Math.cos(angle) * shift * 0.7;
        const ly = cy + Math.sin(angle * 1.1) * shift * 0.7;

        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(angle * 0.85);
        ctx.scale(1, lobe.ry / lobe.rx);

        const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, baseRadius * lobe.rx);
        grad.addColorStop(0, lobe.c1);
        grad.addColorStop(0.55, lobe.c1.replace(/0\.[0-9]+\)/, "0.28)"));
        grad.addColorStop(1, lobe.c2);

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, baseRadius * lobe.rx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Luminous central Siri plasma pinch (white-cyan core hotspot)
      const pinchRadius = baseRadius * (0.42 + energy * 0.28);
      const pinch = ctx.createRadialGradient(cx, cy, 1, cx, cy, pinchRadius);
      pinch.addColorStop(0, current === "paused" ? "rgba(224, 242, 254, 0.42)" : "rgba(255, 255, 255, 0.78)");
      pinch.addColorStop(0.4, "rgba(165, 243, 252, 0.32)");
      pinch.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = pinch;
      ctx.beginPath();
      ctx.arc(cx, cy, pinchRadius, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();

      // Subtle curved glass rim & top specular highlight
      const rim = ctx.createRadialGradient(cx, cy, baseRadius * 0.65, cx, cy, baseRadius);
      rim.addColorStop(0, "rgba(255, 255, 255, 0)");
      rim.addColorStop(0.88, "rgba(186, 230, 253, 0.14)");
      rim.addColorStop(1, "rgba(255, 255, 255, 0.38)");
      ctx.fillStyle = rim;
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <div
      role="img"
      aria-label={`JARVIS Siri Orb: ${orbState}`}
      className="relative w-[290px] h-[290px] sm:w-[320px] sm:h-[320px] rounded-full flex items-center justify-center select-none pointer-events-none"
    >
      <canvas ref={canvasRef} className="w-[290px] h-[290px] sm:w-[320px] sm:h-[320px]" />
    </div>
  );
};
