"use client";

// The control bar for touch screens (players who scan the QR code). Holds keys on the engine.
// Each button captures its own pointer, so two thumbs work at once.

import { useSyncExternalStore } from "react";
import type { GameHandle } from "./engine";

const coarse = () => window.matchMedia("(pointer: coarse)").matches;
const subscribe = () => () => undefined;

const BTN =
  "flex h-14 min-w-0 max-w-16 flex-1 touch-none select-none items-center justify-center rounded-xl border border-slate-300 bg-slate-50 text-2xl font-bold text-slate-800 [-webkit-touch-callout:none] active:border-amber-500 active:bg-amber-200";

export default function TouchPad({ game }: { game: () => GameHandle | null }) {
  const show = useSyncExternalStore(subscribe, coarse, () => false);
  if (!show) return null;
  const release = (key: string) => () => game()?.press(key, false);
  const hold = (key: string) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      game()?.press(key, true);
    },
    onPointerUp: release(key),
    onPointerCancel: release(key),
    onLostPointerCapture: release(key),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });
  return (
    <div className="absolute inset-x-0 bottom-0 z-10 flex h-20 items-center justify-between gap-6 border-t border-slate-300 bg-white px-4" role="group" aria-label="Game controls">
      <div className="flex min-w-0 flex-[4] gap-2">
        <button aria-label="Move left" className={BTN} {...hold("a")}>←</button>
        <button aria-label="Move forward" className={BTN} {...hold("w")}>↑</button>
        <button aria-label="Move back" className={BTN} {...hold("s")}>↓</button>
        <button aria-label="Move right" className={BTN} {...hold("d")}>→</button>
      </div>
      <div className="flex min-w-0 flex-[3] justify-end gap-2">
        <button aria-label="Turn camera left" className={BTN} {...hold("q")}>⟲</button>
        <button aria-label="Turn camera right" className={BTN} {...hold("e")}>⟳</button>
        <button aria-label="Jump" className={`${BTN} !max-w-24 !text-base`} {...hold(" ")}>Jump</button>
      </div>
    </div>
  );
}
