import { Suspense, useEffect, useRef } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import {
  Gamepad2,
  ChartNoAxesCombined,
  Wrench,
  UserRound,
  BookOpen,
  ArrowLeft,
  Menu,
  X,
} from "lucide-react";
import { logo } from "../components/ui";
import { useStore } from "../state/store";

function DashboardIcon() {
  return (
    <img alt="" width="20" height="20" src="/assets/180ae70fcba28d14.svg" />
  );
}
const items = [
  ["dashboard", "Dashboard", DashboardIcon],
  ["games", "Games", Gamepad2],
  ["payouts", "Analytics & payouts", ChartNoAxesCombined],
  ["tools", "Builder tools", Wrench],
  ["account", "Account", UserRound],
] as const;
function Brand() {
  return (
    <Link className="studio-brand" to="/studio/dashboard">
      <img src={logo} width="92" alt="AZCADE" />
      Studio
    </Link>
  );
}
function Sidebar() {
  const { pathname } = useLocation();
  const count = useStore((s) => s.games.length);
  const current =
    pathname.startsWith("/editor/") || pathname === "/studio/create"
      ? "games"
      : pathname.split("/").pop();
  return (
    <nav className="studio-nav" aria-label="Studio">
      {items.map(([path, label, Icon]) => (
        <Link
          key={path}
          to={"/studio/" + path}
          aria-current={current === path ? "page" : undefined}
        >
          <Icon size={18} />
          {label}
          {path === "games" && <small>{count}</small>}
        </Link>
      ))}
      <Link className="guide" to="/#how">
        <BookOpen size={18} />
        Publishing guide
      </Link>
      <Link to="/">
        <ArrowLeft size={18} />
        View the store
      </Link>
    </nav>
  );
}
export default function StudioLayout() {
  const drawer = useRef<HTMLDialogElement>(null);
  const location = useLocation();
  useEffect(() => {
    drawer.current?.close();
  }, [location]);
  useEffect(() => {
    const wide = matchMedia("(min-width: 901px)");
    const close = () => drawer.current?.close();
    wide.addEventListener("change", close);
    return () => wide.removeEventListener("change", close);
  }, []);
  return (
    <div className="studio-shell">
      <aside className="studio-side">
        <Brand />
        <Sidebar />
      </aside>
      <header className="studio-bar">
        <Brand />
        <button
          aria-label="Open menu"
          onClick={() => drawer.current?.showModal()}
        >
          <Menu />
        </button>
      </header>
      <dialog
        className="studio-drawer"
        aria-label="Studio menu"
        ref={drawer}
        onClick={(e) => {
          if (
            e.target === e.currentTarget ||
            (e.target as Element).closest("a")
          )
            drawer.current?.close();
        }}
      >
        <div>
          <header className="studio-bar">
            <Brand />
            <button
              aria-label="Close menu"
              onClick={() => drawer.current?.close()}
            >
              <X />
            </button>
          </header>
          <Sidebar />
        </div>
      </dialog>
      <div className="studio-content">
        <Suspense
          fallback={
            <p role="status" className="p-6">
              Loading AZCADE…
            </p>
          }
        >
          <Outlet />
        </Suspense>
      </div>
    </div>
  );
}
