"use client";

import { useSyncExternalStore } from "react";

export type Theme = "light" | "dark";
const KEY = "trustlance.theme";
const listeners = new Set<() => void>();

/** Runs before the first paint, so the page never flashes in the wrong theme. */
export const themeScript = `(()=>{try{var t=localStorage.getItem("${KEY}")}catch(e){}document.documentElement.dataset.theme=t==="light"||t==="dark"?t:matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"})()`;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const current = (): Theme => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");

export const useTheme = () => useSyncExternalStore(subscribe, current, (): Theme => "light");

/** `labelled` shows the words next to the icon, for the menu on small screens. */
export function ThemeToggle({ labelled = false }: { labelled?: boolean }) {
  const theme = useTheme();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      aria-label={`Switch to ${next} mode`}
      title={labelled ? undefined : `Switch to ${next} mode`}
      onClick={() => {
        document.documentElement.dataset.theme = next;
        try {
          localStorage.setItem(KEY, next);
        } catch {
          // The choice simply does not persist.
        }
        listeners.forEach((listener) => listener());
      }}
      className={
        labelled
          ? "flex min-h-11 items-center gap-2.5 rounded px-2.5 font-medium hover:underline hover:underline-offset-8"
          : "grid size-11 place-items-center rounded-md hover:bg-sunken"
      }
    >
      <svg viewBox="0 0 20 20" className="size-5" aria-hidden="true">
        <circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M10 3a7 7 0 0 1 0 14Z" fill="currentColor" />
      </svg>
      {labelled && `Switch to ${next} mode`}
    </button>
  );
}
