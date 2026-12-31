import { useState, useEffect } from "react";
import {
  Link,
  NavLink,
  useNavigate,
  useParams,
  Navigate,
  useLocation,
} from "react-router-dom";
import { Upload, Trash2, CheckCircle2, ArrowLeft } from "lucide-react";
import { useStore } from "../../state/store";
import { Button, Panel } from "../../components/ui";
import type { Game } from "../../types";
import { gameApi } from "../../services/api";
import { steps, checkGame, type Step } from "./checks";
import { editorPath } from "../paths";
export function Artwork({
  game,
  src,
  icon = false,
}: {
  game: Game;
  src?: string;
  icon?: boolean;
}) {
  return (
    <div
      className={"game-art " + (icon ? "icon-art" : "")}
      style={{
        background:
          game.id === "chill-night"
            ? "linear-gradient(137deg,#26391c,#a3da49 58%,#284937)"
            : "linear-gradient(140deg,#151b35,#335bcd 60%,#122241)",
      }}
    >
      {src ? <img src={src} alt={game.name} /> : <b>{game.name[0]}</b>}
    </div>
  );
}
export function Preview({ game }: { game: Game }) {
  return (
    <aside className="game-preview">
      <h3>How the card looks</h3>
      <div>
        <small>Azcade Lobby</small>
        <h4>New on Seeker</h4>
        <Artwork game={game} src={game.cover || game.media?.[0]} />
        <b>{game.name}</b>
        <p>{game.description || "Your short description"}</p>
        <small>
          {game.maker || "Your studio"} · {game.category || "Game"}
        </small>
      </div>
    </aside>
  );
}
export function GameSummary({ game: g }: { game: Game }) {
  return (
    <div className="summary-v2">
      <h3>Store listing</h3>
      {[
        ["Name", g.name],
        ["Short description", g.description],
        ["Category", g.category],
        ["Maker", g.maker],
      ].map(([key, v]) => (
        <div key={key}>
          {key}
          <b>{v || "—"}</b>
        </div>
      ))}
      <h3>Media</h3>
      <section className="flex gap-3">
        <Artwork game={g} icon src={g.icon} />
        <Artwork game={g} src={g.cover} />
        {g.media?.slice(0, 3).map((src, i) => (
          <Artwork key={i} game={g} src={src} />
        ))}
      </section>
      <h3>Build</h3>
      <div>
        APK file<b>{g.build || "No file selected"}</b>
      </div>
      <div>
        Status<b>{g.status}</b>
      </div>
    </div>
  );
}
async function thumbnail(file: File) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 10000000)
    throw Error("Choose a PNG, JPEG or WebP under 10 MB.");
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 720 / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/webp", 0.72);
}
export default function Editor({ step }: { step: Step }) {
  const { gameId } = useParams();
  const store = useStore();
  if (!gameId)
    return <Navigate to={editorPath(store.selectedId, step)} replace />;
  const game = store.games.find((x) => x.id === gameId);
  if (!game)
    return (
      <main>
        <h1>Game unavailable</h1>
        <Link to="/studio/games">Return to your games</Link>
      </main>
    );
  return <GameEditor key={gameId} g={game} step={step} />;
}
function GameEditor({ g, step }: { g: Game; step: Step }) {
  const store = useStore(),
    nav = useNavigate(),
    { hash } = useLocation();
  const path = (s: Step) => editorPath(g.id, s);
  const issues = checkGame(g);
  const [attempted, attempt] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const state = (s: Step) => {
    if (s === step && uploadError) return "Error";
    if (s === "media")
      return g.cover && g.icon && g.media?.length
        ? "Complete"
        : g.media?.length || g.icon || g.cover
          ? "Partial"
          : "Optional";
    if (s === "review")
      return g.status === "In review"
        ? "Submitted"
        : issues.length
          ? attempted
            ? "Needs fixes"
            : "Not ready"
          : "Ready";
    return issues.some((i) => i.step === s)
      ? attempted || hash
        ? "Needs fixes"
        : "Missing"
      : "Complete";
  };
  useEffect(() => {
    if (!hash) return;
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(hash.slice(1));
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [hash]);
  const [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [appeal, setAppeal] = useState(false);
  const update = (patch: Partial<Game>) => {
    try {
      store.updateGame(g.id, patch);
      setMessage("Saved locally");
    } catch {
      setMessage("Browser storage full. Remove an image and try again.");
    }
  };
  const feedback = store.feedback.filter((f) => f.gameId === g.id).at(-1);
  const index = steps.indexOf(step);
  function upload(kind: "icon" | "cover" | "media", label: string) {
    return (
      <label className="upload-v2">
        <Upload size={16} />
        {label}
        <input
          disabled={busy}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          multiple={kind === "media"}
          onChange={async (e) => {
            const files = Array.from(e.target.files || []);
            e.target.value = "";
            if (!files.length) return;
            setUploadError("");
            if (kind === "media" && files.length + (g.media?.length || 0) > 8) {
              setUploadError("Up to 8 screenshots.");
              return;
            }
            setBusy(true);
            try {
              const images = await Promise.all(files.map(thumbnail));
              update(
                kind === "media"
                  ? { media: [...(g.media || []), ...images] }
                  : { [kind]: images[0] },
              );
            } catch {
              setUploadError("Choose a valid PNG, JPEG or WebP under 10 MB.");
            } finally {
              setBusy(false);
            }
          }}
        />
      </label>
    );
  }
  return (
    <div className="desk-v2 editor-v2">
      <main>
        <Link className="muted flex items-center gap-2" to="/studio/games">
          <ArrowLeft size={14} />
          Your games
        </Link>
        <div className="heading-v2">
          <Artwork game={g} icon src={g.icon} />
          <h1>{g.name}</h1>
          <small>v{g.revision || 1}</small>
          <span className="status-v2">{g.status}</span>
          <Link to="/studio/games" className="outline-link ml-auto">
            Manage
          </Link>
        </div>
        <nav className="steps-v2">
          {steps.map((s, i) => (
            <NavLink key={s} to={path(s)}>
              <span>{i + 1}</span>{" "}
              <div>
                {["Store listing", "Media", "Build", "Review"][i]}
                <small data-state={state(s)}>{state(s)}</small>
              </div>
            </NavLink>
          ))}
        </nav>
        {g.status === "Changes requested" && (
          <div className="feedback-v2">
            <div>
              <b>AZCADE requested changes</b>
              <p>
                {feedback?.note ||
                  "Screenshots must show real gameplay. Replace the marketing images with in-game captures."}
              </p>
            </div>
            <Button className="secondary" onClick={() => setAppeal(!appeal)}>
              {g.appeal ? "View appeal" : "Appeal"}
            </Button>
          </div>
        )}
        {appeal && (
          <form
            className="flex gap-3 my-4"
            onSubmit={(e) => {
              e.preventDefault();
              const value = String(
                new FormData(e.currentTarget).get("reason"),
              ).trim();
              if (value) {
                update({ appeal: value });
                setAppeal(false);
              }
            }}
          >
            <input
              className="ui-input"
              name="reason"
              required
              defaultValue={g.appeal}
              aria-label="Appeal reason"
              placeholder="Explain your appeal"
            />
            <Button>Send appeal</Button>
          </form>
        )}
        <div className={"work-v2 " + (step === "build" ? "single" : "")}>
          <div>
            {step === "listing" && (
              <Panel>
                <h2>Store listing</h2>
                <p className="muted mb-5">
                  This is what players see in Azcade Lobby.
                </p>
                <form
                  className="grid gap-5"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (g.name.trim().length < 2) {
                      setMessage("Enter a game name.");
                      return;
                    }
                    await gameApi.update(g.id, { name: g.name.trim() });
                    nav(path("media"));
                  }}
                >
                  <label className="field-label">
                    Game name
                    <input
                      required
                      id="game-name"
                      minLength={2}
                      maxLength={60}
                      value={g.name}
                      onChange={(e) => update({ name: e.target.value })}
                    />
                  </label>
                  <label className="field-label">
                    Short description
                    <textarea
                      id="description"
                      rows={4}
                      maxLength={160}
                      value={g.description}
                      onChange={(e) => update({ description: e.target.value })}
                    />
                  </label>
                  <small className="text-right muted -mt-4">
                    {g.description.length}/160
                  </small>
                  <div className="grid grid-cols-2 gap-4">
                    <label className="field-label">
                      Category
                      <select
                        value={g.category}
                        onChange={(e) => update({ category: e.target.value })}
                      >
                        <option value="">Choose later</option>
                        {[
                          "Action",
                          "Arcade",
                          "Adventure",
                          "Casual",
                          "Racing",
                          "Puzzle",
                          "Strategy",
                          "Rhythm",
                        ].map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                    </label>
                    <label className="field-label">
                      Maker
                      <input
                        value={g.maker || ""}
                        placeholder="Studio name"
                        onChange={(e) => update({ maker: e.target.value })}
                      />
                    </label>
                  </div>
                  <Button className="justify-self-end">
                    Save and continue
                  </Button>
                </form>
              </Panel>
            )}
            {step === "media" && (
              <>
                <Panel>
                  <h2>Icon and key art</h2>
                  <div className="art-fields">
                    <section>
                      <h3>Icon</h3>
                      <Artwork game={g} icon src={g.icon} />
                      {upload("icon", "Choose icon")}
                    </section>
                    <section>
                      <h3>Key art</h3>
                      <Artwork game={g} src={g.cover} />
                      {upload("cover", "Choose cover")}
                    </section>
                  </div>
                </Panel>
                <Panel className="mt-4">
                  <h2>Screenshots · {g.media?.length || 0}/8</h2>
                  <p className="muted">
                    Choose gameplay captures. The first screenshot is used for
                    the preview.
                  </p>
                  <div className="media-grid">
                    {g.media?.map((src, i) => (
                      <div key={i}>
                        <Artwork game={g} src={src} />
                        <button
                          className="flex items-center gap-2 my-2"
                          onClick={() =>
                            update({
                              media: g.media!.filter((_, j) => j !== i),
                            })
                          }
                        >
                          <Trash2 size={14} />
                          Remove {i + 1}
                        </button>
                      </div>
                    ))}
                  </div>
                  {upload("media", "Add screenshots")}
                </Panel>
              </>
            )}
            {step === "build" && (
              <Panel>
                <h2>Android build</h2>
                <p className="muted">
                  Choose a signed Android APK up to 512 MiB.
                </p>
                <div className="file-zone">
                  <Upload />
                  <b>{g.build || "No APK selected"}</b>
                  <label className="upload-v2">
                    {g.build ? "Replace APK" : "Choose APK"}
                    <input
                      type="file"
                      id="apk"
                      accept=".apk"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        if (!f) return;
                        setUploadError("");
                        if (
                          f &&
                          /\.apk$/i.test(f.name) &&
                          f.size > 0 &&
                          f.size <= 512 * 1024 * 1024
                        )
                          update({ build: f.name });
                        else
                          setUploadError(
                            "Choose a non-empty APK up to 512 MiB." +
                              (g.build
                                ? " Your previous build is still selected."
                                : ""),
                          );
                      }}
                    />
                  </label>
                </div>
                <h3>Build checks</h3>
                <p className="muted">
                  Only the file name is stored in this demo. Signing and device
                  checks are unavailable.
                </p>
              </Panel>
            )}
            {step === "review" && (
              <Panel>
                <h2>Review submission</h2>
                <GameSummary game={g} />
                <p className="muted mt-5">
                  After submission, you can track the review in Games.
                </p>
              </Panel>
            )}
          </div>
          {step !== "build" && <Preview game={g} />}
        </div>
        {uploadError && (
          <p role="alert" className="review-errors">
            {uploadError}
          </p>
        )}
        {step === "review" && issues.length > 0 && (
          <section
            className="review-errors"
            role="alert"
            tabIndex={-1}
            id="review-errors"
          >
            <b>{attempted ? "Submission paused" : "Before you submit"}</b>
            {issues.map((issue) => (
              <Link key={issue.field} to={path(issue.step) + "#" + issue.field}>
                {issue.label} →
              </Link>
            ))}
          </section>
        )}
        <footer>
          {index > 0 && (
            <Link className="outline-link" to={path(steps[index - 1])}>
              ← Back
            </Link>
          )}
          <span className="muted" role="status">
            {busy ? "Preparing image…" : message}
          </span>
          {index > 0 && index < 3 && (
            <Link className="ui-button ml-auto" to={path(steps[index + 1])}>
              Next: {index === 1 ? "Build" : "Review"} →
            </Link>
          )}
          {step === "review" && (
            <Button
              className="ml-auto"
              disabled={g.status === "In review" || busy}
              onClick={() => {
                if (issues.length) {
                  attempt(true);
                  document.getElementById("review-errors")?.focus();
                  return;
                }
                update({
                  status: "In review",
                  appeal: undefined,
                  revision: (g.revision || 0) + 1,
                });
                nav("/studio/games");
              }}
            >
              {g.status === "In review" ? "In review" : "Submit for review"}
            </Button>
          )}
        </footer>
      </main>
    </div>
  );
}
