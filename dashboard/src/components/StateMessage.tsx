import type { ReactNode } from "react";

type Props = {
  title: string;
  detail?: ReactNode;
  tone?: "neutral" | "danger";
};

export function StateMessage({ title, detail, tone = "neutral" }: Props) {
  const accent =
    tone === "danger" ? "text-[var(--color-danger)]" : "text-[var(--color-accent)]";
  return (
    <div className="dash-card px-8 py-12 flex flex-col items-start gap-3">
      <div className={`text-[10px] uppercase tracking-[0.4em] ${accent}`}>
        {tone === "danger" ? "error" : "status"}
      </div>
      <div className="font-display text-3xl">{title}</div>
      {detail && <div className="text-sm text-[var(--color-text-muted)] max-w-xl">{detail}</div>}
    </div>
  );
}

export function LoadingShimmer({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="dash-card h-20 shimmer"
          style={{ animationDelay: `${i * 120}ms` }}
        />
      ))}
    </div>
  );
}
