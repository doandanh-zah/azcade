import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Check, X, ArrowRight } from "lucide-react";
import { useCreatePath } from "../paths";

export const pitch =
  "Seeker is Solana Mobile’s Android phone. AZCADE reviews and hosts your game so players can find it in Azcade Lobby.";
export function Benefits() {
  return (
    <ul className="perks">
      {[
        "Free to publish",
        "No SDK",
        "No Web3 experience",
        "No wallet required",
      ].map((x) => (
        <li key={x}>
          <Check size={14} />
          {x}
        </li>
      ))}
    </ul>
  );
}
export function DeviceSource() {
  return (
    <span>
      Solana Mobile reports 121,000+ activated Seeker devices. The AZCADE Lobby
      user count is unconfirmed.{" "}
      <a
        className="underline"
        target="_blank"
        rel="noreferrer"
        href="https://solanamobile.com/blog/skr-buy-and-burns-are-live"
      >
        Source ↗
      </a>
    </span>
  );
}
const views = [
  [
    "Dashboard",
    "Track releases and see what needs your attention.",
    "/dashboard.png",
  ],
  [
    "Game Editor",
    "Prepare your listing and check the player preview before submitting.",
    "/editor.png",
  ],
];
export function Tour() {
  const [active, setActive] = useState(0);
  return (
    <section className="tour" id="studio-tour">
      <div>
        <small>BUILDER STUDIO</small>
        <h2>Inside Studio</h2>
        {views.map(([name, desc], i) => (
          <button
            key={name}
            aria-pressed={active === i}
            onClick={() => setActive(i)}
          >
            <strong>{name}</strong>
            <span>{desc}</span>
          </button>
        ))}
      </div>
      <a
        href={views[active][2]}
        target="_blank"
        rel="noreferrer"
        aria-label={"Open full-size " + views[active][0]}
      >
        <img
          src={views[active][2]}
          width="1280"
          height="800"
          loading="lazy"
          alt={views[active][0] + " in AZCADE Studio"}
        />
      </a>
    </section>
  );
}
const pages = {
  Documentation: [
    "Start with a signed Android APK up to 512 MiB. In Studio, choose Create game, name the draft and describe the gameplay.",
    "Add an icon, 16:9 cover and gameplay images in Media. Choose the APK in Build. Open Review to resolve missing fields and submit.",
    "Track the decision in Games. If changes are requested, edit the draft and submit a new revision.",
  ],
  Contact: [
    "For a revision, open Games, choose the title and review the feedback. The Appeal action records a reply in this browser.",
    "The general support address is pending confirmation.",
  ],
  Terms: [
    "This preview demonstrates a publishing workflow. It cannot distribute your APK or process payments. The displayed plans are proposals. Final publishing terms are pending.",
  ],
  Privacy: [
    "This preview stores drafts, thumbnails and demo session details in this browser. The APK selector saves the file name only. Clearing site data removes local drafts.",
    "Use sample information. A production privacy policy is pending.",
  ],
  Social: ["Official social links are pending confirmation."],
};
type Topic = keyof typeof pages;
const links: Partial<Record<Topic, string>> = {
  Documentation: import.meta.env.VITE_DOCS_URL,
  Contact: import.meta.env.VITE_CONTACT_URL,
  Terms: import.meta.env.VITE_TERMS_URL,
  Privacy: import.meta.env.VITE_PRIVACY_URL,
  Social: import.meta.env.VITE_SOCIAL_URL,
};
export function Publishing() {
  const path = useCreatePath();
  const dialog = useRef<HTMLDialogElement>(null);
  const [topic, setTopic] = useState<Topic>("Documentation");
  return (
    <div className="publishing">
      <section className="season">
        <div>
          <small>SEASON 0</small>
          <h2>Get your game in front of players</h2>
        </div>
        <div>
          <p>
            Submit for free, get feedback from a reviewer and launch an approved
            release in Azcade Lobby. Use Season 0 to test your listing and ship
            updates before paid checkout launches.
          </p>
          <details>
            <summary>What does the reviewer check?</summary>
            <p>
              Submit a signed APK that launches on Seeker, describe the gameplay
              accurately and use assets you have rights to. Reviewers check the
              build, try the game and flag content or policy issues.
            </p>
          </details>
          <details>
            <summary>How long does review take?</summary>
            <p>
              Review timing is unconfirmed. Follow the status in Studio → Games.
              An existing release stays available while its update is reviewed.
            </p>
          </details>
          <details>
            <summary>How will payouts work?</summary>
            <p>
              Season 0 has no paid checkout or sales payouts. After Season 0,
              the plan is for players to pay in USDC or SOL. Add a payout wallet
              under Analytics &amp; payouts to receive your share after the plan
              fee. A settlement schedule and minimum payout have yet to be
              confirmed.
            </p>
          </details>
        </div>
      </section>
      <section className="final-cta">
        <h2>Ready to publish on Seeker?</h2>
        <Link className="ui-button" to={path}>
          Start a draft <ArrowRight size={17} />
        </Link>
      </section>
      <footer>
        <img src="/assets/b60b3ec4979d9868.png" width="98" alt="AZCADE" />
        <nav aria-label="Resources">
          {(Object.keys(pages) as Topic[]).map((k) =>
            /^(https:\/\/|mailto:)/i.test(links[k] ?? "") ? (
              <a href={links[k]} key={k} target="_blank" rel="noreferrer">
                {k}
              </a>
            ) : (
              <button
                key={k}
                onClick={() => {
                  setTopic(k);
                  dialog.current?.showModal();
                }}
              >
                {k}
              </button>
            ),
          )}
          <Link to="/admin/sign-in">Staff console</Link>
        </nav>
      </footer>
      <dialog ref={dialog} aria-labelledby="topic">
        <button aria-label="Close" onClick={() => dialog.current?.close()}>
          <X />
        </button>
        <h2 id="topic">{topic}</h2>
        {pages[topic].map((x) => (
          <p key={x}>{x}</p>
        ))}
      </dialog>
    </div>
  );
}
