import {
  Benefits,
  pitch,
  DeviceSource,
  Tour,
  Publishing,
} from "../public/Publishing";
import { useCreatePath } from "../paths";
import { useEffect, useRef } from "react";
import { Link, useLocation } from "react-router-dom";
import { ChevronRight, Upload, Gamepad2, Smartphone } from "lucide-react";
import { useUi } from "../../state/store";
import { games } from "../catalog";
import { GameShelf } from "../public/GameShelf";
import { useJourney } from "../public/useJourney";
import { Navigation } from "./Navigation";

const steps = [
  [
    "Build",
    "Bring your Unity or Godot build",
    "Export a signed Android APK, up to 512 MiB. No Web3 code and no SDK needed to submit.",
  ],
  [
    "Review",
    "Checked by a person",
    "We test it on a real phone before it goes live. If changes are needed, you get a written reason.",
  ],
  ["Play", "Join the Lobby", <DeviceSource />],
] as const;
export default function Home() {
  const { slide, setSlide } = useUi(),
    game = games[slide],
    journey = useJourney(),
    { hash } = useLocation();
  const x = useRef(0);
  const createPath = useCreatePath();
  useEffect(() => {
    if (hash)
      requestAnimationFrame(() =>
        document.getElementById(hash.slice(1))?.scrollIntoView(),
      );
  }, [hash]);
  return (
    <div className="compact-home">
      <Navigation />
      <main>
        <section className="phone-hero">
          <div>
            <h1>
              Publish your game.
              <br />
              <em>On Seeker.</em>
            </h1>
            <p>{pitch}</p>
            <Benefits />
            <Link className="ui-button" to={createPath}>
              Create game <ChevronRight size={17} />
            </Link>
            <a className="block mt-4" href="#studio-tour">
              Explore Studio →
            </a>
          </div>
          <div
            className="phone-feature"
            onTouchStart={(e) => (x.current = e.touches[0].clientX)}
            onTouchEnd={(e) => {
              const dx = x.current - e.changedTouches[0].clientX;
              if (Math.abs(dx) > 45) setSlide((slide + Math.sign(dx) + 5) % 5);
            }}
          >
            <Link to={"/listing/" + game.slug}>
              <img src={game.image} alt="" />
              <div>
                <strong>{game.title}</strong>
                <span>by {game.studio}</span>
                <b>View listing →</b>
              </div>
            </Link>
            <div className="phone-dots">
              {games.slice(0, 5).map((g, i) => (
                <button
                  key={g.slug}
                  aria-label={"Show " + g.title}
                  aria-pressed={i === slide}
                  onClick={() => setSlide(i)}
                />
              ))}
            </div>
          </div>
        </section>
        <section id="how">
          <h2>From APK to Lobby</h2>
          <div className="phone-steps">
            {(
              [
                [Upload, "Upload", "Upload a signed APK."],
                [Gamepad2, "Check", "We check the build and play your game."],
                [
                  Smartphone,
                  "Publish",
                  "Approved releases appear in Azcade Lobby.",
                ],
              ] as const
            ).map(([Icon, t, d]) => (
              <div key={t}>
                <Icon size={22} />
                <strong>{t}</strong>
                <p>{d}</p>
              </div>
            ))}
          </div>
        </section>
        <section id="examples">
          <h2>
            <Link to="/listing">
              Listing examples <ChevronRight className="inline" />
            </Link>
          </h2>
          <p>How approved games look in Azcade Lobby.</p>
          <GameShelf />
        </section>
        <section className="phone-journey">
          <img
            src="/assets/7f59b32c5952bb9b.png"
            alt="Laptop with a game and APK file"
          />
          <div ref={journey}>
            {steps.map(([tag, title, copy], i) => (
              <article key={tag} data-journey-step={tag.toLowerCase()}>
                <div>
                  <small>
                    0{i + 1} · {tag.toUpperCase()}
                  </small>
                  <h2>{title}</h2>
                  <p>{copy}</p>
                  {i === 2 && (
                    <Link to={createPath} className="ui-button mt-4">
                      Start publishing
                    </Link>
                  )}
                </div>
                <div>{i + 1}</div>
              </article>
            ))}
          </div>
        </section>
        <Tour />
        <section id="pricing">
          <h2>Pricing</h2>
          <h3>$0 upfront</h3>
          <p>
            Season 0 is free, with no revenue share. No Stripe account or US
            company needed.
          </p>
          <h3>After Season 0</h3>
          <p>
            Standard includes hosting, distribution and checkout in USDC or SOL.
            AZCADE takes 15% and you keep 85%.
          </p>
          <p>
            Full-Service adds marketing, Game Drops, infrastructure and hub
            support. AZCADE takes 30% and you keep 70%.
          </p>
        </section>
        <section>
          <h2>Builder tools</h2>
          <p>Optional integrations for publishing from your editor.</p>
          {[
            ["In-game SDK", "In development"],
            ["CLI and MCP server", "Planned"],
            ["Unity and Godot plugins", "Later"],
          ].map(([a, b]) => (
            <div className="phone-line" key={a}>
              {a}
              <small>{b}</small>
            </div>
          ))}
          <h3>Your game stays live</h3>
          <p>Players keep the current version until the update is approved.</p>
        </section>
        <section id="faq">
          <h2>FAQ</h2>
          {[
            ["Who owns my game?", "You keep ownership and full credit."],
            [
              "What happens while an update is in review?",
              "The current version stays live. You can withdraw the update or appeal a decision.",
            ],
            [
              "Is this the Solana dApp Store?",
              "No. Approval lists your game in the AZCADE catalog and Azcade Lobby.",
            ],
          ].map(([q, a]) => (
            <details key={q}>
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </section>
        <Publishing />{" "}
      </main>
    </div>
  );
}
