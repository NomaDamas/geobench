import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Info,
  Minus,
  OctagonAlert,
} from "lucide-react";
import type { ReactNode } from "react";

export function Card({
  children,
  className = "",
  hover = false,
}: {
  children: ReactNode;
  className?: string;
  hover?: boolean;
}) {
  return (
    <div className={`card ${hover ? "card-hover" : ""} ${className}`}>
      {children}
    </div>
  );
}

export function SectionHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-end justify-between gap-4">
      <div>
        <h2 className="text-[15px] font-semibold tracking-tight text-[var(--color-text)]">
          {title}
        </h2>
        {subtitle ? (
          <p className="mt-0.5 text-[12.5px] text-[var(--color-text-muted)]">
            {subtitle}
          </p>
        ) : null}
      </div>
      {action}
    </div>
  );
}

const STATUS_TONES: Record<string, string> = {
  success: "border-[#1d3a2a] bg-[#102318] text-[var(--color-success)]",
  partial_success: "border-[#41320f] bg-[#241c08] text-[var(--color-warning)]",
  cost_capped: "border-[#41320f] bg-[#241c08] text-[var(--color-warning)]",
  failed: "border-[#46191b] bg-[#270e0f] text-[var(--color-danger)]",
};

export function StatusBadge({ status }: { status: string }) {
  const tone =
    STATUS_TONES[status] ??
    "border-[var(--color-border)] bg-[var(--color-surface-2)] text-[var(--color-text-secondary)]";
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-[1px] text-[11px] font-medium ${tone}`}
    >
      {status.replace(/_/g, " ")}
    </span>
  );
}

export function ModeBadge({ mode }: { mode: string }) {
  return (
    <span className="inline-flex items-center rounded-full border border-[var(--color-border)] bg-[var(--color-surface-2)] px-2 py-[1px] text-[11px] font-medium text-[var(--color-text-secondary)]">
      {mode}
    </span>
  );
}

export function DeltaChip({
  value,
  format,
  goodWhenUp = true,
}: {
  value: number | null | undefined;
  format: (v: number) => string;
  goodWhenUp?: boolean;
}) {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return (
      <span className="inline-flex items-center gap-0.5 text-[11.5px] font-medium text-[var(--color-text-muted)]">
        <Minus size={11} /> n/a
      </span>
    );
  }
  const epsilon = 1e-9;
  const flat = Math.abs(value) < epsilon;
  const up = value > 0;
  const good = flat ? null : up === goodWhenUp;
  const color = flat
    ? "text-[var(--color-text-muted)]"
    : good
      ? "text-[var(--color-success)]"
      : "text-[var(--color-danger)]";
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-[11.5px] font-medium tabular ${color}`}
    >
      {flat ? (
        <Minus size={11} />
      ) : up ? (
        <ArrowUpRight size={12} />
      ) : (
        <ArrowDownRight size={12} />
      )}
      {format(value)}
    </span>
  );
}

export function Sparkline({
  values,
  color = "var(--color-accent)",
  width = 96,
  height = 28,
}: {
  values: Array<number | null>;
  color?: string;
  width?: number;
  height?: number;
}) {
  const points = values.filter((v): v is number => v !== null);
  if (points.length < 2) {
    return <div style={{ width, height }} />;
  }
  const min = Math.min(...points);
  const max = Math.max(...points);
  const range = max - min || 1;
  const step = width / (points.length - 1);
  const path = points
    .map((value, index) => {
      const x = index * step;
      const y = height - 3 - ((value - min) / range) * (height - 6);
      return `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const lastX = (points.length - 1) * step;
  const lastY =
    height - 3 - ((points[points.length - 1] - min) / range) * (height - 6);

  return (
    <svg width={width} height={height} aria-hidden className="overflow-visible">
      <title>trend</title>
      <path
        d={path}
        fill="none"
        stroke={color}
        strokeWidth={1.5}
        opacity={0.9}
      />
      <circle cx={lastX} cy={lastY} r={2.2} fill={color} />
    </svg>
  );
}

export function MeterBar({
  value,
  color = "var(--color-accent)",
  className = "",
}: {
  value: number | null;
  color?: string;
  className?: string;
}) {
  return (
    <div
      className={`h-[5px] w-full rounded-full bg-[var(--color-surface-3)] ${className}`}
    >
      <div
        className="h-full rounded-full transition-[width] duration-500"
        style={{
          width: `${Math.max(0, Math.min(1, value ?? 0)) * 100}%`,
          background: color,
        }}
      />
    </div>
  );
}

export function StackedBar({
  segments,
  height = 6,
}: {
  segments: Array<{ value: number; color: string; label: string }>;
  height?: number;
}) {
  const total = segments.reduce((sum, s) => sum + s.value, 0);
  return (
    <div
      className="flex w-full overflow-hidden rounded-full bg-[var(--color-surface-3)]"
      style={{ height }}
    >
      {total > 0
        ? segments
            .filter((s) => s.value > 0)
            .map((segment) => (
              <div
                key={segment.label}
                title={`${segment.label}: ${(segment.value * 100).toFixed(0)}%`}
                style={{
                  width: `${(segment.value / total) * 100}%`,
                  background: segment.color,
                }}
              />
            ))
        : null}
    </div>
  );
}

export function SeverityIcon({
  severity,
  size = 14,
}: {
  severity: "info" | "warning" | "critical";
  size?: number;
}) {
  if (severity === "critical") {
    return <OctagonAlert size={size} className="text-[var(--color-danger)]" />;
  }
  if (severity === "warning") {
    return (
      <AlertTriangle size={size} className="text-[var(--color-warning)]" />
    );
  }
  return <Info size={size} className="text-[var(--color-text-muted)]" />;
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`skeleton ${className}`} />;
}

export function LoadingPage() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-9 w-72" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-32" />
        ))}
      </div>
      <Skeleton className="h-80" />
    </div>
  );
}

export function EmptyState({
  title,
  detail,
  tone = "default",
}: {
  title: string;
  detail?: string;
  tone?: "default" | "danger";
}) {
  return (
    <Card className="flex flex-col items-center justify-center gap-2 px-8 py-16 text-center">
      <div
        className={`text-[15px] font-semibold ${tone === "danger" ? "text-[var(--color-danger)]" : ""}`}
      >
        {title}
      </div>
      {detail ? (
        <p className="max-w-md text-[13px] text-[var(--color-text-muted)]">
          {detail}
        </p>
      ) : null}
    </Card>
  );
}

export function ProviderDot({ color }: { color: string }) {
  return (
    <span
      className="inline-block h-2 w-2 shrink-0 rounded-full"
      style={{ background: color }}
    />
  );
}
