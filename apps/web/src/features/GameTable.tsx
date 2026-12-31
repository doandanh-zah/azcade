import { editorPath } from "./paths";
import type { Game } from "../types";
export function matchesFilter(game: Game, filter: string) {
  return (
    filter === "All" ||
    game.status === filter ||
    (filter === "Live" && game.id === "chill-night")
  );
}
import { Link, useNavigate } from "react-router-dom";
import { useStore, useUi } from "../state/store";
function Chip({ label, color }: { label: string; color: string }) {
  return (
    <span className="inline-flex gap-1.5 items-center border border-[#2b3039] rounded-full px-2.5 py-1 text-[12px] whitespace-nowrap">
      <span
        className="w-[7px] h-[7px] rounded-full"
        style={{ background: color }}
      />
      {label}
    </span>
  );
}
export function GameTable({ dashboard = false }: { dashboard?: boolean }) {
  const games = useStore((s) => s.games);
  const selected = useStore((s) => s.select);
  const filter = useUi((s) => s.filter);
  const navigate = useNavigate();
  const rows = games.filter((g) => !dashboard || matchesFilter(g, filter));
  return (
    <div className="w-full">
      <table className="ui-table text-[14px]">
        <thead>
          {!dashboard && (
            <tr>
              <th className="!text-xs w-[44%]">Game</th>
              <th className="!text-xs">Versions</th>
              <th />
            </tr>
          )}
        </thead>
        <tbody>
          {rows.map((g) => {
            const chill = g.id === "chill-night",
              changed = g.status === "Changes requested",
              color = changed
                ? "#ff9b35"
                : g.status === "Live"
                  ? "#28d495"
                  : "#929aa8";
            const status = (
              <div className="flex gap-1.5 items-center flex-wrap">
                {chill && g.status !== "Live" ? (
                  <Chip label="Live v2" color="#28d495" />
                ) : (
                  <span className="text-[#a6afbd] text-[12px]">
                    {g.status === "Live" ? "" : "Not live"}
                  </span>
                )}
                <Chip label={g.status} color={color} />
                <span className="text-[#a6afbd] text-[12px]">
                  v{g.revision || 1}
                </span>
              </div>
            );
            return (
              <tr key={g.id}>
                <td className="!py-[14px] !px-2">
                  <div className="flex items-center gap-3">
                    <span
                      className="grid place-items-center w-9 h-9 shrink-0 rounded-lg text-xl font-bold"
                      style={{ background: chill ? "#20242c" : "#062f49" }}
                    >
                      {g.name[0]}
                    </span>
                    <div>
                      <Link
                        to={editorPath(g.id)}
                        onClick={() => selected(g.id)}
                        className="font-semibold hover:underline"
                      >
                        {g.name}
                      </Link>
                      {dashboard ? (
                        <div className="mt-1">{status}</div>
                      ) : changed ? (
                        <p className="text-[#ff9b35] text-xs mt-1">
                          Changes requested · Open editor for details
                        </p>
                      ) : null}
                    </div>
                  </div>
                </td>
                {!dashboard && <td>{status}</td>}
                <td className="text-right !px-2">
                  <button
                    className={
                      dashboard
                        ? "text-sm text-[#f4f5f7]"
                        : "text-sm rounded-full px-4 py-2 " +
                          (changed ? "bg-[#d61522]" : "bg-[#20242c]")
                    }
                    onClick={() => {
                      selected(g.id);
                      navigate(editorPath(g.id));
                    }}
                  >
                    Open editor
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.length === 0 && (
        <p className="muted p-5">No games match this filter.</p>
      )}
    </div>
  );
}
