"use client";

import { ChevronDown } from "lucide-react";
import { useId, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";

import { PaletteMark } from "@/components/navigation-icons";
import { defaultAppearance, dockSizeLimits, landscapeDockWidthLimits, paletteOptions, useAppearance, type PaletteOption } from "@/lib/appearance";

function swatchStyle(option: PaletteOption) {
  const [c1, c2, c3, c4, c5] = option.swatch.colors;
  return { "--p-bg": option.swatch.bg, "--p-card": option.swatch.card, "--p-ink": option.swatch.ink, "--p-1": c1, "--p-2": c2, "--p-3": c3, "--p-4": c4, "--p-5": c5 } as CSSProperties;
}

/**
 * 设置页最下面的“外观”：配色平时收成一行（当前配色的色点和名字），点开向下展开五张配色卡，
 * 点选即换（也可以用方向键），再点一次或按 Esc 收起；下方可调停靠栏和首页模块玻璃。只保存在本机浏览器。
 */
export function AppearanceSettings() {
  const { appearance, setPalette, setModuleGlass, setDockSize, setLandscapeDockWidth } = useAppearance();
  const [open, setOpen] = useState(false);
  const discRef = useRef<HTMLButtonElement>(null);
  const cardsRef = useRef<HTMLDivElement>(null);
  const drawerId = useId();
  const switchLabelId = useId();
  const dockSizeId = useId();
  const landscapeDockWidthId = useId();
  const { landscapeDockWidth } = appearance;
  const atDefaultLandscapeDockWidth = landscapeDockWidth === defaultAppearance.landscapeDockWidth;
  const current = paletteOptions.find((option) => option.id === appearance.palette) ?? paletteOptions[0]!;

  function focusCard(index: number) {
    const buttons = cardsRef.current?.querySelectorAll<HTMLButtonElement>("[role=radio]");
    buttons?.[index]?.focus();
  }

  function onCardsKey(event: KeyboardEvent<HTMLDivElement>) {
    const index = paletteOptions.findIndex((option) => option.id === appearance.palette);
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      discRef.current?.focus();
      return;
    }
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    const target = event.key === "Home" ? 0 : event.key === "End" ? paletteOptions.length - 1 : step ? (index + step + paletteOptions.length) % paletteOptions.length : null;
    if (target === null) return;
    event.preventDefault();
    setPalette(paletteOptions[target]!.id);
    focusCard(target);
  }

  return (
    <section className="w s12 look" aria-labelledby="st-look">
      <header className="w-h"><span className="mchip"><PaletteMark className="g" /></span><h2 id="st-look">外观</h2></header>
      <div className="look-pal">
        <button
          ref={discRef}
          className="look-disc"
          type="button"
          aria-expanded={open}
          aria-controls={drawerId}
          onClick={() => setOpen((value) => !value)}
        >
          <span className="look-k">配色</span>
          <span className="look-cur">
            <span className="pal-dots" aria-hidden="true" style={swatchStyle(current)}><i /><i /><i /><i /><i /></span>
            <b>{current.label}</b>
          </span>
          <span className="look-chev" aria-hidden="true"><ChevronDown className="i" /></span>
        </button>
        <div className="look-drawer" id={drawerId} inert={!open}>
          <div className="look-drawer-in">
            <div ref={cardsRef} className="pal-cards" role="radiogroup" aria-label="配色" onKeyDown={onCardsKey}>
              {paletteOptions.map((option) => {
                const checked = option.id === current.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    tabIndex={open && checked ? 0 : -1}
                    data-pal={option.id}
                    onClick={() => setPalette(option.id)}
                  >
                    <span className="pal-prev" style={swatchStyle(option)}><i /><i /></span>
                    <b>{option.label}</b>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      <div className="look-row look-size">
        <label className="look-k" htmlFor={dockSizeId}>悬浮菜单栏大小</label>
        <div className="look-size-controls">
          <input
            id={dockSizeId}
            className="look-size-range"
            type="range"
            min={dockSizeLimits.min}
            max={dockSizeLimits.max}
            step={dockSizeLimits.step}
            value={appearance.dockSize}
            aria-valuetext={`${appearance.dockSize}%${appearance.dockSize === defaultAppearance.dockSize ? "（默认）" : ""}`}
            onChange={(event) => setDockSize(event.target.valueAsNumber)}
          />
          <span className="look-size-value" aria-hidden="true">{appearance.dockSize}%</span>
          <button className="btn btn-ghost btn-sm" type="button" disabled={appearance.dockSize === defaultAppearance.dockSize} onClick={() => setDockSize(defaultAppearance.dockSize)}>恢复默认</button>
        </div>
      </div>
      <div className="look-row look-size">
        <label className="look-k" htmlFor={landscapeDockWidthId}>横屏菜单宽度</label>
        <div className="look-size-controls">
          <input
            id={landscapeDockWidthId}
            className="look-size-range"
            type="range"
            min={landscapeDockWidthLimits.min}
            max={landscapeDockWidthLimits.max}
            step={landscapeDockWidthLimits.step}
            value={landscapeDockWidth}
            aria-valuetext={`${landscapeDockWidth}%${atDefaultLandscapeDockWidth ? "（默认）" : ""}`}
            onChange={(event) => setLandscapeDockWidth(event.target.valueAsNumber)}
          />
          <span className="look-size-value" aria-hidden="true">{landscapeDockWidth}%</span>
          <button className="btn btn-ghost btn-sm" type="button" aria-label="恢复横屏菜单宽度默认值" disabled={atDefaultLandscapeDockWidth} onClick={() => setLandscapeDockWidth(defaultAppearance.landscapeDockWidth)}>恢复默认</button>
        </div>
      </div>
      <div className="look-row look-sw">
        <span className="look-k" id={switchLabelId}>首页模块玻璃</span>
        <input
          className="mg-switch"
          type="checkbox"
          role="switch"
          aria-labelledby={switchLabelId}
          checked={appearance.moduleGlass}
          onChange={(event) => setModuleGlass(event.target.checked)}
        />
      </div>
    </section>
  );
}
