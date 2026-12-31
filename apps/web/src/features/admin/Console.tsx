import { useQuery } from "@tanstack/react-query";
import { gameApi } from "../../services/api";
import { useState, useEffect, useRef } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { logo, Button, Panel } from "../../components/ui";
import { Preview, GameSummary, Artwork } from "../editor/Editor";
import { useStore } from "../../state/store";
import type { Game } from "../../types";
const filters = [
  "Needs review",
  "Appeals",
  "Changes requested",
  "Live",
  "Approved & publishing",
];
const matches = (g: Game, i: number) =>
  [
    g.status === "In review",
    !!g.appeal,
    g.status === "Changes requested",
    g.status === "Live" || g.id === "chill-night",
    false,
  ][i];
const templates = {
  Screenshots: "Replace the marketing screenshots with in-game captures.",
  Description: "Describe the gameplay more clearly.",
  "Build crashes": "Fix the crash on launch and resubmit the build.",
  Rights: "Confirm that you have permission to use all assets.",
  Policy: "Review the publishing requirements and update the listing.",
};
function Feedback({ game }: { game: Game }) {
  const ref = useRef<HTMLDialogElement>(null),
    nav = useNavigate(),
    store = useStore();
  const [note, setNote] = useState(""),
    [areas, set] = useState(["Store listing"]),
    [reason, pick] = useState("");
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={() => nav("/admin/inspect?game=" + game.id)}
      className="feedback-dialog"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!note.trim() || !areas.length) return;
          store.sendFeedback({
            gameId: game.id,
            areas,
            reasons: reason ? [reason] : [],
            note: note.trim(),
          });
          store.updateGame(game.id, { appeal: undefined });
          nav("/admin/queue?filter=2");
        }}
      >
        <h2>
          Request changes to {game.name} v{game.revision || 1}
        </h2>
        <p className="muted">
          Sent to {game.maker || "the builder"}, the game owner. They see your
          note exactly as written.
        </p>
        <h3>
          Start from a template{" "}
          <small className="muted">(fills in the note)</small>
        </h3>
        <div className="flex flex-wrap gap-2">
          {Object.entries(templates).map(([k, v]) => (
            <button
              key={k}
              type="button"
              className="outline-link"
              aria-pressed={reason === k}
              onClick={() => {
                pick(k);
                setNote(v);
                set([
                  k === "Screenshots"
                    ? "Media"
                    : k === "Build crashes"
                      ? "Build"
                      : "Store listing",
                ]);
              }}
            >
              {k}
            </button>
          ))}
        </div>
        <h3>What needs to change</h3>
        <div className="flex gap-3">
          {["Store listing", "Media", "Build"].map((a) => (
            <label className="outline-link" key={a}>
              <input
                type="checkbox"
                checked={areas.includes(a)}
                onChange={() =>
                  set(
                    areas.includes(a)
                      ? areas.filter((x) => x !== a)
                      : [...areas, a],
                  )
                }
              />{" "}
              {a}
            </label>
          ))}
        </div>
        <label className="field-label my-5">
          Note to the builder (required, {note.length} / 1000)
          <textarea
            required
            maxLength={1000}
            rows={5}
            value={note}
            onChange={(e) => {
              pick("");
              setNote(e.target.value);
            }}
          />
        </label>
        <div className="next-note">
          <strong>What happens next</strong>
          <p>
            • The builder can fix v{game.revision || 1} and submit a new
            revision.
          </p>
          <p>• Players see no change to the current release.</p>
          <p>
            • The resubmission comes back to this queue with your note attached.
          </p>
        </div>
        <footer>
          <Link
            to={"/admin/inspect?game=" + game.id}
            className="outline-link ml-auto"
          >
            Cancel
          </Link>
          <Button disabled={!areas.length || !note.trim()}>
            Send feedback
          </Button>
        </footer>
      </form>
    </dialog>
  );
}
function Queue({ filter }: { filter: number }) {
  const store = useStore(),
    nav = useNavigate();
  const [tab, pick] = useState(0),
    [oldest, order] = useState(true);
  const { data } = useQuery({
    queryKey: [
      "review-games",
      store.games.map((g) => [g.id, g.name, g.status, g.revision, g.appeal]),
    ],
    queryFn: gameApi.list,
    placeholderData: store.games,
    gcTime: 0,
  });
  const list = (data || store.games).filter((g) => matches(g, filter));
  const groups = [
    list,
    list.filter((g) => (g.revision || 1) === 1),
    list.filter((g) => (g.revision || 1) > 1),
  ];
  const rows = [...groups[tab]].sort(
    (a, b) => (wait(b) - wait(a)) * (oldest ? 1 : -1),
  );
  function wait(g: Game) {
    return g.id === "rook-rush" ? 24 : g.id === "neon-garden" ? 2 : 0;
  }
  function inspect(g: Game) {
    store.select(g.id);
    nav("/admin/inspect?game=" + g.id);
  }
  return (
    <>
      <h1>{filters[filter]}</h1>
      <div className="queue-tabs">
        {["All", "New", "Resubmitted"].map((t, i) => (
          <button key={t} aria-pressed={tab === i} onClick={() => pick(i)}>
            {t} {groups[i].length}
          </button>
        ))}
        <button className="ml-auto" onClick={() => order(!oldest)}>
          {oldest ? "Longest" : "Shortest"} wait first
        </button>
      </div>
      <table className="ui-table queue-table">
        <thead>
          <tr>
            <th>Game and revision</th>
            <th>Waiting</th>
            <th>Automated checks</th>
            <th>Reviewer</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((x) => (
            <tr key={x.id} onClick={() => inspect(x)}>
              <td>
                <button
                  aria-label={"Inspect revision " + x.name}
                  className="flex items-center gap-3 text-left"
                >
                  <Artwork game={x} icon src={x.icon} />
                  <div>
                    <b>{x.name}</b>{" "}
                    <span className="muted">v{x.revision || 1}</span>
                    <p>
                      {filter === 0
                        ? (x.revision || 1) > 1
                          ? "Resubmission · New APK"
                          : "New game"
                        : filters[filter]}
                    </p>
                  </div>
                </button>
              </td>
              <td>{wait(x) === 24 ? "1d" : wait(x) ? "2h" : "Now"}</td>
              <td className="text-emerald-400">
                {x.build ? "✓ Checks passed" : "Pending"}
              </td>
              <td>{x.id === "rook-rush" ? "Assigned to you" : "Unassigned"}</td>
              <td>›</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="muted my-6">No matching submissions.</p>}
    </>
  );
}
function Inspect({ g }: { g: Game }) {
  const [page, toggle] = useState(false),
    [detail, details] = useState(false);
  const nav = useNavigate(),
    store = useStore();
  const isRook = g.id === "rook-rush",
    v = g.revision || 1;
  const note =
    store.feedback.filter((f) => f.gameId === g.id).at(-1)?.note ||
    (isRook
      ? "The build crashed on launch during review on a Seeker. Please fix the crash and upload a new build."
      : "No previous feedback.");
  const next = (delta: number) => {
    const list = store.games.filter((x) => x.status === "In review");
    if (!list.length) return;
    const target =
      list[
        (list.findIndex((x) => x.id === g.id) + delta + list.length) %
          list.length
      ];
    store.select(target.id);
    nav("/admin/inspect?game=" + target.id);
  };
  return (
    <>
      <Link className="muted" to="/admin/queue">
        ← Needs review
      </Link>
      <div className="heading-v2">
        <Artwork game={g} icon src={g.icon} />
        <div>
          <h2 className="!mb-0">
            {g.name} · v{v}
          </h2>
          <small className="muted">
            {g.maker || "Builder"} · Season 0 (free) · submitted{" "}
            {isRook ? "1d ago" : "recently"}
          </small>
        </div>
        <span className="status-v2 ml-auto">{g.status}</span>
      </div>
      <div className="revision-facts">
        <span>Version</span>
        <p>
          v{v} · {g.status === "Live" ? "published" : "first release"}
        </p>
        <span>Last time</span>
        <p>
          {isRook && v === 2
            ? "v1 was returned: Fix the crash on launch and upload a new build"
            : note}
        </p>
        <span>New in this version</span>
        <p>{v > 1 ? "The builder changed the build" : "New game"}</p>
      </div>
      {g.appeal && <p className="feedback-v2">Appeal · {g.appeal}</p>}
      <div className="inspect-grid">
        <section>
          <div className="flex items-center gap-3 mb-4">
            <b>How players see it</b>
            {["Listing", "Game page"].map((label, i) => (
              <button
                className="outline-link"
                key={label}
                aria-pressed={page === !!i}
                onClick={() => toggle(!!i)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="device">
            <div className="flex justify-between">
              <span>Azcade Lobby</span>
              <span>9:41</span>
            </div>
            <h3>{page ? g.name : "New on Seeker"}</h3>
            <div className="device-card">
              <Artwork game={g} src={g.cover || g.media?.[0]} />
              <section>
                <b>{g.name}</b>
                <p>{g.description}</p>
                <small>
                  {g.maker || "Your studio"} · {g.category}
                </small>
              </section>
            </div>
            <div className="flex gap-2 mt-3">
              {[0, 1].map((i) =>
                g.media?.[i] ? (
                  <img
                    className="w-[48%] object-cover rounded-xl"
                    alt={"Gameplay " + (i + 1)}
                    key={i}
                    src={g.media[i]}
                  />
                ) : (
                  <div className="device-slot" key={i} />
                ),
              )}
            </div>
            {page && (
              <p className="mt-5">
                About this game
                <br />
                {g.description}
              </p>
            )}
          </div>
        </section>
        <section className="inspect-facts">
          <h3>Your note on v{Math.max(1, v - 1)}</h3>
          <blockquote>{note}</blockquote>
          <p>
            {v > 1
              ? "The builder changed the build. You decide if it is enough."
              : "First submission."}
          </p>
          <h3>Build and checks</h3>
          {[
            ["File", g.build],
            ["Version", isRook ? "2.3.1 (23)" : "—"],
            ["Package", isRook ? "com.quietpawn.rookrush" : "—"],
            ["Size", isRook ? "45.0 MiB" : "—"],
          ].map(([k, val]) => (
            <div className="fact-line" key={k}>
              {k}
              <code>{val || "—"}</code>
            </div>
          ))}
          <p className="mt-4">
            {g.build
              ? "✓ File validation · ✓ Signature · ✓ Security scan"
              : "No build selected"}
          </p>
          <button
            className="float-right text-[#ff8579]"
            onClick={() => details(!detail)}
          >
            Test on device
          </button>
          <p className="muted mt-2">Content review is your decision.</p>
          {detail && (
            <p role="status">
              Device testing is unavailable in this local demo.
            </p>
          )}
          <h3>Live vs this revision</h3>
          <p>
            {g.status === "Live"
              ? "Live in local preview."
              : g.id === "chill-night"
                ? "The prior version remains live."
                : "First submission, nothing live yet."}
          </p>
        </section>
      </div>
      <footer>
        <div>
          <b>
            {g.name} · v{v}
          </b>
          <div className="muted">
            <button aria-label="Previous submission" onClick={() => next(-1)}>
              ‹ Previous
            </button>{" "}
            ·{" "}
            <button aria-label="Next submission" onClick={() => next(1)}>
              Next ›
            </button>
          </div>
        </div>
        <Link
          className="outline-link ml-auto"
          to={"/admin/request-changes?game=" + g.id}
        >
          Request changes
        </Link>
        <Button
          disabled={g.status === "Live"}
          onClick={() => {
            store.updateGame(g.id, { status: "Live", appeal: undefined });
            nav("/admin/queue?filter=3");
          }}
        >
          Approve &amp; publish
        </Button>
      </footer>
    </>
  );
}
export default function Console({
  view,
}: {
  view: "queue" | "inspect" | "feedback";
}) {
  const store = useStore(),
    nav = useNavigate(),
    [params] = useSearchParams();
  const filter = Number(params.get("filter")) || 0;
  const g =
    store.games.find((x) => x.id === params.get("game")) ||
    store.games.find(
      (x) => x.id === store.selectedId && x.status === "In review",
    ) ||
    store.games.find((x) => x.status === "In review") ||
    store.games[0];
  return (
    <div className="desk-v2 admin-v2">
      <header>
        <Link to="/">
          <img width="88" src={logo} alt="AZCADE" />
        </Link>
        <Link to="/admin/queue">Review console</Link>
        <span className="outline-link text-xs">Admin session (MOCK)</span>
        <small className="ml-auto">reviewer@azcade.example · Admin</small>
        <button
          className="outline-link"
          onClick={() => {
            store.signOut();
            nav("/admin/sign-in");
          }}
        >
          Sign out
        </button>
      </header>
      <div className="console-layout">
        <nav>
          <select
            className="queue-picker ui-input"
            aria-label="Review queue"
            value={filter}
            onChange={(e) => nav("/admin/queue?filter=" + e.target.value)}
          >
            {[0, 1, 4, 2, 3].map((i) => (
              <option key={i} value={i}>
                {filters[i]} ({store.games.filter((a) => matches(a, i)).length})
              </option>
            ))}
          </select>
          {[0, 1, 4, 2, 3].map((i) => (
            <Link
              key={i}
              className={filter === i ? "active" : ""}
              to={"/admin/queue?filter=" + i}
            >
              <span>{filters[i]}</span>
              <small>{store.games.filter((a) => matches(a, i)).length}</small>
            </Link>
          ))}
        </nav>
        <main>
          {view === "queue" ? (
            <Queue key={filter} filter={filter} />
          ) : (
            <Inspect g={g} key={g.id} />
          )}
          {view === "feedback" && <Feedback game={g} />}
        </main>
      </div>
    </div>
  );
}
