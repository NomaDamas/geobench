import { GitCompareArrows, LayoutDashboard, TrendingUp } from "lucide-react";
import { NavLink, Outlet } from "react-router-dom";

const navItems = [
  { to: "/", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/trend", label: "Trends", icon: TrendingUp, end: false },
  { to: "/compare", label: "Compare", icon: GitCompareArrows, end: false },
];

export function Shell() {
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-[220px] shrink-0 flex-col border-r border-[var(--color-border)] bg-[var(--color-canvas)] px-3 py-5 md:flex">
        <NavLink to="/" className="flex items-center gap-2.5 px-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-[13px] font-bold text-black">
            G
          </span>
          <span className="text-[14px] font-semibold tracking-tight">
            geobench
          </span>
          <span className="rounded-full border border-[var(--color-border)] px-1.5 py-px text-[10px] font-medium text-[var(--color-text-muted)]">
            GEO
          </span>
        </NavLink>

        <nav className="mt-7 flex flex-col gap-0.5">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                [
                  "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors",
                  isActive
                    ? "bg-[var(--color-surface-2)] text-[var(--color-text)]"
                    : "text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] hover:text-[var(--color-text)]",
                ].join(" ")
              }
            >
              <item.icon size={15} strokeWidth={2} />
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="mt-auto space-y-3 px-2.5">
          <div className="flex items-center gap-2 text-[11px] text-[var(--color-text-muted)]">
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--color-success)] opacity-60" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-[var(--color-success)]" />
            </span>
            local · read-only API
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)]">
            Generative Engine
            <br />
            Optimization benchmark
          </div>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-10 flex h-12 items-center justify-between border-b border-[var(--color-border)] bg-[rgba(10,10,10,0.85)] px-6 backdrop-blur md:hidden">
          <NavLink to="/" className="text-[14px] font-semibold">
            geobench
          </NavLink>
          <nav className="flex gap-4 text-[13px] text-[var(--color-text-secondary)]">
            {navItems.map((item) => (
              <NavLink key={item.to} to={item.to} end={item.end}>
                {item.label}
              </NavLink>
            ))}
          </nav>
        </header>
        <main className="mx-auto w-full max-w-[1280px] px-6 py-8 lg:px-10">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
