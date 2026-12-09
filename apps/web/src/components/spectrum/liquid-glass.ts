/* 停靠栏的液态玻璃。
   材质：背后内容加大模糊、提饱和、略提亮 → 叠一层 10% 白 → 1px 亮边带出厚度。
   边缘约 10px 一圈只轻微模糊，并向内弯折（带一点色散）：背后的颜色和线条在这一圈被放大、弯曲。

   边缘折射的位移量取自“离边缘的距离”：把整块区域的白色填充做高斯模糊得到边缘衰减，再求梯度作为位移方向，
   因此与停靠栏宽度无关——图标放大、栏变宽时不用重新生成位移图。位移朝里取样：边缘看到的是里面一点的内容，
   被放大、拉弯；三个颜色通道弯折量略有不同 → 一点点色散。
   σ=9、最大位移约 14px：弯折集中在边缘约 16px 内，且不会折返（位移的斜率始终小于 1）。
   Firefox 版在最后只保留边缘一圈（从边缘约 7px 处开始淡出，16px 处完全透明），中间露出下面的重模糊层。

   按浏览器选择：
   - Chromium：.lg-lens 用 backdrop-filter: url(#lg-rim) 做轻模糊 + 弯折；.lg-frost 重模糊、遮罩只留中间；
   - Firefox：不支持 backdrop-filter: url()，两层都用 -moz-element() 实时复制页面内容（重模糊在 GPU 上算，弯折只算停靠栏那一小块）；
   - 其他浏览器：只有 .lg-frost 的模糊、提饱和，加 10% 白与亮边。 */

function filterMarkup(moz: boolean) {
  const bend = (name: string, scale: number) =>
    `<feDisplacementMap in="soft" in2="map" scale="${scale}" xChannelSelector="R" yChannelSelector="G" result="${name}"></feDisplacementMap>`;
  return '<filter id="lg-rim" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">'
    + '<feFlood flood-color="#fff" result="f"></feFlood>'
    + '<feGaussianBlur in="f" stdDeviation="9" result="fb"></feGaussianBlur>'
    + '<feColorMatrix in="fb" type="matrix" values="0 0 0 1 0  0 0 0 1 0  0 0 0 1 0  0 0 0 0 1" result="field"></feColorMatrix>'
    + '<feConvolveMatrix in="field" order="3" kernelMatrix="0 0 0 -3 0 3 0 0 0" divisor="1" bias="0.5" preserveAlpha="true" edgeMode="duplicate" result="gx"></feConvolveMatrix>'
    + '<feConvolveMatrix in="field" order="3" kernelMatrix="0 -3 0 0 0 0 0 3 0" divisor="1" bias="0.5" preserveAlpha="true" edgeMode="duplicate" result="gy"></feConvolveMatrix>'
    + '<feColorMatrix in="gx" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0 1" result="rx"></feColorMatrix>'
    + '<feColorMatrix in="gy" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 0 1" result="ry"></feColorMatrix>'
    + '<feComposite in="rx" in2="ry" operator="arithmetic" k2="1" k3="1" result="map"></feComposite>'
    + '<feGaussianBlur in="SourceGraphic" stdDeviation="5.5" result="soft"></feGaussianBlur>'
    + bend("dr", -54) + bend("dg", -50) + bend("db", -46)
    + '<feColorMatrix in="dr" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="cr"></feColorMatrix>'
    + '<feColorMatrix in="dg" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="cg"></feColorMatrix>'
    + '<feColorMatrix in="db" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="cb"></feColorMatrix>'
    + '<feBlend in="cr" in2="cg" mode="screen" result="crg"></feBlend>'
    + '<feBlend in="crg" in2="cb" mode="screen" result="lens"></feBlend>'
    + (moz
      ? '<feColorMatrix in="field" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  5.556 0 0 0 -4.333" result="core"></feColorMatrix>'
        + '<feComposite in="lens" in2="core" operator="out"></feComposite>'
      : '')
    + '</filter>';
}

function ensureFilter(moz: boolean) {
  if (document.getElementById("lg-rim")) return;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.style.position = "absolute";
  svg.innerHTML = `<defs>${filterMarkup(moz)}</defs>`;
  document.body.appendChild(svg);
}

export type GlassHandle = { follow: (ms?: number) => void; dispose: () => void };

/**
 * 给停靠栏挂上折射层。Chromium 只需在 <html> 上加 lg-backdrop；Firefox 要把页面内容实时铺到两层上，
 * 并在滚动、缩放窗口、停靠栏放大变宽时逐帧对齐。返回 null 表示不需要逐帧跟随。
 */
export function initGlass(dock: HTMLElement, source: HTMLElement | null): GlassHandle | null {
  const lens = dock.querySelector<HTMLElement>(".lg-lens");
  if (!lens || typeof CSS === "undefined" || typeof CSS.supports !== "function") return null;
  const html = document.documentElement;
  const moz = CSS.supports("background-image", "-moz-element(#lg-src)");
  const chromium = !moz && /Chrom(?:e|ium)\/\d+/.test(navigator.userAgent);
  if (!moz && !chromium) return null;
  ensureFilter(moz);
  if (chromium) {
    html.classList.add("lg-backdrop");
    return null;
  }
  if (!source) return null;
  if (!source.id) source.id = "lg-src";
  const layers = [lens, dock.querySelector<HTMLElement>(".lg-frost")].filter((el): el is HTMLElement => !!el);
  layers.forEach((el) => { el.style.backgroundImage = `-moz-element(#${source.id})`; });
  html.classList.add("lg-moz");
  let raf = 0;
  let until = 0;
  const place = () => {
    const m = source.getBoundingClientRect();
    layers.forEach((el) => {
      const g = el.getBoundingClientRect();
      el.style.backgroundPosition = `${m.left - g.left}px ${m.top - g.top}px`;
    });
  };
  const loop = (now: number) => {
    place();
    if (now < until) raf = requestAnimationFrame(loop);
    else raf = 0;
  };
  const follow = (ms = 0) => {
    until = Math.max(until, performance.now() + ms);
    if (!raf) raf = requestAnimationFrame(loop);
  };
  const onScroll = () => follow(0);
  const onResize = () => follow(0);
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onResize);
  // 页面内容或停靠栏尺寸变化时重新对齐页面副本。
  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(() => follow(0)) : null;
  observer?.observe(source);
  observer?.observe(dock);
  void document.fonts?.ready.then(place);
  place();
  return {
    follow,
    dispose: () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      observer?.disconnect();
      layers.forEach((el) => { el.style.backgroundImage = ""; el.style.backgroundPosition = ""; });
      html.classList.remove("lg-moz");
    },
  };
}
