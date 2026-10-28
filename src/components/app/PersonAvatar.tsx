// Employee photo: uploaded photo (public `avatars` bucket), a bundled demo portrait (`static:demo/…`),
// or the person's initials on a colour picked from their name.
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";

const TINTS = [
  "bg-[oklch(0.9_0.04_200)] text-[oklch(0.35_0.07_205)]",
  "bg-[oklch(0.92_0.05_85)] text-[oklch(0.42_0.09_75)]",
  "bg-[oklch(0.9_0.04_150)] text-[oklch(0.38_0.08_150)]",
  "bg-[oklch(0.91_0.04_30)] text-[oklch(0.45_0.11_30)]",
  "bg-[oklch(0.9_0.03_270)] text-[oklch(0.4_0.08_270)]",
];

export function avatarUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (path.startsWith("static:")) return `/${path.slice(7)}`;
  return supabase.storage.from("avatars").getPublicUrl(path).data.publicUrl;
}

export function initials(name: string | null | undefined): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  return (
    parts
      .slice(0, 2)
      .map((p) => p[0])
      .join("") || "؟"
  );
}

export function PersonAvatar({
  name,
  path,
  size = 40,
  className,
  ring,
}: {
  name: string | null | undefined;
  path?: string | null | undefined;
  size?: number;
  className?: string;
  /** gold ring for the top performer */
  ring?: "gold" | "nile" | undefined;
}) {
  const url = avatarUrl(path);
  const tint = TINTS[[...(name ?? "")].reduce((a, c) => a + c.charCodeAt(0), 0) % TINTS.length];
  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold",
        !url && tint,
        ring === "gold" && "ring-2 ring-gold ring-offset-2 ring-offset-card",
        ring === "nile" && "ring-2 ring-primary ring-offset-2 ring-offset-card",
        className,
      )}
      style={{ width: size, height: size, fontSize: Math.max(11, size * 0.36) }}
    >
      {url ? (
        <img src={url} alt={name ?? ""} className="size-full object-cover" loading="lazy" />
      ) : (
        <span aria-hidden>{initials(name)}</span>
      )}
    </span>
  );
}
