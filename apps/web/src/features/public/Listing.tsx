import { useCreatePath } from "../paths";
import { Navigation } from "../responsive/Navigation";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Gamepad2, Box, Smartphone } from "lucide-react";
import { logo } from "../../components/ui";
import { games } from "../catalog";
const views = [
  [1, 50, 50],
  [1.85, 42, 44],
  [1.9, 75, 35],
  [1.8, 25, 80],
  [2.2, 45, 78],
  [2, 82, 65],
];
const notes = [
  "Deliver letters across a moonlit cliff city by lantern light. Short, fast runs built for one-hand play on Seeker. Chain jumps to keep your streak alive and unlock new routes every few runs.",
  "Defend a drifting reef with a small crew. Position your units, read the tides and plan your next turn.",
  "Guide a beam through a maze of glass. Rotate each prism to bring the signal home.",
  "Drift through winding tracks at sunset. Find shortcuts and race your best time.",
  "Mix a new station from loops and samples. Tap in time to keep the broadcast live.",
  "Take a slow walk through the woods, deliver letters and meet the neighbours along the way.",
];
export default function Listing() {
  const createPath = useCreatePath();
  const { slug } = useParams();
  const g = games.find((a) => a.slug === slug) || games[0];
  return (
    <article className="store-v2" key={g.slug}>
      <Navigation />
      <header className="wide-store-nav">
        <nav>
          <Link to="/">
            <img width="98" src={logo} alt="AZCADE" />
          </Link>
          <Link to="/#how">How it works</Link>
          <Link to="/listing">Listing examples</Link>
          <Link className="outline-link ml-auto" to="/studio/sign-in">
            Sign in to Studio
          </Link>
        </nav>
      </header>
      <main>
        <small>
          <Link to="/listing">Listing examples</Link> / {g.title}
        </small>
        <div className="flex gap-4 items-center my-2">
          <h1>{g.title}</h1>
          <small className="outline-link">MOCK</small>
        </div>
        <p className="mb-4">
          <b className="text-red-400">/</b> by {g.studio}
        </p>
        <div className="store-columns">
          <Gallery game={g} />
          <aside>
            <div className="lobby">
              <small className="tag">Listing example</small>
              <h2 className="font-display my-3">In Azcade Lobby</h2>
              <p>
                Find, install and play in Azcade Lobby on Seeker. No web
                download.
              </p>
              <dl>
                {[
                  [Smartphone, "Platform", "Android · Seeker"],
                  [Gamepad2, "Genre", g.genre],
                  [Box, "Price", "Free"],
                ].map(([Icon, key, value]) => (
                  <div className="flex items-center gap-3" key={String(key)}>
                    <Icon size={15} />
                    <dt>{String(key)}</dt>
                    <dd className="ml-auto font-semibold">{String(value)}</dd>
                  </div>
                ))}
              </dl>
              <div className="earn">
                <span aria-hidden="true">⠿</span>
                <div>
                  <strong className="text-[#ff7777]">Earns $AZC</strong>
                  <p>
                    Verified play earns you $AZC. You can’t transfer it to
                    another account.
                  </p>
                </div>
              </div>
              <Link className="ui-button w-full" to={createPath}>
                Publish a game like this
              </Link>
            </div>
          </aside>
          <section>
            <h3>About this game</h3>
            <p>{notes[games.indexOf(g)]}</p>
            <div className="flex gap-2 mt-4">
              {(g === games[0]
                ? ["One-handed", "Short runs", "Offline play"]
                : [g.genre, "Short runs"]
              ).map((t) => (
                <small className="tag" key={t}>
                  {t}
                </small>
              ))}
            </div>
          </section>
          <section className="picked">
            <h3>Why AZCADE picked this</h3>
            <p>
              {g === games[0]
                ? "The best one-hand runner we have played on Seeker. Three-minute runs, zero filler."
                : "Straight into the action, with controls that feel at home on Seeker."}
            </p>
          </section>
        </div>
        <section className="ratings">
          <div>
            <h3>Ratings and reviews</h3>
            <b className="text-[26px]">4.6 </b>
            <span>★★★★★</span>
            <p className="text-xs mt-2">2 MOCK reviews</p>
          </div>
          {["seeker_9f2", "pixelmo"].map((user, i) => (
            <article key={user}>
              <div className="flex gap-3 items-center flex-wrap">
                <b>{user}</b>
                <small className="tag !text-emerald-300 !bg-emerald-400/10">
                  Installed via Lobby
                </small>
                <span className="ml-auto">{i ? "★★★★☆" : "★★★★★"}</span>
              </div>
              <p className="mt-6">
                {i
                  ? "Gets hard fast, in a good way."
                  : "Perfect for the bus. Controls feel great."}
              </p>
            </article>
          ))}
        </section>
        <h3>Similar games</h3>
        <div className="similar">
          {games
            .filter((a) => a !== g)
            .map((a) => (
              <Link to={"/listing/" + a.slug} key={a.slug}>
                <div className="relative">
                  <img src={a.image} alt="" />
                  <small className="tag absolute top-2 right-2 !bg-black/50">
                    {a.genre}
                  </small>
                </div>
                <b>{a.title}</b>
                <p className="text-xs mt-1">by {a.studio}</p>
              </Link>
            ))}
        </div>
      </main>
    </article>
  );
}
function Gallery({ game }: { game: (typeof games)[number] }) {
  const [active, set] = useState(0);
  function photo(i: number) {
    const [scale, x, y] = views[i];
    return (
      <img
        src={game.image}
        alt={game.title + " · " + (i + 1)}
        style={{
          transform: "scale(" + scale + ")",
          transformOrigin: x + "% " + y + "%",
        }}
      />
    );
  }
  return (
    <section className="shots">
      <button
        className="main-shot"
        aria-label="Next screenshot"
        onClick={() => set((active + 1) % views.length)}
      >
        {photo(active)}
      </button>
      <div>
        {views.map((_, i) => (
          <button
            key={i}
            aria-label={"Screenshot " + (i + 1)}
            aria-pressed={active === i}
            onClick={() => set(i)}
          >
            {photo(i)}
          </button>
        ))}
      </div>
    </section>
  );
}
