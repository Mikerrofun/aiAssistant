import { cn } from "@/shared/lib/cn";

const DEFAULT_HEIGHTS = [
  0.3, 0.55, 0.4, 0.75, 0.5, 0.95, 0.45, 0.7, 0.35, 0.85, 0.6, 1, 0.5, 0.8, 0.4, 0.65, 0.3, 0.9,
  0.55, 0.75, 0.45, 1, 0.6, 0.85, 0.35, 0.7, 0.5, 0.9, 0.4, 0.65, 0.3, 0.8, 0.5,
];

export function Waveform({
  active = true,
  tone = "success",
  className,
  maxHeight = 44,
}: {
  active?: boolean;
  tone?: "success" | "primary" | "muted";
  className?: string;
  maxHeight?: number;
}) {
  const toneClass =
    tone === "success" ? "bg-success" : tone === "primary" ? "bg-primary" : "bg-border-strong";

  return (
    <div
      aria-hidden="true"
      className={cn("flex items-center justify-center gap-[3px]", className)}
    >
      {DEFAULT_HEIGHTS.map((height, index) => (
        <span
          key={index}
          className={cn("w-[3px] rounded-full", toneClass, active && "wave-bar")}
          style={{
            height: `${Math.max(6, Math.round(height * maxHeight))}px`,
            animationDelay: `${(index % 9) * 0.09}s`,
            animationDuration: `${0.9 + (index % 4) * 0.12}s`,
          }}
        />
      ))}
    </div>
  );
}
