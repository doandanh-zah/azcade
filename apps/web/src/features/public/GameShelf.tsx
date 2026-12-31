import { Navigation } from "../responsive/Navigation";
import { useRef, useLayoutEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight, LayoutGrid, Columns3 } from "lucide-react";
import { logo } from "../../components/ui";
import { games } from "../catalog";
import "./shelf.css";

export function GameShelf({ grid = false }: { grid?: boolean }) {
  const rail = useRef<HTMLDivElement>(null);
  const drag = useRef<{ start: number; offset: number; moved: boolean } | null>(
    null,
  );
  const [offset, setOffset] = useState(0);
  const [max, setMax] = useState(0);
  useLayoutEffect(() => {
    const el = rail.current!;
    const update = () => {
      setMax(Math.max(0, el.scrollWidth - el.clientWidth));
      setOffset(el.scrollLeft);
    };
    const observer = new ResizeObserver(update);
    observer.observe(el);
    update();
    return () => observer.disconnect();
  }, [grid]);
  function move(direction: number) {
    const el = rail.current!;
    el.scrollBy({
      left:
        direction * (el.children[1] as HTMLElement).offsetLeft -
        direction * (el.children[0] as HTMLElement).offsetLeft,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }
  return (
    <section className="game-shelf" aria-label="Game listings">
      <div
        className={"game-rail" + (grid ? " as-grid" : "")}
        ref={rail}
        onScroll={(e) => setOffset(e.currentTarget.scrollLeft)}
        onKeyDown={(e) => {
          if (!grid && ["ArrowLeft", "ArrowRight"].includes(e.key)) {
            e.preventDefault();
            move(e.key === "ArrowRight" ? 1 : -1);
          }
        }}
        onPointerDown={(e) => {
          drag.current = null;
          if (grid || e.button !== 0 || e.pointerType === "touch") return;
          drag.current = {
            start: e.clientX,
            offset: e.currentTarget.scrollLeft,
            moved: false,
          };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || !(e.buttons & 1)) return;
          const el = e.currentTarget,
            dx = e.clientX - d.start;
          if (!d.moved && Math.abs(dx) < 6) return;
          if (!d.moved) {
            d.moved = true;
            el.setPointerCapture(e.pointerId);
            el.classList.add("panning");
          }
          el.scrollLeft =
            d.offset - (dx * el.clientWidth) / el.getBoundingClientRect().width;
        }}
        onLostPointerCapture={(e) =>
          e.currentTarget.classList.remove("panning")
        }
        onClickCapture={(e) => {
          if (drag.current?.moved && e.detail) {
            e.preventDefault();
            e.stopPropagation();
          }
          drag.current = null;
        }}
      >
        {games.map((g) => (
          <Link
            key={g.slug}
            className="shelf-card"
            draggable={false}
            to={"/listing/" + g.slug}
          >
            <img draggable={false} src={g.image} alt="" />
            <span>{g.genre}</span>
            <strong>{g.title}</strong>
            <small>by {g.studio}</small>
          </Link>
        ))}
      </div>
      {!grid && max > 0 && (
        <div className="shelf-controls">
          <input
            type="range"
            min="0"
            step="1"
            max={max}
            value={Math.round(offset)}
            aria-label="Scroll games"
            onChange={(e) => {
              rail.current!.scrollLeft = e.currentTarget.valueAsNumber;
            }}
          />
          <button
            disabled={offset <= 1}
            aria-label="Previous games"
            onClick={() => move(-1)}
          >
            <ChevronLeft size={18} />
          </button>
          <button
            disabled={offset >= max - 1}
            aria-label="Next games"
            onClick={() => move(1)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      )}
    </section>
  );
}
export default function Listings() {
  const [grid, setGrid] = useState(false);
  return (
    <article className="store-v2">
      <Navigation />
      <header className="wide-store-nav">
        <nav>
          <Link to="/">
            <img width="98" src={logo} alt="AZCADE" />
          </Link>
          <Link to="/#how">How it works</Link>
          <Link className="outline-link ml-auto" to="/studio/sign-in">
            Sign in to Studio
          </Link>
        </nav>
      </header>
      <main>
        <Link className="inline-flex gap-1 items-center my-4" to="/#examples">
          <ChevronLeft size={17} />
          Back to the store
        </Link>
        <div className="flex items-center justify-between gap-3 flex-wrap my-4">
          <h1>Listing examples</h1>
          <button
            className="outline-link !inline-flex items-center gap-2"
            onClick={() => setGrid(!grid)}
          >
            {grid ? (
              <>
                <Columns3 size={16} />
                Carousel
              </>
            ) : (
              <>
                <LayoutGrid size={16} />
                View all games
              </>
            )}
          </button>
        </div>
        <GameShelf grid={grid} />
      </main>
    </article>
  );
}
