// Night (cinematic, default) or day theme. The choice is kept per browser in localStorage («vx.theme»);
// THEME_BOOT runs in <head> before the first paint so the page never flashes the other theme.
import { useCallback, useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

export type Theme = "night" | "day";
export const THEME_KEY = "vx.theme";

/** Inline boot script (keep tiny; runs before React). */
export const THEME_BOOT = `try{if(localStorage.getItem("${THEME_KEY}")!=="day")document.documentElement.classList.add("dark")}catch(e){document.documentElement.classList.add("dark")}`;

const listeners = new Set<() => void>();
function read(): Theme {
  if (typeof document === "undefined") return "night";
  return document.documentElement.classList.contains("dark") ? "night" : "day";
}

export function setTheme(t: Theme) {
  document.documentElement.classList.toggle("dark", t === "night");
  try {
    localStorage.setItem(THEME_KEY, t);
  } catch {
    /* storage unavailable: the choice lasts until reload */
  }
  for (const l of listeners) l();
}

export function useTheme(): [Theme, (t: Theme) => void] {
  const theme = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    read,
    () => "night" as Theme,
  );
  return [theme, useCallback((t: Theme) => setTheme(t), [])];
}

/** The two-state switch in the top bar: «بالليل» / «بالنهار». */
export function ThemeSwitch({ className }: { className?: string }) {
  const [theme, set] = useTheme();
  const night = theme === "night";
  return (
    <button
      type="button"
      onClick={() => set(night ? "day" : "night")}
      aria-label={night ? "الشكل الفاتح" : "الشكل الغامق"}
      title={night ? "الشكل الفاتح" : "الشكل الغامق"}
      className={cn(
        "relative inline-flex h-9 w-[4.25rem] shrink-0 items-center rounded-full border bg-muted/70 p-1 transition-colors",
        className,
      )}
    >
      <span
        className={cn(
          "absolute top-1 grid size-7 place-items-center rounded-full shadow-sm transition-all duration-300",
          night
            ? "start-1 bg-[oklch(0.3_0.05_205)] text-[oklch(0.83_0.12_75)]"
            : "start-[calc(100%-2rem)] bg-white text-[oklch(0.66_0.14_68)]",
        )}
      >
        {night ? <Moon className="size-4" /> : <Sun className="size-4" />}
      </span>
      <Sun className={cn("ms-auto me-1 size-3.5", night ? "text-muted-foreground" : "opacity-0")} />
      <Moon
        className={cn("absolute start-2 size-3.5", night ? "opacity-0" : "text-muted-foreground")}
      />
    </button>
  );
}
