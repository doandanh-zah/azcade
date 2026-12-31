import {
  createContext,
  useContext,
  useState,
  type HTMLAttributes,
  type ReactNode,
} from "react";
export type ActionHandler = (
  name: string,
  label: string,
  id: string,
  element: HTMLElement,
) => void;
export const ActionContext = createContext<ActionHandler>(() => {});
type Props = HTMLAttributes<HTMLDivElement> & {
  "data-name"?: string;
  "data-node-id"?: string;
  children?: ReactNode;
};
export function DesignAction({ children, ...props }: Props) {
  const act = useContext(ActionContext);
  const [checked, setChecked] = useState(false);
  const name = props["data-name"] || "Button";
  const radio = name === "Radio Button";
  function run(el: HTMLElement) {
    if (radio) setChecked((v) => !v);
    act(name, el.innerText.trim(), props["data-node-id"] || "", el);
  }
  return (
    <div
      {...props}
      role={radio ? "checkbox" : name === "Tab" ? "tab" : "button"}
      aria-checked={radio ? checked : undefined}
      tabIndex={0}
      data-action="true"
      data-selected={checked || undefined}
      onClick={(e) => {
        e.stopPropagation();
        run(e.currentTarget);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          run(e.currentTarget);
        }
      }}
    >
      {children}
    </div>
  );
}
export function DesignField({ children, ...props }: Props) {
  const name = props["data-name"];
  const id = props["data-node-id"];
  if (name === "Dropdown")
    return (
      <select
        aria-label="Category"
        data-value={id}
        className={props.className}
        defaultValue=""
      >
        <option value="">Choose later</option>
        {["Arcade", "Adventure", "Strategy", "Puzzle", "Racing", "Rhythm"].map(
          (x) => (
            <option key={x}>{x}</option>
          ),
        )}
      </select>
    );
  if (name === "Text Area")
    return (
      <textarea
        aria-label="Note to builder"
        maxLength={1000}
        data-value={id}
        className={props.className + " design-textarea"}
      />
    );
  return (
    <input
      aria-label="Game name"
      data-value={id}
      className={props.className + " design-input"}
      placeholder="e.g. Chill Night"
    />
  );
}
