import { NavLink, Outlet } from "react-router-dom";

const navItems = [
  { to: "/", label: "Overview", end: true },
  { to: "/trend", label: "Trend" },
  { to: "/compare", label: "Compare" },
];

export function Shell() {
  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-[var(--color-border)] backdrop-blur sticky top-0 z-10 bg-[rgba(6,8,13,0.8)]">
        <div className="max-w-[1400px] mx-auto px-8 py-5 flex items-end justify-between">
          <div className="flex items-baseline gap-6">
            <NavLink to="/" className="font-display text-2xl tracking-tight">
              <span className="text-[var(--color-accent)]">geo</span>
              <span className="text-[var(--color-text)]">bench</span>
              <span className="text-[var(--color-text-muted)] text-base ml-2">/ dash</span>
            </NavLink>
          </div>
          <nav className="flex items-center gap-1">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  [
                    "px-4 py-2 text-xs uppercase tracking-[0.2em] transition-colors",
                    isActive
                      ? "text-[var(--color-accent)] border-b border-[var(--color-accent)]"
                      : "text-[var(--color-text-muted)] hover:text-[var(--color-text)] border-b border-transparent",
                  ].join(" ")
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>
      <main className="flex-1 max-w-[1400px] w-full mx-auto px-8 py-10">
        <Outlet />
      </main>
      <footer className="border-t border-[var(--color-border)] py-4">
        <div className="max-w-[1400px] mx-auto px-8 flex justify-between text-[10px] uppercase tracking-[0.3em] text-[var(--color-text-muted)]">
          <span>local · read-only</span>
          <span>port 5173 → api 5174</span>
        </div>
      </footer>
    </div>
  );
}
