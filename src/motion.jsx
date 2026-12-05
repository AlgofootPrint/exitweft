// Small motion helpers: number and SVG-path tweens. Both are instant under
// prefers-reduced-motion and work in every browser (no CSS `d` transitions).
import React, { useEffect, useRef, useState } from "react";

export const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const easeOutQuint = (p) => 1 - Math.pow(1 - p, 5);

export function useTween(target, { duration = 320, from } = {}) {
  const [value, setValue] = useState(() =>
    prefersReducedMotion() || from === undefined ? target : from,
  );
  const valueRef = useRef(value);
  useEffect(() => {
    const start = valueRef.current;
    if (
      prefersReducedMotion() ||
      !Number.isFinite(start) ||
      !Number.isFinite(target) ||
      start === target
    ) {
      valueRef.current = target;
      setValue(target);
      return;
    }
    const t0 = performance.now();
    let raf;
    const step = (now) => {
      const p = Math.min(1, (now - t0) / duration);
      valueRef.current = p === 1 ? target : start + (target - start) * easeOutQuint(p);
      setValue(valueRef.current);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return value;
}

const NUMBER = /-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/gi;

export function usePathTween(d, duration = 240) {
  const [shown, setShown] = useState(d);
  const shownRef = useRef(d);
  useEffect(() => {
    const from = shownRef.current;
    const a = from.match(NUMBER);
    const b = d.match(NUMBER);
    if (prefersReducedMotion() || from === d || !a || !b || a.length !== b.length) {
      shownRef.current = d;
      setShown(d);
      return;
    }
    const template = d.replace(NUMBER, "§");
    const t0 = performance.now();
    let raf;
    const step = (now) => {
      const p = Math.min(1, (now - t0) / duration);
      const e = easeOutQuint(p);
      let i = 0;
      const next =
        p === 1
          ? d
          : template.replace(/§/g, () => {
              const v = +a[i] + (+b[i] - +a[i]) * e;
              i += 1;
              return v.toFixed(2);
            });
      shownRef.current = next;
      setShown(next);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [d, duration]);
  return shown;
}

const fmt = (n) =>
  new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(n);

// Visible digits tween (aria-hidden); assistive tech gets only the final value.
export function CoverageNumber({ value, className }) {
  const shown = useTween(value, { from: 0, duration: 700 });
  return (
    <div className={className} data-testid="coverage">
      <span aria-hidden="true">{fmt(shown)}</span>
      <span className="ml-1 text-3xl text-faint" aria-hidden="true">
        %
      </span>
      <span className="sr-only">{fmt(value)}%</span>
    </div>
  );
}

const GAUGE_TONES = { signal: "#c2f25f", amber: "#f4b860", danger: "#ff7a6b" };

// Coverage gauge drawn in the mark's language: warp bars, a weft cut through
// the middle, and an exit arrow at the end of the filled run.
export function WeftGauge({ value, tone = "signal" }) {
  const shown = useTween(value, { from: 0, duration: 700 });
  const bars = 28;
  const pitch = 10;
  const width = bars * pitch + 14;
  const filled = Math.round((Math.max(0, Math.min(100, shown)) / 100) * bars);
  const color = GAUGE_TONES[tone] ?? GAUGE_TONES.signal;
  const tipX = filled * pitch;
  return (
    <svg
      className="weft-gauge block h-7 w-full"
      viewBox={`0 0 ${width} 28`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {Array.from({ length: bars }, (_, i) => (
        <rect
          key={i}
          x={i * pitch}
          y={i % 2 ? 2 : 0}
          width="5"
          height={i % 2 ? 24 : 28}
          rx="1"
          fill={i < filled ? color : "rgb(255 255 255 / 0.09)"}
        />
      ))}
      <rect x="0" y="12.5" width={width} height="3" fill="var(--color-sunken)" />
      {filled > 0 && filled < bars && (
        <path d={`M${tipX} 8 L${tipX + 8} 14 L${tipX} 20 Z`} fill={color} />
      )}
      {filled === bars && (
        <path d={`M${tipX} 6 L${tipX + 12} 14 L${tipX} 22 Z`} fill={color} />
      )}
    </svg>
  );
}
