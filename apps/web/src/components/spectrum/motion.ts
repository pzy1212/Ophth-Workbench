/* 「光谱」动效基础：弹簧缓动（同时给出 CSS linear() 与 JS 插值）、逐帧插值、减少动态效果。
   系统开启“减少动态效果”时，所有过渡直接跳到结果。 */

export type Spring = { readonly duration: number; readonly easing: string; readonly fn: (p: number) => number };

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

function supportsLinearEasing(): boolean {
  return typeof CSS !== "undefined" && !!CSS.supports?.("animation-timing-function", "linear(0, 1)");
}

/** 数值积分后采样：duration 是弹簧静止所需时间。 */
export function spring(stiffness: number, damping: number, mass = 1): Spring {
  const dt = 1 / 240;
  let x = 0;
  let v = 0;
  let t = 0;
  const samples = [0];
  while (t < 4) {
    const a = (-stiffness * (x - 1) - damping * v) / mass;
    v += a * dt;
    x += v * dt;
    t += dt;
    samples.push(x);
    if (t > 0.25 && Math.abs(x - 1) < 0.0008 && Math.abs(v) < 0.004) break;
  }
  const n = 64;
  const pts: number[] = [];
  for (let i = 0; i <= n; i += 1) pts.push(samples[Math.round((i / n) * (samples.length - 1))] ?? 1);
  pts[0] = 0;
  pts[n] = 1;
  const fn = (p: number) => {
    if (p <= 0) return 0;
    if (p >= 1) return 1;
    const f = p * n;
    const i0 = Math.floor(f);
    const a = pts[i0] ?? 1;
    const b = pts[i0 + 1] ?? 1;
    return a + (b - a) * (f - i0);
  };
  return {
    duration: Math.round(t * 1000),
    easing: supportsLinearEasing() ? `linear(${pts.map((y) => +y.toFixed(4)).join(", ")})` : "cubic-bezier(.2, .9, .3, 1.08)",
    fn,
  };
}

let springs: { liquid: Spring; soft: Spring; panel: Spring; snappy: Spring } | null = null;

/** 只在浏览器里第一次用到时计算（需要 CSS.supports）。 */
export function springsFor() {
  if (!springs) {
    springs = {
      liquid: spring(230, 19),
      soft: spring(150, 21),
      panel: spring(170, 26),
      snappy: spring(320, 30),
    };
  }
  return springs;
}

export const ease = {
  out: (p: number) => 1 - Math.pow(1 - p, 3),
  inOut: (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2),
  in: (p: number) => p * p * p,
};

export type Tween = { cancel: () => void };

export function tween(opts: {
  duration: number;
  ease?: (p: number) => number;
  update: (eased: number, raw: number) => void;
  done?: () => void;
}): Tween {
  if (prefersReducedMotion() || !opts.duration) {
    opts.update(1, 1);
    opts.done?.();
    return { cancel: () => {} };
  }
  let start: number | undefined;
  let raf = 0;
  let stopped = false;
  const frame = (now: number) => {
    if (stopped) return;
    start ??= now;
    const p = Math.min(1, (now - start) / opts.duration);
    opts.update(opts.ease ? opts.ease(p) : p, p);
    if (p < 1) raf = requestAnimationFrame(frame);
    else opts.done?.();
  };
  raf = requestAnimationFrame(frame);
  return {
    cancel: () => {
      stopped = true;
      cancelAnimationFrame(raf);
    },
  };
}

export function clamp(v: number, a: number, b: number) {
  return Math.max(a, Math.min(b, v));
}

export function phase(p: number, a: number, b: number) {
  return clamp((p - a) / (b - a), 0, 1);
}

/** 文字替换后新文字自下而上滑入。 */
export function slideInText(el: Element | null) {
  if (!el || prefersReducedMotion() || !("animate" in el)) return;
  (el as HTMLElement).animate(
    [{ opacity: 0, transform: "translateY(45%)" }, { opacity: 1, transform: "translateY(0)" }],
    { duration: 320, easing: "cubic-bezier(.2,.8,.2,1)" },
  );
}
