import type { ReactNode, ButtonHTMLAttributes } from "react";
import { Link, NavLink } from "react-router-dom";
import {
  LayoutDashboard,
  Gamepad2,
  ChartNoAxesCombined,
  Wrench,
  UserRound,
  ChevronLeft,
  ShieldCheck,
} from "lucide-react";
export const logo = "/assets/b60b3ec4979d9868.png";
export function Button({
  children,
  className = "",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button {...rest} className={"ui-button " + className}>
      {children}
    </button>
  );
}
export function Panel({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <section className={"panel " + className}>{children}</section>;
}
export function Shell({
  children,
  admin = false,
}: {
  children: ReactNode;
  admin?: boolean;
}) {
  const menu = admin
    ? ([
        ["/admin/queue", "Review queue", ShieldCheck],
        ["/admin/inspect", "Inspect revision", Gamepad2],
      ] as const)
    : ([
        ["/studio/dashboard", "Dashboard", LayoutDashboard],
        ["/studio/games", "Games", Gamepad2],
        ["/studio/payouts", "Analytics & payouts", ChartNoAxesCombined],
        ["/studio/tools", "Builder tools", Wrench],
        ["/studio/account", "Account", UserRound],
      ] as const);
  return (
    <div className="app-shell">
      <aside className="shell-nav">
        <Link to="/" className="flex items-center gap-3 mb-8">
          <img src={logo} width="98" alt="AZCADE" />
          <span>{admin ? "Review" : "Studio"}</span>
        </Link>
        <nav>
          {menu.map(([to, label, Icon]) => (
            <NavLink key={to} to={to}>
              <Icon size={19} />
              {label}
            </NavLink>
          ))}
        </nav>
        <Link className="mt-auto flex items-center gap-2 text-sm" to="/">
          <ChevronLeft size={16} />
          View the store
        </Link>
      </aside>
      <main className="shell-content">{children}</main>
    </div>
  );
}
