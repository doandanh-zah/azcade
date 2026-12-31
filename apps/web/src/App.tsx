import { useEffect, useState, lazy, Suspense } from "react";
import {
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { ActionContext, type ActionHandler } from "./components/DesignControls";

import { useCreatePath } from "./features/paths";
import { useUi } from "./state/store";

import { games } from "./features/catalog";
import { Account } from "./features/Account";
import Listings from "./features/public/GameShelf";
const Listing = lazy(() => import("./features/public/Listing"));
const Editor = lazy(() => import("./features/editor/Editor"));
const Console = lazy(() => import("./features/admin/Console"));
const StaffLogin = lazy(() => import("./features/admin/StaffLogin"));
const SignIn = lazy(() => import("./features/auth/SignIn"));
const Landing = lazy(() => import("./design/01"));
import StudioLayout from "./features/StudioLayout";
const routes = [
  ["/", "01 Landing"],
  ["/listing", "Listing examples"],
  ["/listing/cinderstep-courier", "02 Listing page"],
  ["/studio/sign-in", "03 Sign in to Studio"],
  ["/studio/first-run", "04 Studio first run"],
  ["/studio/dashboard", "05 Dashboard"],
  ["/studio/games", "06 Your games"],
  ["/studio/create", "07 Create game"],
  ["/studio/tools", "08 Builder tools"],
  ["/studio/payouts", "09 Payouts"],
  ["/studio/account", "10 Account"],
  ["/editor/listing", "11 Editor · Listing"],
  ["/editor/media", "12 Editor · Media"],
  ["/editor/build", "13 Editor · Build"],
  ["/editor/review", "14 Editor · Review"],
  ["/admin/sign-in", "15 Admin sign in"],
  ["/admin/queue", "16 Review queue"],
  ["/admin/inspect", "17 Inspect revision"],
  ["/admin/request-changes", "18 Request changes modal"],
] as const;
const CompactHome = lazy(() => import("./features/responsive/Home"));
const CompactStudio = lazy(() => import("./features/responsive/Studio"));
function Screen() {
  const [available, setAvailable] = useState(
    document.documentElement.clientWidth,
  );
  useEffect(() => {
    const update = () => setAvailable(document.documentElement.clientWidth);
    const observer = new ResizeObserver(update);
    observer.observe(document.documentElement);
    return () => observer.disconnect();
  }, []);
  if (available < 1024) return <CompactHome />;
  return (
    <div className="screen-host" data-public="true">
      <div
        className="screen-viewport"
        style={{ width: 1294, zoom: available / 1294 }}
      >
        <Landing />
      </div>
    </div>
  );
}
function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const path = location.pathname;
  const [toast, setToast] = useState("");
  const ui = useUi();
  const createPath = useCreatePath();
  const say = (s: string) => setToast(s);
  function go(p: string) {
    navigate(p);
  }
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [path]);
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(""), 4200);
    return () => window.clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    if (path !== "/") return;
    const t = window.setInterval(() => {
      if (
        !document.hidden &&
        !matchMedia("(prefers-reduced-motion: reduce)").matches &&
        !document.activeElement?.matches(".slide-dot,.phone-dots button")
      )
        useUi.setState((s) => ({ slide: (s.slide + 1) % 5 }));
    }, 7500);
    return () => window.clearInterval(t);
  }, [path]);
  const handler: ActionHandler = (name, label, id, el) => {
    const l = label.replace(/\s+/g, " ").trim();
    const low = l.toLowerCase();
    const scroll = (node: string) =>
      document
        .querySelector('[data-node-id="' + node + '"]')
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    if (name.startsWith("Link - ")) {
      const g = games.find((g) => name.includes(g.title));
      if (g) go("/listing/" + g.slug);
      return;
    }
    if (low === "how it works") {
      scroll("3285:77");
      return;
    }
    if (low.includes("listing examples")) {
      go("/listing");
      return;
    }
    if (low.includes("view listing")) {
      go("/listing/" + games[ui.slide].slug);
      return;
    }
    if (low.includes("back to the store") || low.includes("view the store")) {
      go("/");
      return;
    }
    if (low === "sign in to studio") {
      go("/studio/sign-in");
      return;
    }
    if (low === "create game" || low === "start publishing") {
      go(createPath);
      return;
    }
    if (low === "explore studio") {
      document
        .getElementById("studio-tour")
        ?.scrollIntoView({ behavior: "smooth" });
      return;
    }
    if (low === "review console") {
      go("/admin/queue");
      return;
    }
    if (!l && el.querySelector("img")) {
      go("/");
      return;
    }
    say("This control is not connected to a backend in the demo.");
  };
  return (
    <ActionContext.Provider value={handler}>
      <Suspense
        fallback={
          <main className="p-8" role="status">
            Loading AZCADE…
          </main>
        }
      >
        <Routes>
          <Route path="/" element={<Screen />} />
          <Route path="/listing" element={<Listings />} />
          <Route path="/listing/:slug" element={<Listing />} />
          <Route path="/studio/sign-in" element={<SignIn />} />
          <Route element={<StudioLayout />}>
            {[
              "first-run",
              "dashboard",
              "games",
              "create",
              "tools",
              "payouts",
            ].map((page) => (
              <Route
                key={page}
                path={"/studio/" + page}
                element={<CompactStudio key={page} />}
              />
            ))}
            <Route path="/studio/account" element={<Account />} />
            {(["listing", "media", "build", "review"] as const).map((step) => (
              <Route
                key={step}
                path={"/editor/" + step + "/:gameId?"}
                element={<Editor key={step} step={step} />}
              />
            ))}
          </Route>
          <Route
            path="/editor"
            element={<Navigate to="/editor/listing" replace />}
          />
          <Route
            path="/admin"
            element={<Navigate to="/admin/sign-in" replace />}
          />
          <Route path="/admin/sign-in" element={<StaffLogin />} />
          <Route path="/admin/queue" element={<Console view="queue" />} />
          <Route path="/admin/inspect" element={<Console view="inspect" />} />
          <Route
            path="/admin/request-changes"
            element={<Console view="feedback" />}
          />
          <Route
            path="/pages"
            element={
              <main className="max-w-[850px] mx-auto p-4 sm:p-8">
                <h1 className="page-title">AZCADE Web · Prototype routes</h1>
                <p className="muted my-4">
                  Public Site · Builder Studio · Game Editor · Admin Review
                  Console
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {routes.map(([url, title]) => (
                    <Link
                      className="panel hover:brightness-125"
                      key={url}
                      to={url}
                    >
                      {title}
                    </Link>
                  ))}
                </div>
              </main>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
      {location.search.includes("demo=1") && (
        <details className="demo-tools">
          <summary>Web prototype · Pages</summary>
          <nav>
            {routes.map(([url, title]) => (
              <Link
                key={url}
                to={url}
                onClick={(e) =>
                  e.currentTarget.closest("details")?.removeAttribute("open")
                }
              >
                {title}
              </Link>
            ))}
          </nav>
        </details>
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </ActionContext.Provider>
  );
}
export default App;
