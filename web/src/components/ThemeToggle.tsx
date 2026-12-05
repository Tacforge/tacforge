"use client";
import { useSyncExternalStore } from "react";

const html = () => document.documentElement;
const subscribe = (cb: () => void) => {
  const o = new MutationObserver(cb);
  o.observe(html(), { attributes: true, attributeFilter: ["data-theme"] });
  return () => o.disconnect();
};

/** Dark is the default; this switches to light and back, remembered on this device. */
export function ThemeToggle() {
  const light = useSyncExternalStore(subscribe, () => html().dataset.theme === "light", () => false);
  const flip = () => {
    if (light) delete html().dataset.theme;
    else html().dataset.theme = "light";
    try { localStorage.setItem("tf-theme", light ? "dark" : "light"); } catch {}
  };
  return (
    <button type="button" className="btn ghost theme-toggle" aria-pressed={light} onClick={flip}>
      Light theme
    </button>
  );
}
