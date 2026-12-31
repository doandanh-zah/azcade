import { editorPath, useCreatePath } from "../paths";
import { useState, useRef } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { useStore, useUi } from "../../state/store";
import { gameApi } from "../../services/api";
import { Button, Panel } from "../../components/ui";
import { GameTable, matchesFilter } from "../GameTable";

function Create() {
  const fileInput = useRef<HTMLInputElement>(null);
  const generated = useRef("");
  const [saving, setSaving] = useState(false);
  const [apk, setApk] = useState(false);
  const [name, setName] = useState(""),
    [category, choose] = useState(""),
    [build, file] = useState(""),
    [error, report] = useState("");
  const nav = useNavigate();
  return (
    <>
      <Link to="/studio/games">← Your games</Link>
      <h1>Create a game</h1>
      <p className="muted">
        Start a draft. You can change everything later. No SDK needed.
      </p>
      <nav className="segments" aria-label="Create game with">
        {["Game name", "Upload APK"].map((label, i) => (
          <button
            key={label}
            aria-pressed={apk === Boolean(i)}
            onClick={() => setApk(Boolean(i))}
          >
            {label}
          </button>
        ))}
      </nav>
      <form
        className="panel grid gap-5 create-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (name.trim().length < 2 || (apk && (!build || error))) return;
          if (saving) return;
          setSaving(true);
          try {
            const game = await gameApi.create(
              name.trim(),
              category,
              apk ? build : undefined,
            );
            nav(editorPath(game.id, apk ? "build" : "listing"));
          } finally {
            setSaving(false);
          }
        }}
      >
        <label className="field-label">
          Game name
          <input
            placeholder="e.g. Chill Night"
            value={name}
            required
            maxLength={60}
            minLength={2}
            onChange={(e) => {
              generated.current = "";
              setName(e.target.value);
            }}
          />
        </label>
        <label className="field-label">
          Category
          <select value={category} onChange={(e) => choose(e.target.value)}>
            <option value="">Choose later</option>
            {[
              "Arcade",
              "Action",
              "Adventure",
              "Puzzle",
              "Strategy",
              "Racing",
              "Rhythm",
              "Casual",
            ].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label className="field-label order-first" hidden={!apk}>
          Signed APK · up to 512 MiB
          <input
            type="file"
            ref={fileInput}
            accept=".apk"
            onChange={(e) => {
              const f = e.target.files?.[0];
              file("");
              report("");
              if (!f) return;
              if (
                !f.size ||
                f.size > 512 * 1024 * 1024 ||
                !f.name.toLowerCase().endsWith(".apk")
              ) {
                report("Choose an APK up to 512 MiB.");
                return;
              }
              file(f.name);
              if (!name || generated.current) {
                generated.current = f.name.slice(0, -4).slice(0, 60);
                setName(generated.current);
              }
            }}
          />
        </label>
        {apk && (
          <details className="order-first">
            <summary>Try a sample APK</summary>
            <div className="flex flex-wrap gap-2 mt-3">
              {[
                "night-market-1.0.0.apk",
                "chill-night-1.2.0.apk",
                "broken-export.apk",
              ].map((sample) => (
                <Button
                  type="button"
                  className="secondary"
                  key={sample}
                  aria-pressed={sample === build}
                  onClick={() => {
                    if (fileInput.current) fileInput.current.value = "";
                    const invalid = sample === "broken-export.apk";
                    file(invalid ? "" : sample);
                    report(
                      invalid
                        ? "This sample build is invalid. Choose a signed APK."
                        : "",
                    );
                    if (!name || generated.current) {
                      generated.current = invalid
                        ? ""
                        : sample.startsWith("night")
                          ? "Night Market"
                          : "Chill Night";
                      setName(generated.current);
                    }
                  }}
                >
                  {sample}
                </Button>
              ))}
            </div>
          </details>
        )}
        {apk && build && <p role="status">Selected build · {build}</p>}
        {apk && error && <p role="alert">{error}</p>}
        <Button
          disabled={
            saving || (apk && (!!error || !build)) || name.trim().length < 2
          }
        >
          Create draft
        </Button>
      </form>
    </>
  );
}
function Games({ dashboard }: { dashboard: boolean }) {
  const store = useStore(),
    ui = useUi();
  const createPath = useCreatePath();
  const changed = store.games.find((g) => g.status === "Changes requested");
  const feedback = store.feedback
    .filter((f) => f.gameId === changed?.id)
    .at(-1);
  const chill = changed?.id === "chill-night";
  const media = feedback ? feedback.areas.includes("Media") : chill;
  const target = media
    ? "media"
    : feedback?.areas.includes("Build")
      ? "build"
      : "listing";
  return (
    <>
      <div className="phone-line">
        <h1>{dashboard ? "Your games" : "Games"}</h1>
        <Link className="ui-button" to={createPath}>
          Create game
        </Link>
      </div>
      {dashboard && changed && (
        <section className="revision-notice" aria-label="Changes requested">
          <div className="revision-icon" aria-hidden="true">
            {changed.icon ? (
              <img alt="" src={changed.icon} />
            ) : (
              changed.name.charAt(0).toUpperCase()
            )}
          </div>
          <div className="revision-text">
            <strong>{changed.name}</strong>{" "}
            <small>v{changed.revision || 1} · changes requested</small>
            <p>
              {feedback?.note ||
                (chill
                  ? "Replace marketing screenshots with gameplay"
                  : "Review the requested changes before submitting again.")}
            </p>
            {chill && <div>v2 stays live while you fix it.</div>}
          </div>
          <Link
            className="ui-button"
            to={editorPath(changed.id, target)}
            onClick={() => store.select(changed.id)}
          >
            {media && !feedback ? "Fix screenshots" : "View feedback"}
          </Link>
        </section>
      )}
      {dashboard && (
        <nav className="segments filters" aria-label="Game status">
          {["All", "Live", "In review", "Draft"].map((f) => (
            <button
              key={f}
              aria-pressed={ui.filter === f}
              onClick={() => ui.setFilter(f)}
            >
              {f}
              <small>
                {store.games.filter((g) => matchesFilter(g, f)).length}
              </small>
            </button>
          ))}
        </nav>
      )}
      <GameTable dashboard={dashboard} />
      {dashboard && (
        <>
          <h2>Recent activity</h2>
          {store.games
            .slice()
            .reverse()
            .map((g) => (
              <div className="phone-line" key={g.id}>
                <Link to={editorPath(g.id)} onClick={() => store.select(g.id)}>
                  {g.name}
                </Link>
                <small>{g.status}</small>
              </div>
            ))}
        </>
      )}
    </>
  );
}
function Tools() {
  const [message, notify] = useState("");
  const command = "azcade link --package com.your.game";
  return (
    <>
      <h1>Builder tools</h1>
      <p className="muted">Optional integrations for your release workflow</p>
      <Panel className="my-4">
        <h2>Publish from your editor</h2>
        <code>{command}</code>
        <div className="flex gap-2 flex-wrap mt-4">
          <Button
            className="secondary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(command);
                notify("Copied");
              } catch {
                notify("Select the command to copy it manually.");
              }
            }}
          >
            Copy
          </Button>
          <Button
            onClick={() => notify("CLI connection requires the backend.")}
          >
            Connect CLI
          </Button>
        </div>
        <p role="status">{message}</p>
      </Panel>
      <h2>What an agent can do</h2>
      {[
        ["inspect_build", "Read the package and signature."],
        ["prepare_revision", "Preview changes."],
        ["upload_build", "Upload a signed build."],
        ["validate_revision", "Check for missing items."],
        ["submit_for_review", "Submit an authorized revision."],
        ["get_review", "Read review feedback."],
      ].map(([cmd, d]) => (
        <details key={cmd}>
          <summary>{cmd}</summary>
          <p>{d}</p>
        </details>
      ))}
      <h2>In-game SDK</h2>
      <p className="muted">
        Unity and Godot integrations are in development. No SDK is needed to
        publish.
      </p>
    </>
  );
}
const metrics = [
  {
    title: "AZCADE catalog installs",
    unit: "",
    note: "Last 30 days · 1,336 installs",
    labels: Array.from({ length: 30 }, (_, i) =>
      i < 10 ? "Nov " + (21 + i) : "Dec " + (i - 9),
    ),
    values: [
      33, 36, 19, 26, 34, 38, 22, 55, 44, 38, 34, 54, 50, 28, 46, 36, 55, 35,
      52, 50, 39, 35, 71, 73, 40, 54, 75, 46, 56, 62,
    ],
  },
  {
    title: "Verified rounds",
    unit: "",
    note: "Last 8 weeks · 14,400 rounds",
    labels: Array.from({ length: 8 }, (_, i) => "Week " + (i + 1)),
    values: [1455, 1838, 1446, 1427, 1693, 2325, 1971, 2245],
  },
  {
    title: "Season Pass developer pool",
    unit: "%",
    note: "Your share · 18.4%",
    labels: ["Chill Night", "Pixel Courier", "All other games"],
    values: [11.7, 6.7, 81.6],
  },
  {
    title: "Paid games and in-game purchases",
    unit: "",
    note: "Your share · 2,065",
    labels: ["Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    values: [172, 338, 362, 374, 396, 423],
  },
];
function Payouts() {
  const { wallet, setWallet } = useStore();
  const [value, set] = useState(wallet);
  return (
    <>
      <h1>Analytics & payouts</h1>
      <Panel>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            setWallet(value.trim());
          }}
        >
          <label className="field-label">
            Payout wallet
            <input
              placeholder="Demo wallet address"
              value={value}
              onChange={(e) => set(e.target.value)}
              required
            />
          </label>
          <Button disabled={!value.trim()}>
            {wallet ? "Save changes" : "Add payout wallet"}
          </Button>
          {wallet && <p role="status">Saved locally · {wallet}</p>}
        </form>
      </Panel>
      <h2>How payouts work</h2>
      <p className="muted">
        After Season 0 · USDC or SOL. You keep 85% on Standard or 70% on
        Full-Service.
      </p>
      <div className="grid gap-5 mt-6 xl:grid-cols-2">
        {metrics.map(({ title, unit, values, labels, note }) => (
          <Panel key={title}>
            <h2>{title}</h2>
            <p className="muted">{note} · MOCK</p>
            <div className="flex items-end gap-1 h-32 my-4" aria-hidden="true">
              {values.map((n, i) => (
                <div
                  className="flex-1 rounded-t bg-red-500 hover:brightness-125"
                  key={i}
                  title={labels[i] + " · " + n + unit}
                  style={{ height: (100 * n) / Math.max(...values) + "%" }}
                />
              ))}
            </div>
            <div className="muted flex justify-between">
              <span>{labels[0]}</span>
              <span>{labels.at(-1)}</span>
            </div>
            <details>
              <summary>Show table</summary>
              <table className="w-full text-left">
                <thead>
                  <tr>
                    <th>Period or game</th>
                    <th className="text-right">{title}</th>
                  </tr>
                </thead>
                <tbody>
                  {values.map((n, i) => (
                    <tr key={i}>
                      <td className="py-1">{labels[i]}</td>
                      <td className="text-right">
                        {n.toLocaleString("en-US")}
                        {unit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          </Panel>
        ))}
      </div>
    </>
  );
}
export default function Studio() {
  const createPath = useCreatePath();
  const page = useLocation().pathname.split("/").pop();
  return (
    <div className="compact-studio">
      <main>
        {page === "first-run" ? (
          <>
            <h1>Create your first game</h1>
            <p className="muted mb-5">Start with a name or a signed APK.</p>
            <Link className="ui-button" to={createPath}>
              Create draft
            </Link>
            <h2>What you need</h2>
            <Panel>
              A signed APK up to 512 MiB, an icon, key art, a gameplay
              screenshot and a short description.
            </Panel>
            <Link className="block my-6" to="/#how">
              Read the publishing guide →
            </Link>
          </>
        ) : page === "create" ? (
          <Create />
        ) : page === "tools" ? (
          <Tools />
        ) : page === "payouts" ? (
          <Payouts />
        ) : (
          <Games dashboard={page === "dashboard"} />
        )}
      </main>
    </div>
  );
}
