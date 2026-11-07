import { cn } from "@/lib/utils";

/**
 * Valley X mark: a valley (the V) with the sun rising in it, drawn as a gold X.
 */
export function LogoMark({ className, size = 36 }: { className?: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      role="img"
      aria-label="Valley X"
      className={cn("shrink-0", className)}
    >
      <rect width="40" height="40" rx="10" fill="#0E6B73" />
      <path
        d="M7 12.5 L20 30.5 L33 12.5"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="3.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M17.6 12.6 L22.4 17.4 M22.4 12.6 L17.6 17.4"
        stroke="#C8A13A"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function Logo({
  className,
  tone = "dark",
  size = 36,
  subtitle = true,
}: {
  className?: string;
  tone?: "dark" | "light";
  size?: number;
  subtitle?: boolean;
}) {
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <LogoMark size={size} />
      <div className="leading-none">
        <div
          className={cn(
            "text-[1.15rem] font-semibold tracking-[-0.01em]",
            tone === "light" ? "text-white" : "text-foreground",
          )}
        >
          Valley X
        </div>
        {subtitle && (
          <div
            className={cn(
              "mt-1 text-[0.72rem]",
              tone === "light" ? "text-white/60" : "text-muted-foreground",
            )}
          >
            Travel operations
          </div>
        )}
      </div>
    </div>
  );
}
